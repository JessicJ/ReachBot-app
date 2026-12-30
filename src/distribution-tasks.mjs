import {randomUUID} from 'node:crypto';
import {fail} from './config.mjs';
import {manualFormPackage} from './manual-form.mjs';

const CHANNELS=new Set(['media','directories','appstores']);
const CADENCES=new Set(['daily','weekdays','mwf']);
const TIME_RE=/^([01]\d|2[0-3]):[0-5]\d$/;
const MARKET_RE=/^(?:GLOBAL|[A-Z]{2})$/;

const taskInvalid=(msg='请检查分发任务的名称、渠道、市场、时间与每日上限。')=>fail('TASK_INVALID',msg);
const taskConflict=()=>fail('TASK_CONFLICT','分发任务已更新，请刷新后重试。',409);
const taskNotFound=()=>fail('TASK_NOT_FOUND','分发任务不存在，请刷新。',404);
const formInvalid=(msg='请检查表单归档链接和备注内容。')=>fail('FORM_INVALID',msg);

function assertPlainObject(value,allowed,required=allowed){
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const keys=Object.keys(value);
 if(keys.some(k=>!allowed.includes(k)))return false;
 if(required.some(k=>!Object.hasOwn(value,k)))return false;
 return true;
}

function validateUrl(value){
 if(value===undefined||value===null||value==='')return '';
 if(typeof value!=='string')formInvalid();
 const trimmed=value.trim();
 if(!trimmed)return '';
 if(trimmed.length>1500||/[\x00-\x1f]/.test(trimmed))formInvalid();
 let parsed;
 try{parsed=new URL(trimmed);}catch{formInvalid('回执链接必须为有效的 http 或 https 网址。');}
 if(!['https:','http:'].includes(parsed.protocol)||parsed.username||parsed.password)formInvalid('回执链接必须为有效的 http 或 https 网址，且不能包含账号密码。');
 return parsed.href;
}

function validateTaskFields(body){
 if(typeof body.channel!=='string'||!CHANNELS.has(body.channel))taskInvalid();
 if(typeof body.name!=='string')taskInvalid();
 const name=body.name.trim();
 if(!name||name.length>120||/[\x00-\x1f]/.test(name))taskInvalid();
 if(typeof body.cadence!=='string'||!CADENCES.has(body.cadence))taskInvalid();
 if(typeof body.runTime!=='string'||!TIME_RE.test(body.runTime))taskInvalid();
 if(!Number.isSafeInteger(body.dailyLimit)||body.dailyLimit<1||body.dailyLimit>100)taskInvalid();
 if(!Array.isArray(body.markets)||!body.markets.length||body.markets.length>20)taskInvalid();
 const markets=[];
 const seen=new Set();
 for(const item of body.markets){
  if(typeof item!=='string'||!MARKET_RE.test(item)||seen.has(item))taskInvalid();
  seen.add(item);
  markets.push(item);
 }
 const rawNotes=body.notes??'';
 if(typeof rawNotes!=='string'||rawNotes.length>500||rawNotes.includes('\0'))taskInvalid();
 const notes=rawNotes.trim();
 const enabled=body.enabled===undefined?false:body.enabled;
 if(typeof enabled!=='boolean')taskInvalid();
 return {channel:body.channel,name,cadence:body.cadence,runTime:body.runTime,dailyLimit:body.dailyLimit,markets,notes,enabled};
}

function mapTask(row){
 return {
  id:row.id,
  channel:row.channel,
  name:row.name,
  enabled:Boolean(row.enabled),
  cadence:row.cadence,
  runTime:row.run_time,
  dailyLimit:row.daily_limit,
  markets:JSON.parse(row.markets),
  notes:row.notes,
  version:row.version,
  createdAt:row.created_at,
  updatedAt:row.updated_at
 };
}

function mapArchive(row){
 return {
  id:row.id,
  targetKind:row.target_kind,
  targetId:row.target_id,
  channel:row.channel,
  mediaName:row.media_name,
  submitUrl:row.submit_url,
  receiptUrl:row.receipt_url,
  notes:row.notes,
  submittedAt:row.submitted_at,
  version:row.version
 };
}

