import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../src/server.mjs';
import {dailyFixture} from './daily-fixture.mjs';

function setup(t){
 const root=mkdtempSync(join(tmpdir(),'reach-daily-control-')),projectId='isolated-daily';
 const f=dailyFixture(root,projectId);
 const opts={...f,dataPath:join(root,'state.sqlite'),projectId,port:49134};
 const app=createApp(opts);
 t.after(async()=>{await app.close();rmSync(root,{recursive:true,force:true})});
 return {app,...f};
}
test('migration preserves enabled settings, disabled settings create no schedules, external pause blocks old work',async t=>{
 const {app,schedules,start}=setup(t);
 app.library.monitor(true,1);
 app.daily.start();await Promise.all([...app.daily.jobs]);
 assert.equal(schedules.size,1);
 const [id]=schedules.keys();
 assert.equal(schedules.get(id).schedule.expression,'0 9 * * *');
 start(id);
 schedules.get(id).status='paused';
 assert.equal(await app.daily.accept('website',id),null);
 await app.daily.change('website',()=>app.library.monitor(false,1));
 start(id);
 await assert.rejects(app.daily.accept('website',id));
 assert.equal(app.daily.view('website').result,null);
});
test('unverified activation cannot run, explicit repair reuses one definition',async t=>{
 const {app,schedules,start}=setup(t);
 const original=app.dispatch.run;
 app.dispatch.run=async()=>{throw Error('offline')};
 await assert.rejects(app.daily.change('website',()=>app.library.monitor(true,1)),{code:'MAH_SCHEDULE_UNAVAILABLE'});
 const {id}=app.daily.mah.binding('website');
 assert.equal(app.daily.view('website').status,'unavailable');
 await assert.rejects(app.daily.accept('website',id));
 app.dispatch.run=original;
 await app.daily.change('website',()=>app.library.monitor(true,1));
 assert.equal(schedules.size,1);start(id);
 let n=0;app.library.collect=async()=>{n++;throw Error('offline')};
 await app.daily.accept('website',id);await Promise.all([...app.daily.jobs]);
 assert.equal((await app.daily.accept('website',id)).duplicate,true);
 assert.equal(n,1);assert.equal(app.daily.view('website').result,'failed');
 app.store.db.prepare("UPDATE daily_runs SET result='unchanged'").run();
 schedules.get(id).last_run={status:'failed',finished_at:new Date(Date.now()+60000).toISOString()};
 await app.daily.mah.refresh();
 assert.equal(app.daily.view('website').result,'failed');
});

test('pending profile completion updates the receipt without recapturing or resubmitting',async t=>{
 const {app,schedules,start}=setup(t);
 await app.daily.change('website',()=>app.library.monitor(true,1));
 const [id]=schedules.keys();start(id);
 let captures=0,submitted=0;
 const state={site:{version:1},revision:1};
 app.briefs.state=()=>({...state});
 app.library.collect=async()=>{captures++;state.site={version:2}};
 app.library.importSiteMedia=async()=>{};
 app.briefs.generateDraft=async()=>{submitted++;state.generating=true;throw {code:'MAH_PENDING'}};
 await app.daily.receive();await Promise.all([...app.daily.jobs]);
 assert.equal(app.daily.view('website').result,'pending');
 state.generating=false;state.draft={sourceVersion:2};
 await app.daily.receive();
 assert.equal(app.daily.view('website').result,'review');
 assert.deepEqual([captures,submitted],[1,1]);
});

