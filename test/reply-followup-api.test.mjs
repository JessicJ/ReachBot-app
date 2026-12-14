import {reconfigureStopped} from './control-helper.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/server.mjs';
import {activateApp} from './control-helper.mjs';

async function setup(t,options={}){
 const directory=mkdtempSync(join(tmpdir(),'domore-reply-api-')),app=createApp({projectId:'isolated-test-project',dataPath:join(directory,'state.sqlite'),...options});await app.listen();
 t.after(async()=>{await app.close();rmSync(directory,{recursive:true,force:true})});
 const origin=`http://127.0.0.1:${app.server.address().port}`,state=await(await fetch(origin+'/api/state')).json(),headers={origin,'x-csrf-token':state.csrf,'content-type':'application/json'};
 const post=(action,body,h=headers)=>fetch(origin+'/api/reply-followup/'+action,{method:'POST',headers:h,body:typeof body==='string'?body:JSON.stringify(body)});
 const view=async()=>await(await fetch(origin+'/api/reply-followup',{headers})).json();return {app,origin,headers,post,view};
}
function assertPublic(value){const encoded=JSON.stringify(value);for(const key of ['inputDigest','contentDigest','entryDigest','reviewDigest','messageDigest','snapshot','authorizationValue','evidenceDigest','rawBody','exception'])assert.ok(!encoded.includes('"'+key+'"'),key);}

test('07 受保护回信API拒绝跨源、CSRF、伪造Host及任意邮件判断或权限',async t=>{
 const {app,origin,headers,post,view}=await setup(t);
 assert.equal((await fetch(origin+'/api/reply-followup')).status,403);
 assert.equal((await fetch(origin+'/api/reply-followup',{headers:{...headers,origin:'https://other.test'}})).status,403);
 assert.equal(await new Promise((resolve,reject)=>{const req=request(origin+'/api/reply-followup',{headers:{...headers,host:'outside.test'}},res=>{res.resume();resolve(res.statusCode)});req.on('error',reject);req.end()}),403);
 for(const action of ['poll','step','recover','followup','verify']){
  for(const h of [{...headers,origin:'https://other.test'},{...headers,'x-csrf-token':'wrong'}])assert.equal((await post(action,{intentId:'unused'},h)).status,403);
  for(const body of [null,[],{}, {intentId:3},{intentId:''},{intentId:'x'.repeat(101)},{intentId:'unused',approved:true},{intentId:'unused',status:'sent'},{intentId:'unused',semantic:{kind:'editorial_reply'}},{intentId:'unused',authorization:{kind:'controlled-reference',permissions:['read']}},{intentId:'unused',serviceOrigin:'http://127.0.0.1:1'},{intentId:'unused',threadId:'arbitrary'}])assert.equal((await post(action,body)).status,400);
 }
 assert.equal((await post('poll',{intentId:'unused'},{...headers,'content-type':'text/plain'})).status,415);
 assert.equal((await post('poll','{')).status,400);assert.equal((await post('poll','x'.repeat(9000))).status,413);
 const value=await view();assert.equal(value.formalEnabled,false);assert.deepEqual(value.threads,[]);assertPublic(value);
 assert.equal(app.store.db.prepare('SELECT count(*) n FROM editorial_intents').get().n,0);
 const response=await fetch(origin+'/api/enable',{method:'POST',headers,body:'{}'});assert.equal(response.status,403);
});

test('07 四页收件模块呈现公开回信结果且外部文本使用纯文本',async t=>{
 const {origin}=await setup(t),page=await fetch(origin),html=await page.text(),js=readFileSync(new URL('../public/views/inbox-view.js',import.meta.url),'utf8');
 assert.match(page.headers.get('content-security-policy'),/script-src 'self'/);assert.equal(page.headers.get('x-content-type-options'),'nosniff');
 assert.match(html,/id="view-inbox"/);assert.match(html,/data-filter="replies"/);assert.match(html,/data-filter="system"/);
 assert.doesNotMatch(js,/innerHTML|insertAdjacentHTML|document\.write/);assert.match(js,/textContent/);
 assert.equal((await fetch(origin+'/views/inbox-view.js')).status,200);
 const state=await fetch(origin+'/api/channel-state').then(r=>r.json());assertPublic(state.replies);assert.equal(state.formalEnabled,false);
});

