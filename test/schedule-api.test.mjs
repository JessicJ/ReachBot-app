import {reconfigureStopped} from './control-helper.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/server.mjs';
import {appRoot,loadAcceptanceModules,startAcceptanceService} from '../scripts/controlled-acceptance.mjs';

async function fixture(t){
 const directory=mkdtempSync(join(tmpdir(),'schedule-api-'));
 const modules=await loadAcceptanceModules();
 const service=await startAcceptanceService(modules);
 let now=new Date('2026-11-28T12:00:00Z');
 const clock=()=>now;
 const app=createApp({projectId:'isolated-test-project',dataPath:join(directory,'state.sqlite'),submissionOptions:{mode:'controlled',serviceOrigin:service.origin,authorization:()=>({kind:'controlled-reference',permissions:['read','send']}),clock},runControlOptions:{clock}});
 await app.listen();
 t.after(async()=>{await app.close();await service.close();rmSync(directory,{recursive:true,force:true});});
 const origin=`http://127.0.0.1:${app.server.address().port}`;
 const state=await(await fetch(origin+'/api/state')).json();
 const headers={origin,'content-type':'application/json','x-csrf-token':state.csrf};
 const post=(path,body={},customHeaders=headers)=>fetch(origin+path,{method:'POST',headers:customHeaders,body:JSON.stringify(body)});
 reconfigureStopped(app.store,{...state.config,confirmed:true,timezone:'UTC',time:'12:00'});
 return {app,service,origin,headers,post,setNow:value=>{now=new Date(value);}};
}

test('计划公开入口使用真实业务与日报，提交后并发触发只执行一次',async t=>{
 const x=await fixture(t);
 assert.equal((await fetch(x.origin+'/api/schedule')).status,403);
 assert.equal((await x.post('/api/schedule/tick',{}, {...x.headers,origin:'https://outside.test'})).status,403);
 assert.equal((await x.post('/api/schedule/tick',{status:'passed'})).status,400);
 assert.equal((await(await x.post('/api/schedule/tick')).json()).triggered,false);
 await x.post('/api/run-control/enable');
 const draft=await x.app.writing.demoMail('en');
 assert.equal(draft.checks.at(-1).status,'ready');
 const responses=await Promise.all([x.post('/api/schedule/tick'),x.post('/api/schedule/tick')]);
 assert.deepEqual(responses.map(response=>response.status),[200,200]);
 const results=await Promise.all(responses.map(response=>response.json()));
 assert.equal(results.filter(result=>result.triggered).length,1);
 assert.equal(x.service.arrivals.filter(arrival=>arrival.method==='POST').length,1);
 assert.equal(x.app.store.db.prepare('SELECT count(*) n FROM triggers').get().n,1);
 assert.equal(x.app.store.db.prepare('SELECT count(*) n FROM daily_reports').get().n,1);
 const execution=x.app.schedule.view().execution;
 assert.equal(execution.status,'completed');
 const report=x.app.dailyReport.get(execution.result.reportId);
 assert.equal(report.deliveries.length,1);
 assert.equal(report.deliveries[0].intentId,execution.result.submitted[0].id);
 assert.equal(report.replies.zeroConfirmed,true);
 assert.equal((await x.post('/api/enable')).status,403);
});

test('缺计划绑定端口拒绝绑定，错时与停止不创建触发记录',async t=>{
 const x=await fixture(t);
 await x.post('/api/run-control/enable');
 assert.equal((await x.post('/api/schedule/bind')).status,409);
 assert.equal(x.app.control.read().schedule.status,'unknown');
 x.setNow('2026-11-28T12:01:00Z');
 assert.equal((await(await x.post('/api/schedule/tick')).json()).triggered,false);
 await x.post('/api/run-control/stop');
 x.setNow('2026-11-28T12:00:00Z');
 assert.equal((await(await x.post('/api/schedule/tick')).json()).triggered,false);
 assert.equal(x.app.store.db.prepare('SELECT count(*) n FROM triggers').get().n,0);
 assert.equal(x.service.arrivals.length,0);
});

test('仅接受匹配配置的同日计划时刻，允许五分钟启动延迟并保持去重',async t=>{
 const x=await fixture(t);
 assert.equal((await x.post('/api/run-control/enable')).status,200);
 const scheduledFor='2026-11-28T12:00:00.000Z';
 const delayed=()=>x.post('/api/schedule/tick',{scheduledFor});
 x.setNow('2026-11-28T11:59:59Z');
 assert.equal((await(await delayed()).json()).triggered,false);
 assert.equal((await x.post('/api/schedule/tick',{scheduledFor:'2026-11-28T12:00:01.000Z'})).status,400);
 x.setNow('2026-11-28T12:05:00.001Z');
 assert.equal((await(await delayed()).json()).triggered,false);
 assert.equal(x.app.store.db.prepare('SELECT count(*) n FROM triggers').get().n,0);
 x.setNow('2026-11-28T12:05:00Z');
 assert.equal((await(await x.post('/api/schedule/tick')).json()).triggered,false);
 const accepted=await(await delayed()).json();
 assert.equal(accepted.triggered,true);
 assert.equal(accepted.schedule.execution.scheduledFor,scheduledFor);
 assert.equal((await(await delayed()).json()).triggered,false);
 assert.equal(x.app.store.db.prepare('SELECT count(*) n FROM triggers').get().n,1);
});

