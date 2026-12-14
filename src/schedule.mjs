import {randomUUID} from 'node:crypto';
import {localDay,fail} from './config.mjs';
import {requireControl} from './run-control.mjs';
export function schedulePreview(config){const [hour,minute]=config.time.split(':');return {kind:'cron',expression:`${Number(minute)} ${Number(hour)} * * *`,timezone:config.timezone};}
export class ControlledSchedule {
 constructor({store,port,clock=()=>new Date(),control}){this.store=store;this.port=port;this.clock=clock;this.control=control??store.control;}
 async preview(){return this.port.preview(schedulePreview(this.store.config()));}
 async bind(){const control=this.control??requireControl(this.store),credential=control.credential(),definition=schedulePreview(this.store.config()),key=JSON.stringify(definition),operationId=randomUUID();let already=false,pendingAlready=false;
  this.store.transaction(()=>{const run=control.assertInTransaction(credential);if(run.schedule?.key===key&&run.schedule.status==='bound'){already=true;return;}if(run.schedule?.key===key&&run.schedule.status==='pending'&&run.schedule.generation===credential.generation){pendingAlready=true;return;}if(run.schedule){run.scheduleHistory??=[];run.scheduleHistory.push({...run.schedule,status:run.schedule.status==='pending'?'unknown':run.schedule.status});}run.schedule={key,definition,operationId,generation:credential.generation,status:'pending',requestedAt:this.clock().toISOString()};control.save(run);});
  if(already)return {definition,key,controlled:true,status:'bound'};if(pendingAlready)return {definition,key,controlled:true,status:'pending'};
  const save=status=>this.store.transaction(()=>{const run=control.read(),current=run?.schedule;if(!run)return false;if(current?.operationId!==operationId||current.key!==key||current.generation!==credential.generation||run.generation!==credential.generation||run.owner?.token!==credential.owner||!this.store.controlledEnabled()||JSON.stringify(schedulePreview(this.store.config()))!==key){const old=run.scheduleHistory?.find(x=>x.operationId===operationId);if(old){old.status='unknown';control.save(run);}else if(current?.operationId===operationId){current.status='unknown';control.save(run);}return false;}current.status=status;current.updatedAt=this.clock().toISOString();if(status==='bound')current.boundAt=current.updatedAt;control.save(run);return true;});
  try{let confirmed=false;if(this.port.readBinding){let response;this.store.transaction(()=>{response=control.startInTransaction(credential,()=>this.port.readBinding({key,controlled:true}));});const existing=await response;confirmed=existing?.key===key&&existing.status==='bound';}if(!confirmed){if(!this.port.bind)fail('SCHEDULE_BIND_UNAVAILABLE','计划服务暂时不能确认绑定，请稍后继续。',409);let response;this.store.transaction(()=>{response=control.startInTransaction(credential,()=>this.port.bind({key,definition,controlled:true}));});await response;}if(!save('bound'))return {definition,key,controlled:true,status:'unknown'};return {definition,key,controlled:true,status:'bound'};
  }catch(error){save('unknown');if(error?.code)throw error;fail('SCHEDULE_BIND_FAILED','本次未能确认计划绑定，已保存待核实状态；请继续核实或重试。',502);}
 }
 view(){
  const run=this.control?.read();
  return {definition:schedulePreview(this.store.config()),formalEnabled:false,execution:run?.scheduledRun??null};
 }
 async tick({scheduledFor}={}){
  if(!this.store.controlledEnabled())return {triggered:false,reason:'run_blocked'};
  const control=this.control??requireControl(this.store);
  let credential;
  try{credential=control.credential();}catch(error){const reason=new Map([['AUTH_REQUIRED','auth_required'],['CONFIG_REQUIRED','config_required'],['RUN_CONFIG_CHANGED','reopen_required'],['RUN_DAY_CHANGED','reopen_required'],['RUN_RECOVERY_REQUIRED','recovering'],['RUN_BUSY','other_instance']]).get(error?.code)??'run_blocked';return {triggered:false,reason};}
  const cfg=this.store.config(),now=this.clock(),day=localDay(now,cfg.timezone);
  let due=now;
  if(scheduledFor!==undefined){
   if(typeof scheduledFor!=='string')fail('SCHEDULE_TIME_INVALID','请提供有效的 UTC 整分钟计划时刻。');
   due=new Date(scheduledFor);
   if(!Number.isFinite(due.getTime())||due.toISOString()!==scheduledFor||
      due.getUTCSeconds()||due.getUTCMilliseconds()){
    fail('SCHEDULE_TIME_INVALID','请提供有效的 UTC 整分钟计划时刻。');
   }
   const delay=now.getTime()-due.getTime();
   if(delay<0||delay>5*60*1000||localDay(due,cfg.timezone)!==day)return {triggered:false,reason:'not_due'};
  }
  const time=new Intl.DateTimeFormat('en-GB',{timeZone:cfg.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(due);
  if(time!==cfg.time)return {triggered:false,reason:'not_due'};
  if(typeof this.port?.trigger!=='function')fail('SCHEDULE_TRIGGER_UNAVAILABLE','计划执行入口尚未连接。',409);
  const key=JSON.stringify(schedulePreview(cfg));
  let triggered=false;
  this.store.transaction(()=>{
   const run=control.assertInTransaction(credential);
   if(!this.store.db.prepare('INSERT OR IGNORE INTO triggers VALUES(?,?)').run(key,day).changes)return;
   run.scheduledRun={day,key,generation:credential.generation,status:'started',startedAt:now.toISOString(),
    ...(scheduledFor?{scheduledFor}:{})};
   control.save(run);
   triggered=true;
  });
  if(!triggered)return {triggered:false,controlled:true,reason:'already_processed'};
  const settle=(status,result)=>this.store.transaction(()=>{
   const run=control.read();
   if(run?.id!==credential.id||run.scheduledRun?.key!==key||run.scheduledRun?.day!==day||run.scheduledRun?.generation!==credential.generation)return;
   run.scheduledRun={...run.scheduledRun,status,finishedAt:this.clock().toISOString(),...(result?{result}:{})};
   control.save(run);
  });
  try{
   // Commit the unique trigger before business methods open their own transactions.
   // Revalidate the execution generation immediately before starting the callback.
   const assertCurrent=()=>this.store.transaction(()=>control.assertInTransaction(credential));
   assertCurrent();
   const result=await this.port.trigger({day,controlled:true,runId:credential.id},{credential,assertCurrent});
   assertCurrent();
   settle('completed',result);
   return {triggered:true,controlled:true,...(result?{result}:{})};
  }catch(error){
   settle('unknown');
   throw error;
  }
 }
}
