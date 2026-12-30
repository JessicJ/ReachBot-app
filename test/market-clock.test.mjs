import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.mjs';
import {LiveDiscovery} from '../src/live.mjs';
const policy={mode:'manual',markets:['JP','GB'],exclude:[],brief:''};
test('market-local plans persist and claim each destination date once across restart',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'market-clock-'));
 let store,time=new Date('2026-01-01T00:00:00Z'),plans=0;
 const calls=[];
 const options={clock:()=>time,planner:input=>{plans++;return input.markets.map(market=>({market,query:market+' product tools',reason:'Product fit'}))},search:async(q,m)=>{calls.push(m);return []}};
 const open=()=>{store?.close();store=new Store(join(dir,'data.sqlite'),{projectId:'clock-test'});return new LiveDiscovery(store,options)};
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});
 let live=open();
 await live.action('schedule',{...policy,time:'10:00',timeMode:'market',enabled:true,expectedVersion:1});
 await live.tick();assert.equal(plans,1);assert.deepEqual(calls,[]);
 const plan=live.state().marketPlan;assert.equal(plan.status,'ready');
 assert.notEqual(plan.items[0].nextAt,plan.items[1].nextAt);
 time=new Date(plan.items.find(i=>i.market==='JP').nextAt);
 await Promise.all([live.tick(),live.tick()]);assert.deepEqual(calls,['JP']);
 live=open();await live.tick();assert.deepEqual(calls,['JP']);assert.equal(plans,1);
 time=new Date(plan.items.find(i=>i.market==='GB').nextAt);
 await live.tick();assert.deepEqual(calls,['JP','GB']);
 assert.equal(live.state().marketPlan.status,'pending');
 await live.tick();assert.equal(plans,2);assert.equal(calls.length,2);
 assert.ok(live.state().marketPlan.items.every(item=>item.nextAt>time.toISOString()));
 await live.action('pause',{expectedVersion:live.state().version});
 time=new Date('2026-01-03T12:00:00Z');await live.tick();assert.equal(calls.length,2);
});
test('invalid time mode is refused before a plan is created',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'market-mode-'));const store=new Store(join(dir,'state.sqlite'),{projectId:'clock-invalid'});
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});
 const live=new LiveDiscovery(store);
 await assert.rejects(live.action('schedule',{...policy,time:'10:00',timeMode:'machine',enabled:true,expectedVersion:1}),{code:'MARKET_INVALID'});
 assert.equal(live.state().version,1);
});

function clockFixture(t,planner){
 const dir=mkdtempSync(join(tmpdir(),'clock-recovery-'));let store,now=new Date('2026-01-01T00:00:00Z');
 const product={id:'default',name:'Original',domain:'Tools',audience:'Teams',version:1};
 const calls=[],inputs=[];
 const open=()=>{store?.close();store=new Store(join(dir,'state.sqlite'),{projectId:'clock-recovery'});
 return new LiveDiscovery(store,{clock:()=>now,context:()=>({product}),
  planner:async input=>{inputs.push(structuredClone(input));return planner(input,inputs.length)},
  search:async(q,m)=>{calls.push({q,m,at:now.toISOString()});return []}})};
 let live=open();
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});
 return {live,open,product,calls,inputs,setTime:value=>{now=new Date(value)}};
}
const singleRows=input=>[{market:'JP',query:'Product tools '+input.product.name,reason:'Audience fit'}];

