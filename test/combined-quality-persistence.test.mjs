import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../src/server.mjs';
import {dailyFixture} from './daily-fixture.mjs';

// Real loopback HTTP and an isolated scheduler/database. No external transport.
test('combined recommendation conditions survive HTTP save, restart and local scheduled execution',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'combined-quality-'));
 const scheduler=dailyFixture(directory,'combined-quality-test');
 let now=new Date('2026-01-01T00:00:00Z'),app,origin;
 const searches=[],plans=[];
 const options={...scheduler,projectId:'combined-quality-test',dataPath:join(directory,'state.sqlite'),
  liveOptions:{clock:()=>now,planner:input=>{plans.push(input);return input.markets.map(market=>({market,query:market+' research tools',reason:'Product relevance'}))},
   search:async(query,market)=>{searches.push({query,market});return []},channelOptions:{sites:[],community:async()=>[]}}};
 const open=async()=>{app=createApp(options);origin='http://127.0.0.1:'+(await app.listen()).port;};
 t.after(async()=>{await app?.close();rmSync(directory,{recursive:true,force:true})});
 const read=async()=>(await fetch(origin+'/api/channel-state',{headers:{connection:'close'}})).json();
 const save=(state,quality)=>fetch(origin+'/api/live/schedule',{method:'POST',headers:{origin,connection:'close','content-type':'application/json','x-csrf-token':state.csrf,'x-product-id':state.productId},body:JSON.stringify({mode:'manual',markets:['JP'],exclude:[],brief:'Research publishers',quality,time:'10:00',timeMode:'market',enabled:true,expectedVersion:state.live.version})});
 await open();let state=await read();
 const legacy={preference:'free',types:['tech']};
 let response=await save(state,legacy);assert.equal(response.status,200);await response.json();
 state=await read();assert.deepEqual(state.live.schedule.quality,legacy);assert.deepEqual(searches,[]);
 const old=state;
 const quality={preferences:['free','high','direct'],types:['tech']};
 response=await save(state,quality);assert.equal(response.status,200);await response.json();
 state=await read();assert.deepEqual(state.live.schedule.quality,quality);
 response=await save(old,legacy);assert.equal(response.status,409);await response.json();
 assert.deepEqual((await read()).live.schedule.quality,quality);
 await app.close();app=null;await open();
 state=await read();assert.deepEqual(state.live.schedule.quality,quality);assert.deepEqual(searches,[]);
 await app.live.tick();
 let plan=(await read()).live.marketPlan;assert.equal(plan.status,'ready');assert.equal(plans.length,1);
 now=new Date(plan.items[0].nextAt);await app.live.tick();
 state=await read();assert.equal(searches.length,1);assert.equal(searches[0].market,'JP');
 assert.deepEqual(state.live.lastRun.quality,quality);assert.equal(state.live.lastRun.scheduled,true);
 assert.deepEqual(state.live.schedule.quality,quality);
 const runId=state.live.lastRun.id;
 await app.close();app=null;await open();await app.live.tick();
 state=await read();assert.equal(searches.length,1);assert.equal(state.live.lastRun.id,runId);
 assert.deepEqual(state.live.lastRun.quality,quality);assert.deepEqual(state.live.schedule.quality,quality);
});
