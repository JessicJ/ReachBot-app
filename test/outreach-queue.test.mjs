import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.mjs';
import {Mail} from '../src/mail.mjs';
import {OutreachQueue} from '../src/outreach-queue.mjs';

async function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'approved-mail-'));
 const store=new Store(join(dir,'state.sqlite'),{projectId:'queue-test'});
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});
 const state={now:Date.parse('2026-12-15T04:00:00Z'),account:'sender@example.org',sent:[]};
 const clock=()=>new Date(state.now);
 const gmail={state:()=>({connected:true}),profile:async()=>state.account,send:async({beforeSend,raw})=>{
  await state.before?.();beforeSend();const mime=Buffer.from(raw,'base64url').toString();
  state.sent.push(mime);if(state.lost)throw Error('receipt lost');
  return {id:'msg'+state.sent.length,threadId:'thr'+state.sent.length};
 }};
 const mail=new Mail(store,gmail,{}, {clock});
 await mail.action('enable',{});
 const candidates=[],docs=new Map();
 for(const id of ['a','b','c','d']){
  const host=id+'.example.org',url='https://'+host,to='editor@'+host;
  store.db.prepare("INSERT INTO news_candidates VALUES(?,?,?,?,?,'Notes','apps','GB',?,'shortlisted','','',1)").run(id,host,id,url,url,clock().toISOString());
  candidates.push({id,version:1,quality:{email:to,url,at:clock().toISOString(),fee:'free',feeQuote:'Free submission',login:'unknown'}});
  docs.set(id,{candidateId:id,version:1,candidateVersion:1,to,subject:'Notes '+id,text:'Approved '+id,review:{checked:true,issues:[]}});
 }
 const args={reviewMode:()=>state.reviewMode??'smart',store,mail,live:{state:()=>({candidates})},drafts:{get:id=>docs.get(id)}};
 mail.reviewDraft=id=>docs.get(id);
 const queue=new OutreachQueue(args);
 const auth=(ids,mode='auto',extra={})=>queue.authorize({confirmed:true,expectedSender:'sender@example.org',mode,due:mode==='auto'?new Date(state.now+60000).toISOString():'',items:ids.map(candidateId=>({candidateId,version:1})),...extra});
 return {state,mail,store,queue,args,auth,docs,candidates};
}
test('explicit batch is atomic at authorization, bounded to reviewed versions and shares the Gmail cap',async t=>{
 const {auth,queue,state,mail}=await setup(t);
 await assert.rejects(auth(['a'],'batch',{confirmed:false}));
 await assert.rejects(auth(['a','a'],'batch'));
 await assert.rejects(auth(['a','b'],'batch',{items:[{candidateId:'a',version:1},{candidateId:'b',version:2}]}));
 assert.deepEqual(queue.list(),[]);assert.deepEqual(state.sent,[]);
 await auth(['a','b','c','d'],'batch');
 assert.equal(state.sent.length,3);assert.equal(mail.state().daily.remaining,0);
 assert.equal(queue.list().filter(j=>j.status==='blocked').length,1);
 await assert.rejects(auth(['a'],'batch'));assert.equal(state.sent.length,3);
 assert.ok(mail.state().threads.every(x=>x.followupStatus==='disabled'));
});
test('timed delivery checks free same-site contacts, time limits, cancellation and shutdown',async t=>{
 const {auth,queue,args,state,candidates,mail}=await setup(t);
 const q=candidates[0].quality;
 for(const patch of [{fee:'unknown'},{email:'other@a.example.org'},{url:'https://other.example.org'},{closed:true},{login:'yes'}]){
  candidates[0].quality={...q,...patch};await assert.rejects(auth(['a']));
 }
 candidates[0].quality=q;
 await assert.rejects(auth(['a'],'auto',{due:new Date(state.now+2*86400000).toISOString()}));
 const [id]=await auth(['a','b']);queue.revoke({id});
 await queue.tick();assert.equal(state.sent.length,0);
 const restarted=new OutreachQueue(args);state.now+=60000;await restarted.tick();assert.equal(state.sent.length,0);
 await Promise.all([queue.tick(),queue.tick()]);assert.equal(state.sent.length,1);assert.equal(mail.state().threads[0].candidateId,'b');
 await auth(['c']);await mail.action('stop',{});await mail.action('enable',{});state.now+=60000;await queue.tick();
 assert.equal(queue.list().find(j=>j.candidateId==='c').status,'cancelled');assert.equal(state.sent.length,1);
});
test('edits, evidence changes, opt-outs and expiry invalidate pending grants',async t=>{
 const {auth,queue,state,docs,store}=await setup(t);
 await auth(['a','b','c']);
 docs.get('a').text='Changed';docs.get('b').stale=true;
 store.db.prepare('INSERT INTO gmail_blocked_recipients VALUES(?,?)').run('editor@c.example.org','now');
 state.now+=60000;await queue.tick();
 assert.equal(queue.list().filter(x=>x.status==='blocked').length,3);
 await auth(['d']);state.now+=4000000;await queue.tick();
 assert.equal(queue.list().find(x=>x.candidateId==='d').status,'expired');assert.deepEqual(state.sent,[]);
});
test('last-moment authorization checks and lost receipts cannot replay an attempted message',async t=>{
 const {state,auth,queue,docs}=await setup(t);
 state.before=()=>{docs.get('a').version++};await auth(['a'],'batch');assert.equal(state.sent.length,0);
 state.before=null;state.lost=true;await auth(['b'],'batch');await queue.tick();
 assert.equal(state.sent.length,1);assert.equal(queue.list().find(j=>j.candidateId==='b').status,'unknown');
 await assert.rejects(auth(['b'],'batch'));assert.equal(state.sent.length,1);
});
test('changed Gmail identity stops the batch before first dispatch',async t=>{
 const {auth,queue,state}=await setup(t);
 await auth(['a','b']);state.account='different@example.org';state.now+=60000;await queue.tick();
 assert.equal(state.sent.length,0);assert.ok(queue.list().every(j=>['blocked','cancelled'].includes(j.status)));
});

