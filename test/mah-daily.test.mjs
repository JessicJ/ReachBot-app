import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {MahDaily,initDaily} from '../src/mah-daily.mjs';
function setup(t){
 const db=new DatabaseSync(':memory:');initDaily(db);t.after(()=>db.close());
 const rows=new Map(),calls=[];let lost=false,offline=false;
 const root='/fixture/project',taskId='af068938-a95c-442d-b49b-c7b425b6df2e';
 const dispatch={boundRoot:()=>root,run:async args=>{
  calls.push(args);if(offline)throw Error('offline');
  const flag=k=>args[args.indexOf(k)+1],id=flag('--id');
  if(args[1]==='submit'){
   const id=flag('--task-id');rows.set(id,{scheduled_task_id:id,registration_state:'registered',description:flag('--description'),run_on:'one_machine',schedule:JSON.parse(flag('--schedule-json')),status:'waiting',next_fire_at:'2026-12-17T01:00:00Z',last_run:null});
   if(lost)throw Error('lost response');return {task_id:id};
  }
  if(args[1]==='show'){const row=[...rows.values()][0];return {ok:true,task:{task_id:taskId,status:'completed',root_dir:root,description:row.description,scheduled_run:{scheduled_task_id:row.scheduled_task_id,scheduled_run_id:'run-1',scheduled_for:'2026-12-17T01:00:00Z'}}};}
  const row=rows.get(id);
  if(args[2]==='list')return {ok:true,project_root:root,schedules:row?[row]:[]};
  if(args[2]==='runs')return {ok:true,project_root:root,scheduled_task_id:id,runs:[{scheduler_task_id:taskId,run_id:'run-1',status:'running',scheduled_for:'2026-12-17T01:00:00Z',scheduled_task_id:id,project_root:root}]};
  if(args[2]==='pause')row.status='paused';
  if(args[2]==='resume')row.status='waiting';
  if(args[2]==='update')row.schedule=JSON.parse(flag('--patch-json')).schedule;
  return {ok:true};
 }};
 const daily=new MahDaily({store:{db,assertProject(){}},dispatch,productId:'default',port:4317});
 return {daily,rows,calls,setLost:v=>lost=v,setOffline:v=>offline=v,config:{enabled:true,time:'09:00',zone:'Asia/Shanghai'}};
}
test('off creates nothing, explicit enable/pause/resume retains one schedule identity',async t=>{
 const x=setup(t);await x.daily.configure('website',{...x.config,enabled:false});assert.equal(x.calls.length,0);
 await x.daily.configure('website',x.config);const id=x.daily.binding('website').id;
 assert.equal(x.daily.view('website').status,'active');
 await x.daily.configure('website',{...x.config,enabled:false});assert.equal(x.daily.view('website').status,'paused');
 await x.daily.configure('website',x.config);assert.equal(x.daily.binding('website').id,id);
 assert.equal(x.calls.filter(c=>c[1]==='submit').length,1);assert.ok(x.calls.find(c=>c[1]==='submit').includes('--no-write'));
});
test('lost creation receipt is recovered by readback and never duplicates',async t=>{
 const x=setup(t);x.setLost(true);await x.daily.configure('discovery',x.config);await x.daily.configure('discovery',x.config);
 assert.equal(x.calls.filter(c=>c[1]==='submit').length,1);
 x.setOffline(true);await x.daily.refresh();assert.equal(x.daily.view('discovery').status,'unavailable');assert.equal(x.daily.view('discovery').nextAt,null);
});
test('automatic updates preserve external pause and never create a schedule',async t=>{
 const x=setup(t);await x.daily.configure('website',{...x.config,automatic:true});assert.equal(x.calls.length,0);
 await x.daily.configure('website',x.config);const row=x.rows.get(x.daily.binding('website').id);row.status='paused';
 await x.daily.configure('website',{...x.config,time:'11:00',automatic:true});assert.equal(row.status,'paused');assert.equal(row.schedule.expression,'0 9 * * *');
});
test('wrong owner, deleted schedule, stale queued run and disabled binding cannot trigger',async t=>{
 const x=setup(t);await x.daily.configure('website',x.config);const id=x.daily.binding('website').id,row=x.rows.get(id);row.status='running';
 assert.equal(await x.daily.verify('website',id,'2026-12-16T01:00:00Z'),'af068938-a95c-442d-b49b-c7b425b6df2e');
 assert.equal(await x.daily.verify('website',id,'2026-12-18T01:00:00Z'),null);
 row.description='unrelated';await assert.rejects(x.daily.verify('website',id),{code:'MAH_SCHEDULE_UNAVAILABLE'});
 x.rows.delete(id);await x.daily.configure('website',x.config);
 assert.equal(x.daily.binding('website').id,id);assert.equal(x.calls.filter(c=>c[1]==='submit').length,2);
});

