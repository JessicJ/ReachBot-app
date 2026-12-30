import {MahDaily} from './mah-daily.mjs';
import {runDailyWork} from './daily-work.mjs';
import {fail} from './config.mjs';
const kinds=['website','discovery'];
const unavailable=()=>fail('MAH_SCHEDULE_UNAVAILABLE','请核对 MAH 定时任务状态。',503);
const conflict=()=>fail('CONFIG_CONFLICT','定时设置已变化，请刷新后再试。',409);
const localZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
function planningTime(){
 // Leave time for the definition to be published and read back before the first planning run.
 return {zone:'UTC',time:new Date(Date.now()+180000).toISOString().slice(11,16)};
}
export class DailyControl{
 constructor(context){
  Object.assign(this,context);
  this.mah=new MahDaily(context);
  this.db=context.store.db;
  this.jobs=new Set();this.running=new Set();this.checked=0;
 }
 get busy(){return this.jobs.size>0||this.mah.busy}
 track(promise){
  this.jobs.add(promise);
  promise.then(()=>this.jobs.delete(promise),()=>this.jobs.delete(promise));
  return promise;
 }
 control(kind){return this.db.prepare('SELECT * FROM daily_controls WHERE kind=?').get(kind)}
 enabled(kind){return kind==='website'?this.library.monitorState().enabled:this.live.settings().schedule.enabled}
 timing(kind){
  if(kind==='website')return {time:this.automation?.websiteTime?.()??'09:00',zone:localZone()};
  const s=this.live.settings().schedule;
  if(s.timeMode!=='market')return {time:s.time,zone:this.store.config().timezone};
  const item=this.live.smart.publicClockPlan()?.items.filter(i=>i.nextAt&&i.zone).sort((a,b)=>a.nextAt.localeCompare(b.nextAt))[0];
  return item&&Date.parse(item.nextAt)>Date.now()?{time:s.time,zone:item.zone}:planningTime();
 }
 view(kind){
  const status=this.mah.view(kind),control=this.control(kind);
  const run=this.db.prepare('SELECT run_id,at,since,result FROM daily_runs WHERE kind=? ORDER BY rowid DESC LIMIT 1').get(kind);
  // Older builds copied the last manual search onto planning-only receipts.
  // Correct the projection only when no scheduled search existed in that binding.
  if(kind==='discovery'&&run?.result==='partial'&&this.live.settings().schedule.enabledAt<=run.at&&
     !this.db.prepare('SELECT 1 FROM daily_discovery_scope WHERE run_id=?').get(run.run_id)){
   const plan=this.live.smart.publicClockPlan(),last=this.live.settings().lastRun;
   if(plan?.status==='ready'&&last?.scheduled===false&&last.status==='partial'&&last.at<run.since&&
      !this.db.prepare('SELECT 1 FROM news_runs WHERE scheduled_day IS NOT NULL AND at>=?').get(run.since))run.result='planned';
  }
  const unresolved=control&&!control.ready||this.enabled(kind)&&status.status==='off';
  const newerFailure=['failed','cancelled','aborted'].includes(status.lastStatus)&&(!run||Date.parse(status.lastAt)>Date.parse(run.at));
  if(newerFailure)return {...status,result:'failed',...(unresolved?{status:'unavailable',nextAt:null}:{})};
  return {...status,...(unresolved?{status:'unavailable',nextAt:null}:{}),lastAt:run?.at??status.lastAt,result:run?.result??null};
 }
 async refresh(){
  if(this.busy||Date.now()-this.checked<15000||!kinds.some(k=>this.mah.binding(k)))return;
  this.checked=Date.now();
  await this.track(this.mah.refresh());
 }
 async bind(kind){
  const enabled=this.enabled(kind),since=new Date().toISOString();
  this.db.prepare('INSERT OR REPLACE INTO daily_controls VALUES(?,?,0)').run(kind,since);
  try{
   await this.mah.configure(kind,{enabled,...this.timing(kind)});
   this.db.prepare('UPDATE daily_controls SET ready=1 WHERE kind=? AND since=?').run(kind,since);
   this.checked=Date.now();
  }catch{unavailable()}
 }
 async change(kind,apply){
  if(this.mah.busy||this.configuring)fail('ACTION_BUSY','请稍候再更改日程。',409);
  this.configuring=true;
  try{
   // Existing product/version checks and policy validation precede any MAH write.
   const result=await apply();
   await this.bind(kind);
   return result;
  }finally{this.configuring=false}
 }
 start(){
  // A previously interrupted handoff is never issued again as a new job.
  this.db.prepare("UPDATE daily_runs SET result='failed' WHERE result='running'").run();
  this.track((async()=>{
   for(const kind of kinds){
    if(!this.enabled(kind)||this.control(kind))continue;
    try{await this.change(kind,()=>{})}catch{/* Unverified bindings remain blocked until explicit repair. */}
   }
   await this.receive();
  })());
 }
 async receive(){
  if(this.receiving||this.configuring||this.mah.busy)return;
  this.receiving=true;
  try{
   for(const kind of kinds){
    const binding=this.mah.binding(kind);
    if(!binding||this.running.has(kind)||!this.control(kind)?.ready)continue;
    try{
     if(this.enabled(kind))await this.accept(kind,binding.id);
     else await this.mah.read(kind);
    }catch{
     this.mah.cache.set(kind,{...this.mah.view(kind),status:'unavailable',nextAt:null});
    }
   }
  }finally{this.receiving=false}
 }
 async accept(kind,id){
  if(!kinds.includes(kind)||typeof id!=='string'||this.configuring)conflict();
  const current=this.control(kind);
  const valid=()=>this.enabled(kind)&&this.control(kind)?.since===current?.since&&this.control(kind)?.ready===1&&this.mah.binding(kind)?.id===id;
  if(!valid())conflict();
  const runId=await this.mah.verify(kind,id,current.since);
  if(!runId)return null;
  if(!valid()||this.configuring)conflict();
  const prior=this.db.prepare('SELECT result,since FROM daily_runs WHERE kind=? AND run_id=?').get(kind,runId);
  if(prior){
   const duplicate={accepted:true,duplicate:true};
   if(prior.result!=='pending'||prior.since!==current.since||this.running.has(kind))return duplicate;
   if(kind==='website'){
    // Brief recovery owns the original model task. Never collect or submit again here.
    const state=this.briefs.state();
    if(!state.generating&&!state.collecting){
     const result=state.draft?.sourceVersion===state.site?.version&&state.draft?'review':state.approved&&state.approved.sourceVersion===state.site?.version?'completed':'failed';
     if(result==='failed')this.library.recordMonitor('AI_UNAVAILABLE');
     this.db.prepare('UPDATE daily_runs SET result=?,at=? WHERE kind=? AND run_id=?').run(result,new Date().toISOString(),kind,runId);
    }
    return duplicate;
   }
   const plan=this.live.smart.publicClockPlan();
   const last=this.live.settings().lastRun;
   if(plan?!(plan.status==='pending'||plan.items.some(i=>i.status==='pending')):!(last?.scheduled&&last.error==='MAH_PENDING'))return duplicate;
  }
  if(this.running.has(kind))fail('ACTION_BUSY','本轮仍在执行。',409);
  if(!prior)this.store.transaction(()=>{
   this.db.prepare('INSERT INTO daily_runs VALUES(?,?,?,?,?)').run(kind,runId,current.since,new Date().toISOString(),'running');
   // A pending planner or scorer can resume after restart. Keep its original boundary.
   if(kind==='discovery')this.db.prepare('INSERT INTO daily_discovery_scope SELECT ?,COALESCE(MAX(rowid),0) FROM news_runs').run(runId);
  });
  this.running.add(kind);
  // Only a completed MAH trigger can claim work. Its agent slot has already been released.
  this.track((async()=>{
   let result='failed';
   try{
    const outcome=await runDailyWork(kind,{...this,valid,runId,resuming:Boolean(prior)});
    result=outcome.result;
    if(valid()&&outcome.next&&!this.configuring){
     await this.mah.configure(kind,{enabled:true,...outcome.next,automatic:true});
    }
   }catch{if(result!=='pending')result='failed'}
   finally{
    this.running.delete(kind);
    this.db.prepare('UPDATE daily_runs SET result=?,at=? WHERE kind=? AND run_id=?').run(result,new Date().toISOString(),kind,runId);
    this.checked=0;
   }
  })());
  return {accepted:true,duplicate:Boolean(prior)};
 }
}