test('offline catch-up claims the missed local date and preserves the upcoming local run',async t=>{
 const x=clockFixture(t,(input,n)=>singleRows(input).map(row=>({...row,query:row.query+' cycle '+n})));let live=x.live;
 await live.action('schedule',{...policy,markets:['JP'],time:'10:00',timeMode:'market',enabled:true,expectedVersion:1});
 await live.tick();assert.equal(live.state().marketPlan.items[0].nextAt,'2026-01-01T01:00:00.000Z');
 live=x.open();x.setTime('2026-01-01T23:00:00Z'); // Japan is 08:00 on Jan 2
 await live.tick();assert.equal(x.calls.length,1);
 assert.equal(live.state().marketPlan.items[0].lastDay,'2026-01-01');
 await live.tick();assert.equal(x.calls.length,1);
 assert.equal(live.state().marketPlan.items[0].nextAt,'2026-01-02T01:00:00.000Z');
 x.setTime('2026-01-02T01:00:00Z');await live.tick();
 assert.equal(x.calls.length,2);assert.equal(live.state().marketPlan.items[0].lastDay,'2026-01-02');
});

test('pending and failed planners recover with persisted input, budgets and current product facts',async t=>{
 let mode='pending';
 const x=clockFixture(t,input=>{
  if(mode==='pending')throw Object.assign(Error('wait'),{code:'MAH_PENDING'});
  if(mode==='failed')throw Error('network');
  return singleRows(input);
 });
 const live=x.live;
 await live.action('schedule',{...policy,markets:['JP'],time:'10:00',timeMode:'market',enabled:true,expectedVersion:1});
 await live.tick();assert.equal(live.state().marketPlan.error,'MAH_PENDING');
 const publicState=live.state().marketPlan;
 assert.equal(publicState.input,undefined);assert.equal(publicState.basis,undefined);
 x.setTime('2026-01-01T00:01:00Z');mode='ok';await live.tick();
 assert.equal(x.inputs[1].resumeOnly,true);assert.deepEqual(x.inputs[1].history,x.inputs[0].history);
 assert.equal(live.state().marketPlan.error,null);assert.equal(live.state().marketPlan.status,'ready');
 x.product.name='Changed';x.product.version=2;mode='failed';await live.tick();
 assert.equal(live.state().marketPlan.status,'failed');assert.equal(x.inputs.at(-1).product.name,'Changed');
 const count=x.inputs.length;await live.tick();assert.equal(x.inputs.length,count);
 x.setTime('2026-01-01T00:02:00Z');mode='ok';await live.tick();
 assert.equal(live.state().marketPlan.status,'ready');assert.equal(live.state().marketPlan.error,null);
 assert.equal(x.inputs.at(-1).resumeOnly,false);
 assert.equal(live.smart.active,false);
});

test('market planning remains physically active until MAH resolves and an obsolete plan cannot search',async t=>{
 const gate=Promise.withResolvers(),entered=Promise.withResolvers();
 const x=clockFixture(t,async input=>{entered.resolve();await gate.promise;return singleRows(input)});
 await x.live.action('schedule',{...policy,markets:['JP'],time:'10:00',timeMode:'market',enabled:true,expectedVersion:1});
 const tick=x.live.tick();await entered.promise;
 assert.equal(x.live.smart.active,true);
 await x.live.action('pause',{expectedVersion:x.live.state().version});
 gate.resolve();await tick;
 assert.equal(x.live.smart.active,false);assert.deepEqual(x.calls,[]);
});

for(const mode of ['manual','auto','hybrid'])test(mode+' local schedule plans once, runs China and US at 10 and shares the round budget',async t=>{
 const codes=mode==='manual'?['CN','US']:['CN','US','JP','GB'];
 const x=clockFixture(t,(_input,n)=>codes.map(market=>({market,query:market+' software launch '+n,reason:'Product fit'})));
 const {live}=x;
 await live.action('schedule',{...policy,mode,markets:mode==='auto'?[]:['CN','US'],exclude:['CA'],time:'10:00',timeMode:'market',enabled:true,expectedVersion:1});
 await live.tick();const items=live.state().marketPlan.items;
 assert.equal(items.find(i=>i.market==='US').nextAt,'2026-01-01T15:00:00.000Z');
 assert.equal(items.find(i=>i.market==='CN').nextAt,'2026-01-01T02:00:00.000Z');
 for(const item of [...items].sort((a,b)=>a.nextAt.localeCompare(b.nextAt))){
  x.setTime(item.nextAt);await live.tick();assert.equal(x.calls.at(-1).m,item.market);
 }
 assert.equal(x.inputs.length,1);assert.equal(x.calls.length,codes.length);
 assert.equal(live.store.db.prepare('SELECT count(DISTINCT run_id) AS n FROM calls').get().n,1);
 await live.tick();assert.equal(x.inputs.length,2);assert.equal(x.calls.length,codes.length);
 assert.equal(live.store.db.prepare('SELECT count(DISTINCT run_id) AS n FROM calls').get().n,2);
});