test('disable does not change the saved firing time and updates require verified schedule fields',async t=>{
 const x=setup(t);await x.daily.configure('website',x.config);const id=x.daily.binding('website').id,row=x.rows.get(id);
 await x.daily.configure('website',{...x.config,enabled:false,time:'12:00'});
 assert.equal(row.schedule.expression,'0 9 * * *');
 assert.equal(x.calls.filter(c=>c[2]==='update').length,0);
 assert.equal(await x.daily.verify('website',id),null);
 await x.daily.configure('website',{...x.config,time:'12:00'});assert.equal(row.schedule.expression,'0 12 * * *');
});

test('latest receipt must match the completed task even when projections remain queued',async t=>{
 const x=setup(t);await x.daily.configure('website',x.config);
 const id=x.daily.binding('website').id,row=x.rows.get(id),dispatch=x.daily.dispatch,run=dispatch.run;
 row.status='queued';const taskId='af068938-a95c-442d-b49b-c7b425b6df2e';let state='queued',wrong=false,newer=false,projection='queued';
 dispatch.run=async args=>{
  if(args[1]==='show')return {ok:true,task:{task_id:taskId,status:state,description:wrong?'other':row.description,root_dir:'/fixture/project',scheduled_run:{scheduled_task_id:id,scheduled_run_id:newer?'run-2':'run-1',scheduled_for:newer?'2026-12-18T01:00:00Z':'2026-12-17T01:00:00Z'}}};
  const data=await run(args);
  if(args[2]==='runs'){
   Object.assign(data.runs[0],{status:projection,scheduler_task_id:taskId});
   if(newer)data.runs.unshift({...data.runs[0],run_id:'run-2',scheduled_for:'2026-12-18T01:00:00Z'});
  }return data;
 };
 assert.equal(await x.daily.verify('website',id),null);
 state='running';assert.equal(await x.daily.verify('website',id),null);
 state='completed';assert.equal(await x.daily.verify('website',id),taskId);
 projection='failed';assert.equal(await x.daily.verify('website',id),null);projection='queued';
 wrong=true;assert.equal(await x.daily.verify('website',id),null);
 wrong=false;newer=true;state='failed';assert.equal(await x.daily.verify('website',id),null);
});

test('in-flight configure and initial refresh report syncing instead of unavailable',async t=>{
 const x=setup(t);
 let release;
 const origRun=x.daily.dispatch.run;
 x.daily.dispatch.run=async args=>{
  if(release)await new Promise(r=>{const fn=release;release=null;fn(r)});
  return origRun(args);
 };
 let gate;
 release=r=>{gate=r};
 const pendingCfg=x.daily.configure('website',x.config);
 await new Promise(r=>setImmediate(r));
 assert.equal(x.daily.view('website').status,'syncing');
 gate();
 await pendingCfg;
 assert.equal(x.daily.view('website').status,'active');

 // Simulate cold restart cache empty during in-flight refresh
 x.daily.cache.clear();
 release=r=>{gate=r};
 const pendingRef=x.daily.refresh();
 await new Promise(r=>setImmediate(r));
 assert.equal(x.daily.view('website').status,'syncing');
 gate();
 await pendingRef;
 assert.equal(x.daily.view('website').status,'active');
});