export function initDistributionTasks(db){
 db.exec(`
  CREATE TABLE IF NOT EXISTS distribution_tasks(
   id TEXT PRIMARY KEY,
   channel TEXT NOT NULL CHECK(channel IN ('media','directories','appstores')),
   name TEXT NOT NULL,
   enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
   cadence TEXT NOT NULL CHECK(cadence IN ('daily','weekdays','mwf')),
   run_time TEXT NOT NULL,
   daily_limit INTEGER NOT NULL CHECK(daily_limit BETWEEN 1 AND 100),
   markets TEXT NOT NULL,
   notes TEXT NOT NULL DEFAULT '',
   version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
   created_at TEXT NOT NULL,
   updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS manual_form_archives(
   id TEXT PRIMARY KEY,
   target_kind TEXT NOT NULL CHECK(target_kind IN ('intent','candidate')),
   target_id TEXT NOT NULL,
   channel TEXT NOT NULL CHECK(channel IN ('media','directories','appstores')),
   media_name TEXT NOT NULL,
   submit_url TEXT NOT NULL DEFAULT '',
   receipt_url TEXT NOT NULL DEFAULT '',
   notes TEXT NOT NULL DEFAULT '',
   submitted_at TEXT NOT NULL,
   version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
   UNIQUE(target_kind, target_id)
  );
 `);
}

