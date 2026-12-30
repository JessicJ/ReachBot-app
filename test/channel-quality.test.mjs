import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.mjs';
import {LiveDiscovery} from '../src/live.mjs';
import {suppressedAlias} from '../src/channel-ranking.mjs';

const story=host=>({host,url:'https://'+host,name:host,title:'Notebook review',sourceUrl:'https://source.example/article'});
const policy={mode:'manual',markets:['US','DE'],exclude:[],brief:'',quality:{preference:'free',types:[]}};
const page=url=>({url,title:'Notebooks for students',text:'Submit a notebook',entryUrl:url,kind:'form',fee:'free',login:'unknown',email:''});
function setup(t,overrides={}){
 const dir=mkdtempSync(join(tmpdir(),'screening-'));
 const store=new Store(join(dir,'state.sqlite'),{projectId:'checking'});
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});
 const channelOptions={sites:[{name:'List',type:'directory',url:'https://list.example/submit'}],
  community:async()=>[story('www.techcrunch.com'),story('indie.example')],
  inspect:async url=>url.includes('list.')?page(url):{...page(url),email:'editor@'+new URL(url).hostname,kind:'contact',fee:'unknown'},
  score:async({channels})=>channels.map(c=>({id:c.id,type:c.type||'tech',score:c.type?60:80,points:{product:25},reason:'Notebooks'})),...overrides};
 const live=new LiveDiscovery(store,{planner:({markets})=>markets.map(market=>({market,query:'notes '+market,reason:'notes'})),search:async()=>[story('m.techcrunch.com')],channelOptions});
 const run=async(extra={})=>(await live.action('search',{...policy,expectedVersion:live.settings().version,...extra})).live;
 return {live,store,run};
}
test('ranked global and country results merge aliases, respect preferences and preserve manual work',async t=>{
 const {live,run}=setup(t);
 const state=await run(),list=state.candidates.find(c=>c.name==='List');
 assert.equal(state.lastRun.screen.scored,3);assert.equal(state.candidates.length,3);
 assert.deepEqual(state.candidates.find(c=>c.name==='m.techcrunch.com').markets.sort(),['DE','GLOBAL','US']);
 assert.equal(state.recommendations[0],list.id);
 const ids=preference=>live.smart.recommendations(state.candidates,{preference,types:[]});
 assert.deepEqual(ids('direct'),[list.id]);assert.equal(ids('high').length,2);assert.equal(ids('auto').at(-1),list.id);
 await live.action('save',{id:list.id,status:'skipped',entryUrl:'',draft:'my draft',expectedVersion:1});
 assert.ok(!live.state().recommendations.includes(list.id));
 assert.equal(live.state().candidates.find(c=>c.id===list.id).draft,'my draft');
});
test('a historical contact blocks its aliases, without preventing its own follow-up',async t=>{
 const {live,run,store}=setup(t);
 const state=await run(),prior=state.candidates.find(c=>c.name==='m.techcrunch.com');
 store.db.prepare("INSERT INTO gmail_deliveries VALUES(?,?,'{}')").run(prior.id,'editor@m.techcrunch.com');
 store.db.exec("INSERT INTO news_candidates SELECT 'original','m.techcrunch.com',name,url,sourceUrl,title,query,market,at,status,draft,entryUrl,version FROM news_candidates WHERE host='techcrunch.com'");
 assert.equal(suppressedAlias(store.db,'original'),true);assert.equal(suppressedAlias(store.db,prior.id),false);
 assert.ok(!live.state().recommendations.includes(prior.id));
 store.db.exec("INSERT INTO gmail_blocked_recipients VALUES('editor@indie.example','today')");
 assert.deepEqual(live.state().recommendations,[state.candidates.find(c=>c.name==='List').id]);
});
test('invalid strategy does not start; legacy smart request performs no extra calls',async t=>{
 const {run,store}=setup(t);
 for(const types of [['other'],['tech','tech'],'tech'])await assert.rejects(run({quality:{preference:'auto',types}}),{code:'MARKET_INVALID'});
 assert.equal(store.db.prepare('SELECT count(*) n FROM calls').get().n,0);
 const {quality,...legacy}=policy;
 const {live}=setup(t);await live.action('search',{...legacy,expectedVersion:1});
 assert.equal(live.settings().lastRun.screen,undefined);assert.equal(live.db.prepare('SELECT count(*) n FROM calls').get().n,3);
});
test('source and model failures retain public evidence without fabricated scores',async t=>{
 const {run}=setup(t,{community:async()=>{throw Error()},score:async()=>{throw Error()}});
 const state=await run();assert.equal(state.lastRun.status,'partial');assert.equal(state.lastRun.screen.community,'failed');
 assert.equal(state.lastRun.screen.status,'failed');assert.equal(state.recommendations.length,0);assert.equal(state.candidates[0].quality.score,null);
});
test('redirects share the parent budget and a blocked destination is never a direct link',async t=>{
 const {run,store}=setup(t,{inspect:async(url,{beforeRequest})=>{beforeRequest();if(url.endsWith('/next'))throw Error();return {...page(url),entryUrl:url+'/next'}}});
 store.saveConfig({...store.config(),runCalls:7});
 const state=await run({quality:{types:[],preference:'direct'}});
 assert.equal(store.db.prepare('SELECT count(*) n FROM calls').get().n,7);assert.deepEqual(state.recommendations,[]);
 assert.equal(state.lastRun.screen.failed,1);assert.equal(state.lastRun.screen.scored,1);
});
test('pause while checking a scheduled channel prevents further pages and scoring',async t=>{
 let checked=0;
 const {live}=setup(t,{inspect:async url=>{checked++;await live.action('pause',{expectedVersion:live.settings().version});return page(url)}});
 await live.action('schedule',{...policy,expectedVersion:1,enabled:true,time:'00:00'});await live.tick();
 assert.equal(checked,1);assert.equal(live.state().lastRun.status,'interrupted');assert.equal(live.state().lastRun.screen.scored,0);
});
test('country, product revision and age bound recommendations without deleting the evidence',async t=>{
 const {live,run}=setup(t);
 let version=2;
 live.smart.context=()=>({product:{version,name:'Notebook',domain:'research',audience:'students'}});
 const state=await run();
 const scoped=live.smart.recommendations(state.candidates,policy.quality,['JP']);
 assert.ok(scoped.length>0);assert.ok(scoped.length<state.recommendations.length);
 assert.ok(scoped.every(id=>state.candidates.find(c=>c.id===id).quality.market==='GLOBAL'));
 version++;assert.deepEqual(live.state().recommendations,[]);
 version--;live.clock=()=>new Date(Date.parse(state.lastRun.at)+31*86400000);
 assert.deepEqual(live.state().recommendations,[]);
 assert.ok(live.state().candidates.every(c=>c.quality.reason));
});
test('real article dates, not the check time, reach the model. A later outage withdraws the recommendation',async t=>{
 const {live,run}=setup(t,{sites:[],community:async()=>[]});
 const {readNews}=await import('../src/live.mjs');
 const rows=readNews('<rss version="2.0"><channel><item><title>Review</title><pubDate>Tue, 12 May 2026 10:00:00 GMT</pubDate><link>https://news.google.com/articles/test</link><source url="https://publisher.example">Publisher</source></item></channel></rss>');
 live.search=async()=>rows;
 const state=await run();
 assert.equal(state.candidates[0].quality.date,'2026-05-12T10:00:00.000Z');
 assert.equal(state.recommendations.length,1);
 live.smart.channelOptions.inspect=async()=>{throw Error('unreachable')};
 const next=await run({markets:['JP']});
 assert.equal(next.candidates[0].quality.unreachable,true);assert.deepEqual(next.recommendations,[]);
});

