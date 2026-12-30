import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.mjs';
import {LiveDiscovery} from '../src/live.mjs';
const policy={mode:'manual',markets:['DE','GB','US','JP'],exclude:[],brief:'',quality:{preference:'auto',types:[]}};
function setup(t,limit){
 const dir=mkdtempSync(join(tmpdir(),'channel-budget-'));
 const store=new Store(join(dir,'state.sqlite'),{projectId:'budget'});
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});
 store.saveConfig({...store.config(),runCalls:limit,dailyCalls:limit});
 let checks=0,scores=0,searches=0;
 const live=new LiveDiscovery(store,{planner:({markets})=>markets.map(market=>({market,query:market+' tools',reason:'Fit'})),
 search:async(q,market)=>{searches++;return [{host:market.toLowerCase()+'.example',name:market,url:'https://'+market.toLowerCase()+'.example/',title:'Tools',sourceUrl:'https://source.example/'}]},
 channelOptions:{sites:[],community:async()=>[],inspect:async(url,{beforeRequest})=>{
 checks++;beforeRequest();return {url,title:'Tools',text:'Tools for teams',entryUrl:url,kind:'form',fee:'free',login:'no'};
 },score:async({channels})=>{scores++;return channels.map(c=>({id:c.id,score:80,points:{product:20}}))}}});
 return {store,live,counts:()=>({checks,scores,searches})};
}
test('limited searches leave a page check and batch score, without exceeding shared limits',async t=>{
 const {live,store,counts}=setup(t,5);
 const state=(await live.action('search',{...policy,expectedVersion:1})).live;
 assert.ok(counts().searches<4);assert.ok(counts().checks>=1);assert.equal(counts().scores,1);
 assert.equal(state.lastRun.screen.scored,1);
 assert.equal(store.db.prepare('SELECT count(*) n FROM calls').get().n,5);
});
test('a small limit stops before search when checks and scoring cannot fit',async t=>{
 const {live,store,counts}=setup(t,3);
 const state=(await live.action('search',{...policy,expectedVersion:1})).live;
 assert.equal(counts().searches,0);assert.equal(counts().scores,0);
 assert.equal(state.lastRun.status,'budget');
 assert.ok(store.db.prepare('SELECT count(*) n FROM calls').get().n<=3);
});
test('scheduled destinations share their budget and retain later search, check and score capacity',async t=>{
 const {live,store,counts}=setup(t,9);
 let now=new Date('2026-01-01T00:00:00Z');live.clock=()=>now;
 await live.action('schedule',{...policy,markets:['DE','GB'],timeMode:'market',time:'10:00',enabled:true,expectedVersion:1});
 await live.tick();now=new Date('2026-01-01T11:00:00Z');await live.tick();
 assert.equal(counts().searches,2);assert.equal(counts().scores,2);
 assert.ok(store.db.prepare('SELECT count(*) n FROM calls').get().n<=9);
});