export class DistributionTasks {
 constructor(store,{clock=()=>new Date()}={}){
  this.store=store;
  this.db=store.db;
  this.clock=clock;
 }
 list(){
  return this.db.prepare('SELECT * FROM distribution_tasks ORDER BY rowid DESC').all().map(mapTask);
 }
 listArchives(){
  return this.db.prepare('SELECT * FROM manual_form_archives ORDER BY rowid DESC').all().map(mapArchive);
 }
 create(body){
  if(!assertPlainObject(body,['channel','name','cadence','runTime','dailyLimit','markets','notes','enabled'],['channel','name','cadence','runTime','dailyLimit','markets']))taskInvalid();
  const data=validateTaskFields(body);
  const now=this.clock().toISOString();
  const id='task-'+randomUUID();
  return this.store.transaction(()=>{
   this.store.assertProject();
   this.db.prepare(`INSERT INTO distribution_tasks(id,channel,name,enabled,cadence,run_time,daily_limit,markets,notes,version,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,1,?,?)`).run(id,data.channel,data.name,data.enabled?1:0,data.cadence,data.runTime,data.dailyLimit,JSON.stringify(data.markets),data.notes,now,now);
   return {task:mapTask(this.db.prepare('SELECT * FROM distribution_tasks WHERE id=?').get(id))};
  });
 }
 update(body){
  if(!assertPlainObject(body,['id','expectedVersion','channel','name','cadence','runTime','dailyLimit','markets','notes','enabled'],['id','expectedVersion','channel','name','cadence','runTime','dailyLimit','markets','enabled']))taskInvalid();
  if(typeof body.id!=='string'||!body.id.trim()||body.id.length>120||!Number.isSafeInteger(body.expectedVersion)||body.expectedVersion<1)taskInvalid();
  const data=validateTaskFields(body);
  const now=this.clock().toISOString();
  return this.store.transaction(()=>{
   this.store.assertProject();
   const existing=this.db.prepare('SELECT id,version FROM distribution_tasks WHERE id=?').get(body.id);
   if(!existing)taskNotFound();
   const changed=this.db.prepare(`UPDATE distribution_tasks
    SET channel=?,name=?,enabled=?,cadence=?,run_time=?,daily_limit=?,markets=?,notes=?,version=version+1,updated_at=?
    WHERE id=? AND version=?`).run(data.channel,data.name,data.enabled?1:0,data.cadence,data.runTime,data.dailyLimit,JSON.stringify(data.markets),data.notes,now,body.id,body.expectedVersion).changes;
   if(!changed)taskConflict();
   return {task:mapTask(this.db.prepare('SELECT * FROM distribution_tasks WHERE id=?').get(body.id))};
  });
 }
 toggle(body){
  if(!assertPlainObject(body,['id','enabled','expectedVersion'],['id','enabled','expectedVersion']))taskInvalid();
  if(typeof body.id!=='string'||!body.id.trim()||body.id.length>120||typeof body.enabled!=='boolean'||!Number.isSafeInteger(body.expectedVersion)||body.expectedVersion<1)taskInvalid();
  const now=this.clock().toISOString();
  return this.store.transaction(()=>{
   this.store.assertProject();
   const existing=this.db.prepare('SELECT id,version FROM distribution_tasks WHERE id=?').get(body.id);
   if(!existing)taskNotFound();
   const changed=this.db.prepare('UPDATE distribution_tasks SET enabled=?,version=version+1,updated_at=? WHERE id=? AND version=?')
    .run(body.enabled?1:0,now,body.id,body.expectedVersion).changes;
   if(!changed)taskConflict();
   return {task:mapTask(this.db.prepare('SELECT * FROM distribution_tasks WHERE id=?').get(body.id))};
  });
 }
 remove(body){
  if(!assertPlainObject(body,['id','expectedVersion'],['id','expectedVersion']))taskInvalid();
  if(typeof body.id!=='string'||!body.id.trim()||body.id.length>120||!Number.isSafeInteger(body.expectedVersion)||body.expectedVersion<1)taskInvalid();
  return this.store.transaction(()=>{
   this.store.assertProject();
   const existing=this.db.prepare('SELECT id,version FROM distribution_tasks WHERE id=?').get(body.id);
   if(!existing)taskNotFound();
   const changed=this.db.prepare('DELETE FROM distribution_tasks WHERE id=? AND version=?').run(body.id,body.expectedVersion).changes;
   if(!changed)taskConflict();
   return {ok:true,id:body.id};
  });
 }
 archiveForm(body){
  if(!assertPlainObject(body,['targetKind','targetId','channel','receiptUrl','notes','expectedVersion'],['targetKind','targetId']))formInvalid();
  const {targetKind,targetId}=body;
  if(!['intent','candidate'].includes(targetKind)||typeof targetId!=='string'||!targetId.trim()||targetId.length>120)formInvalid();
  const channel=body.channel??(targetKind==='intent'?'media':'directories');
  if(typeof channel!=='string'||!CHANNELS.has(channel))formInvalid();
  const receiptUrl=validateUrl(body.receiptUrl);
  const rawNotes=body.notes??'';
  if(typeof rawNotes!=='string'||rawNotes.length>1000||rawNotes.includes('\0'))formInvalid();
  const notes=rawNotes.trim();
  const now=this.clock().toISOString();
  const id='form-'+randomUUID();
  return this.store.transaction(()=>{
   this.store.assertProject();
   if(this.db.prepare('SELECT id FROM manual_form_archives WHERE target_kind=? AND target_id=?').get(targetKind,targetId))
    fail('FORM_ALREADY_ARCHIVED','该表单提交记录已归档，请勿重复归档。',409);
   let mediaName='',submitUrl='';
   if(targetKind==='intent'){
    const row=this.db.prepare('SELECT status,body FROM editorial_intents WHERE id=?').get(targetId);
    if(!row)fail('FORM_TARGET_NOT_FOUND','未找到对应的待填表单记录。',404);
    const intent=JSON.parse(row.body);
    if(intent.status!=='pending_form')fail('FORM_NOT_MANUAL','该记录当前不需要手动表单归档。',409);
    mediaName=intent.snapshot?.input?.editorial?.name??'历史编辑部';
    submitUrl=manualFormPackage(intent)?.submitUrl??'';
   }else{
    if(!Number.isSafeInteger(body.expectedVersion)||body.expectedVersion<1)formInvalid();
    const row=this.db.prepare('SELECT id,name,url,entryUrl,status,version FROM news_candidates WHERE id=?').get(targetId);
    if(!row)fail('FORM_TARGET_NOT_FOUND','未找到对应的渠道表单记录。',404);
    const changed=this.db.prepare("UPDATE news_candidates SET status='submitted',version=version+1 WHERE id=? AND version=?")
     .run(targetId,body.expectedVersion).changes;
    if(!changed)fail('CONFIG_CONFLICT','渠道记录已变化，请刷新后核对。',409);
    mediaName=row.name||'未命名渠道';
    submitUrl=row.entryUrl||row.url||'';
   }
   this.db.prepare(`INSERT INTO manual_form_archives(id,target_kind,target_id,channel,media_name,submit_url,receipt_url,notes,submitted_at,version)
    VALUES(?,?,?,?,?,?,?,?,?,1)`).run(id,targetKind,targetId,channel,mediaName,submitUrl,receiptUrl,notes,now);
   return {archive:mapArchive(this.db.prepare('SELECT * FROM manual_form_archives WHERE id=?').get(id))};
  });
 }
}
