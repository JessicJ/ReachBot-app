import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,writeFileSync,mkdirSync,statSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {MahDispatch} from '../src/mah-dispatch.mjs';

function fixture(t){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'dispatch-')));
 mkdirSync(join(root,'.mah-project'));
 writeFileSync(join(root,'.mah-project/project.json'),'{"project_id":"p"}');
 const path=join(root,'test.db');
 let time=0,store;
 const f={root,submissions:[],calls:[],status:'completed',summary:'{"n":1}'};
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true})});
 const run=async args=>{
  f.calls.push(args);
  const [,op,id]=args;
  if(op==='submit'){
   const task_id=args[args.indexOf('--task-id')+1];
   f.submissions.push(task_id);
   f.file=args[args.indexOf('--description-file')+1];
   f.mode=statSync(f.file).mode&0o777;
   f.input=readFileSync(f.file,'utf8');
   if(f.lost)throw Error('receipt lost');
   return {task_id};
  }
  if(op==='show')return {ok:true,task:{task_id:id,status:f.states?.shift()??f.status}};
  const result={message_type:'task_result',meta:{scoped_task_id:id},response:{request_id:'latest',status:'completed',summary:f.summary,audit:{model_id:'chosen'}}};
  const replay={metadata:{task_id:id,status:'completed',last_request_id:'latest'},project_identity:{canonical_root:root},streamMessages:[result]};
  f.mutate?.(replay);
  return replay;
 };
 f.open=()=>{
  store?.close();
  store=f.store=new Store(path,{projectId:'p'});
  f.d=new MahDispatch({store,projectRoot:root,projectId:'p',run,now:()=>time,wait:async ms=>{time+=ms}});
 };
 f.open();
 f.generate=(text='private evidence')=>f.d.generate('task',{text},{type:'object',required:['n'],properties:{n:{type:'integer',minimum:0,maximum:5}},additionalProperties:false},{kind:'market',maxOutput:80,timeoutMs:15000});
 return f;
}

test('MAH selects routing, handles requeue, and receives evidence only in a private file',async t=>{
 const f=fixture(t);
 f.states=['running','queued'];
 const [a,b]=await Promise.all([f.generate(),f.generate()]);
 assert.deepEqual(a,{content:{n:1},model:'MAH · chosen'});
 assert.deepEqual(a,b);
 assert.equal(f.submissions.length,1);
 assert.equal(f.mode,0o600);
 assert.match(f.input,/private evidence/);
 assert.equal(existsSync(f.file),false);
 assert.ok(f.calls[0].includes('--no-write'));
 assert.doesNotMatch(JSON.stringify(f.calls),/private evidence|--model|--agent/);
 assert.deepEqual(f.calls.map(c=>c[1]),['submit','show','show','show','replay']);
 assert.ok(f.calls.every(c=>c[c.indexOf('--cwd')+1]===f.root));
 assert.ok(f.calls.at(-1).includes('--results-only'));
 assert.doesNotMatch(JSON.stringify(f.store.db.prepare('SELECT * FROM mah_tasks').all()),/private evidence/);
 assert.deepEqual(Object.keys(f.d.list()[0]).sort(),['at','kind','status']);
 assert.equal(f.d.active.size,0);
});

test('lost receipt and timeout retain the original ID through restart',async t=>{
 const f=fixture(t);f.lost=true;f.status='queued';
 await assert.rejects(f.generate(),{code:'MAH_PENDING'});
 assert.equal(f.d.list()[0].status,'waiting');
 f.open();f.status='completed';
 await f.generate();
 assert.equal(f.submissions.length,1);
 assert.equal(f.calls.at(-1)[2],f.submissions[0]);
 assert.equal(f.d.list()[0].status,'completed');
});

test('unverified replay never completes or silently resubmits',async t=>{
 const f=fixture(t);
 for(const mutate of [r=>r.metadata.last_request_id='other',r=>r.project_identity.canonical_root='other',r=>r.streamMessages[0].meta.scoped_task_id='other',r=>r.streamMessages.push(r.streamMessages[0]),r=>r.metadata.status='running']){
  f.mutate=mutate;
  await assert.rejects(f.generate(),{code:'MAH_PENDING'});
 }
 assert.equal(f.submissions.length,1);
});

test('terminal failures and invalid final data fail closed',async t=>{
 const f=fixture(t);
 for(const summary of ['not JSON','{"n":8}','{"n":1,"extra":true}',' '.repeat(90)+'{"n":1}']){
  f.summary=summary;
  await assert.rejects(f.generate(),{code:'MAH_UNAVAILABLE'});
 }
 f.status='cancelled';
 await assert.rejects(f.generate(),{code:'MAH_UNAVAILABLE'});
 assert.equal(f.calls.at(-1)[1],'show');
 assert.equal(f.d.list()[0].status,'failed');
});

test('wrong project fails before submission',async t=>{
 const f=fixture(t);f.d.projectId='another';
 await assert.rejects(f.generate(),{code:'MAH_UNAVAILABLE'});
 assert.deepEqual(f.calls,[]);
});

test('completed status can precede publication of the final task_result',async t=>{
 const f=fixture(t);
 let reads=0;
 f.mutate=r=>{if(!reads++)r.streamMessages=[]};
 const result=await f.generate();
 assert.equal(result.content.n,1);
 assert.equal(reads,2);
 assert.equal(f.submissions.length,1);
});

test('workbench keeps all open tasks across restart and observes original IDs without executing new work',async t=>{
 const f=fixture(t);
 f.status='waiting_for_user';
 await assert.rejects(f.generate(),{code:'MAH_PENDING'});
 const add=f.store.db.prepare('INSERT INTO mah_tasks VALUES(?,?,?,?,?)');
 for(let i=0;i<15;i++)add.run('old'+i,'market','old'+i,'completed','2099-01-01');
 f.open();
 assert.equal(f.d.list().filter(row=>row.status==='waiting').length,1);
 for(const [remote,local] of [['queued','queued'],['running','running'],['queued','queued'],['completed','ready']]){
  f.status=remote;
  await f.d.observe();
  assert.equal(f.d.list().filter(row=>row.status===local).length,1);
 }
 assert.ok(f.calls.slice(1).every(args=>args[1]==='show'&&args[2]===f.submissions[0]));
 const result=await f.generate();
 assert.equal(result.content.n,1);assert.equal(f.submissions.length,1);
});

test('outreach status identifies the relevant candidate without exposing MAH identifiers',async t=>{
 const f=fixture(t);f.status='waiting_for_user';
 await assert.rejects(f.d.generate('draft',{}, {},{kind:'outreach',candidateId:'lead-a',maxOutput:80,timeoutMs:5000}),{code:'MAH_PENDING'});
 f.open();
 const task=f.d.list()[0];
 assert.equal(task.candidateId,'lead-a');
 assert.ok(!JSON.stringify(task).includes(f.submissions[0]));
 f.status='cancelled';await f.d.observe();
 assert.equal(f.d.list()[0].status,'failed');
});
