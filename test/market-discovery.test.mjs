import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.mjs';
import {LiveDiscovery} from '../src/live.mjs';
import {createApp} from '../src/server.mjs';

const hit={host:'editor.test',url:'https://editor.test',name:'Editor',sourceUrl:'https://news.google.com/rss/articles/example',title:'Software review'};
const manual={mode:'manual',markets:['US','JP','DE'],exclude:[],brief:''};
const plan=({markets,day})=>markets.map(market=>({market,reason:'software coverage',query:market+' notes '+day}));
function setup(t,options={}){
 const dir=mkdtempSync(join(tmpdir(),'market-check-'));
 let store;
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});
 function open(){
  store?.close();store=new Store(join(dir,'state.sqlite'),{projectId:'market-test'});
  return new LiveDiscovery(store,{planner:plan,search:async()=>[hit],...options});
 }
 return {open,live:open()};
}
const act=(live,extras={},action='search')=>live.action(action,{...manual,expectedVersion:live.state().version,...extras});

test('multiple editions merge evidence while retaining prior saved candidates across a restart',async t=>{
 const {live,open}=setup(t,{search:async(q,m)=>{if(m==='DE')throw Error('down');return [{...hit,sourceUrl:hit.sourceUrl+m}]}});
 await live.action('search',{query:'old',market:'GB',expectedVersion:1});
 const c=live.state().candidates[0];
 await live.action('save',{id:c.id,status:'shortlisted',entryUrl:'https://editor.test/contact',draft:'my work',expectedVersion:1});
 await act(live);
 const state=open().state();
 assert.equal(state.lastRun.status,'partial');
 assert.deepEqual(state.lastRun.items.map(i=>i.status),['completed','completed','failed']);
 assert.equal(state.lastRun.added,0);
 assert.equal(state.candidates.length,1);
 assert.equal(state.candidates[0].id,c.id);assert.equal(state.candidates[0].draft,'my work');
 assert.deepEqual(state.candidates[0].markets.sort(),['GB','JP','US']);
 assert.deepEqual(state.candidates[0].observations.map(h=>h.sourceUrl).sort(),[hit.sourceUrl+'JP',hit.sourceUrl+'US']);
 assert.equal(live.db.isOpen,false);
});

test('retired groups, bounded selection, exclusions and strict scope validation happen before searching',async t=>{
 let calls=0;const {live,open}=setup(t,{planner:()=>{calls++;return []}});
 const groups=[{name:'Launch',markets:['KR','JP']}];
 live.db.prepare('UPDATE market_preferences SET groups_json=?').run(JSON.stringify(groups));
 await assert.rejects(live.action('groups',{groups,expectedVersion:1}),{code:'BODY_INVALID'});
 assert.equal(live.state().version,1);
 assert.equal('groups' in live.state(),false);
 for(const extra of [{mode:'manual',markets:[]},{markets:['US','US']},{markets:['XX']},{exclude:['JP']},{brief:'x'.repeat(501)},{mode:'auto'},{groups},{other:true}]){
  await assert.rejects(act(live,extra),{code:'MARKET_INVALID'});
 }
 assert.equal(calls,0);
 live.db.prepare('UPDATE market_preferences SET groups_json=?').run('malformed');
 const reopened=open().state();
 assert.equal('groups' in reopened,false);assert.equal(reopened.version,1);
});

test('scheduled Auto plans use current product facts, explore each local day once and retain previous searches',async t=>{
 let now=new Date('2026-01-01T12:00Z'),inputs=[];
 const product={name:'A',domain:'Notes',signature:'private',version:1};
 const options={clock:()=>now,context:()=>({product,site:{title:'Docs',description:'Text',version:1,text:'Public notes'}}),
 planner:input=>{inputs.push(input);return plan({...input,markets:['GB','JP','DE','KR']})},search:async()=>[]};
 const {live,open}=setup(t,options);
 await act(live,{mode:'auto',markets:[],exclude:['US'],time:'00:00',enabled:true},'schedule');
 assert.equal(inputs.length,0);await live.tick();await live.tick();
 const next=open();await next.tick();assert.equal(inputs.length,1);
 assert.equal(inputs[0].product.signature,undefined);assert.match(inputs[0].product.website,/Public notes/);
 product.name='B';product.version++;now=new Date('2026-01-02T12:00Z');
 await next.tick();assert.equal(inputs.length,2);assert.equal(inputs[1].history.length,4);
 const first=JSON.parse(next.db.prepare('SELECT body FROM market_batches ORDER BY rowid LIMIT 1').get().body);
 assert.equal(first.productSnapshot.name,'A');assert.equal(first.productSnapshot.signature,undefined);
 assert.equal(next.state().lastRun.productSnapshot,undefined);
 assert.equal(inputs[1].product.name,'B');assert.deepEqual(inputs[1].exclude,['US']);
 assert.equal(next.state().lastRun.status,'completed');assert.ok(next.state().lastRun.items.every(i=>i.status==='empty'));
 await next.action('pause',{expectedVersion:next.state().version});now=new Date('2026-01-03T12:00Z');await next.tick();assert.equal(inputs.length,2);
});

test('one parent budget includes planning, failed requests and search caps',async t=>{
 let count=0;const {live}=setup(t,{search:async()=>{count++;return []}});
 live.store.saveConfig({...live.store.config(),runCalls:2});
 await act(live);assert.equal(count,1);
 assert.deepEqual(live.state().lastRun.items.map(x=>x.status),['empty','budget','budget']);
 assert.equal(live.db.prepare('SELECT count(distinct run_id) n FROM calls').get().n,1);
 assert.equal(live.db.prepare('SELECT count(*) n FROM calls').get().n,2);
});

