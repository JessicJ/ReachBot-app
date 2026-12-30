import {randomUUID} from 'node:crypto';
import {fail} from './config.mjs';
const kinds=new Set(['website','discovery']);
const unavailable=()=>fail('MAH_SCHEDULE_UNAVAILABLE','定时任务状态暂时无法核实，请刷新后重试。',503);
const invalid=()=>fail('BODY_INVALID','请核对定时任务设置。');
const sameSchedule=(a,b)=>a?.kind===b.kind&&a.expression===b.expression&&a.timezone===b.timezone;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function initDaily(db){
  db.exec('CREATE TABLE IF NOT EXISTS mah_daily(kind TEXT PRIMARY KEY,body TEXT NOT NULL)');
  db.exec(`CREATE TABLE IF NOT EXISTS daily_controls(kind TEXT PRIMARY KEY,since TEXT NOT NULL,ready INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS daily_discovery_scope(run_id TEXT PRIMARY KEY,after_row INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS daily_runs(kind TEXT NOT NULL,run_id TEXT NOT NULL,since TEXT NOT NULL,at TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(kind,run_id))`);
}
export class MahDaily{
 constructor({store,dispatch,productId}){
  Object.assign(this,{store,dispatch,productId});this.cache=new Map();this.busy=false;this.refreshing=false;this.pendingKinds=new Set();
 }
 binding(kind){if(!kinds.has(kind))invalid();const row=this.store.db.prepare('SELECT body FROM mah_daily WHERE kind=?').get(kind);return row?JSON.parse(row.body):null;}
 save(kind,value){this.store.assertProject();this.store.db.prepare('INSERT OR REPLACE INTO mah_daily VALUES(?,?)').run(kind,JSON.stringify(value));}
 view(kind){
  const cached=this.cache.get(kind);
  if(this.pendingKinds.has(kind))return {...(cached??{nextAt:null,lastAt:null,lastStatus:null}),status:'syncing'};
  if(cached)return cached;
  const binding=this.binding(kind);
  if(!binding)return {status:'off',nextAt:null,lastAt:null,lastStatus:null};
  return {status:this.refreshing?'syncing':'unavailable',nextAt:null,lastAt:null,lastStatus:null};
 }
 async call(args){const cwd=this.dispatch.boundRoot();let value;try{value=await this.dispatch.run(args,{cwd,timeout:30000})}catch{unavailable()}if(value?.ok===false||!value||typeof value!=='object')unavailable();return value;}
 description(kind,id){
  if(!uuid.test(id)||typeof this.productId!=='string'||!/^[-a-zA-Z0-9_]{1,200}$/.test(this.productId))invalid();
  return `ReachBot ${kind} ${this.productId} ${id}\nThis is a read-only scheduled trigger. Return exactly {"triggered":true} as your entire final answer. Do not run commands, access files, open a browser or send messages.`;
 }
 owned(kind,binding,row){return row?.scheduled_task_id===binding.id&&row.registration_state==='registered'&&row.description===this.description(kind,binding.id)&&row.run_on==='one_machine';}
 async read(kind){
  const binding=this.binding(kind);if(!binding)return null;
  const root=this.dispatch.boundRoot(),value=await this.call(['task','schedule','list','--cwd',root,'--id',binding.id,'--format','json']);
  if(value.ok!==true||value.project_root!==root||!Array.isArray(value.schedules)||value.schedules.length>1)unavailable();
  const row=value.schedules[0];
  if(!row||row.registration_state==='missing'){
   this.cache.set(kind,{status:'missing',nextAt:null,lastAt:null,lastStatus:null});return null;
  }
  if(!this.owned(kind,binding,row))unavailable();
  this.cache.set(kind,{status:['paused','aborted'].includes(row.status)?'paused':'active',nextAt:['paused','aborted'].includes(row.status)?null:row.next_fire_at??null,lastAt:row.last_run?.finished_at??row.last_run?.started_at??null,lastStatus:row.last_run?.status??null});return row;
 }
 async refresh(){
  if(this.refreshing)return;
  this.refreshing=true;
  try{
   for(const kind of kinds){if(!this.binding(kind))continue;try{await this.read(kind)}catch{this.cache.set(kind,{...this.view(kind),status:'unavailable',nextAt:null})}}
  }finally{this.refreshing=false}
 }
 async configure(kind,{enabled,time,zone,automatic=false}){
  if(!kinds.has(kind)||typeof enabled!=='boolean'||typeof zone!=='string'||!zone||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time??''))invalid();
  try{new Intl.DateTimeFormat('en',{timeZone:zone}).format()}catch{invalid()}
  if(this.busy)fail('ACTION_BUSY','正在更新定时任务，请稍候。',409);
  this.busy=true;
  this.pendingKinds.add(kind);
  try{
   let binding=this.binding(kind);if(!binding&&(!enabled||automatic))return this.view(kind);
   if(!binding){binding={id:randomUUID(),created:false};this.save(kind,binding)}
   const root=this.dispatch.boundRoot(),[hour,minute]=time.split(':').map(Number),schedule={kind:'cron',expression:`${minute} ${hour} * * *`,timezone:zone};
   let row=await this.read(kind);
   if(automatic&&(!row||['paused','aborted'].includes(row.status)))return this.view(kind);
   if(!row){
    if(!enabled)return this.view(kind);
    binding={...binding,attempted:true};this.save(kind,binding);
    try{await this.call(['task','submit','--cwd',root,'--description',this.description(kind,binding.id),'--title',kind==='website'?'ReachBot 官网同步':'ReachBot 每日发现','--task-id',binding.id,'--no-write','--run-on','one_machine','--schedule-json',JSON.stringify(schedule),'--format','json'])}catch{}
    row=await this.read(kind);if(!row)unavailable();
    binding={...binding,created:true};this.save(kind,binding);
   }
   const paused=['paused','aborted'].includes(row.status);
   if(enabled&&!sameSchedule(row.schedule,schedule)||!automatic&&enabled===paused)await this.history(binding.id);
   if(enabled&&!sameSchedule(row.schedule,schedule)){
    await this.call(['task','schedule','update','--cwd',root,'--id',binding.id,'--patch-json',JSON.stringify({schedule}),'--format','json']);
   }
   if(!automatic&&(enabled&&paused||!enabled&&!paused))await this.call(['task','schedule',enabled?'resume':'pause','--cwd',root,'--id',binding.id,'--format','json']);
   const confirmed=await this.read(kind);
   if(enabled&&(!confirmed||!sameSchedule(confirmed.schedule,schedule)))unavailable();
   if(this.cache.get(kind)?.status!==(enabled?'active':'paused'))unavailable();
   this.save(kind,{...binding,created:true,enabled,time,zone});
   this.pendingKinds.delete(kind);
   return this.view(kind);
  }catch(error){this.pendingKinds.delete(kind);this.cache.set(kind,{...this.view(kind),status:'unavailable',nextAt:null});throw error}finally{this.pendingKinds.delete(kind);this.busy=false}
 }
 async history(id){
  const root=this.dispatch.boundRoot(),value=await this.call(['task','schedule','runs','--cwd',root,'--id',id,'--limit','20','--format','json']);
  if(value.ok!==true||value.project_root!==root||value.scheduled_task_id!==id||!Array.isArray(value.runs))unavailable();
  return value;
 }
 async verify(kind,id,since){
  const binding=this.binding(kind);if(!binding||binding.id!==id||binding.enabled!==true)return null;
  const row=await this.read(kind);if(!row||['paused','aborted'].includes(row.status))return null;
  if(row.last_run===null&&row.status==='waiting')return null;
  const root=this.dispatch.boundRoot(),value=await this.history(id);
  const runs=value.runs.filter(r=>r.status!=='skipped'&&r.scheduled_task_id===id&&r.project_root===root&&typeof r.run_id==='string'&&r.run_id&&Number.isFinite(Date.parse(r.scheduled_for))&&(!since||Date.parse(r.scheduled_for)>=Date.parse(since))).sort((a,b)=>Date.parse(b.scheduled_for)-Date.parse(a.scheduled_for));
  const run=runs[0];if(!run||!['completed','running','queued'].includes(run.status)||run.task_record_materialized===false||!uuid.test(run.scheduler_task_id??''))return null;
  const current=await this.call(['task','show',run.scheduler_task_id,'--cwd',root,'--format','json']);
  const task=current.task,link=task?.scheduled_run;
  if(current.ok!==true||task?.status!=='completed'||task.task_id!==run.scheduler_task_id||task.root_dir!==root||task.description!==this.description(kind,id)||
    link?.scheduled_task_id!==id||link.scheduled_run_id!==run.run_id||link.scheduled_for!==run.scheduled_for)return null;
  return run.scheduler_task_id;
 }
}
