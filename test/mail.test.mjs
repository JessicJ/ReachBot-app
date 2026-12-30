import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {Mail,initMail,messageMime} from '../src/mail.mjs';

const DAY=86400000;
function setup(t){
 const directory=mkdtempSync(join(tmpdir(),'reach-mail-'));
 const store=new Store(join(directory,'state.sqlite'),{projectId:'mail-product'});
 initMail(store.db);
 let now=new Date('2026-01-01T12:00:00Z'),account='owner@example.org',failure=false,wrongThread=false,authorized=true,hold=null;
 const messages=[],sent=[];
 const gmail={state:()=>({connected:authorized}),profile:async()=>account,send:async input=>{
  if(hold)await hold;
  if(input.expectedAccount!==account)throw Error('account');
  input.beforeSend?.();
  const mime=Buffer.from(input.raw,'base64url').toString();
  const messageId=mime.match(/^Message-ID: (.+)$/m)[1].trim(),id='mail-'+(messages.length+1),threadId='thread-1';
  sent.push({...input,mime});messages.push({id,payload:{headers:[{name:'Message-ID',value:messageId}],mimeType:'text/plain',body:{data:Buffer.from('Sent text').toString('base64url')}},internalDate:String(+now)});
  if(failure)throw Error('lost response');
  return {id,threadId};
 },thread:async id=>({id:wrongThread?'other':id,messages:structuredClone(messages)}),find:async messageId=>messages.filter(m=>m.payload.headers[0].value===messageId).map(m=>({id:m.id,threadId:'thread-1'}))};
 const library={file:id=>{if(id!=='image')throw Error('missing');return {id,name:'picture.png',type:'image/png',bytes:Buffer.from('image')}}};
 const mail=new Mail(store,gmail,library,{clock:()=>now});
 const candidate=(id='candidate')=>store.db.prepare("INSERT INTO news_candidates VALUES(?,?,'Publication','https://example.org','https://example.org/article','Article','apps','GB',?,'shortlisted','','',1)").run(id,id+'.example',now.toISOString());
 candidate();
 const body=(extras={})=>({expectedSender:'owner@example.org',candidateId:'candidate',expectedVersion:1,to:'editor@example.org',subject:'Product news',text:'A pitch',assetIds:[],followupText:'One follow-up',reason:'Editor allows one reminder per contact instructions',confirmed:true,...extras});
 t.after(()=>{store.close();rmSync(directory,{recursive:true,force:true})});
 return {store,mail,gmail,messages,sent,body,candidate,now:value=>{now=new Date(value)},account:value=>{account=value},failure:value=>{failure=value},threadFailure:value=>{wrongThread=value},authorization:value=>{authorized=value},hold:value=>{hold=value}};
}

test('MIME encodes text, unicode subject and attachments while rejecting header injection',()=>{
 const value=Buffer.from(messageMime({from:'owner@example.org',to:'editor@example.org',subject:'製品',text:'Body',messageId:'<id@example.org>',assets:[{type:'image/png',name:'图.png',bytes:Buffer.from('png')}]}),'base64url').toString();
 assert.match(value,/multipart\/mixed/);assert.match(value,/filename\*=UTF-8''/);assert.equal(Buffer.from(value.match(/Subject: =\?UTF-8\?B\?([^?]+)/)[1],'base64').toString(),'製品');assert.throws(()=>messageMime({from:'owner@example.org',to:'editor@example.org\r\nBcc: bad@example.org',subject:'hello',text:'body',messageId:'<id@example.org>'}));
});

test('initial send persists once, attachments snapshot and manual opt-out are isolated',async t=>{
 const x=setup(t);await x.mail.action('enable',{});
 await x.mail.action('send',x.body({assetIds:['image']}));
 assert.equal(x.mail.state().threads[0].status,'sent');assert.equal(x.sent.length,1);assert.match(x.sent[0].mime,/image\/png/);
 await assert.rejects(x.mail.action('send',x.body()),{code:'MAIL_DUPLICATE'});
 await x.mail.action('block',{candidateId:'candidate'});
 x.candidate('another');await assert.rejects(x.mail.action('send',x.body({candidateId:'another'})),{code:'MAIL_DUPLICATE'});
 assert.equal(x.mail.state().threads[0].followupStatus,'blocked');
});

