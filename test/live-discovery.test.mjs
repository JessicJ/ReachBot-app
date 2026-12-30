import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {LiveDiscovery,readNews,searchNews} from '../src/live.mjs';

function setup(t,options){
 const dir=mkdtempSync(join(tmpdir(),'reach-news-'));
 const file=join(dir,'data.sqlite');
 let store;
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 function open(){
  store?.close();
  store=new Store(file,{projectId:'news-test'});
  return new LiveDiscovery(store,options);
 }
 return {open,live:open()};
}
const item=(url,title='Article &amp; Review')=>`<item><title>${title}</title><link>https://news.google.com/rss/articles/example</link><source url="${url}">Publication</source></item>`;
const feed=body=>`<rss version="2.0"><channel>${body}</channel></rss>`;
const results=()=>readNews(feed(item('https://www.outlet.test')+item('https://outlet.test/story')));
const request=(live,extras={})=>({market:'GB',query:'productivity',expectedVersion:live.state().version,...extras});
test('publisher links are untrusted, host duplicates collapse, malformed responses are not zero results',()=>{
 assert.equal(results().length,1);
 assert.equal(results()[0].title,'Article & Review');
 assert.deepEqual(readNews(feed('')),[]);
 for(const body of ['<html/>',feed(item('javascript:alert(1)')),feed(item('https://127.0.0.1')),feed(item('https://user@site.test'))])assert.throws(()=>readNews(body));
});
test('search, edit, repeat, failed query and restart preserve the manual outcome',async t=>{
 let fail=false;
 const {live,open}=setup(t,{search:async()=>{if(fail)throw Error('private');return results()}});
 const first=request(live);
 await live.action('search',first);
 await assert.rejects(live.action('search',first),{code:'CONFIG_CONFLICT'});
 const [candidate]=live.state().candidates;
 const save={id:candidate.id,status:'submitted',draft:'My pitch',entryUrl:'https://outlet.test/contact',expectedVersion:candidate.version};
 await assert.rejects(live.action('save',{...save,entryUrl:'javascript:alert(1)'}),{code:'BODY_INVALID'});
 await live.action('save',save);
 await assert.rejects(live.action('save',save),{code:'CONFIG_CONFLICT'});
 await live.action('search',request(live));
 assert.equal(live.state().lastRun.added,0);
 fail=true;
 await live.action('search',request(live));
 const state=open().state();
 assert.equal(state.lastRun.status,'failed');
 assert.equal(state.candidates.length,1);
 assert.equal(state.candidates[0].draft,save.draft);
 assert.equal(state.candidates[0].status,'submitted');
 assert.equal(state.candidates[0].entryUrl,save.entryUrl);
});
test('daily schedule is explicit, persists across restart and runs once per configured local day',async t=>{
 let now=new Date('2026-01-01T01:59:00Z'),calls=0;
 const {live,open}=setup(t,{clock:()=>now,search:async()=>{calls++;return []}});
 live.store.saveConfig({...live.store.config(),timezone:'Asia/Shanghai'});
 await live.tick();
 await live.action('schedule',request(live,{enabled:true,time:'10:00'}));
 await live.tick();assert.equal(calls,0);
 now=new Date('2026-01-01T02:00:00Z');
 await live.tick();
 const next=open();
 await next.tick();assert.equal(calls,1);
 now=new Date('2026-01-02T02:01:00Z');
 await next.tick();assert.equal(calls,2);
 await next.action('schedule',request(next,{enabled:false,time:'10:00'}));
 now=new Date('2026-01-03T02:01:00Z');
 await next.tick();assert.equal(calls,2);
});
test('concurrent and excess calls blocked before network access',async t=>{
 let done;
 const {live}=setup(t,{search:()=>new Promise(resolve=>{done=resolve})});
 live.store.saveConfig({...live.store.config(),dailyCalls:1});
 const work=live.action('search',request(live));
 await assert.rejects(live.action('search',request(live)),{code:'ACTION_BUSY'});
 done([]);await work;
 await assert.rejects(live.action('search',request(live)),{code:'BUDGET_EXHAUSTED'});
});
 test('scheduled budget block is persisted once without another request',async t=>{
  let calls=0;
  const {live,open}=setup(t,{search:async()=>{calls++;return []}});
  live.store.saveConfig({...live.store.config(),dailyCalls:1});
  await live.action('search',request(live));
  await live.action('schedule',request(live,{enabled:true,time:'00:00'}));
  await live.tick();
  const next=open();
  const state=next.state();
  assert.equal(state.lastRun.status,'budget');
  await next.tick();
  assert.equal(next.state().version,state.version);
  assert.equal(calls,1);
 });
 test('searchNews follows canonical same-origin Google News RSS redirects and rejects cross-origin or looping redirects',async()=>{
  const seen=[];
  const xml=feed(item('https://www.mobiili.fi','AI-muistiinpanot testissä'));
  const rows=await searchNews('tekoäly muistiinpano','FI',AbortSignal.timeout(5000),async(url,options)=>{
   seen.push(url);
   assert.equal(options.redirect,'manual');
   if(seen.length===1){
    return new Response('',{status:302,headers:{location:'https://news.google.com/rss/search?q=teko%C3%A4ly+muistiinpano&hl=fi-FI&gl=FI&ceid=FI:fi'}});
   }
   return new Response(xml,{status:200,headers:{'content-type':'application/rss+xml'}});
  });
  assert.equal(seen.length,2);
  assert.match(seen[1],/hl=fi-FI/);
  assert.equal(rows.length,1);
  assert.equal(rows[0].host,'mobiili.fi');
  await assert.rejects(searchNews('ai','FI',AbortSignal.timeout(5000),async()=>new Response('',{status:302,headers:{location:'https://evil.example/rss/search'}})),{message:'redirect'});
  await assert.rejects(searchNews('ai','FI',AbortSignal.timeout(5000),async()=>new Response('',{status:302,headers:{location:'https://news.google.com/home'}})),{message:'redirect'});
  await assert.rejects(searchNews('ai','FI',AbortSignal.timeout(5000),async()=>new Response('',{status:302,headers:{location:'https://news.google.com/rss/search?q=loop'}})),{message:'search'});
 });

 test('lastRunCandidateIds scopes strictly to the latest discovery run while preserving history for deduplication',async t=>{
  let round=0;
  const {live}=setup(t,{
   planner:async input=>[{market:input.markets[0],query:round===1?'run one query':'run two query',reason:'Test'}],
   search:async()=>round===1
    ?readNews(feed(item('https://first.example','First article')))
    :readNews(feed(item('https://second.example','Second article')))
  });
  assert.equal(live.state().lastRunCandidateIds,null);
  round=1;
  await live.action('search',{mode:'manual',markets:['DE'],exclude:[],brief:'',expectedVersion:live.state().version});
  const s1=live.state();
  assert.equal(s1.candidates.length,1);
  assert.equal(s1.lastRunCandidateIds.length,1);
  const firstId=s1.candidates[0].id;
  assert.deepEqual(s1.lastRunCandidateIds,[firstId]);

  round=2;
  await live.action('search',{mode:'manual',markets:['FI'],exclude:[],brief:'',expectedVersion:s1.version});
  const s2=live.state();
  assert.equal(s2.candidates.length,2);
  const secondId=s2.candidates.find(c=>c.id!==firstId).id;
  assert.deepEqual(s2.lastRunCandidateIds,[secondId]);
 });
