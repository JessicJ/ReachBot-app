import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {LiveDiscovery} from '../src/live.mjs';
import {Campaign,initCampaign} from '../src/campaign.mjs';

const policy={mode:'manual',markets:['JP'],exclude:[],brief:''};
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'campaign-recovery-'));
 let store,campaign,live,now=new Date('2026-01-01T00:00:00Z'),serial=0;
 const docs=new Map(),prepared=[];
 const product={name:'Notes',domain:'Notes',audience:'Teams',version:1},approved={id:4,sourceVersion:1,content:{positioning:'Notes for teams',features:'Group notes',difference:'Simple',audience:'Teams',scenarios:'Team work',keywords:'Notes'}};
 const x={fail:new Set(),docs,prepared};
 x.open=()=>{
  store?.close();store=new Store(join(dir,'data.sqlite'),{projectId:'campaign-recovery'});initCampaign(store.db);
  live=new LiveDiscovery(store,{clock:()=>now,context:()=>({product,approved,site:{version:1}}),
   planner:input=>input.markets.map(market=>({market,query:'Notes '+market+' '+(++serial),reason:'Team tools'})),
   search:async()=>[1,2].map(n=>({host:'press'+n+'.example.org',url:'https://press'+n+'.example.org',name:'Press '+n,sourceUrl:'https://press'+n+'.example.org/article',title:'Notes review'}))});
  const state=live.state.bind(live);
  live.state=()=>{const s=state();s.candidates=s.candidates.map(c=>({...c,quality:{...c.quality,email:'editor@'+new URL(c.sourceUrl).hostname}}));return s};
  const drafts={live,clock:()=>now,product:()=>product,briefs:{state:()=>({site:{version:1},approved})},running:new Set(),
   list:()=>[...docs.values()],record:id=>docs.get(id),get:id=>docs.get(id),prepare:async(body,work)=>{
    prepared.push({...body,work});if(x.fail.has(body.candidateId))throw Error('failure');
    const d={candidateId:body.candidateId,candidateVersion:body.expectedVersion,version:1,stale:false};docs.set(d.candidateId,d);return d;
   }};
  campaign=new Campaign({store,drafts,generate:async()=>{throw Error('unexpected preview')}});
  Object.assign(x,{store,live,campaign,drafts});return x;
 };
 x.setTime=time=>{now=new Date(time)};
 x.drain=async()=>{for(let i=0;i<20;i++){const jobs=[...campaign.active.values()].map(v=>v.task);if(!jobs.length)return;await Promise.all(jobs)}throw Error('campaign did not settle')};
 t.after(async()=>{await campaign.stop();store.close();rmSync(dir,{recursive:true,force:true})});return x.open();
}
const search=(x,prepareEmails)=>x.campaign.discovery('search',{...policy,expectedVersion:x.live.state().version,prepareEmails});
const schedule=(x,prepareEmails)=>x.campaign.discovery('schedule',{...policy,time:'10:00',timeMode:'market',enabled:true,expectedVersion:x.live.state().version,prepareEmails});

test('explicit discovery prepares only opted-in run results and reports completed items',async t=>{
 const x=fixture(t);await search(x,false);await x.drain();assert.equal(x.prepared.length,0);
 await search(x,true);await x.drain();
 assert.equal(x.prepared.length,2);assert.ok(x.prepared.every(p=>p.market==='JP'&&typeof p.work.reserve==='function'));
 const batch=x.campaign.state().batch;assert.equal(batch.items.length,2);assert.ok(batch.items.every(i=>i.status==='done'&&i.version===1));
 assert.equal(x.store.db.prepare('SELECT count(*) n FROM campaign_sources').get().n,0);
});

test('daily discovery freezes the opted-in schedule identity and turning it off cancels its intent',async t=>{
 const x=fixture(t);await schedule(x,true);const opted=x.campaign.plan();assert.ok(opted);assert.equal(x.campaign.state().prepareEmails,true);
 await x.live.tick();const plan=x.live.state().marketPlan;
 x.setTime(plan.items[0].nextAt);await x.live.tick();await x.drain();assert.equal(x.prepared.length,2);
 await schedule(x,false);assert.equal(x.campaign.plan(),'');assert.equal(x.campaign.state().prepareEmails,false);
});

test('completed discovery survives interruption before callback and sources are consumed exactly once',async t=>{
 const x=fixture(t);x.live.smart.afterRun=()=>{};
 await search(x,true);assert.equal(x.prepared.length,0);assert.equal(x.store.db.prepare('SELECT count(*) n FROM campaign_sources').get().n,1);
 await x.campaign.stop();x.open();x.campaign.wake();await x.drain();assert.equal(x.prepared.length,2);
 x.campaign.wake();await x.drain();assert.equal(x.prepared.length,2);
 assert.ok(x.campaign.state().batch.items.every(i=>i.status==='done'));
});