test('a scheduled minute reached during planning runs when the planner returns',async t=>{
 const x=clockFixture(t,input=>{x.setTime('2026-01-01T01:00:30Z');return singleRows(input)});
 x.setTime('2026-01-01T00:59:50Z');
 await x.live.action('schedule',{...policy,markets:['JP'],time:'10:00',timeMode:'market',enabled:true,expectedVersion:1});
 await x.live.tick();assert.equal(x.calls.length,1);
});

test('a scheduled score resumes its own MAH request after a later market and restart without new searches or charges',async t=>{
 const x=clockFixture(t,input=>input.markets.map(market=>({market,query:market+' tech research',reason:'Product fit'})));
 let live=x.live;
 const check=[];
 function install(){
  live.search=async(q,market)=>{
   x.calls.push(market);
   const url='https://'+market.toLowerCase()+'.example/';
   return [{host:new URL(url).hostname,name:'Journal',url,title:'Tech research',sourceUrl:url+'article'}];
  };
  live.smart.channelOptions={sites:[],community:async()=>[],inspect:async url=>({url,title:'Tech research',text:'Research',entryUrl:'',kind:'unknown',fee:'unknown',login:'unknown'}),
   score:async({markets,resumeOnly,channels})=>{
    check.push([markets[0],resumeOnly]);
    if(markets[0]==='JP'&&!resumeOnly)throw Object.assign(Error('wait'),{code:'MAH_PENDING'});
    return channels.map(c=>({id:c.id,score:80,points:{product:20}}));
   }};
 }
 install();
 await live.action('schedule',{...policy,quality:{preference:'auto',types:[]},time:'10:00',timeMode:'market',enabled:true,expectedVersion:1});
 await live.tick();x.setTime('2026-01-01T10:01:00Z');await live.tick();
 assert.equal(live.state().marketPlan.items[0].status,'pending');
 assert.deepEqual(x.calls,['JP','GB']);
 const count=()=>live.store.db.prepare('SELECT COUNT(*) n FROM calls').get().n;
 const before=count();live=x.open();install();await live.tick();
 assert.deepEqual(check,[['JP',false],['GB',false],['JP',true]]);
 assert.equal(count(),before);assert.deepEqual(x.calls,['JP','GB']);assert.equal(x.inputs.length,1);
 assert.equal(live.state().marketPlan.items[0].lastDay,'2026-01-01');
});

test('claim and run insertion roll back together so a crash cannot consume an unstarted market',async t=>{
 const x=clockFixture(t,singleRows);
 await x.live.action('schedule',{...policy,markets:['JP'],time:'10:00',timeMode:'market',enabled:true,expectedVersion:1});
 await x.live.tick();x.setTime('2026-01-01T01:01:00Z');
 const db=x.live.store.db;
 db.exec("CREATE TEMP TRIGGER fail_before_start BEFORE INSERT ON market_batches BEGIN SELECT RAISE(ABORT,'simulate crash'); END;");
 await assert.rejects(x.live.tick(),/simulate crash/);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM news_runs').get().n,0);
 assert.equal(x.calls.length,0);
 const recovered=x.open();await recovered.tick();assert.equal(x.calls.length,1);
 assert.equal(x.inputs.length,1);assert.equal(recovered.state().marketPlan.items[0].lastDay,'2026-01-01');
});
