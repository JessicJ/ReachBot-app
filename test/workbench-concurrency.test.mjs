import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {createApp} from '../src/server.mjs';
import {createWorkbenchAdapter} from '../public/core/adapter.js';
import {defaults} from '../src/config.mjs';
const deferred=()=>Promise.withResolvers();
const turn=()=>new Promise(resolve=>setImmediate(resolve));
async function until(predicate){for(let i=0;i<80;i++){if(predicate())return;await turn()}assert.fail('Expected asynchronous operation was not reached')}
const sample={positioning:'Notebook',features:'Save files',difference:'Mixed notes',audience:'Writers',scenarios:'Research',evidence:'Save files',keywords:'notes, research',copies:['zh-CN','en','ja','de'].map(language=>({language,tagline:'Notes',short:'Save files',long:'Save files for research.'}))};

test('real workbench keeps uploads, settings and channel search independent of an unfinished brief',async t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'workbench-concurrent-')));mkdirSync(join(root,'.mah-project'));writeFileSync(join(root,'.mah-project/project.json'),JSON.stringify({project_id:'parallel'}));
 const started=deferred(),finish=deferred();let id,submits=0;
 const app=createApp({projectId:'parallel',projectRoot:root,dataPath:join(root,'data.sqlite'),mahOptions:{run:async args=>{
  if(args[1]==='submit'){id=args[args.indexOf('--task-id')+1];submits++;return {ok:true,task_id:id}}
  if(args[1]==='show'){started.resolve();await finish.promise;return {ok:true,task:{task_id:id,status:'completed'}}}
  return {ok:true,metadata:{task_id:id,status:'completed',last_request_id:'final'},project_identity:{canonical_root:root},streamMessages:[{message_type:'task_result',meta:{scoped_task_id:id},response:{request_id:'final',status:'completed',summary:JSON.stringify(sample)}}]};
 }},liveOptions:{planner:async()=>[{market:'US',query:'research notes',reason:'Research'}],search:async()=>[]},libraryOptions:{lookup:async()=>[{address:'93.184.215.14',family:4}],request:(_url,_opts,callback)=>{const req=new EventEmitter();req.end=()=>{const res=Readable.from([Buffer.from('<body>Save files for research.</body>')]);res.statusCode=200;res.headers={'content-type':'text/html'};res.on('close',()=>req.emit('close'));callback(res)};return req}}});
 const origin='http://127.0.0.1:'+(await app.listen()).port;
 t.after(async()=>{finish.resolve();await app.close();rmSync(root,{recursive:true,force:true})});
 const connect=async()=>{const a=createWorkbenchAdapter({storage:null,location:{href:origin+'/?projectId=parallel'},fetch:(path,o)=>fetch(origin+path,{...o,headers:{...o.headers,origin}})});await a.refresh();return a};
 const a=await connect(),b=await connect(),work=a.syncLibrary('en');await started.promise;
 assert.equal(a.state.saving,true);assert.equal(a.canWrite('/api/library/upload'),true);assert.equal(a.isBusy('/api/library/sync',{}),true);
 await assert.rejects(a.syncLibrary('en'),{code:'ACTION_BUSY'});
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9XsAAAAASUVORK5CYII=','base64');
 await a.addAsset(new File([png],'parallel.png',{type:'image/png'}));assert.equal(a.state.raw.library.assets.length,1);
 await a.saveProjectSettings({timezone:'UTC'});assert.equal(a.state.raw.config.timezone,'UTC');
 await a.liveAction('search',{query:'research notes',market:'US',expectedVersion:a.state.raw.live.version});
 assert.equal(a.state.raw.live.lastRun.status,'completed');assert.equal(a.state.saving,true);assert.equal(a.state.raw.library.generating,true);
 const old=b.state.raw.product;await assert.rejects(b.updateProduct({name:old.name,domain:old.domain,audience:old.audience,signature:old.signature,siteUrl:'https://different.example/',expectedVersion:old.version}),error=>['ACTION_BUSY','BRIEF_CONFLICT'].includes(error.code));
 assert.equal(app.products.get('default').siteUrl,old.siteUrl);
 finish.resolve();await work;assert.equal(a.state.saving,false);assert.equal(a.state.raw.library.draft.content.positioning,'Notebook');assert.equal(a.state.raw.library.assets.length,1);assert.equal(a.state.raw.config.timezone,'UTC');assert.equal(submits,1);
});

