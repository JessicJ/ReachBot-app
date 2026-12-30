import test from 'node:test';
import assert from 'node:assert/strict';
import {createAutomaticUpdate} from '../public/components/page-reload.js';
import {createWorkbenchAdapter} from '../public/core/adapter.js';
import {defaults} from '../src/config.mjs';

function fixture(){
 const state={currentProjectId:'project',projectEpoch:0,trusted:true,loading:false,saving:false,reading:0};
 const calls=[];let dirty=false,blocked=false,changed=true;
 const adapter={state,readEntryUpdate:async()=>changed,persistUiState:()=>calls.push('persist')};
 const controller=createAutomaticUpdate({adapter,hasDraft:()=>dirty,blocked:()=>blocked,reload:()=>calls.push('reload'),onChange:()=>calls.push('pending')});
 return {state,calls,adapter,controller,set dirty(value){dirty=value},set blocked(value){blocked=value},set changed(value){changed=value}};
}
test('automatic update preserves drafts and waits for save, read and modal completion',async()=>{
 for(const key of ['loading','saving','reading','dirty','blocked']){
  const x=fixture();if(key in x.state)x.state[key]=true;else x[key]=true;
  await x.controller.check();assert.deepEqual(x.calls,['pending']);assert.equal(x.controller.pending,true);
  if(key in x.state)x.state[key]=false;else x[key]=false;
  await x.controller.check();assert.deepEqual(x.calls,['pending','persist','reload']);
  await x.controller.check();assert.equal(x.calls.length,3);
 }
});
test('polling does not overlap and rejects a late result for another project',async()=>{
 const x=fixture();let finish,calls=0;
 x.adapter.readEntryUpdate=()=>{calls++;return new Promise(resolve=>finish=resolve)};
 const pending=x.controller.check();await x.controller.check();assert.equal(calls,1);
 x.state.projectEpoch++;finish(true);await pending;assert.deepEqual(x.calls,[]);
});
test('unavailable services do not reload and a later poll recovers',async()=>{
 const x=fixture();x.adapter.readEntryUpdate=async()=>{throw Error('restarting')};await x.controller.check();assert.deepEqual(x.calls,[]);
 x.adapter.readEntryUpdate=async()=>true;await x.controller.check();assert.deepEqual(x.calls,['pending','persist','reload']);
});
const response=value=>({ok:true,json:async()=>structuredClone(value)});
function session(id='old',csrf='old-csrf'){
 return {projectId:'project',productId:'default',entryInstanceId:id,csrf,config:defaults(),configVersion:1,product:{id:'default',version:3,name:'Original',siteUrl:'https://example.com'},library:{revision:7,assets:[]},snapshotAt:'2026-12-15T00:00:00Z'};
}
test('source update refreshes only csrf and retains draft version and configuration baseline',async()=>{
 const calls=[];let id='old';
 const adapter=createWorkbenchAdapter({storage:null,location:{href:'http://local/?projectId=project'},fetch:async(path,options)=>{
  calls.push({path,options});if(path==='/__project-entry')return response({projectId:'project',instanceId:id});
  const state=session(id,id+'-csrf');if(id==='new'){state.configVersion=9;state.product.version=12;state.library.revision=99;}return response(state);
 }});
 await adapter.refresh();const raw=adapter.state.raw,baseline=adapter.getConfigBaseline();id='new';
 assert.equal(await adapter.readEntryUpdate(),true);assert.equal(adapter.state.raw,raw);assert.equal(raw.csrf,'new-csrf');
 assert.equal(raw.product.version,3);assert.equal(raw.library.revision,7);assert.deepEqual(adapter.getConfigBaseline(),baseline);
 await adapter.refresh();assert.equal(await adapter.readEntryUpdate(),true,'ordinary refresh must retain the page instance');
});
test('write preflight gets a restart lease and sends exactly one POST with fresh csrf',async()=>{
 let id='old';const calls=[];
 const adapter=createWorkbenchAdapter({storage:null,location:{href:'http://local/?projectId=project'},fetch:async(path,options)=>{
  calls.push({path,options});if(path==='/__project-entry')return response({projectId:'project',instanceId:id});
  if(options?.method==='POST')return response({ok:true});return response(session(id,id+'-csrf'));
 }});
 await adapter.refresh();id='new';await adapter.gmailAction('disconnect');
 const posts=calls.filter(c=>c.options?.method==='POST');assert.equal(posts.length,1);assert.equal(posts[0].options.headers['x-csrf-token'],'new-csrf');
 assert.equal(calls.find(c=>c.path==='/__project-entry').options.headers['x-entry-write'],'1');
});
test('wrong product token response cannot replace csrf or send a write',async()=>{
 let id='old';const calls=[];
 const adapter=createWorkbenchAdapter({storage:null,location:{href:'http://local/?projectId=project'},fetch:async(path,options)=>{
  calls.push({path,options});if(path==='/__project-entry')return response({projectId:'project',instanceId:id});
  const state=session(id);if(id==='new')state.productId='other';return response(state);
 }});
 await adapter.refresh();id='new';await assert.rejects(adapter.gmailAction('disconnect'));
 assert.equal(adapter.state.raw.csrf,'old-csrf');assert.equal(calls.filter(c=>c.options?.method==='POST').length,0);assert.equal(adapter.state.saving,false);
});

