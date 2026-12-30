import {isIP} from 'node:net';
import {fail} from './config.mjs';
const exists=(db,name)=>Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
const terminal=status=>['published','rejected','bounced'].includes(status);
const invalid=()=>fail('OUTREACH_INVALID','请检查渠道结果、记录版本和公开链接。');
const conflict=()=>fail('OUTREACH_CONFLICT','渠道结果已更新，请刷新后核对。',409);
function publicURL(value){
 try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.includes('.')||u.hostname.endsWith('.')||isIP(u.hostname.replace(/^\[|\]$/g,''))||/\.(localhost|local|internal|test|invalid|example|onion|home|arpa)$/i.test(u.hostname))invalid();return u.href}catch{invalid()}
}
export function outreachStopped(db,id){
 if(!exists(db,'outreach_results'))return false;
 return Boolean(db.prepare('SELECT 1 FROM outreach_results WHERE candidate_id=? AND stopped=1').get(id));
}
export class OutreachResults{
 constructor({store,clock=()=>new Date()}){
  this.store=store;this.db=store.db;this.clock=clock;store.assertProject();
 }
 deliveries(){
  if(!exists(this.db,'gmail_deliveries'))return [];
  return this.db.prepare('SELECT candidate_id,body FROM gmail_deliveries').all().map(row=>({id:row.candidate_id,value:JSON.parse(row.body)}));
 }
 state(threads=[]){return this.store.readTransaction(()=>{
  const deliveries=this.deliveries(),byId=new Map(deliveries.map(row=>[row.id,row.value]));
  const saved=this.db.prepare('SELECT candidate_id AS candidateId,status,url,at,version FROM outreach_results ORDER BY rowid DESC').all(),known=new Set(saved.map(row=>row.candidateId));
  const eligible=new Map(deliveries.filter(row=>row.value.status==='sent').map(row=>[row.id,row.value.at??'']));
  if(exists(this.db,'news_candidates'))for(const row of this.db.prepare("SELECT id,at FROM news_candidates WHERE status='submitted'").all())eligible.set(row.id,row.at??'');
  const outcomes=[...saved,...[...eligible].filter(([id])=>!known.has(id)).map(([candidateId,at])=>({candidateId,status:'pending',url:'',at,version:0}))];
  const replied=new Set((Array.isArray(threads)?threads:[]).filter(thread=>byId.get(thread?.candidateId)?.status==='sent'&&Array.isArray(byId.get(thread.candidateId)?.replies)&&byId.get(thread.candidateId).replies.length>0&&Array.isArray(thread.replies)&&thread.replies.length>0).map(thread=>thread.candidateId)).size;
  const stats={sent:deliveries.filter(row=>row.value.status==='sent').length,unknown:deliveries.filter(row=>row.value.status==='unknown').length,replied,published:saved.filter(row=>row.status==='published').length,rejected:saved.filter(row=>row.status==='rejected').length,bounced:saved.filter(row=>row.status==='bounced').length};
  return {outcomes,stats};
 });}
 save(body){
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(',')!=='candidateId,expectedVersion,status,url'||typeof body.candidateId!=='string'||!body.candidateId.trim()||body.candidateId.length>100||/[\x00-\x1f\x7f]/.test(body.candidateId)||!Number.isSafeInteger(body.expectedVersion)||body.expectedVersion<0||body.expectedVersion>=Number.MAX_SAFE_INTEGER||!['published','rejected','bounced','pending'].includes(body.status)||typeof body.url!=='string'||body.url.length>4096||/[\x00-\x1f\x7f]/.test(body.url))invalid();
  const url=body.status==='published'?publicURL(body.url):'';if(body.status!=='published'&&body.url!=='')invalid();
  return this.store.transaction(()=>{
   this.store.assertProject();const candidate=exists(this.db,'news_candidates')?this.db.prepare('SELECT status FROM news_candidates WHERE id=?').get(body.candidateId):null;
   const delivery=this.deliveries().find(row=>row.id===body.candidateId)?.value;
   if(!candidate||(candidate.status!=='submitted'&&delivery?.status!=='sent'))fail('OUTREACH_NOT_ELIGIBLE','请先完成投递或登记人工提交，再记录结果。',409);
   const previous=this.db.prepare('SELECT * FROM outreach_results WHERE candidate_id=?').get(body.candidateId);
   if((previous?.version??0)!==body.expectedVersion)conflict();
   const at=this.clock().toISOString(),version=body.expectedVersion+1,stopped=Boolean(previous?.stopped)||terminal(body.status);
   this.db.prepare(`INSERT INTO outreach_results VALUES(?,?,?,?,?,?) ON CONFLICT(candidate_id) DO UPDATE SET status=excluded.status,url=excluded.url,at=excluded.at,version=excluded.version,stopped=excluded.stopped`).run(body.candidateId,body.status,url,at,version,Number(stopped));
   this.db.prepare("INSERT INTO outreach_result_history(candidate_id,version,previous_status,previous_url,status,url,at,source) VALUES(?,?,?,?,?,?,?,'manual')").run(body.candidateId,version,previous?.status??'pending',previous?.url??'',body.status,url,at);
   if(stopped&&delivery){
    if(delivery.followupStatus!=='blocked')delivery.followupStatus='stopped';
    this.db.prepare('UPDATE gmail_deliveries SET body=? WHERE candidate_id=?').run(JSON.stringify(delivery),body.candidateId);
   }
   return {candidateId:body.candidateId,status:body.status,url,at,version};
  });
 }
}