function fake(){
 const loc={href:'https://local.example/?projectId=parallel'};
 const raw={projectId:'parallel',productId:'default',product:{id:'default',name:'Product',siteUrl:'https://product.example/',domain:'Notes',audience:'Teams',signature:'Team',version:1},products:[],config:defaults(),configVersion:1,csrf:'fixture-csrf',snapshotAt:'2026-12-15T12:00:00Z',library:{site:null,history:[],assets:[],revision:0,monitor:{enabled:false}},live:{version:1,candidates:[],schedule:{}},mail:{outreach:{drafts:[]}}};
 const f={raw,posts:[],gets:[],controlled:false,loc};
 f.adapter=createWorkbenchAdapter({storage:null,location:loc,fetch:async(path,options={})=>{
  if(options.method==='POST'){const gate=deferred();f.posts.push({path,body:JSON.parse(options.body),gate});return gate.promise}
  assert.equal(path,'/api/channel-state');if(!f.controlled)return Response.json(structuredClone(f.raw));const gate=deferred();f.gets.push(gate);return gate.promise;
 }});
 f.read=(index=0)=>f.gets[index].resolve(Response.json(structuredClone(f.raw)));
 return f;
}
test('out-of-order independent writes serialize authenticated readbacks and keep aggregate saving accurate',async()=>{
 const f=fake(),a=f.adapter;await a.refresh();f.controlled=true;
 const one=a.liveAction('save',{id:'one',expectedVersion:1,draft:'first',entryUrl:'',status:'pending'});const two=a.liveAction('save',{id:'two',expectedVersion:1,draft:'second',entryUrl:'',status:'pending'});
 await until(()=>f.posts.length===2);assert.equal(a.isBusy('/api/live/save',{id:'one'}),true);assert.equal(a.canWrite('/api/live/save',{id:'three'}),true);
 await assert.rejects(a.liveAction('save',{id:'one',expectedVersion:1}),{code:'ACTION_BUSY'});
 f.posts[1].gate.resolve(Response.json({ok:true}));await until(()=>f.gets.length===1);f.posts[0].gate.resolve(Response.json({ok:true}));await turn();assert.equal(f.gets.length,1);
 f.raw.live.version=2;f.read(0);await two;assert.equal(a.state.raw.live.version,2);assert.equal(a.state.saving,true);await until(()=>f.gets.length===2);f.raw.live.version=3;f.read(1);await one;assert.equal(a.state.raw.live.version,3);assert.equal(a.state.saving,false);assert.equal(a.state.readFailed,false);
});
test('failed write readback cannot report success or replace trusted state with an unknown response',async()=>{
 const f=fake(),a=f.adapter;await a.refresh();f.controlled=true;
 const work=a.liveAction('save',{id:'one',expectedVersion:1});const result=work.then(()=>({ok:true}),error=>({error}));await until(()=>f.posts.length===1);f.posts[0].gate.resolve(Response.json({ok:true}));await until(()=>f.gets.length===1);f.gets[0].reject(Error('read failed'));
 // Failure reconciliation may make another authenticated read. Keep it failed as well.
 for(let i=0;i<10;i++){await turn();for(const gate of f.gets)gate.reject(Error('read failed'))}
 const out=await result;assert.equal(out.ok,undefined);assert.ok(out.error);assert.equal(a.state.saving,false);assert.equal(a.state.raw.product.name,'Product');
});
test('late writes from the old product cannot pollute a newly selected product',async()=>{
 const f=fake(),a=f.adapter;await a.refresh();const work=a.liveAction('save',{id:'one',expectedVersion:1});const settled=work.catch(error=>error);await until(()=>f.posts.length===1);
 f.loc.href='https://local.example/?projectId=parallel&productId=second';f.raw={...f.raw,productId:'second',product:{...f.raw.product,id:'second',name:'Second product'}};await a.refresh();
 f.posts[0].gate.resolve(Response.json({ok:true}));const error=await settled;assert.ok(error instanceof Error);assert.equal(a.state.raw.productId,'second');assert.equal(a.state.raw.product.name,'Second product');assert.equal(a.state.saving,false);
});

test('only the affected candidate, attachments and account are protected during mail operations',async()=>{
 const f=fake(),a=f.adapter;await a.refresh();
 const sending=a.mailAction('send',{candidateId:'lead',assetIds:['image']});
 await until(()=>f.posts.length===1);
 for(const [path,body] of [
  ['/api/mail/prepare',{candidateId:'lead'}],['/api/live/save',{id:'lead'}],
  ['/api/mail/authorize',{items:[{candidateId:'other'},{candidateId:'lead'}]}],
  ['/api/library/remove',{id:'image'}],['/api/gmail/disconnect',{}]
 ])assert.equal(a.canWrite(path,body),false,path);
 await assert.rejects(a.mailAction('send',{candidateId:'lead'}),{code:'ACTION_BUSY'});
 assert.equal(f.posts.length,1);
 for(const [path,body] of [
  ['/api/mail/prepare',{candidateId:'other'}],['/api/library/remove',{id:'other'}],
  ['/api/mail/stop',{}],['/api/mail/block',{candidateId:'lead'}],['/api/mail/revoke',{id:'job'}],
  ['/api/library/upload',{}],['/api/live/search',{}]
 ])assert.equal(a.canWrite(path,body),true,path);
 f.posts[0].gate.resolve(Response.json({ok:true}));await sending;
 assert.equal(a.canWrite('/api/library/remove',{id:'image'}),true);
 assert.equal(a.canWrite('/api/gmail/disconnect'),true);
});

test('one failed readback cannot release a different operation or poison its later readback',async()=>{
 const f=fake(),a=f.adapter;await a.refresh();f.controlled=true;
 const first=a.liveAction('save',{id:'one'}),second=a.liveAction('save',{id:'two'});
 const rejected=assert.rejects(first,{code:'READBACK_FAILED'});
 f.posts[0].gate.resolve(Response.json({ok:true}));await until(()=>f.gets.length===1);
 f.posts[1].gate.resolve(Response.json({ok:true}));f.gets[0].reject(Error('offline'));
 await rejected;assert.equal(a.state.saving,true);assert.equal(a.isBusy('/api/live/save',{id:'two'}),true);
 await until(()=>f.gets.length===2);f.raw.live.version=4;f.read(1);await second;
 assert.equal(a.state.raw.live.version,4);assert.equal(a.state.readFailed,false);assert.equal(a.state.saving,false);
});