test('计划业务失败保留未知执行记录，重复到点不重放',async t=>{
 const x=await fixture(t);
 await x.post('/api/run-control/enable');
 x.app.dailyReport.hooks.afterPending=()=>{throw Error('isolated report failure');};
 assert.equal((await x.post('/api/schedule/tick')).status,500);
 assert.equal(x.app.schedule.view().execution.status,'unknown');
 assert.equal((await(await x.post('/api/schedule/tick')).json()).triggered,false);
 assert.equal(x.app.store.db.prepare('SELECT count(*) n FROM daily_report_attempts').get().n,1);
});

test('停止并开启新代次后，旧计划不能借用新代次提交下一份稿件',async t=>{
 const x=await fixture(t);
 await x.post('/api/run-control/enable');
 const first=await x.app.writing.demoMail('en');
 const second=await x.app.writing.demoMail('de');
 assert.notEqual(first.id,second.id);
 let unlock,reached;
 const deferred=new Promise(resolve=>{unlock=resolve;});
 const responseReceived=new Promise(resolve=>{reached=resolve;});
 x.app.submission.hooks.afterResponse=()=>{
  reached();
  return deferred;
 };
 const oldTick=x.post('/api/schedule/tick');
 try{
  await Promise.race([responseReceived,oldTick.then(response=>{throw Error('计划过早结束：'+response.status);})]);
  assert.equal((await x.post('/api/run-control/stop')).status,200);
  assert.equal((await x.post('/api/run-control/enable')).status,200);
  delete x.app.submission.hooks.afterResponse;
  assert.equal((await x.post('/api/run-control/recover')).status,200);
 }finally{
  unlock();
 }
 assert.equal((await oldTick).status,409);
 assert.equal(x.service.arrivals.filter(arrival=>arrival.method==='POST').length,1);
 assert.equal(x.app.schedule.view().execution.status,'unknown');
 assert.equal(x.app.store.db.prepare('SELECT count(*) n FROM daily_reports').get().n,0);
});

test('进程在预留后退出，接管将旧计划标为未知并保留同日去重',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'schedule-crash-'));
 const dataPath=join(directory,'state.sqlite');
 const service=await startAcceptanceService(await loadAcceptanceModules());
 const child=fork(new URL('../scripts/controlled-runtime-service.mjs',import.meta.url),
  [appRoot,dataPath,service.origin,'2026-11-28T12:00:00Z','after-intent'],{stdio:['ignore','ignore','ignore','ipc']});
 t.after(async()=>{
  if(child.exitCode===null&&child.signalCode===null){
   const done=once(child,'exit');
   child.kill();
   await done;
  }
  await service.close();
  rmSync(directory,{recursive:true,force:true});
 });
 const [{port}]=await once(child,'message',{signal:AbortSignal.timeout(8000)});
 const origin='http://127.0.0.1:'+port;
 const state=await fetch(origin+'/api/state').then(res=>res.json());
 const headers={origin,'content-type':'application/json','x-csrf-token':state.csrf};
 const post=(path,body={})=>fetch(origin+path,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
 assert.equal((await post('/api/config',{config:{...state.config,confirmed:true,timezone:'UTC',time:'12:00'},expectedVersion:state.configVersion})).status,200);
 assert.equal((await post('/api/run-control/enable')).status,200);
 assert.equal((await post('/api/local-writing/demo',{variant:'mail-en'})).status,200);
 const stopped=once(child,'exit');
 await assert.rejects(post('/api/schedule/tick'));
 assert.deepEqual(await stopped,[42,null]);
 const clock=()=>new Date('2026-11-28T12:00:00Z');
 const app=createApp({projectId:'isolated-controlled-runtime',dataPath,submissionOptions:{mode:'controlled',serviceOrigin:service.origin,
  authorization:()=>({kind:'controlled-reference',permissions:['read','send']}),clock}});
 await app.listen();
 try{
  assert.equal(app.schedule.view().execution.status,'started');
  app.control.enable({explicit:true});
  assert.equal(app.schedule.view().execution.status,'unknown');
  assert.equal(app.store.db.prepare('SELECT count(*) n FROM triggers').get().n,1);
  assert.equal((await app.schedule.tick()).triggered,false);
  assert.equal(service.arrivals.filter(arrival=>arrival.method==='POST').length,0);
 }finally{
  await app.close();
 }
});