test('stale scheduled intent is discarded and one failed email leaves the other item complete',async t=>{
 const x=fixture(t);await schedule(x,true);await x.live.tick();x.live.smart.afterRun=()=>{};
 x.setTime(x.live.state().marketPlan.items[0].nextAt);await x.live.tick();
 assert.equal(x.store.db.prepare('SELECT count(*) n FROM campaign_sources').get().n,1);
 await schedule(x,false);x.campaign.wake();await x.drain();assert.equal(x.prepared.length,0);
 x.live.smart.afterRun=()=>{};await search(x,true);
 const candidate=x.live.state().candidates[0];x.fail.add(candidate.id);
 x.campaign.wake();await x.drain();
 const items=x.campaign.state().batch.items;assert.equal(items.filter(i=>i.status==='failed').length,1);assert.equal(items.filter(i=>i.status==='done').length,1);
 assert.equal(items.find(i=>i.status==='failed').error,'准备失败，请重试');
});
test('automatic preparation includes verified forms without email and preserves human drafts',async t=>{
 const x=fixture(t),state=x.live.state.bind(x.live);
 x.live.state=()=>{const s=state();s.candidates=s.candidates.map((c,i)=>({...c,draft:i?'Already written by the user':'',quality:{kind:'form',entryUrl:'https://'+new URL(c.sourceUrl).hostname+'/submit'}}));return s};
 await search(x,true);await x.drain();assert.equal(x.prepared.length,1);
 assert.equal(x.campaign.batch({profileId:x.campaign.profile().id,version:x.campaign.preferences().version}),null);assert.equal(x.prepared.length,1);
});

test('global directory discovery prepares and independently reviews a form once, and records only explicit submission',async t=>{
 const {OutreachDrafts}=await import('../src/outreach-drafts.mjs');
 const {platforms}=await import('../public/core/submission.js');
 const site=platforms.find(s=>s.name==='YourHack AI'),dir=mkdtempSync(join(tmpdir(),'directory-flow-'));
 const product={name:'Notebook',siteUrl:'https://notebook.example/',domain:'Notes',audience:'Teams',version:1};
 const approved={id:4,sourceVersion:1,content:{positioning:'Research notebook',features:'Group notes',audience:'Teams',difference:'Simple',scenarios:'Team work'}};
 const context=()=>({product,approved,site:{version:1,url:product.siteUrl}});
 let store,live,drafts,campaign,calls=0;
 const dimensions=Object.fromEntries(['headline','fit','value','specificity','tone'].map(k=>[k,{score:17,reason:'具体准确',suggestion:'可保留'}]));
 const open=()=>{
  store=new Store(join(dir,'data.sqlite'),{projectId:'directory-flow'});initCampaign(store.db);
  live=new LiveDiscovery(store,{context,planner:({markets})=>markets.map(market=>({market,query:'team tools',reason:'notes'})),search:async()=>[],
   channelOptions:{sites:[site],community:async()=>[],inspect:async url=>({url,title:'List Your Tool or Project | yourhack.ai',kind:'unknown',text:'List your research tools',entryUrl:'',email:''}),
    score:async({channels})=>channels.map(c=>({id:c.id,type:'directory',score:65,points:{product:22},reason:'Research tools'}))}});
  drafts=new OutreachDrafts({store,live,briefs:{state:context},product:()=>product,generate:async(prompt,data)=>{
   calls++;
   if(data.draft)return {content:{issues:[],dimensions}};
   assert.equal(data.language,'en');assert.equal(data.format,'product listing form');
   return {content:{subject:'Notebook',text:'Organize research notes with your team.',quote:'research tools',rationale:'Research tools',issues:[]}};
  }});
  campaign=new Campaign({store,drafts});
 };
 const close=async()=>{await campaign.stop();store.close()};
 const drain=async()=>{for(let i=0;i<20;i++){const jobs=[...campaign.active.values()].map(v=>v.task);if(!jobs.length)return;await Promise.all(jobs)}throw Error('campaign did not settle')};
 open();t.after(async()=>{await close();rmSync(dir,{recursive:true,force:true})});
 await campaign.discovery('search',{...policy,expectedVersion:live.state().version,quality:{preference:'auto',types:['directory']},prepareEmails:true});
 await drain();
 const candidate=live.state().candidates[0];
 assert.equal(candidate.market,'GLOBAL');assert.equal(candidate.status,'pending');
 assert.equal(drafts.get(candidate.id)?.kind,'form');assert.equal(calls,2);
 await close();open();campaign.wake();await drain();
 const saved=drafts.get(candidate.id);assert.equal(saved.stale,false);assert.equal(saved.review.checked,true);assert.equal(saved.review.editorial.score,85);
 assert.equal(live.state().candidates[0].status,'pending');
 await live.action('save',{id:candidate.id,status:'submitted',entryUrl:'',draft:'',expectedVersion:candidate.version});
 await close();open();campaign.wake();await drain();
 assert.equal(live.state().candidates[0].status,'submitted');assert.equal(drafts.get(candidate.id).text,saved.text);
 assert.equal(store.db.prepare('SELECT count(*) n FROM gmail_deliveries').get().n,0);assert.equal(calls,2);
});
