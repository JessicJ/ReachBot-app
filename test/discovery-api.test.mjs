import {reconfigureStopped} from './control-helper.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/server.mjs';
import {activateApp,controlledAppOptions} from './control-helper.mjs';

test('媒体发现实际HTTP：客户端不能提供模式、确认位、URL或审查；同源/CSRF/体积保护与持久回读',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'domore-discovery-api-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));let app=createApp({projectId:'isolated-test-project',...controlledAppOptions,dataPath:join(dir,'state.sqlite')});await app.listen();await activateApp(app);let origin=`http://127.0.0.1:${app.server.address().port}`;let state=await(await fetch(origin+'/api/state')).json();let headers={origin,'content-type':'application/json','x-csrf-token':state.csrf};
 const post=(action,body,h=headers)=>fetch(origin+'/api/discovery/'+action,{method:'POST',headers:h,body:JSON.stringify(body)});
 assert.equal((await fetch(origin+'/api/discovery')).status,403);
 assert.equal((await fetch(origin+'/api/discovery',{headers:{...headers,origin:'https://outside.test'}})).status,403);
 for(const body of [{market:'DE',mode:'formal'},{market:'DE',confirmed:true},{market:'DE',approved:true},{market:'DE',review:{}},{market:'DE',url:'https://outside.test/'},[],null])assert.equal((await post('create',body)).status,400);
 assert.equal((await post('create',{market:'DE'},{...headers,origin:'https://outside.test'})).status,403);
 assert.equal((await post('create',{market:'x'.repeat(9000)})).status,413);
 assert.equal((await post('create',{market:'JP'})).status,400);
 let response=await post('create',{market:'DE'});assert.equal(response.status,200);let run=(await response.json()).run;assert.equal(run.mode,'simulation');assert.equal(run.configSnapshot.confirmed,true);assert.equal(run.market,'DE');
 response=await post('step',{runId:run.id});assert.equal(response.status,200);run=(await response.json()).run;assert.equal(run.requestCount,1);assert.ok(run.records.length>=8);assert.equal(run.newCount,run.records.length);
 assert.ok(run.records.some(x=>x.decision.status==='eligible'));assert.ok(run.records.some(x=>x.decision.purpose==='ambiguous'));for(const purpose of ['advertising','support','refused','paid_only'])assert.ok(run.records.some(x=>x.decision.purpose===purpose&&x.decision.skipReason));
 assert.equal((await post('step',{runId:run.id,approved:true})).status,400);assert.equal((await post('step',{runId:'missing'})).status,404);
 for(let i=0;i<3;i++)run=(await(await post('step',{runId:run.id})).json()).run;assert.equal(run.status,'completed');assert.equal(run.requestCount,4);assert.equal(run.round,1);
 const before=JSON.parse(JSON.stringify(run));const records=(await(await fetch(origin+'/api/discovery',{headers})).json()).runs;assert.deepEqual(records[0],before);assert.equal((await(await fetch(origin+'/api/state')).json()).formalEnabled,false);
 const html=await(await fetch(origin)).text();assert.match(html,/id="view-tasks"/);const tasks=readFileSync(new URL('../public/views/tasks-view.js',import.meta.url),'utf8');assert.match(tasks,/textContent/);assert.doesNotMatch(tasks,/innerHTML|insertAdjacentHTML|document\.write/);assert.equal((await fetch(origin+'/views/tasks-view.js')).status,200);
 await app.close();app=createApp({projectId:'isolated-test-project',...controlledAppOptions,dataPath:join(dir,'state.sqlite')});await app.listen();await activateApp(app);origin=`http://127.0.0.1:${app.server.address().port}`;state=await(await fetch(origin+'/api/state')).json();headers={origin,'content-type':'application/json','x-csrf-token':state.csrf};assert.deepEqual((await(await fetch(origin+'/api/discovery',{headers})).json()).runs[0],before);assert.equal((await fetch(origin+'/api/enable',{method:'POST',headers,body:'{}'})).status,403);await app.close();
});

test('媒体API显式新预算窗口从原位置继续；旧窗口与累计消耗保留，不能客户端扩额',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'domore-discovery-windows-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const app=createApp({projectId:'isolated-test-project',...controlledAppOptions,dataPath:join(dir,'state.sqlite')});reconfigureStopped(app.store,{...app.store.config(),searchRequests:1});await app.listen();await activateApp(app);t.after(()=>app.close());const origin=`http://127.0.0.1:${app.server.address().port}`,state=await(await fetch(origin+'/api/state')).json(),headers={origin,'content-type':'application/json','x-csrf-token':state.csrf};const post=(action,body)=>fetch(origin+'/api/discovery/'+action,{method:'POST',headers,body:JSON.stringify(body)});let run=(await(await post('create',{market:'DE'})).json()).run;run=(await(await post('step',{runId:run.id})).json()).run;run=(await(await post('step',{runId:run.id})).json()).run;assert.equal(run.pauseReason,'requests');assert.equal(run.keywordIndex,1);assert.equal(run.requestCount,1);const firstWindow=run.window.id;assert.equal((await post('resume',{runId:run.id,searchRequests:100})).status,400);run=(await(await post('resume',{runId:run.id})).json()).run;assert.equal(run.keywordIndex,1);assert.equal(run.requestCount,1);assert.equal(run.window.requestCount,0);assert.equal(run.windows[0].id,firstWindow);assert.equal(run.windows[0].requestCount,1);assert.equal(run.windows[0].closeReason,'requests');assert.equal((await post('resume',{runId:run.id})).status,409);run=(await(await post('step',{runId:run.id})).json()).run;assert.equal(run.keywordIndex,2);assert.equal(run.requestCount,2);assert.equal(run.newCount,8);assert.notEqual(run.requests[0].query,run.requests[1].query);assert.equal(run.records.length,8);assert.equal((await(await fetch(origin+'/api/state')).json()).formalEnabled,false);
});
