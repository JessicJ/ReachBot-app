import {marketZone,nextMarketTime} from '../public/core/market-time.js';
import {randomUUID,createHash} from 'node:crypto';
import {fail,localDay} from './config.mjs';
import {suppressedAlias,identity} from './channel-ranking.mjs';
import {deliveryUsage} from './mail.mjs';
import {AUTO_REVIEW_MIN_SCORE} from './automation.mjs';

const hour=3600000;
const invalid=()=>fail('BODY_INVALID','请逐项确认投稿内容、收件人和投递时间。');
const changed=()=>fail('MAIL_SOURCE_CHANGED','稿件、渠道或授权已变化，请重新审阅。',409);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(' ')===keys.split(' ').sort().join(' ');
const digest=d=>createHash('sha256').update(JSON.stringify([d.candidateId,d.candidateVersion,d.version,d.to,d.subject,d.text])).digest('hex');
const active=status=>status==='queued'||status==='sending';

export class OutreachQueue{
 constructor({store,mail,drafts,live,reviewMode=()=>'smart',automation=null}){
  this.store=store;this.db=store.db;this.mail=mail;this.drafts=drafts;this.live=live;this.reviewMode=reviewMode;this.automation=automation;
  this.session=randomUUID();this.clock=mail.clock;
 }
 // Manual grants are local to this activation; persistent autopilot grants follow promotion_automation.activation.
 effective(job){
  if(['sending','unknown'].includes(job.status)){
   const receipt=this.db.prepare('SELECT body FROM gmail_deliveries WHERE candidate_id=?').get(job.candidate_id);
   const sent=receipt&&JSON.parse(receipt.body);
   if(sent?.jobId===job.id){
    if(sent.status==='sent')return 'sent';
    if(job.mode==='autopilot'){
     if(job.status==='unknown'||!this.automation?.canDispatchAutopilot(job.activation))return 'unknown';
    }else if(job.session!==this.session||job.status==='unknown')return 'unknown';
   }
  }
  if(!active(job.status))return job.status;
  if(job.mode==='autopilot'){
   if(!this.automation?.canDispatchAutopilot(job.activation))return 'cancelled';
   return job.expires<=this.clock().toISOString()?'expired':job.status;
  }
  if(job.session!==this.session||job.activation!==this.mail.activation||!this.mail.sessionEnabled)return 'cancelled';
  return job.expires<=this.clock().toISOString()?'expired':job.status;
 }
 cancelAutopilotInTransaction(){
  this.db.prepare("UPDATE outreach_jobs SET status='cancelled' WHERE mode='autopilot' AND status='queued'").run();
 }
 list(){
  return this.db.prepare('SELECT * FROM outreach_jobs ORDER BY rowid DESC').all().map(row=>{
   const {id,candidate_id:candidateId,version,mode,at,due,expires,sender}=row;
   return {id,candidateId,version,mode,at,due,expires,sender,status:this.effective(row)};
  });
 }
 revoke(body){
  if(!exact(body,'id')||typeof body.id!=='string')invalid();
  this.store.transaction(()=>{
   this.store.assertProject();
   if(!this.db.prepare("UPDATE outreach_jobs SET status='cancelled',session=CASE WHEN mode='autopilot' THEN 'revoked' ELSE session END WHERE id=? AND (session=? OR mode='autopilot') AND status='queued'").run(body.id,this.session).changes)changed();
  });
 }
 check(job){
  this.store.assertProject();this.mail.assertEnabled();
  if(job.sender!==this.mail.sender||!active(this.effective(job)))changed();
  const id=job.candidate_id,d=this.drafts.get(id);
  if(!d||d.kind==='form'||d.stale||d.version!==job.version||!d.to||!d.subject?.trim()||!d.text?.trim()||job.digest!==digest(d))changed();
  const candidate=this.live.state().candidates.find(c=>c.id===id);
  const q=candidate?.quality;
  if(!candidate||candidate.version!==d.candidateVersion||q?.closed||q?.unreachable||suppressedAlias(this.db,id))changed();
  if(this.db.prepare('SELECT 1 FROM gmail_blocked_recipients WHERE recipient=?').get(d.to.toLowerCase()))changed();
  const previous=this.db.prepare('SELECT body FROM gmail_deliveries WHERE candidate_id=? OR recipient=?').get(id,d.to.toLowerCase());
  if(previous&&JSON.parse(previous.body).jobId!==job.id)changed();
  if(job.mode==='auto'){
   const age=+this.clock()-Date.parse(q?.at);
   if(!Number.isFinite(age)||age<0||age>30*24*hour||q.fee!=='free'||!q.feeQuote||q.login==='yes'||
      q.email?.toLowerCase()!==d.to.toLowerCase()||identity(new URL(q.url).hostname)!==identity(d.to.split('@').at(-1)))changed();
  }
  if(job.mode==='autopilot'){
   const age=+this.clock()-Date.parse(q?.at);
   if(!Number.isFinite(age)||age<0||age>30*24*hour||q.fee==='paid'||q.fee==='quote'||q.login==='yes'||
      q.email?.toLowerCase()!==d.to.toLowerCase()||identity(new URL(q.url).hostname)!==identity(d.to.split('@').at(-1)))changed();
   if(!this.automation?.canDispatchAutopilot(job.activation))changed();
   if(d.review?.checked!==true||!Array.isArray(d.review.issues)||d.review.issues.length||(d.review.editorial?.score??0)<AUTO_REVIEW_MIN_SCORE)changed();
  }
  return d;
 }
 enqueueAutomatic(draft,candidate,{sendTime='10:00',sender,activation}){
  if(!draft||!candidate||!sender)return null;
  const now=this.clock(),at=now.toISOString(),cfg=this.store.config();
  const market=draft.market??candidate.market,zone=market?marketZone(market,candidate):null;
  if(!zone)return null;
  let due;
  try{due=nextMarketTime(now,sendTime,zone)}catch{return null}
  const expires=new Date(Date.parse(due)+2*hour).toISOString();
  return this.store.transaction(()=>{
   this.store.assertProject();
   if(!this.automation?.canDispatchAutopilot(activation))return null;
   const today=localDay(now,cfg.timezone);
   const used=deliveryUsage(this.store,today);
   const queuedCount=this.db.prepare("SELECT count(*) n FROM outreach_jobs WHERE mode='autopilot' AND activation=? AND status IN ('queued','sending') AND expires>?").get(activation,at).n;
   if(used+queuedCount>=cfg.dailyDeliveries)return null;
   if(this.db.prepare("SELECT 1 FROM outreach_jobs WHERE candidate_id=? AND status IN ('queued','sending','sent','unknown')").get(draft.candidateId))return null;
   for(const existing of this.db.prepare("SELECT candidate_id FROM outreach_jobs WHERE mode='autopilot' AND activation=? AND status IN ('queued','sending')").all(activation)){
    const other=this.drafts.get(existing.candidate_id);
    if(other?.to?.toLowerCase()===draft.to.toLowerCase())return null;
   }
   if(this.db.prepare("SELECT 1 FROM outreach_jobs WHERE candidate_id=? AND version=? AND mode='autopilot' AND session='revoked'").get(draft.candidateId,draft.version))return null;
   this.db.prepare("DELETE FROM outreach_jobs WHERE candidate_id=? AND version=? AND mode='autopilot' AND session!='revoked' AND status IN ('cancelled','expired')").run(draft.candidateId,draft.version);
   const id=randomUUID();
   const inserted=this.db.prepare("INSERT OR IGNORE INTO outreach_jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,'queued')")
    .run(id,draft.candidateId,draft.version,'autopilot',at,due,expires,sender,digest(draft),'autopilot',activation);
   if(!inserted.changes)return null;
   try{this.check(this.job(id))}catch{this.db.prepare('DELETE FROM outreach_jobs WHERE id=?').run(id);return null}
   return id;
  });
 }
 async authorize(body){
  const local=body&&Object.hasOwn(body,'localTime');
  if(!(exact(body,'items expectedSender mode due confirmed')||local&&exact(body,'items expectedSender mode due confirmed localTime'))||body.confirmed!==true||!['auto','batch'].includes(body.mode)||!Array.isArray(body.items)||!body.items.length||body.items.length>10)invalid();
  if(this.reviewMode()==='individual'&&body.items.length!==1)invalid();
  const {mode,items,expectedSender}=body,now=this.clock(),at=now.toISOString();
  if(local&&(mode!=='auto'||body.due!==''||typeof body.localTime!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.localTime)))invalid();
  if(!local&&(mode==='batch'?body.due!=='':typeof body.due!=='string'||!Number.isFinite(Date.parse(body.due))||new Date(body.due).toISOString()!==body.due||Date.parse(body.due)<=+now||Date.parse(body.due)>+now+24*hour))invalid();
  const due=body.due||at,expires=new Date(Date.parse(due)+hour).toISOString();
  const ids=this.store.transaction(()=>{
   this.store.assertProject();this.mail.assertEnabled();
   if(expectedSender!==this.mail.sender||!expectedSender)changed();
   const seen=new Set(),recipients=new Set();
   return items.map(item=>{
    if(!(local?exact(item,'candidateId version due zone'):exact(item,'candidateId version'))||typeof item.candidateId!=='string'||!Number.isSafeInteger(item.version)||seen.has(item.candidateId))invalid();
    const {candidateId,version}=item,d=this.drafts.get(candidateId);
    if(!d||d.kind==='form'||d.review?.checked!==true||!Array.isArray(d.review.issues)||d.review.issues.length)changed();
    let itemDue=due,itemExpires=expires;
    if(local){
     const candidate=this.live.state().candidates.find(c=>c.id===candidateId);
     const market=d.market??candidate?.market,zone=market?marketZone(market,candidate):null;
     if(!zone||item.zone!==zone)changed();
     let expected;try{expected=nextMarketTime(now,body.localTime,zone)}catch{invalid()}
     if(item.due!==expected||Date.parse(expected)<=+now||Date.parse(expected)>+now+24*hour)changed();
     itemDue=expected;itemExpires=new Date(Date.parse(expected)+hour).toISOString();
    }
    this.db.prepare("DELETE FROM outreach_jobs WHERE candidate_id=? AND version=? AND mode='autopilot' AND status IN ('cancelled','expired')").run(candidateId,version);
    const id=randomUUID();
    const inserted=this.db.prepare("INSERT OR IGNORE INTO outreach_jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,'queued')")
     .run(id,candidateId,version,mode,at,itemDue,itemExpires,expectedSender,digest(d),this.session,this.mail.activation);
    if(!inserted.changes)changed();
    this.check(this.job(id));
    if(recipients.has(d.to.toLowerCase()))invalid();
    seen.add(candidateId);recipients.add(d.to.toLowerCase());return id;
   });
  });
  if(mode==='batch')await this.tick();
  return ids;
 }
 job(id){return this.db.prepare('SELECT * FROM outreach_jobs WHERE id=?').get(id)}
 async dispatch(id){
  const update=status=>this.db.prepare('UPDATE outreach_jobs SET status=? WHERE id=?').run(status,id);
  const claimed=this.store.transaction(()=>{
   const job=this.job(id),status=this.effective(job);
   if(status!=='queued'||job.due>this.clock().toISOString())return;
   const draft=this.check(job);
   update('sending');return {job,draft};
  });
  if(!claimed)return;
  const {job,draft}=claimed;
  // The authorization callback stays server-side and is checked again at the transport boundary.
  const assertGrant=()=>{
   const current=this.job(id);
   if(current.status!=='sending'||current.due>this.clock().toISOString())changed();
   this.check(current);
  };
  try{
   await this.mail.sendAuthorized({candidateId:job.candidate_id,expectedVersion:draft.candidateVersion,expectedSender:job.sender,
    to:draft.to,subject:draft.subject,text:draft.text,assetIds:[],followupText:'',reason:''},{id,assertGrant,draftVersion:job.version});
  }finally{
   this.store.transaction(()=>{
    const receipt=this.db.prepare('SELECT body FROM gmail_deliveries WHERE candidate_id=?').get(job.candidate_id);
    const record=receipt&&JSON.parse(receipt.body);
    update(record?.jobId===id?record.status:'blocked');
   });
  }
 }
 async tick(){
  if(this.running)return this.running;
  if(!this.mail.sessionEnabled)return;
  const work=async()=>{
   for(;;){
    const now=this.clock().toISOString();
    const autoActivation=this.automation?.canDispatchAutopilot()?this.automation.read().activation:-1;
    const row=this.db.prepare(`SELECT id FROM outreach_jobs
     WHERE status='queued' AND due<=? AND expires>?
      AND ((session=? AND activation=?) OR (mode='autopilot' AND activation=?))
     ORDER BY due,rowid LIMIT 1`)
     .get(now,now,this.session,this.mail.activation,autoActivation);
    if(!row||!this.mail.sessionEnabled)return;
    try{await this.dispatch(row.id)}
    catch{this.db.prepare("UPDATE outreach_jobs SET status='blocked' WHERE id=? AND status='queued'").run(row.id)}
   }
  };
  this.running=work();
  try{await this.running}finally{this.running=null}
 }
}