test('source restart gate protects pending ticks and background authorization without a browser request',async t=>{
 const {createApp}=await import('../src/server.mjs');
 const {mkdtempSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const dir=mkdtempSync(join(tmpdir(),'restart-gate-'));
 const app=createApp({projectId:'source-update',dataPath:join(dir,'state.sqlite')});
 const gate=Promise.withResolvers();
 t.after(async()=>{gate.resolve();await app.close();rmSync(dir,{recursive:true,force:true})});
 assert.equal(app.restartIdle(),true);
 app.mail.tick=()=>gate.promise;
 const work=app.tick();
 assert.equal(app.restartIdle(),false);
 gate.resolve();await work;
 assert.equal(app.restartIdle(),true);
 app.gmail.exchanging=true;assert.equal(app.restartIdle(),false);
 app.gmail.exchanging=false;assert.equal(app.restartIdle(),true);
 app.library.collecting=true;assert.equal(app.restartIdle(),false);
 app.library.collecting=false;app.briefs.running=true;assert.equal(app.restartIdle(),false);
 app.briefs.running=false;assert.equal(app.restartIdle(),true);
});

test('a paused capture and generation share one renewable operation through the final readback',async()=>{
 const requests=[];let stage=0,instance='old';
 const adapter=createWorkbenchAdapter({storage:null,location:{href:'http://local/?projectId=project'},fetch:async(path,options)=>{
  requests.push({path,headers:options.headers});
  if(path==='/__project-entry')return response({projectId:'project',instanceId:instance});
  if(path==='/api/library/collect'){stage=1;return response({version:4})}
  if(path==='/api/library/generate'){stage=2;return response({id:10})}
  const value=session(instance,instance+'-csrf');
  value.library.site={version:4};if(stage===2)value.library.draft={id:10};
  return response(value);
 }});
 await adapter.refresh();
 const finish=adapter.beginEntryOperation();
 await adapter.collectWebsite();
 assert.equal(adapter.state.entryBusy,true);
 const id=requests.find(r=>r.headers['x-entry-write']).headers['x-entry-operation'];
 assert.ok(id);await adapter.readEntryUpdate();assert.equal(requests.at(-1).headers['x-entry-operation'],id);
 // Simulate suspension past the abandoned-client timeout, followed by a replacement.
 instance='new';
 await adapter.generateLibrary('zh-CN');
 assert.equal(requests.at(-1).path,'/api/channel-state');
 assert.equal(requests.filter(r=>r.headers['x-entry-finished']).length,0);
 finish();
 assert.equal(requests.at(-1).headers['x-entry-finished'],id);
 assert.equal(adapter.state.entryBusy,false);
 assert.deepEqual(requests.filter(r=>r.headers['x-entry-write']).map(r=>r.headers['x-entry-operation']),[id,id]);
 assert.deepEqual(requests.filter(r=>r.path.startsWith('/api/library/')).map(r=>r.headers['x-csrf-token']),['old-csrf','new-csrf']);
});