test('all eight preference combinations intersect fit and entry while free only changes order',async t=>{
 const {live,run,store}=setup(t);
 const state=await run();
 const list=state.candidates.find(c=>c.name==='List');
 const others=state.candidates.filter(c=>c.id!==list.id);
 const high=others[0],boundary=others[1];
 const change=(c,patch)=>{
  const row=store.db.prepare('SELECT rowid,body FROM channel_reviews WHERE candidate_id=? ORDER BY rowid DESC LIMIT 1').get(c.id);
  store.db.prepare('UPDATE channel_reviews SET body=? WHERE rowid=?').run(JSON.stringify({...JSON.parse(row.body),...patch}),row.rowid);
 };
 change(list,{score:74,kind:'form',fee:'free'});
 change(high,{score:90,kind:'contact',fee:'paid'});
 change(boundary,{score:75,kind:'email',fee:'unknown'});
 const names=['free','high','direct'];
 for(let mask=0;mask<8;mask++){
  const choices=names.filter((_,i)=>mask&(1<<i));
  const quality=choices.length>1?{preferences:choices,types:[]}:{preference:choices[0]??'auto',types:[]};
  const expected=[high,boundary,list].filter(c=>(!choices.includes('high')||c!==list)&&(!choices.includes('direct')||c!==high));
  if(choices.includes('free'))expected.sort((a,b)=>Number(b===list)-Number(a===list));
  assert.deepEqual(live.smart.recommendations(state.candidates,quality),expected.map(c=>c.id),choices.join('+')||'auto');
 }
 assert.equal(live.state().candidates.length,3);
 change(list,{closed:true});
 assert.ok(!live.smart.recommendations(state.candidates,{preferences:['free','direct'],types:[]}).includes(list.id));
 change(boundary,{score:74});
 assert.deepEqual(live.smart.recommendations(state.candidates,{preferences:['high','direct'],types:[]}),[]);
});

test('combined quality validation rejects conflicts and normalizes request order',async t=>{
 const {run,live,store}=setup(t);
 const invalid=[null,[],{preferences:[],types:[]},{preferences:['free'],types:[]},{preferences:['auto','free'],types:[]},{preferences:['free','free'],types:[]},{preferences:['high','direct'],preference:'auto',types:[]},{preferences:['high','direct'],types:[],extra:true},{preferences:['free','high'],types:['tech','tech']}];
 for(const quality of invalid)await assert.rejects(run({quality}),{code:'MARKET_INVALID'});
 assert.equal(store.db.prepare('SELECT count(*) n FROM calls').get().n,0);
 const state=await run({quality:{preferences:['direct','free','high'],types:[]}});
 assert.deepEqual(state.lastRun.quality,{preferences:['free','high','direct'],types:[]});
 assert.deepEqual(live.smart.preferences().strategy.quality,state.lastRun.quality);
});