test('one follow-up is sent on day fourteen in the exact thread and never duplicated',async t=>{
 const x=setup(t);await x.mail.action('enable',{});await x.mail.action('send',x.body());
 x.now('2026-01-15T11:59:59Z');await x.mail.tick();assert.equal(x.sent.length,1);
 x.now('2026-01-15T12:00:00Z');await x.mail.tick();assert.equal(x.sent.length,2);assert.equal(x.sent[1].threadId,'thread-1');assert.match(x.sent[1].mime,/In-Reply-To: <.+@reachbot.local>/);
 await x.mail.tick();assert.equal(x.sent.length,2);assert.equal(x.mail.state().threads[0].followupStatus,'sent');
});

test('every new message stops automation even if later removed, failed sync is visible',async t=>{
 const x=setup(t);await x.mail.action('enable',{});await x.mail.action('send',x.body());
 x.messages.push({id:'reply',internalDate:'1767355200000',payload:{mimeType:'text/plain',body:{data:Buffer.from('Reply').toString('base64url')}}});
 await x.mail.action('poll',{});assert.equal(x.mail.state().threads[0].replies[0].text,'Reply');
 x.messages.pop();x.now('2026-02-01T12:00:00Z');await x.mail.tick();assert.equal(x.sent.length,1);assert.equal(x.mail.state().threads[0].followupStatus,'stopped');
 x.threadFailure(true);await assert.rejects(x.mail.action('poll',{}),{code:'MAIL_SYNC_FAILED'});assert.equal(x.mail.state().threads[0].syncStatus,'failed');
});

test('lost response cannot resend or follow up; exact sent message can be verified',async t=>{
 const x=setup(t);await x.mail.action('enable',{});x.failure(true);await x.mail.action('send',x.body());
 assert.equal(x.mail.state().threads[0].status,'unknown');await assert.rejects(x.mail.action('send',x.body()),{code:'MAIL_DUPLICATE'});
 x.now('2026-02-01T12:00:00Z');await x.mail.tick();assert.equal(x.sent.length,1);
 await x.mail.action('verify',{candidateId:'candidate'});assert.equal(x.mail.state().threads[0].status,'sent');assert.equal(x.mail.state().threads[0].followupStatus,'stopped');
});

test('manual submission, disabled sending, changed account and process restart prevent follow-up',async t=>{
 const x=setup(t);await x.mail.action('stop',{});await assert.rejects(x.mail.action('send',x.body()),{code:'MAIL_DISABLED'});
 await x.mail.action('enable',{});await x.mail.action('send',x.body());x.now('2026-02-01T12:00:00Z');
 const restarted=new Mail(x.store,x.gmail,{},{clock:()=>new Date('2026-02-01T12:00:00Z')});await restarted.tick();assert.equal(x.sent.length,1);assert.equal(restarted.state().enabled,false);
 x.account('other@example.org');await x.mail.tick();assert.equal(x.sent.length,1);assert.equal(x.mail.state().enabled,false);
 x.account('owner@example.org');await x.mail.action('enable',{});x.store.db.prepare("UPDATE news_candidates SET status='submitted' WHERE id='candidate'").run();await x.mail.tick();assert.equal(x.sent.length,1);assert.equal(x.mail.state().threads[0].followupStatus,'stopped');
});

test('daily quota includes legacy delivery reservations, optional follow-up requires both fields',async t=>{
 const x=setup(t);await x.mail.action('enable',{});await assert.rejects(x.mail.action('send',x.body({reason:''})),{code:'BODY_INVALID'});
 x.store.saveConfig({...x.store.config(),dailyDeliveries:1});await x.mail.action('send',x.body({followupText:'',reason:''}));
 x.candidate('second');await assert.rejects(x.mail.action('send',x.body({candidateId:'second',to:'another@example.org',followupText:'',reason:''})),{code:'MAIL_LIMIT'});
 assert.equal(x.mail.state().threads[0].followupStatus,'disabled');assert.equal(x.sent.length,1);
});

test('stop during authorization prevents dispatch and preserves unknown result without replay',async t=>{
 const x=setup(t);await x.mail.action('enable',{});let release;x.hold(new Promise(r=>release=r));
 const sending=x.mail.action('send',x.body());await new Promise(r=>setImmediate(r));await x.mail.action('stop',{});release();await sending;
 assert.equal(x.sent.length,0);assert.equal(x.mail.state().threads[0].status,'unknown');
});