async function mailbox(t,{keys=['en-ack','en-editor'],pageSize=2}={}){
 const {createServer}=await import('node:http'),{replyFixtures}=await import('../src/reply-followup.mjs'),arrivals=[],receipts=new Map(),followupReceipts=new Map();let readFailure=false,sendUnknown=false;
 const server=createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const body=raw?JSON.parse(raw):null,url=new URL(req.url,'http://127.0.0.1');arrivals.push({method:req.method,path:url.pathname});res.setHeader('content-type','application/json');
  if(req.method==='POST'&&url.pathname==='/mail/send'){
   const result={intentId:body.intentId,draftId:body.draftId,entryDigest:body.entryDigest,method:'email',accepted:true,receipt:'controlled-'+body.intentId,threadId:'thread-'+body.intentId,messageId:'initial-'+body.intentId,sentAt:'2026-11-27T08:00:00.000Z',originalUrl:'https://mail.reply.test/thread/'+body.intentId};receipts.set(body.intentId,result);return res.end(JSON.stringify(sendUnknown?{}:result));
  }
  if(req.method==='POST'&&url.pathname==='/mail/followup'){
   const result={intentId:body.intentId,actionId:body.actionId,draftId:body.draftId,entryDigest:body.entryDigest,contentDigest:body.contentDigest,threadId:body.threadId,messageId:'followup-'+body.actionId,receipt:'controlled-followup-'+body.actionId,accepted:true,sentAt:'2026-12-12T08:00:00.000Z'};followupReceipts.set(body.actionId,result);return res.end(JSON.stringify(sendUnknown?{}:result));
  }
  if(url.pathname==='/mail/followup-receipt')return res.end(JSON.stringify(followupReceipts.get(url.searchParams.get('actionId'))??{}));
  if(url.pathname==='/mail/sent')return res.end(JSON.stringify(receipts.get(url.searchParams.get('intentId'))??{}));
  if(url.pathname==='/mail/thread'){
   if(readFailure){res.statusCode=503;return res.end('{}');}const r=receipts.get(url.searchParams.get('intentId'));if(!r||url.searchParams.get('receipt')!==r.receipt||url.searchParams.get('threadId')!==r.threadId){res.statusCode=409;return res.end('{}');}
   const offset=Number(url.searchParams.get('pageToken')??0),selected=keys.map(key=>({...structuredClone(replyFixtures.messages[key].message),threadId:r.threadId,inReplyTo:r.messageId})),messages=selected.slice(offset,offset+pageSize);return res.end(JSON.stringify({intentId:r.intentId,receipt:r.receipt,threadId:r.threadId,messages,nextPageToken:offset+pageSize<selected.length?String(offset+pageSize):null,watermark:'controlled-complete'}));
  }
  res.statusCode=404;res.end('{}');
 });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));return {origin:`http://127.0.0.1:${server.address().port}`,arrivals,setReadFailure:value=>{readFailure=value},setSendUnknown:value=>{sendUnknown=value}};
}
async function submittedApi(t,options={}){
 const service=await mailbox(t,options);let now=new Date('2026-11-27T08:00:00.000Z'),authorized=true;
 const context=await setup(t,{submissionOptions:{mode:'controlled',serviceOrigin:service.origin,authorization:()=>authorized?{kind:'controlled-reference',permissions:['send','read']}:null,clock:()=>now},replyOptions:{clock:()=>now}});
 reconfigureStopped(context.app.store,{...context.app.store.config(),confirmed:true,dailyCalls:100,runCalls:100,dailyDeliveries:5});await activateApp(context.app);const draft=await context.app.writing.demoMail('en');context.app.submission.setControlledEnabled(true);const intent=await context.app.submission.submit({draftId:draft.id});assert.equal(intent.status,'sent');now=new Date('2026-12-12T08:00:00.000Z');context.app.control.enable({explicit:true});return {...context,service,intent,setAuthorized:value=>{authorized=value},setNow:value=>{now=new Date(value)}};
}

test('07 实际HTTP查收混合线程，回执/编辑/退信/用户分计且原文入口与中文摘要可回读',async t=>{
 const x=await submittedApi(t,{keys:['en-ack','en-editor','en-bounce','en-takeover','en-malicious'],pageSize:2});let response=await x.post('poll',{intentId:x.intent.id});assert.equal(response.status,200);let value=await response.json(),thread=value.threads.find(item=>item.intentId===x.intent.id);assert.equal(thread.sync.status,'success');assert.equal(thread.counts.automaticAck,1);assert.equal(thread.counts.editorialReply,2);assert.equal(thread.counts.bounce,1);assert.equal(thread.counts.userReply,1);assert.equal(thread.takeover,true);assert.equal(thread.messages.length,5);assert.ok(thread.messages.every(item=>item.summary&&item.originalUrl.startsWith('https://mail.reply.test/')));assert.ok(thread.messages.find(item=>item.kind==='bounce').action);assert.match(thread.messages.find(item=>item.kind==='editorial_reply').summary,/尚未决定|图片|截图/);assertPublic(value);
 assert.equal(x.service.arrivals.filter(item=>item.path==='/mail/thread').length,3);const sends=x.service.arrivals.filter(item=>item.method==='POST').length;
 response=await x.post('followup',{intentId:x.intent.id});assert.equal(response.status,409);assert.equal(x.service.arrivals.filter(item=>item.method==='POST').length,sends);
 response=await x.post('poll',{intentId:x.intent.id});assert.equal(response.status,200);value=await response.json();thread=value.threads.find(item=>item.intentId===x.intent.id);assert.equal(thread.messages.length,5);assert.equal(thread.counts.editorialReply,2);assert.equal(thread.sync.newEditorialReplies,0);assert.equal(thread.takeover,true);assertPublic(value);
});