test('a pending two-market plan resumes the same trigger after restart, respects MAH pause and changes zone',async t=>{
 const root=mkdtempSync(join(tmpdir(),'reach-plan-')),projectId='daily-plan',f=dailyFixture(root,projectId);
 let clock=new Date('2026-01-01T00:00:00Z');
 const inputs=[],queries=[];
 const open=()=>createApp({...f,projectId,dataPath:join(root,'state.sqlite'),liveOptions:{
  clock:()=>clock,planner:async input=>{
   inputs.push(input.resumeOnly);
   if(!input.resumeOnly)throw {code:'MAH_PENDING'};
   return input.markets.map(market=>({market,query:market+' product tools',reason:'Product fit'}));
  },search:async(q,m)=>{queries.push(m);return []}
 }});
 let app=open();
 t.after(async()=>{await app.close();rmSync(root,{recursive:true,force:true})});
 await app.daily.change('discovery',()=>app.live.action('schedule',{mode:'manual',markets:['JP','GB'],exclude:[],brief:'',time:'10:00',timeMode:'market',enabled:true,expectedVersion:1}));
 const [id]=f.schedules.keys();f.start(id);
 const drain=async()=>{while(app.daily.jobs.size)await Promise.all([...app.daily.jobs])};
 await app.daily.receive();await drain();assert.equal(app.daily.view('discovery').result,'pending');
 await app.close();clock=new Date('2026-01-01T00:02:00Z');app=open();
 const row=f.schedules.get(id);row.status='paused';app.daily.start();await drain();
 assert.deepEqual(inputs,[false]);
 row.status='running';await app.daily.receive();await drain();
 assert.deepEqual(inputs,[false,true]);assert.equal(row.schedule.timezone,'Asia/Tokyo');
 clock=new Date('2026-01-01T01:01:00Z');await app.daily.receive();await drain();assert.deepEqual(queries,[]);
 f.start(id);await app.daily.receive();await drain();assert.deepEqual(queries,['JP']);
 assert.equal(row.schedule.timezone,'Europe/London');
});

test('only scheduled searches in this receipt affect its result, and retiming preserves the German day claim',async t=>{
 const {app,schedules,start}=setup(t);
 const {live,daily}=app,db=app.store.db;
 let now=new Date('2026-12-16T03:15:00Z'),plans=0,searches=0;
 live.clock=()=>now;
 live.smart.planner=async()=>[{market:'DE',query:'German product tools '+(++plans),reason:'Product fit'}];
 live.search=async()=>{searches++;return []};
 const setTime=time=>daily.change('discovery',()=>live.action('schedule',{mode:'manual',markets:['DE'],exclude:[],brief:'',time,timeMode:'market',enabled:true,expectedVersion:live.settings().version}));
 await setTime('10:00');
 const [id]=schedules.keys(),planId=live.settings().schedule.planId;
 const trigger=async()=>{start(id);await daily.receive();while(daily.jobs.size)await Promise.all([...daily.jobs])};
 db.prepare("INSERT INTO news_runs VALUES('m','','manual','2025-01-01T00:00:00Z','partial',0,NULL)").run();
 db.prepare("INSERT INTO market_batches VALUES('m',?,?)").run(process.pid,JSON.stringify({id:'m',status:'partial',scheduled:false,at:'2025-01-01T00:00:00Z',items:[]}));
 await trigger();
 assert.equal(daily.view('discovery').result,'planned');
 const first=db.prepare('SELECT run_id FROM daily_runs').get().run_id;
 db.prepare('DELETE FROM daily_discovery_scope WHERE run_id=?').run(first);
 db.exec("UPDATE daily_runs SET result='partial',at='2027-01-01T00:00:00Z'");
 assert.equal(daily.view('discovery').result,'planned');
 assert.equal(live.settings().lastRun.status,'partial');
 await setTime('04:50');
 assert.equal(live.smart.publicClockPlan().items[0].nextAt,'2026-12-16T03:50:00.000Z');
 now=new Date('2026-12-16T03:55:00Z');await trigger();
 assert.equal(searches,1);assert.equal(daily.view('discovery').result,'completed');
 await setTime('10:00');
 assert.equal(live.settings().schedule.planId,planId);
 assert.equal(live.smart.publicClockPlan().items[0].nextAt,'2026-12-17T09:00:00.000Z');
 now=new Date('2026-12-16T09:05:00Z');await trigger();
 assert.equal(searches,1);assert.equal(daily.view('discovery').result,'planned');
});