test('hybrid keeps required countries and skips an invalid model response without making requests',async t=>{
 const chosen=['JP','US','KR'];let calls=0;
 const {live}=setup(t,{planner:input=>plan({...input,markets:chosen}),search:async()=>{calls++;return []}});
 await act(live,{markets:['KR'],mode:'hybrid',exclude:['JP']});
 assert.equal(calls,0);assert.equal(live.state().lastRun.error,'AI_UNAVAILABLE');
 await act(live,{markets:['KR'],mode:'hybrid'});assert.equal(calls,3);
 assert.equal(live.state().lastRun.items[0].market,'KR');
 await act(live,{markets:['KR'],mode:'hybrid'});assert.equal(calls,3);assert.equal(live.state().lastRun.error,'NO_NEW_QUERY');
});

test('no 60-second false timeout, no concurrent query and stale plans cannot insert results',async t=>{
 let now=new Date();const gate=Promise.withResolvers(),product={version:1,name:'Notes'};
 const {live}=setup(t,{context:()=>({product}),clock:()=>now,planner:async input=>{await gate.promise;return plan(input)}});
 const pending=act(live);now=new Date(+now+120000);
 assert.equal(live.state().lastRun.status,'planning');
 await assert.rejects(act(live),{code:'ACTION_BUSY'});
 await assert.rejects(live.action('search',{query:'old',market:'GB',expectedVersion:live.state().version}),{code:'ACTION_BUSY'});
 product.version++;gate.resolve();await pending;
 assert.equal(live.state().lastRun.error,'PRODUCT_CHANGED');assert.equal(live.state().candidates.length,0);
});

test('live progress requires the product token and does not expose other product data',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'markets-api-')),gate=Promise.withResolvers(),started=Promise.withResolvers();
 const app=createApp({projectId:'markets-api',dataPath:join(dir,'state.sqlite'),liveOptions:{planner:plan,search:async()=>{started.resolve();await gate.promise;return [hit]}}});
 t.after(async()=>{gate.resolve();await app.close();rmSync(dir,{recursive:true,force:true})});
 const origin='http://127.0.0.1:'+(await app.listen()).port;
 const read=async(productId='default')=>(await fetch(origin+'/api/channel-state',{headers:{'x-product-id':productId}})).json();
 const a=await read();
 const headers=s=>({origin,'x-csrf-token':s.csrf,'content-type':'application/json','x-product-id':s.productId});
 const post=(s,path,body)=>fetch(origin+path,{method:'POST',headers:headers(s),body:JSON.stringify(body)});
 assert.equal('groups' in a.live,false);
 assert.equal((await post(a,'/api/live/groups',{groups:[],expectedVersion:a.live.version})).status,404);
 assert.equal((await read()).live.version,a.live.version);
 const second=await (await post(a,'/api/products/create',{name:'B',siteUrl:'https://second.test',domain:'Design',audience:'Teams',signature:'private',expectedVersion:a.product.version})).json();
 const b=await read(second.product.id);
 const request=post(b,'/api/live/search',{...manual,expectedVersion:b.live.version});
 await Promise.race([started.promise,request.then(async r=>{if(!r.ok)assert.fail('unexpected HTTP '+r.status)})]);
 const url=origin+'/api/live/progress';
 assert.equal((await fetch(url,{headers:{...headers(a),'x-product-id':b.productId}})).status,403);
 const progress=await(await fetch(url,{headers:headers(b)})).json();assert.equal(progress.lastRun.status,'running');
 assert.ok(progress.lastRun.items.some(i=>i.status==='running'));
 gate.resolve();assert.equal((await request).status,200);
 assert.equal((await read()).live.candidates.length,0);
 assert.equal((await read(b.productId)).live.candidates.length,1);
});

test('transient retries are charged after first attempts, and limits are not retried',async t=>{
 const calls=[];
 const {live}=setup(t,{search:async(q,m)=>{
  calls.push(m);
  if(m==='JP')throw Object.assign(Error('limited'),{status:429});
  if(m==='US'&&calls.length===1)throw TypeError('network');
  return [hit];
 }});
 await act(live);
 assert.deepEqual(calls,['US','JP','DE','US']);
 assert.equal(live.state().lastRun.items[0].attempts,2);
 assert.equal(live.state().lastRun.items[1].error,'limited');
 assert.equal(live.db.prepare('SELECT count(*) n FROM calls').get().n,5);
});

test('pausing a daily task prevents queued requests and no unapproved copy is passed',async t=>{
 const entered=Promise.withResolvers(),resume=Promise.withResolvers();
 let calls=0,provided;
 const {live}=setup(t,{planner:input=>{provided=input.product;return plan(input)},
  context:()=>({product:{version:1,name:'Demo',signature:'secret'},approved:{id:1,sourceVersion:4,content:{positioning:'approved'}},draft:{content:{positioning:'unreviewed'}}}),
  search:async()=>{if(++calls===3)entered.resolve();await resume.promise;return []}});
 await act(live,{markets:['GB','JP','US','KR','DE'],enabled:true,time:'00:00'},'schedule');
 const task=live.tick();await entered.promise;
 await live.action('pause',{expectedVersion:live.state().version});resume.resolve();await task;
 assert.equal(calls,3);assert.equal(provided.positioning,'approved');
 assert.equal(provided.signature,undefined);
 assert.equal(live.state().lastRun.items.filter(x=>x.status==='skipped').length,2);
});
