import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {createApp} from '../src/server.mjs';
const sample={positioning:'Notebook',features:'Save files',difference:'Mixed notes',audience:'Writers',scenarios:'Research',evidence:'Save files',keywords:'notes, research',copies:['zh-CN','en','ja','de'].map(language=>({language,tagline:'Notes',short:'Save files',long:'Save files for research.'}))};
function fixture(t){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'brief-sync-')));mkdirSync(join(root,'.mah-project'));writeFileSync(join(root,'.mah-project/project.json'),JSON.stringify({project_id:'sync-test'}));
 const f={app:null,status:'waiting_for_user',submits:[],shows:[],pages:0};
 const run=async(args,{cwd})=>{
  assert.equal(cwd,root);
  if(args[1]==='submit'){
   const id=args[args.indexOf('--task-id')+1];assert.ok(args.includes('--no-write'));assert.match(readFileSync(args[args.indexOf('--description-file')+1],'utf8'),/Save files for research/);f.submits.push(id);return {ok:true,task_id:id};
  }
  const id=args[2];assert.equal(id,f.submits[0]);
  if(args[1]==='show'){f.shows.push(id);return {ok:true,task:{task_id:id,status:f.status}}}
  assert.equal(args[1],'replay');return {ok:true,metadata:{task_id:id,status:'completed',last_request_id:'final-request'},project_identity:{canonical_root:root},streamMessages:[{message_type:'task_result',meta:{scoped_task_id:id},response:{request_id:'final-request',status:'completed',summary:JSON.stringify(sample),audit:{model_id:'fixture'}}}]};
 };
 const options={projectId:'sync-test',projectRoot:root,dataPath:join(root,'state.sqlite'),mahOptions:{run},libraryOptions:{lookup:async()=>[{address:'93.184.215.14',family:4}],request:(_url,_opts,callback)=>{const req=new EventEmitter();req.end=()=>{f.pages++;const res=Readable.from([Buffer.from('<body>Save files for research.</body>')]);res.statusCode=200;res.headers={'content-type':'text/html'};res.on('close',()=>req.emit('close'));callback(res)};return req}}};
 f.open=async()=>{if(f.app)await f.app.close();f.app=createApp(options);return f.app};
 t.after(async()=>{await f.app?.close();rmSync(root,{recursive:true,force:true})});return f;
}
const sync={expectedVersion:1,revision:0,language:'en'};
test('capture and brief pending state survives reopen and recovers the original MAH task exactly once',async t=>{
 const f=fixture(t);await f.open();
 await assert.rejects(f.app.briefs.sync(sync),{code:'MAH_PENDING'});
 const pending=f.app.channelState().library;assert.equal(pending.collecting,false);assert.equal(pending.generating,true);assert.ok(pending.briefStatus);
 await assert.rejects(f.app.briefs.sync(sync),{code:'ACTION_BUSY'});
 await assert.rejects(f.app.briefs.generateDraft({...sync,sourceVersion:1}),{code:'ACTION_BUSY'});
 assert.equal(f.submits.length,1);assert.equal(f.pages,1);
 await f.open();assert.equal(f.app.channelState().library.generating,true);
 await assert.rejects(f.app.briefs.sync(sync),{code:'ACTION_BUSY'});await assert.rejects(f.app.briefs.generateDraft({...sync,sourceVersion:1}),{code:'ACTION_BUSY'});
 f.status='completed';await f.app.briefs.recover();await f.app.briefs.recover();await f.app.briefs.recover();
 assert.equal(f.submits.length,1);assert.ok(f.shows.length>=2);assert.equal(f.pages,1);
 const state=f.app.channelState().library;assert.equal(state.generating,false);assert.equal(state.collecting,false);assert.deepEqual(state.draft.content,sample);assert.equal(state.approved,null);assert.equal(f.app.store.db.prepare('SELECT count(*) n FROM product_briefs').get().n,1);
});
test('two HTTP clients cannot resubmit pending sync, collect or generate; progress requires product CSRF',async t=>{
 const f=fixture(t);await f.open();const origin='http://127.0.0.1:'+(await f.app.listen()).port;
 const state=await(await fetch(origin+'/api/channel-state')).json();
 const headers={'content-type':'application/json',origin,'x-product-id':'default','x-csrf-token':state.csrf};
 const post=async(path,body)=>{const response=await fetch(origin+'/api/library/'+path,{method:'POST',headers,body:JSON.stringify(body)});return {status:response.status,body:await response.json()}};
 assert.equal((await post('sync',sync)).body.code,'MAH_PENDING');
 for(const [path,body]of [['sync',sync],['collect',{expectedVersion:1}],['generate',{...sync,sourceVersion:1}]])assert.equal((await post(path,body)).body.code,'ACTION_BUSY');
 const all=await fetch(origin+'/api/workbench/progress',{headers});
 assert.equal(all.status,200);
 const snapshot=await all.json();
 assert.equal(snapshot.generating,true);
 assert.equal(snapshot.aiTasks[0].status,'waiting');
 assert.equal(snapshot.aiTasks[0].kind,'brief');
 assert.ok(!JSON.stringify(snapshot).includes(f.submits[0]));
 const unauth=await fetch(origin+'/api/library/progress');assert.equal(unauth.status,403);
 const progress=await fetch(origin+'/api/library/progress',{headers:{origin,'x-product-id':'default','x-csrf-token':state.csrf}});assert.equal(progress.status,200);const latest=await progress.json();assert.equal(latest.productId,'default');assert.ok(latest.library?.briefStatus??latest.briefStatus);
 assert.equal(f.submits.length,1);assert.equal(f.pages,1);
});
test('recovery rejects changed product revisions and keeps the operation for review',async t=>{
 const f=fixture(t);await f.open();await assert.rejects(f.app.briefs.sync(sync),{code:'MAH_PENDING'});
 const {id,version,...product}=f.app.products.get('default');f.app.products.save(id,{...product,name:'Changed product',expectedVersion:version});
 f.status='completed';await f.app.briefs.recover();
 assert.equal(f.app.store.db.prepare('SELECT count(*) n FROM product_briefs').get().n,0);assert.equal(f.app.channelState().library.briefStatus,'review');assert.equal(f.submits.length,1);assert.equal(f.app.channelState().library.generating,false);
});
test('legacy pending tasks without revision binding never overwrite an existing draft',async t=>{
 const f=fixture(t);await f.open();await f.app.library.collect(1);
 f.app.store.db.prepare('INSERT INTO product_briefs(source_version,approved,model,content,at) VALUES(1,0,?,?,?)').run('Existing model',JSON.stringify({...sample,positioning:'My existing edits'}),'2026-12-15T00:00:00Z');
 f.app.store.db.prepare('INSERT INTO mah_tasks VALUES(?,?,?,?,?)').run('legacy-task','brief','legacy-digest','waiting','2026-12-15T00:00:00Z');f.submits.push('legacy-task');
 f.status='completed';await f.app.briefs.recover();await f.app.briefs.recover();
 assert.equal(f.app.store.db.prepare('SELECT count(*) n FROM product_briefs').get().n,1);assert.equal(f.app.channelState().library.draft.content.positioning,'My existing edits');assert.equal(f.app.channelState().library.briefStatus,'review');assert.equal(f.app.channelState().library.generating,false);
});
test('recovering queued and running MAH tasks preserves busy state without a second submission',async t=>{
 const f=fixture(t);await f.open();await assert.rejects(f.app.briefs.sync(sync),{code:'MAH_PENDING'});
 for(const status of ['queued','running','waiting_for_user']){
  f.status=status;await f.app.briefs.recover();assert.equal(f.app.channelState().library.generating,true);
  await assert.rejects(f.app.briefs.sync(sync),{code:'ACTION_BUSY'});await assert.rejects(f.app.briefs.generateDraft({...sync,sourceVersion:1}),{code:'ACTION_BUSY'});
 }
 assert.equal(f.submits.length,1);assert.equal(f.pages,1);assert.equal(f.app.store.db.prepare('SELECT count(*) n FROM product_briefs').get().n,0);
});
