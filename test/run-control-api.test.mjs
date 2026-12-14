import {reconfigureStopped} from './control-helper.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/server.mjs';
const reference=()=>({kind:'controlled-reference',permissions:['read','send']});
async function fixture(t,{controlled=true}={}){
 const arrivals=[],receipts=new Map();let permissions=['read','send'];
 const mailbox=createServer(async(req,res)=>{let raw='';for await(const b of req)raw+=b;const b=raw?JSON.parse(raw):{},url=new URL(req.url,'http://127.0.0.1');arrivals.push({method:req.method,path:url.pathname});let result={};
 if(req.method==='POST'){result={intentId:b.intentId,draftId:b.draftId,entryDigest:b.entryDigest,method:b.method??'email',accepted:true,confirmed:true,receipt:'controlled-'+b.intentId,threadId:'thread-'+b.intentId,messageId:'initial-'+b.intentId,sentAt:'2026-11-30T08:00:00.000Z',originalUrl:'https://mail.reply.test/thread/'+b.intentId};receipts.set(b.intentId,result);}
 else if(url.pathname==='/mail/thread'){const r=receipts.get(url.searchParams.get('intentId'));result={...r,messages:[],nextPageToken:null,watermark:'controlled-complete'};}
 else if(['/mail/sent','/form/receipt'].includes(url.pathname))result=receipts.get(url.searchParams.get('intentId'))??{};
 else result={formAvailable:true};res.setHeader('content-type','application/json');res.end(JSON.stringify(result));});
 await new Promise(r=>mailbox.listen(0,'127.0.0.1',r));const dir=mkdtempSync(join(tmpdir(),'domore-run-api-'));const app=createApp({projectId:'isolated-test-project',dataPath:join(dir,'state.sqlite'),submissionOptions:controlled?{mode:'controlled',serviceOrigin:`http://127.0.0.1:${mailbox.address().port}`,authorization:()=>({kind:'controlled-reference',permissions})}:{}});await app.listen();
 t.after(async()=>{await app.close();await new Promise(r=>mailbox.close(r));rmSync(dir,{recursive:true,force:true});});
 const origin=`http://127.0.0.1:${app.server.address().port}`,state=await(await fetch(origin+'/api/state')).json(),headers={origin,'content-type':'application/json','x-csrf-token':state.csrf};
 const post=(path,body={},h=headers)=>fetch(origin+path,{method:'POST',headers:h,body:typeof body==='string'?body:JSON.stringify(body)});
 const view=async()=>{const r=await fetch(origin+'/api/run-control',{headers});assert.equal(r.status,200);return r.json();};return {app,origin,headers,post,view,arrivals,setPermissions:p=>{permissions=p}};
}
test('08 运行接口严格沿用回环Host、同源、CSRF、白名单、类型及体积边界',async t=>{
 const x=await fixture(t);assert.equal((await fetch(x.origin+'/api/run-control')).status,403);
 assert.equal(await new Promise((resolve,reject)=>{const req=request(x.origin+'/api/run-control',{headers:{...x.headers,host:'outside.test'}},res=>{res.resume();resolve(res.statusCode)});req.on('error',reject);req.end();}),403);
 for(const action of ['enable','recover','stop']){
  const path='/api/run-control/'+action;for(const h of [{...x.headers,origin:'https://outside.test'},{...x.headers,'x-csrf-token':'wrong'}])assert.equal((await x.post(path,{},h)).status,403);
  for(const b of [null,[],{approved:true},{owner:'client'},{generation:1},{authorization:reference()},{status:'ready'},{serviceOrigin:'http://127.0.0.1:1'}])assert.equal((await x.post(path,b)).status,400);
  assert.equal((await x.post(path,{}, {...x.headers,'content-type':'text/plain'})).status,415);assert.equal((await x.post(path,'{')).status,400);assert.equal((await x.post(path,'x'.repeat(9000))).status,413);
 }
 assert.equal((await x.post('/api/run-control/enable')).status,409);assert.equal((await x.view()).formalEnabled,false);assert.equal(x.arrivals.length,0);
});
test('08 显式模拟开启与全流程停止，旧入口共用持久开关，配置改变关闭',async t=>{
 const x=await fixture(t);reconfigureStopped(x.app.store,{...x.app.store.config(),confirmed:true,runCalls:10,dailyCalls:10});
 let r=await x.post('/api/run-control/enable');assert.equal(r.status,200,await r.clone().text());assert.equal((await x.view()).controlledEnabled,true);
 r=await x.post('/api/discovery/create',{market:'DE'});assert.equal(r.status,200);const search=(await r.json()).run;
 r=await x.post('/api/discovery/step',{runId:search.id});assert.equal(r.status,200,await r.clone().text());assert.equal((await x.app.writing.demoMail('en')).checks.at(-1).status,'ready');
 const draft=x.app.writing.list()[0];r=await x.post('/api/submission/submit',{draftId:draft.id});assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).intents[0].status,'sent');assert.equal(x.arrivals.filter(a=>a.method==='POST').length,1);
 r=await x.post('/api/run-control/stop');assert.equal(r.status,200);assert.equal((await x.view()).controlledEnabled,false);const count=x.arrivals.length;
 r=await x.post('/api/discovery/step',{runId:search.id});assert.equal(r.status,409);await assert.rejects(x.app.discovery.step(search.id));assert.equal(x.arrivals.length,count);
 r=await x.post('/api/submission/controlled-switch',{enabled:true});assert.equal(r.status,200);assert.equal((await x.view()).controlledEnabled,true);await x.post('/api/run-control/recover');
 reconfigureStopped(x.app.store,{...x.app.store.config(),time:'11:20'});assert.equal((await x.view()).controlledEnabled,false);assert.equal(x.app.store.enabled(),false);
});
test('08 模拟read与send缺一不能开启，撤权关闭，正式出口始终拒绝',async t=>{
 const x=await fixture(t);reconfigureStopped(x.app.store,{...x.app.store.config(),confirmed:true});for(const p of [[],['read'],['send']]){x.setPermissions(p);const r=await x.post('/api/run-control/enable');assert.equal(r.status,403);assert.equal((await x.view()).controlledEnabled,false);}
 x.setPermissions(['read','send']);assert.equal((await x.post('/api/run-control/enable')).status,200);x.setPermissions(['read']);assert.equal((await x.view()).controlledEnabled,true);assert.equal((await x.post('/api/run-control/enable')).status,403);assert.equal((await x.view()).controlledEnabled,false);assert.equal(x.arrivals.length,0);
 const formal=await fixture(t,{controlled:false});reconfigureStopped(formal.app.store,{...formal.app.store.config(),confirmed:true});assert.equal((await formal.post('/api/run-control/enable')).status,403);assert.equal((await formal.post('/api/enable')).status,403);assert.equal((await formal.view()).formalEnabled,false);
});
test('08 四页任务模块承接真实运行控制且内部授权字段不公开',async t=>{
 const x=await fixture(t),html=await(await fetch(x.origin)).text(),js=readFileSync(new URL('../public/views/tasks-view.js',import.meta.url),'utf8');
 assert.match(html,/id="view-tasks"/);assert.match(js,/adapter\./);assert.doesNotMatch(js,/innerHTML|insertAdjacentHTML|document\.write|fetch\s*\(/);
 const publicValue=JSON.stringify(await x.view());for(const key of ['owner','pid','configDigest','authorizationValue','inputDigest'])assert.ok(!publicValue.includes('"'+key+'"'),key);
 assert.equal((await fetch(x.origin+'/views/tasks-view.js')).status,200);
});

test('08 跨日有效运行投影与实际门禁一致，允许显式重开而不刷新单次预算身份',async t=>{
 const x=await fixture(t);let now=new Date('2026-11-30T08:00:00Z');x.app.control.clock=()=>now;reconfigureStopped(x.app.store,{...x.app.store.config(),confirmed:true,timezone:'UTC'});assert.equal((await x.post('/api/run-control/enable')).status,200);const before=await x.view();assert.equal(before.effectiveEnabled,true);assert.equal(before.enableAvailable,false);now=new Date('2026-12-03T08:00:00Z');const changed=await x.view();assert.equal(changed.effectiveEnabled,false);assert.equal(changed.reopenRequired,true);assert.equal(changed.enableAvailable,true);assert.match(changed.statusLabel,/重新开启/);assert.equal((await x.post('/api/run-control/enable')).status,200);const after=await x.view();assert.equal(after.run.id,before.run.id);assert.ok(after.run.generation>before.run.generation);assert.equal(after.budget.runUsed,before.budget.runUsed);assert.equal(after.effectiveEnabled,true);
});