test('07 实际HTTP分页位置和权限失败回读不冒充零回复，恢复后补齐并保持成功时间',async t=>{
 const x=await submittedApi(t,{keys:['en-ack','en-editor','en-takeover'],pageSize:1});let response=await x.post('step',{intentId:x.intent.id});assert.equal(response.status,200);let thread=(await response.json()).threads[0];assert.equal(thread.sync.status,'partial');assert.equal(thread.sync.hasMore,true);assert.equal(thread.sync.lastSuccessAt,null);assert.equal(thread.sync.newEditorialReplies,null);
 x.setAuthorized(false);response=await x.post('poll',{intentId:x.intent.id});assert.equal(response.status,200);thread=(await response.json()).threads[0];assert.equal(thread.sync.status,'failed');assert.equal(thread.sync.lastSuccessAt,null);assert.equal(thread.sync.newEditorialReplies,null);assert.equal(thread.messages.length,1);assert.equal((await x.post('followup',{intentId:x.intent.id})).status,403);
 x.setAuthorized(true);response=await x.post('poll',{intentId:x.intent.id});assert.equal(response.status,200);thread=(await response.json()).threads[0];assert.equal(thread.sync.status,'success');assert.equal(thread.messages.length,3);assert.equal(thread.counts.editorialReply,1);assert.equal(thread.takeover,true);const successAt=thread.sync.lastSuccessAt;assert.ok(successAt);
 x.setNow('2026-12-13T08:00:00.000Z');x.service.setReadFailure(true);response=await x.post('poll',{intentId:x.intent.id});assert.equal(response.status,200);thread=(await response.json()).threads[0];assert.equal(thread.sync.status,'failed');assert.equal(thread.sync.lastSuccessAt,successAt);assert.equal(thread.sync.newEditorialReplies,null);assert.match(thread.sync.reason,/本次未能查收/);assertPublic(thread);
});

test('07 联系意愿由受控消息负责判断，永久拒联、本轮拒绝与条件分别回读',async t=>{
 for(const [key,status]of [['en-refuse','do_not_contact'],['en-round','round_unsuitable'],['en-conditional','conditional_recontact']])await t.test(status,async t=>{const x=await submittedApi(t,{keys:[key]});const response=await x.post('poll',{intentId:x.intent.id});assert.equal(response.status,200);const value=await response.json(),thread=value.threads[0];assert.equal(thread.contact.status,status);if(status==='conditional_recontact'){assert.ok(thread.contact.condition);assert.equal(thread.contact.conditionSatisfied,false);}assert.equal((await x.post('followup',{intentId:x.intent.id})).status,409);assert.equal(x.service.arrivals.filter(item=>item.method==='POST').length,1);assert.equal(x.app.ledger.refused(x.intent.editorialId),status==='do_not_contact');assertPublic(value);});
});

test('07 受保护API在原投稿内执行一次已审跟进，共享日额度且未知只核实',async t=>{
 for(const unknown of [false,true])await t.test(unknown?'未知结果只核实':'受理结果',async t=>{
  const x=await submittedApi(t,{keys:['en-invite']});let response=await x.post('poll',{intentId:x.intent.id});assert.equal(response.status,200);await x.app.control.recover();let thread=(await x.view()).threads[0];assert.equal(thread.followup.available,true);
  const beforeCalls=x.app.store.db.prepare('SELECT count(*) n FROM calls').get().n;x.service.setSendUnknown(unknown);response=await x.post('followup',{intentId:x.intent.id});assert.equal(response.status,200);let value=await response.json();thread=value.threads[0];assert.equal(thread.followup.status,unknown?'unknown':'sent');assert.equal(thread.followup.available,false);assert.equal(thread.followup.verificationAvailable,unknown);assert.equal(x.app.store.db.prepare('SELECT count(*) n FROM editorial_intents').get().n,1);assert.equal(x.app.store.db.prepare('SELECT count(*) n FROM delivery_reservations').get().n,2);assert.equal(x.app.store.db.prepare('SELECT count(*) n FROM calls').get().n,beforeCalls);assertPublic(value);
  assert.equal((await x.post('followup',{intentId:x.intent.id})).status,409);assert.equal(x.service.arrivals.filter(item=>item.path==='/mail/followup').length,1);
  if(unknown){response=await x.post('verify',{intentId:x.intent.id});assert.equal(response.status,200);thread=(await response.json()).threads[0];assert.equal(thread.followup.status,'sent');assert.equal(thread.followup.verificationAvailable,false);assert.equal(x.service.arrivals.filter(item=>item.path==='/mail/followup').length,1);assert.ok(x.service.arrivals.some(item=>item.path==='/mail/followup-receipt'));}
 });
});
