import test from 'node:test';
import assert from 'node:assert/strict';
import {runDailyWork} from '../src/daily-work.mjs';
function fixture(){
 let enabled=true,captures=0,generations=0,imports=0;const state={revision:1,site:{version:1},approved:{sourceVersion:1}},errors=[];
 const context={store:{assertProject(){}},valid:()=>enabled,language:'en',library:{getProduct:()=>({version:1}),clock:()=>new Date('2026-01-01T00:00:00Z'),collect:async()=>{captures++;state.site={version:2}},importSiteMedia:async()=>{imports++},recordMonitor:e=>errors.push(e)},briefs:{state:()=>({...state}),generateDraft:async body=>{generations++;state.draft={sourceVersion:body.sourceVersion}}}};
 return {context,state,errors,stop:()=>{enabled=false},counts:()=>({captures,generations,imports})};
}
test('website changed content creates one pending profile and retains it on the next invocation',async()=>{
 const f=fixture();assert.deepEqual(await runDailyWork('website',f.context),{result:'review'});
 assert.deepEqual(await runDailyWork('website',f.context),{result:'review'});assert.deepEqual(f.counts(),{captures:2,generations:1,imports:1});
});
test('unchanged approved content uses no model and unsaved review versions are retained',async()=>{
 const f=fixture();f.state.approved.sourceVersion=2;assert.equal((await runDailyWork('website',f.context)).result,'unchanged');assert.equal(f.counts().generations,0);
 f.state.draft={sourceVersion:1};assert.equal((await runDailyWork('website',f.context)).result,'partial');assert.equal(f.state.draft.sourceVersion,1);
});
test('stop and intervening edits prevent generation and pending operations remain recoverable',async()=>{
 const f=fixture();f.context.library.collect=async()=>f.stop();assert.equal((await runDailyWork('website',f.context)).result,'failed');assert.equal(f.counts().generations,0);
 const g=fixture();g.context.library.collect=async()=>{g.state.revision++;g.state.site={version:2}};assert.equal((await runDailyWork('website',g.context)).result,'partial');
 const h=fixture();h.context.briefs.generateDraft=async()=>{throw {code:'MAH_PENDING'}};assert.equal((await runDailyWork('website',h.context)).result,'pending');assert.equal(h.errors.at(-1),null);
});
test('discovery retains market-local times and plans the next round',async()=>{
 let ticks=0,wakes=0;const state={marketPlan:{status:'pending',items:[]},schedule:{time:'10:00'}};
 const input={runId:'receipt',store:{assertProject(){},db:{prepare:()=>({all:()=>[{status:'completed'}]})}},valid:()=>true,campaign:{wake:()=>wakes++},live:{clock:()=>new Date('2026-01-01T00:00:00Z'),state:()=>state,tick:async()=>{ticks++;if(ticks===2){state.marketPlan={status:'ready',items:[{zone:'Asia/Tokyo',nextAt:'2026-01-02T01:00:00Z'},{zone:'Europe/London',nextAt:'2026-01-02T10:00:00Z'}]};state.lastRun={status:'completed'}}}}};
 assert.deepEqual(await runDailyWork('discovery',input),{result:'completed',next:{time:'10:00',zone:'Asia/Tokyo'}});assert.equal(ticks,2);assert.equal(wakes,1);
});

test('same captured source without an approved profile skips generation, and a prior failure retries it',async()=>{
 const f=fixture();delete f.state.approved;f.context.library.collect=async()=>{};assert.equal((await runDailyWork('website',f.context)).result,'unchanged');assert.equal(f.counts().generations,0);
 f.state.monitor={error:'AI_UNAVAILABLE'};assert.equal((await runDailyWork('website',f.context)).result,'review');assert.equal(f.counts().generations,1);
});

test('planning ignores unrelated results, while actual partial and mixed scheduled outcomes stay visible',async()=>{
 const state={schedule:{time:'10:00',planId:'de'},marketPlan:{status:'ready',items:[{zone:'Europe/Berlin',nextAt:'2026-12-17T09:00:00Z'}]},lastRun:{scheduled:false,status:'partial'}};
 for(const [statuses,expected] of [[[],'planned'],[['partial'],'partial'],[['failed','completed'],'partial'],[['budget'],'failed'],[['pending'],'pending']]){
  const store={assertProject(){},db:{prepare:()=>({all:(receipt,plan)=>{assert.equal(receipt,'trigger');assert.equal(plan,'de');return statuses.map(status=>({status}))}})}};
  const outcome=await runDailyWork('discovery',{store,runId:'trigger',valid:()=>true,live:{state:()=>state,tick:async()=>{}}});
  assert.equal(outcome.result,expected);
 }
});