test('manual cancellation and opt-out while auth is pending prevent automatic dispatch',async t=>{
 const x=setup(t);await x.mail.action('enable',{});await x.mail.action('send',x.body());
 await x.mail.action('cancel',{candidateId:'candidate'});x.now('2026-02-01T12:00:00Z');await x.mail.tick();assert.equal(x.sent.length,1);
 x.candidate('second');let release;x.hold(new Promise(resolve=>release=resolve));
 const sending=x.mail.action('send',x.body({candidateId:'second',to:'second@example.org'}));
 await new Promise(resolve=>setImmediate(resolve));await x.mail.action('block',{candidateId:'second'});release();await sending;assert.equal(x.sent.length,1);
});

test('legacy and real delivery reservations share daily cap and sender changes need explicit enable',async t=>{
 const x=setup(t);await x.mail.action('enable',{});assert.equal(x.mail.state().sender,'owner@example.org');
 x.store.saveConfig({...x.store.config(),dailyDeliveries:1});
 x.store.db.prepare("INSERT INTO editorial_intents VALUES('legacy','editor','topic','unknown','{}')").run();
 x.store.db.prepare("INSERT INTO delivery_reservations VALUES('legacy','2026-01-01','initial')").run();
 await assert.rejects(x.mail.action('send',x.body()),{code:'MAIL_LIMIT'});assert.equal(x.sent.length,0);
 x.account('new@example.org');await assert.rejects(x.mail.action('send',x.body()),{code:'MAIL_ACCOUNT_CHANGED'});assert.equal(x.mail.state().sender,null);
});

test('daily report keeps real sent, unknown and follow-up counts apart from controlled delivery facts',async t=>{
 const {DailyReport}=await import('../src/daily-report.mjs');
 const {Submission}=await import('../src/submission.mjs');
 const x=setup(t);x.store.saveConfig({...x.store.config(),confirmed:true,timezone:'UTC'});
 await x.mail.action('enable',{});await x.mail.action('send',x.body());
 const report=new DailyReport({store:x.store,clock:()=>new Date('2026-01-01T12:00:00Z')});
 const first=report.generate();assert.equal(first.realMail.sent,1);assert.equal(first.realMail.initial,1);assert.equal(first.realMail.followup,0);assert.equal(first.deliverySummary.sent,0);assert.equal(first.usage.deliveryUsed,1);
 const projected=Submission.prototype.project.call({store:x.store,clock:()=>new Date('2026-01-01T12:00:00Z'),mode:'formal'});
 assert.equal(projected.daily.used,1);assert.equal(projected.daily.remaining,2);
 x.candidate('second');x.failure(true);await x.mail.action('send',x.body({candidateId:'second',to:'second@example.org',followupText:'',reason:''}));
 const current=report.current();assert.equal(current.realMail.sent,1);assert.equal(current.realMail.unknown,1);assert.equal(current.deliverySummary.unknown,0);assert.equal(current.usage.deliveryUsed,2);assert.deepEqual(report.get(first.id),first);
 x.messages.pop(); // The second candidate belongs to a separate conversation in Gmail.
 x.failure(false);x.now('2026-01-15T12:00:00Z');await x.mail.tick();
 const following=new DailyReport({store:x.store,clock:()=>new Date('2026-01-15T12:00:00Z')}).current();assert.equal(following.realMail.followup,1);assert.equal(following.realMail.sent,1);assert.equal(following.usage.deliveryUsed,1);
});


test('permission interruption clears execution grant and reconnection alone cannot send follow-up',async t=>{
 const x=setup(t);await x.mail.action('enable',{});await x.mail.action('send',x.body());
 x.authorization(false);await assert.rejects(x.mail.action('poll',{}),{code:'MAIL_SYNC_FAILED'});assert.equal(x.mail.state().enabled,false);assert.equal(x.mail.state().sender,null);
 x.authorization(true);x.now('2026-02-01T12:00:00Z');await x.mail.tick();assert.equal(x.sent.length,1);
});

test('a new reply between mailbox scan and due follow-up cancels dispatch',async t=>{
 const x=setup(t);await x.mail.action('enable',{});await x.mail.action('send',x.body());
 x.now('2026-01-16T12:00:00Z');
 const read=x.gmail.thread;let calls=0;
 x.gmail.thread=async id=>{
  if(++calls===2)x.messages.push({id:'new',snippet:'No thanks'});
  return read(id);
 };
 await x.mail.tick();assert.equal(calls,2);assert.equal(x.sent.length,1);
 assert.equal(x.mail.state().threads[0].followupStatus,'stopped');
});

