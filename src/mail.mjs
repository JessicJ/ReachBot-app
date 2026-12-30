import {outreachStopped} from './outreach-results.mjs';
import {suppressedAlias} from './channel-ranking.mjs';
import {randomUUID} from 'node:crypto';
import {fail,localDay} from './config.mjs';

const DAY=86400000;
const keychainError=error=>/^GMAIL_(KEYCHAIN|HELPER)_/.test(error?.code??'');
const decode=row=>row?JSON.parse(row.body):null;
const email=value=>typeof value==='string'&&value.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(value);
const plain=(value,max)=>typeof value==='string'&&value.length<=max&&!value.includes('\0');
const fieldError=()=>fail('BODY_INVALID','请检查收件人、主题、正文及跟进说明。');
function fields(body,keys){if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(' ')!==keys.split(' ').filter(Boolean).sort().join(' '))fieldError();}
function headers(message){return Object.fromEntries((message?.payload?.headers??[]).map(h=>[String(h.name).toLowerCase(),String(h.value)]));}
function textPart(payload){
 if(payload?.mimeType==='text/plain'&&typeof payload.body?.data==='string')return Buffer.from(payload.body.data,'base64url').toString('utf8').slice(0,20000);
 for(const part of payload?.parts??[]){const text=textPart(part);if(text)return text;}
 return '';
}
const base64=bytes=>Buffer.from(bytes).toString('base64').match(/.{1,76}/g)?.join('\r\n')??'';
const encoded=value=>'=?UTF-8?B?'+Buffer.from(value).toString('base64')+'?=';
export function messageMime({from,to,subject,text,messageId,assets=[],replyTo=null,references=null}){
 if(!email(from)||!email(to)||!plain(subject,300)||/[\r\n]/.test(subject)||![messageId,replyTo,references].every(x=>x===null||typeof x==='string'&&!/[\r\n\0]/.test(x)))fieldError();
 const boundary='reach_'+randomUUID().replaceAll('-','');
 const lines=[`From: ${from}`,`To: ${to}`,`Subject: ${encoded(subject)}`,`Message-ID: ${messageId}`,'MIME-Version: 1.0'];
 if(replyTo){lines.push(`In-Reply-To: ${replyTo}`,`References: ${references??replyTo}`);}
 if(!assets.length){lines.push('Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',base64(text));}
 else{
  lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`,'',`--${boundary}`,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',base64(text));
  for(const a of assets){
   if(!/^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm|quicktime))$/.test(a.type)||!plain(a.name,255))fieldError();
   const filename=encodeURIComponent(a.name).replaceAll("'",'%27');
   lines.push(`--${boundary}`,`Content-Type: ${a.type}`,`Content-Disposition: attachment; filename*=UTF-8''${filename}`,'Content-Transfer-Encoding: base64','',base64(a.bytes));
  }
  lines.push(`--${boundary}--`,'');
 }
 return Buffer.from(lines.join('\r\n')).toString('base64url');
}

export function initMail(db){
 db.exec(`CREATE TABLE IF NOT EXISTS gmail_delivery_settings(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,error TEXT);
 CREATE TABLE IF NOT EXISTS gmail_deliveries(candidate_id TEXT PRIMARY KEY,recipient TEXT NOT NULL UNIQUE,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS gmail_delivery_actions(id TEXT PRIMARY KEY,candidate_id TEXT NOT NULL,kind TEXT NOT NULL,day TEXT NOT NULL,body TEXT NOT NULL,UNIQUE(candidate_id,kind));
 CREATE TABLE IF NOT EXISTS gmail_blocked_recipients(recipient TEXT PRIMARY KEY,at TEXT NOT NULL);`);
 db.prepare('INSERT OR IGNORE INTO gmail_delivery_settings VALUES(1,0,NULL)').run();
}

export function deliveryUsage(store,day){
 const db=store.db;
 const real=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='gmail_delivery_actions'").get()?db.prepare('SELECT count(*) AS n FROM gmail_delivery_actions WHERE day=?').get(day).n:0;
 return db.prepare('SELECT count(*) AS n FROM delivery_reservations WHERE day=?').get(day).n+real;
}

export class Mail{
 constructor(store,gmail,library,{clock=()=>new Date()}={}){this.store=store;this.db=store.db;this.gmail=gmail;this.library=library;this.clock=clock;this.polling=null;this.working=false;this.activation=0;this.sessionEnabled=false;this.sender=null;
  this.gmail.onKeychainBlocked=code=>this.blockKeychain(code);
 }
 blockKeychain(code){
  this.activation++;this.sessionEnabled=false;this.sender=null;
  this.db.prepare('UPDATE gmail_delivery_settings SET error=?').run('failed');
  this.onCircuitBreak?.('keychain_blocked');
 }
 async activatePersistent(){
  const activation=++this.activation,sender=await this.account();
  if(this.activation!==activation||!this.gmail.state().connected)fail('MAIL_DISABLED','开启已取消。',409);
  this.store.transaction(()=>{this.store.assertProject();this.db.prepare('UPDATE gmail_delivery_settings SET enabled=1,error=NULL').run();});
  this.sender=sender;this.sessionEnabled=true;
  return sender;
 }
 activatePersistentSession(account){
  this.store.transaction(()=>{this.store.assertProject();this.db.prepare('UPDATE gmail_delivery_settings SET enabled=1,error=NULL').run();});
  this.sender=account;this.sessionEnabled=true;
 }
 deactivateSession(){
  this.activation++;this.sessionEnabled=false;this.sender=null;
 }
 retryKeychain(){this.gmail.retryKeychain?.()}
 get(id){const value=decode(this.db.prepare('SELECT body FROM gmail_deliveries WHERE candidate_id=?').get(id));if(!value)fail('MAIL_NOT_FOUND','请先发送这条渠道的首封邮件。',404);return value;}
 write(value){this.db.prepare('UPDATE gmail_deliveries SET body=? WHERE candidate_id=?').run(JSON.stringify(value),value.candidateId);}
 state(){return this.store.readTransaction(()=>{
  const settings=this.db.prepare('SELECT enabled,error FROM gmail_delivery_settings').get();
  const cfg=this.store.config(),used=deliveryUsage(this.store,localDay(this.clock(),cfg.timezone));
  const connected=this.gmail.state().connected;
  const account=this.sender||(connected?(this.gmail.connectedAccount?.()??null):null);
  return {enabled:settings.enabled===1&&this.sessionEnabled&&connected,sender:this.sender,account,error:settings.error,daily:{used,limit:cfg.dailyDeliveries,remaining:Math.max(0,cfg.dailyDeliveries-used)},threads:this.db.prepare('SELECT body FROM gmail_deliveries ORDER BY rowid DESC').all().map(row=>{
   const r=decode(row);return Object.fromEntries(['candidateId','name','account','to','subject','text','attachments','followupText','reason','status','at','followupStatus','followupDueAt','replies','syncStatus','lastSyncedAt'].map(k=>[k,r[k]??null]));
  })};
 });}
 assertEnabled(){if(!this.sessionEnabled||!this.db.prepare('SELECT enabled FROM gmail_delivery_settings').get().enabled)fail('MAIL_DISABLED','请先在设置中启用 Gmail 发送。',409);}
 async account(){if(!this.gmail.state().connected){this.sessionEnabled=false;this.sender=null;fail('AUTH_REQUIRED','请先连接 Gmail 账号。',403);}const account=await this.gmail.profile();if(!email(account))fail('AUTH_REQUIRED','邮箱身份无法核实，请重新连接。',403);return account.toLowerCase();}
 async checkAccount(r){const account=await this.account();if(account!==r.account){this.sessionEnabled=false;this.sender=null;fail('MAIL_ACCOUNT_CHANGED','邮箱账号已变化，请恢复原账号后核对已有记录。',409);}return account;}
 reserve(candidateId,kind){
  const at=this.clock(),day=localDay(at,this.store.config().timezone);
  const used=deliveryUsage(this.store,day);
  if(used>=this.store.config().dailyDeliveries)fail('MAIL_LIMIT','今日投递额度已用完，请明天再试。',409);
  const id=randomUUID(),messageId=`<${id}@reachbot.local>`;
  const action={id,candidateId,kind,messageId,status:'started',at:at.toISOString()};
  this.db.prepare('INSERT INTO gmail_delivery_actions VALUES(?,?,?,?,?)').run(id,candidateId,kind,day,JSON.stringify(action));
  return action;
 }
 saveAction(action){this.db.prepare('UPDATE gmail_delivery_actions SET body=? WHERE id=?').run(JSON.stringify(action),action.id);}
 async action(action,body){
  if(['enable','stop','poll'].includes(action))fields(body,'');
  else if(['cancel','block','verify'].includes(action)){fields(body,'candidateId');if(typeof body.candidateId!=='string'||body.candidateId.length>100)fieldError();}
  else if(action!=='send')fieldError();
  if(['enable','poll','verify'].includes(action))this.retryKeychain();
  if(action==='enable'){
   const activation=++this.activation,sender=await this.account();
   if(this.activation!==activation||!this.gmail.state().connected)fail('MAIL_DISABLED','开启已取消。',409);
   this.store.transaction(()=>{this.store.assertProject();this.db.prepare('UPDATE gmail_delivery_settings SET enabled=1,error=NULL').run();});
   this.sender=sender;this.sessionEnabled=true;
  }
  else if(action==='stop'){this.activation++;this.sessionEnabled=false;this.sender=null;this.store.transaction(()=>{this.store.assertProject();this.db.prepare('UPDATE gmail_delivery_settings SET enabled=0,error=NULL').run();});}
  else if(action==='send')await this.send(body);
  else if(action==='poll')await this.poll();
  else if(action==='verify')await this.verify(body.candidateId);
  else this.store.transaction(()=>{this.store.assertProject();const row=this.get(body.candidateId);row.followupStatus=action==='block'?'blocked':'stopped';if(action==='block')this.db.prepare('INSERT OR IGNORE INTO gmail_blocked_recipients VALUES(?,?)').run(row.to.toLowerCase(),this.clock().toISOString());this.write(row);});
  return {mail:this.state()};
 }
 async send(body){
  const versioned=body?.draftVersion!==undefined;
  fields(body,'expectedSender candidateId expectedVersion to subject text assetIds followupText reason confirmed'+(versioned?' draftVersion':''));
  if(versioned&&(!Number.isSafeInteger(body.draftVersion)||body.draftVersion<1))fieldError();
  if(body.confirmed!==true)fieldError();
  return this.#deliver(body,null);
 }
 // Queue grants are capabilities created by the server, never accepted over HTTP.
 async sendAuthorized(body,grant){
  fields(body,'expectedSender candidateId expectedVersion to subject text assetIds followupText reason');
  if(!grant?.id||typeof grant.assertGrant!=='function'||body.assetIds?.length!==0||body.followupText!==''||body.reason!=='')fieldError();
  return this.#deliver({...body,draftVersion:grant.draftVersion},grant);
 }
 assertReviewed(id,version){
  const draft=this.reviewDraft?.(id);
  if(draft?.kind==='form')fail('MAIL_SOURCE_CHANGED','表单稿件不能通过邮件发送。',409);
  if(draft?.review&&(draft.review.issues?.length||!draft.review.checked||version===undefined))fail('MAIL_SOURCE_CHANGED','稿件存在待处理问题，请修改并重新检查。',409);
  if(version===undefined)return;
  if(!draft||draft.stale||draft.version!==version)fail('MAIL_SOURCE_CHANGED','稿件或来源已变化，请重新核对。',409);
 }
 async #deliver(body,grant){
  const {candidateId,expectedVersion,to,subject,text,assetIds,followupText,reason}=body;
  const activation=this.activation;
  if(typeof candidateId!=='string'||candidateId.length>100||!Number.isSafeInteger(expectedVersion)||!email(to)||!plain(subject,300)||!subject.trim()||/[\r\n]/.test(subject)||!plain(text,20000)||!text.trim()||!Array.isArray(assetIds)||assetIds.length>10||new Set(assetIds).size!==assetIds.length||assetIds.some(id=>typeof id!=='string'||id.length>100)||!plain(followupText,10000)||!plain(reason,2000)||Boolean(followupText.trim())!==Boolean(reason.trim()))fieldError();
  const account=await this.account();
  if(this.sessionEnabled&&account!==this.sender){this.sessionEnabled=false;this.sender=null;fail('MAIL_ACCOUNT_CHANGED','邮箱账号已变化，请重新开启并核对发件人。',409);}
  if(body.expectedSender!==account)fail('MAIL_ACCOUNT_CHANGED','发件人已变化，请重新核对邮件。',409);
  const assets=assetIds.map(id=>this.library.file(id));
  if(assets.reduce((n,a)=>n+a.bytes.length,0)>20*1024*1024)fail('MAIL_ATTACHMENT_LIMIT','附件总量不能超过 20 MB。');
  const row=this.store.transaction(()=>{
   this.store.assertProject();this.assertEnabled();
   if(activation!==this.activation)fail('MAIL_DISABLED','发送授权已变化。',409);
   grant?.assertGrant();
   this.assertReviewed(candidateId,body.draftVersion);
   const reviewed=this.reviewDraft?.(candidateId);
   if(reviewed?.review?.checked&&(reviewed.to!==to||reviewed.subject!==subject||reviewed.text!==text))fail('MAIL_SOURCE_CHANGED','邮件内容已修改，请保存并重新检查。',409);
   const candidate=this.db.prepare('SELECT * FROM news_candidates WHERE id=?').get(candidateId);
   if(!candidate||candidate.version!==expectedVersion||['skipped','submitted'].includes(candidate.status))fail('MAIL_SOURCE_CHANGED','渠道状态已变化，请刷新后核对。',409);
   if(this.db.prepare('SELECT 1 FROM gmail_deliveries WHERE candidate_id=? OR recipient=?').get(candidateId,to.toLowerCase()))fail('MAIL_DUPLICATE','已有发送记录，请核对原记录，勿重复发送。',409);
   if(this.db.prepare('SELECT 1 FROM gmail_blocked_recipients WHERE recipient=?').get(to.toLowerCase()))fail('MAIL_RECIPIENT_BLOCKED','此收件人已拒联。',409);
   if(outreachStopped(this.db,candidateId)||suppressedAlias(this.db,candidateId))fail('MAIL_SOURCE_CHANGED','同一渠道已有处理或拒联记录，请核对。',409);
   const a=this.reserve(candidateId,'initial');
   const r={...(grant?{jobId:grant.id}:{}),candidateVersion:expectedVersion,draftVersion:body.draftVersion,candidateId,name:candidate.name,to,subject,text,account,assetIds,attachments:assets.map(({name,type,size})=>({name,type,size})),followupText:followupText.trim(),reason:reason.trim(),status:'unknown',at:a.at,followupStatus:followupText.trim()?'waiting':'disabled',followupDueAt:new Date(+this.clock()+14*DAY).toISOString(),replies:[],syncStatus:'never',lastSyncedAt:null,initial:a};
   const raw=messageMime({from:account,to,subject,text,messageId:a.messageId,assets});
   r.raw=raw;
   this.db.prepare('INSERT INTO gmail_deliveries VALUES(?,?,?)').run(candidateId,to.toLowerCase(),JSON.stringify(r));
   return r;
  });
  await this.transmit(row,'initial',grant,activation);
 }
 async transmit(row,kind,grant=null,activation=this.activation){
  const action=row[kind];
  try{
   this.store.transaction(()=>{this.store.assertProject();this.assertEnabled();const current=this.get(row.candidateId);if(kind==='followup'&&current.followupStatus!=='unknown')fail('MAIL_DISABLED','跟进已停止。',409);});
   const receipt=await this.gmail.send({raw:row.raw,expectedAccount:row.account,beforeSend:()=>{
    this.store.transaction(()=>{this.store.assertProject();this.assertEnabled();const latest=this.get(row.candidateId);if(latest.account!==row.account||latest.followupStatus==='blocked'||(kind==='followup'&&latest.followupStatus!=='unknown'))fail('MAIL_DISABLED','发送已停止，请核对记录。',409);
     if(activation!==this.activation)fail('MAIL_DISABLED','发送授权已变化。',409);
     grant?.assertGrant();
     if(kind==='initial')this.assertReviewed(row.candidateId,row.draftVersion);
     const candidate=this.db.prepare('SELECT status,version FROM news_candidates WHERE id=?').get(row.candidateId);
     if(kind==='initial'&&candidate?.version!==row.candidateVersion)fail('MAIL_SOURCE_CHANGED','渠道已变化，请重新核对。',409);
     if(!candidate||outreachStopped(this.db,row.candidateId)||suppressedAlias(this.db,row.candidateId)||this.db.prepare('SELECT 1 FROM gmail_blocked_recipients WHERE recipient=?').get(row.to.toLowerCase()))fail('MAIL_SOURCE_CHANGED','渠道状态已变化，请刷新后核对。',409);
    });
   },...(kind==='followup'?{threadId:row.threadId}:{})});
   if(!receipt||typeof receipt.id!=='string'||!receipt.id||typeof receipt.threadId!=='string'||!receipt.threadId||(kind==='followup'&&receipt.threadId!==row.threadId))throw Error('receipt');
   this.store.transaction(()=>{
    const latest=this.get(row.candidateId);action.status='sent';action.gmailId=receipt.id;action.threadId=receipt.threadId;this.saveAction(action);latest[kind]=action;
    if(kind==='initial'){latest.status='sent';latest.threadId=receipt.threadId;latest.at=this.clock().toISOString();latest.followupDueAt=new Date(+this.clock()+14*DAY).toISOString();}
    else if(latest.followupStatus==='unknown')latest.followupStatus='sent';
    delete latest.raw;this.write(latest);
   });
  }catch(error){
   if(['GMAIL_AUTH_REQUIRED','AUTH_REQUIRED','MAIL_ACCOUNT_CHANGED'].includes(error?.code)){this.sessionEnabled=false;this.sender=null;}
   this.store.transaction(()=>{const latest=this.get(row.candidateId);action.status='unknown';this.saveAction(action);latest[kind]=action;if(kind==='followup'&&!['blocked','stopped'].includes(latest.followupStatus))latest.followupStatus='unknown';this.write(latest);});
  }
 }
 async verify(id){
  const row=this.get(id);await this.checkAccount(row);
  for(const kind of ['initial','followup']){
   const action=row[kind];if(!action||action.status==='sent')continue;
   const matches=await this.gmail.find(action.messageId);
   if(!Array.isArray(matches)||matches.length!==1||!matches[0].id||!matches[0].threadId)continue;
   const receipt=matches[0];
   const thread=await this.gmail.thread(receipt.threadId);
   const match=thread?.messages?.find(message=>message.id===receipt.id);
   if(thread?.id!==receipt.threadId||headers(match)['message-id']!==action.messageId)continue;
   if(kind==='followup'&&receipt.threadId!==row.threadId)continue;
   this.store.transaction(()=>{const latest=this.get(id);latest[kind]={...action,status:'sent',gmailId:receipt.id,threadId:receipt.threadId};this.saveAction(latest[kind]);if(kind==='initial'){latest.status='sent';latest.threadId=receipt.threadId;latest.followupStatus='stopped';}else if(!['blocked','stopped'].includes(latest.followupStatus))latest.followupStatus='sent';delete latest.raw;this.write(latest);});
  }
 }
 async sync(id){
  const row=this.get(id);if(row.status!=='sent'||!row.threadId)return false;
  try{
   await this.checkAccount(row);
   const thread=await this.gmail.thread(row.threadId);
   const initial=thread?.id===row.threadId&&Array.isArray(thread.messages)?thread.messages.find(m=>m.id===row.initial.gmailId):null;
   const h=initial&&headers(initial);
   const idMatches=h?.['message-id']===row.initial.messageId;
   const gmailRewritten=Boolean(h?.['message-id']&&(!h.from||h.from.toLowerCase().includes(row.account.toLowerCase()))&&(!h.to||h.to.toLowerCase().includes(row.to.toLowerCase())));
   if(!initial||(!idMatches&&!gmailRewritten))throw Error('thread');
   const known=new Set([row.initial.gmailId,row.followup?.gmailId].filter(Boolean));
   const replies=thread.messages.filter(m=>!known.has(m.id)).map(m=>({text:textPart(m.payload)||String(m.snippet??'').slice(0,20000),at:Number.isFinite(Number(m.internalDate))?new Date(Number(m.internalDate)).toISOString():null}));
   this.store.transaction(()=>{const latest=this.get(id);latest.replies=replies;latest.syncStatus='complete';latest.lastSyncedAt=this.clock().toISOString();latest.replyMessageId=h['message-id']??null;if(replies.length&&['waiting','unknown'].includes(latest.followupStatus))latest.followupStatus='stopped';this.write(latest);});
   return true;
  }catch(error){
   if(['GMAIL_AUTH_REQUIRED','AUTH_REQUIRED','MAIL_ACCOUNT_CHANGED'].includes(error?.code)){this.sessionEnabled=false;this.sender=null;}
   this.store.transaction(()=>{const latest=this.get(id);latest.syncStatus='failed';this.write(latest);});
   if(keychainError(error))throw error;
   return false;
  }
 }
 async poll(){
  if(this.polling)return this.polling;
  const activation=this.activation;
  this.polling=(async()=>{let complete=true;for(const row of this.db.prepare('SELECT candidate_id FROM gmail_deliveries').all()){
   if(activation!==this.activation)fail('MAIL_DISABLED','查收授权已变化。',409);
   const delivery=this.get(row.candidate_id);
   if(this.sender&&delivery.account!==this.sender)continue;
   if(delivery.status==='sent'&&!await this.sync(row.candidate_id))complete=false;
  }if(!complete)fail('MAIL_SYNC_FAILED','本次未能完整查收，请稍后重试。',502);})();
  try{await this.polling;}finally{this.polling=null;}
 }
 async followup(id){
  let row=this.get(id);if(row.account!==this.sender||row.followupStatus!=='waiting'||row.status!=='sent'||row.replies.length||!row.followupText||!row.reason||+this.clock()<Date.parse(row.followupDueAt))return;
  // Re-read this thread at the point of follow-up, even after a long mailbox scan.
  if(!await this.sync(id))fail('MAIL_SYNC_FAILED','跟进前查收失败。',502);
  row=this.store.transaction(()=>{
   this.store.assertProject();this.assertEnabled();const r=this.get(id);
   if(r.followupStatus!=='waiting'||r.replies.length||r.syncStatus!=='complete'||!r.replyMessageId||!r.lastSyncedAt||+this.clock()-Date.parse(r.lastSyncedAt)>60000)return null;
   const candidate=this.db.prepare('SELECT status FROM news_candidates WHERE id=?').get(id);
   if(!candidate||outreachStopped(this.db,id)||suppressedAlias(this.db,id)||this.db.prepare('SELECT 1 FROM gmail_blocked_recipients WHERE recipient=?').get(r.to.toLowerCase())){r.followupStatus='stopped';this.write(r);return null;}
   if(this.db.prepare('SELECT 1 FROM gmail_delivery_actions WHERE candidate_id=? AND kind=?').get(id,'followup'))return null;
   r.followup=this.reserve(id,'followup');r.followupStatus='unknown';r.raw=messageMime({from:r.account,to:r.to,subject:r.subject,text:r.followupText,messageId:r.followup.messageId,replyTo:r.replyMessageId,references:r.replyMessageId});this.write(r);return r;
  });
  if(row)await this.transmit(row,'followup');
 }
 async tick(){
  if(this.working||!this.state().enabled||!this.gmail.state().connected)return;
  if(this.shouldPoll&&!this.shouldPoll())return;
  this.working=true;
  try{const activation=this.activation;await this.poll();for(const row of this.db.prepare('SELECT candidate_id FROM gmail_deliveries').all()){if(activation!==this.activation||!this.sessionEnabled)return;await this.followup(row.candidate_id)}if(activation!==this.activation||!this.sessionEnabled)return;this.db.prepare('UPDATE gmail_delivery_settings SET error=NULL').run();}
  catch(error){if(['MAIL_ACCOUNT_CHANGED','AUTH_REQUIRED','GMAIL_AUTH_REQUIRED'].includes(error?.code)){this.sessionEnabled=false;this.sender=null;this.onCircuitBreak?.(error.code==='MAIL_ACCOUNT_CHANGED'?'gmail_account_changed':'gmail_disconnected');}this.db.prepare('UPDATE gmail_delivery_settings SET error=?').run(error?.code==='MAIL_LIMIT'?'limit':error?.code==='MAIL_ACCOUNT_CHANGED'?'account':'failed');}
  finally{this.working=false;}
 }
}