test('single-message approval checks the saved draft and candidate again at the Gmail boundary',async t=>{
 for(const change of ['stale','version','candidate']){
  const {mail,docs,state,store}=await setup(t);
  const body={expectedSender:state.account,candidateId:'a',expectedVersion:1,draftVersion:1,to:'editor@a.example.org',subject:docs.get('a').subject,text:docs.get('a').text,assetIds:[],followupText:'',reason:'',confirmed:true};
  await assert.rejects(mail.action('send',{...body,draftVersion:2}),{code:'MAIL_SOURCE_CHANGED'});
  assert.equal(mail.state().daily.used,0);
  state.before=()=>{
   if(change==='candidate')store.db.exec("UPDATE news_candidates SET version=2 WHERE id='a'");
   else if(change==='version')docs.get('a').version++;
   else docs.get('a').stale=true;
  };
  await mail.action('send',body);assert.equal(state.sent.length,0);assert.equal(mail.get('a').status,'unknown');
 }
});

test('local-time batch splits targets, validates the locked preview and retains expiry rules',async t=>{
 const f=await setup(t);
 f.docs.get('a').market='JP';f.docs.get('b').market='FR';
 const body={confirmed:true,expectedSender:'sender@example.org',mode:'auto',due:'',localTime:'10:00',
  items:[{candidateId:'a',version:1,zone:'Asia/Tokyo',due:'2026-12-16T01:00:00.000Z'},
   {candidateId:'b',version:1,zone:'Europe/Paris',due:'2026-12-15T09:00:00.000Z'}]};
 const bad=structuredClone(body);bad.items[1].zone='Asia/Tokyo';
 await assert.rejects(f.queue.authorize(bad),{code:'MAIL_SOURCE_CHANGED'});
 assert.equal(f.queue.list().length,0);
 await f.queue.authorize(body);
 assert.deepEqual(f.queue.list().map(j=>j.due).sort(),body.items.map(j=>j.due).sort());
 f.state.now=Date.parse('2026-12-15T09:00:00Z');await f.queue.tick();
 assert.equal(f.state.sent.length,1);
 f.state.now=Date.parse('2026-12-16T01:00:00Z');await f.queue.tick();
 assert.equal(f.state.sent.length,2);
});

test('preview crossing its local time must be reviewed again and an unknown target cannot authorize',async t=>{
 const f=await setup(t);f.docs.get('a').market='JP';
 const body={confirmed:true,expectedSender:'sender@example.org',mode:'auto',due:'',localTime:'13:01',
  items:[{candidateId:'a',version:1,zone:'Asia/Tokyo',due:'2026-12-15T04:01:00.000Z'}]};
 f.state.now+=60001;
 await assert.rejects(f.queue.authorize(body),{code:'MAIL_SOURCE_CHANGED'});assert.equal(f.queue.list().length,0);
 f.docs.get('a').market='AQ';
 await assert.rejects(f.queue.authorize(body),{code:'MAIL_SOURCE_CHANGED'});assert.equal(f.queue.list().length,0);
});
test('review mode excludes unchecked or flagged emails and requires individual approval when selected',async t=>{
 const f=await setup(t);f.state.reviewMode='smart';f.docs.get('a').review={checked:false,issues:[]};
 await assert.rejects(f.auth(['a']));
 f.docs.get('a').review={checked:true,issues:['需要确认商业条件']};await assert.rejects(f.auth(['a']));
 f.docs.get('a').review={checked:true,issues:[]};f.docs.get('b').review={checked:true,issues:[]};
 f.state.reviewMode='individual';await assert.rejects(f.auth(['a','b']));
 await f.auth(['a']);assert.equal(f.queue.list().length,1);
});