test('explicitly switching sender isolates old threads and rejects a stale compose window',async t=>{
 const x=setup(t);await x.mail.action('enable',{});await x.mail.action('send',x.body());
 await x.mail.action('stop',{});x.account('new@example.org');await x.mail.action('enable',{});
 x.now('2026-02-01T12:00:00Z');await x.mail.tick();
 assert.equal(x.sent.length,1);assert.equal(x.mail.state().enabled,true);
 x.candidate('other');
 await assert.rejects(x.mail.action('send',x.body({candidateId:'other',to:'other@example.org'})),{code:'MAIL_ACCOUNT_CHANGED'});
 assert.equal(x.sent.length,1);
});

test('stop wins over a pending sender verification in another tab',async t=>{
 const x=setup(t);let release;
 x.gmail.profile=()=>new Promise(resolve=>release=resolve);
 const enabling=x.mail.action('enable',{});
 await x.mail.action('stop',{});release('owner@example.org');
 await assert.rejects(enabling,{code:'MAIL_DISABLED'});
 assert.equal(x.mail.state().enabled,false);
});

test('keychain refusal stops a multi-thread poll and timer retries, explicit enable starts a new session',async t=>{
 const x=setup(t);
 await x.mail.action('enable',{});
 await x.mail.action('send',x.body());
 x.candidate('second');
 await x.mail.action('send',x.body({candidateId:'second',to:'another@example.net'}));
 const sent=x.sent.length,activation=x.mail.activation;
 let reads=0,retries=0,blocked=false;
 x.gmail.retryKeychain=()=>{retries++;blocked=false};
 x.gmail.profile=async()=>{
  reads++;
  if(!blocked){blocked=true;x.gmail.onKeychainBlocked('GMAIL_KEYCHAIN_DENIED')}
  throw Object.assign(Error('denied'),{code:'GMAIL_KEYCHAIN_DENIED'});
 };
 await x.mail.tick();
 assert.equal(reads,1);
 assert.equal(x.mail.sessionEnabled,false);
 assert.equal(x.mail.sender,null);
 assert.equal(x.mail.activation,activation+1);
 assert.equal(retries,0);
 await x.mail.tick();await x.mail.tick();
 assert.equal(reads,1);assert.equal(x.sent.length,sent);
 assert.equal(x.mail.get('second').syncStatus,'never');
 x.gmail.profile=async()=>{reads++;return 'owner@example.org'};
 await x.mail.action('enable',{});
 assert.equal(retries,1);assert.equal(reads,2);
 assert.equal(x.mail.sessionEnabled,true);
 assert.ok(x.mail.activation>activation+1);
 assert.equal(x.sent.length,sent);
});

test('explicit mailbox retry may read messages while sending remains disabled',async t=>{
 const x=setup(t);await x.mail.action('enable',{});await x.mail.action('send',x.body());
 x.gmail.onKeychainBlocked('GMAIL_KEYCHAIN_CANCELLED');
 let retries=0;x.gmail.retryKeychain=()=>retries++;
 await x.mail.action('poll',{});
 assert.equal(retries,1);assert.equal(x.mail.sessionEnabled,false);
 assert.equal(x.mail.state().threads[0].syncStatus,'complete');
});

test('sync accepts Gmail canonical Message-ID rewrite when gmailId, threadId and addresses match',async t=>{
 const x=setup(t);await x.mail.action('enable',{});await x.mail.action('send',x.body());
 // Real Gmail rewrites custom Message-ID headers to @mail.gmail.com while keeping gmailId/threadId.
 x.messages[0].payload.headers=[
  {name:'Message-ID',value:'<CA-gmail-canonical-123@mail.gmail.com>'},
  {name:'From',value:'Owner <owner@example.org>'},
  {name:'To',value:'editor@example.org'}
 ];
 await x.mail.action('poll',{});
 assert.equal(x.mail.state().threads[0].syncStatus,'complete');
 assert.equal(x.mail.get('candidate').replyMessageId,'<CA-gmail-canonical-123@mail.gmail.com>');
 // Mismatched recipient must still be rejected.
 x.messages[0].payload.headers=[
  {name:'Message-ID',value:'<CA-wrong@mail.gmail.com>'},
  {name:'From',value:'owner@example.org'},
  {name:'To',value:'someone-else@example.org'}
 ];
 await assert.rejects(x.mail.action('poll',{}),{code:'MAIL_SYNC_FAILED'});
});
