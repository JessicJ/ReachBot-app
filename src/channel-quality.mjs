import {randomUUID} from 'node:crypto';
import {localDay} from './config.mjs';
import {channelHistory,identity} from './channel-ranking.mjs';
import {inspectChannel,searchCommunity,platforms} from './channel-sources.mjs';
import {scoreChannels} from './channel-score.mjs';

const types=['tech','directory','review','launch','vertical','community','newsletter','blog','resource'];
const preferences=['free','high','direct'];
export function validQuality(q){
 if(!q||typeof q!=='object'||Array.isArray(q))return false;
 const keys=Object.keys(q).sort().join(',');
 const legacy=keys==='preference,types'&&['auto',...preferences].includes(q.preference);
 const combined=keys==='preferences,types'&&Array.isArray(q.preferences)&&q.preferences.length>=2&&q.preferences.length<=3&&q.preferences.every(p=>preferences.includes(p))&&new Set(q.preferences).size===q.preferences.length;
 return (legacy||combined)&&Array.isArray(q.types)&&q.types.length<=types.length&&q.types.every(t=>types.includes(t))&&new Set(q.types).size===q.types.length;
}
export function normalizeQuality(q){
 return q.preferences?{preferences:preferences.filter(p=>q.preferences.includes(p)),types:[...q.types]}:{preference:q.preference,types:[...q.types]};
}
export function recordHit(db,run,hit,market,query,at){
 const host=identity(hit.host);
 const added=db.prepare("INSERT INTO news_candidates VALUES(?,?,?,?,?,?,?,?,?,'pending','','',1) ON CONFLICT(host) DO NOTHING")
  .run(randomUUID(),host,hit.name,hit.url,hit.sourceUrl,hit.title,query,market,at).changes;
 run.added+=added;
 const {id}=db.prepare('SELECT id FROM news_candidates WHERE host=?').get(host);
 db.prepare('INSERT OR IGNORE INTO market_hits VALUES(?,?,?,?,?,?,?)').run(id,run.id,market,query,hit.title,hit.sourceUrl,at);
 return {id,added};
}

// One bounded batch. Preserve the last call for scoring the pages actually read.
export async function screenChannels(discovery,run,{room,reserve,current,stopped,deadline,cfg,searching,planning,publicationDates}){
 const {db,store,live,channelOptions={}}=discovery;
 const {community=searchCommunity,inspect=inspectChannel,sites=platforms}=channelOptions;
 const screen=run.screen={status:'running',community:'pending',platforms:0,failed:0,checked:0,scored:0};
 const save=()=>store.transaction(()=>discovery.save(run));
 const now=()=>live.clock().toISOString();
 const interrupted=()=>stopped()||!current();
 const remaining=()=>Math.max(1,deadline-Date.now());
 const allow=(keep=0)=>{
  if(interrupted()){screen.status='skipped';return false}
  if(Date.now()>=deadline){screen.status='budget';return false}
  try{reserve(keep);return true}
  catch(error){if(error.code!=='BUDGET_EXHAUSTED')throw error;screen.status='budget';return false}
 };
 save();
 const query=(run.items.find(i=>['US','GB','CA','AU','IN'].includes(i.market))??run.items[0]).query;
 const communityRows=[];
 if(run.items.reduce((n,i)=>n+(i.attempts??0),0)>=cfg.searchRequests||room()<3)screen.community='budget';
 else await searching(async()=>{
  if(!allow(2)){screen.community=screen.status;return}
  screen.community='running';save();
  let hits;
  try{hits=await community(query,AbortSignal.timeout(Math.min(12000,remaining())))}
  catch{screen.community='failed';return}
  if(interrupted()){screen.community='skipped';return}
  screen.community=hits.length?'completed':'empty';
  store.transaction(()=>{
   for(const hit of hits.slice(0,12)){
    const {id}=recordHit(db,run,hit,'GLOBAL',query,now());
    communityRows.push({...hit,id,provider:'community',market:'GLOBAL'});
   }
   discovery.save(run);
  });
 });
 const prior=channelHistory(db);
 const news=db.prepare(`SELECT c.id,c.name,c.host,c.url,h.market,h.title,h.source_url AS sourceUrl
  FROM market_hits h JOIN news_candidates c ON c.id=h.candidate_id WHERE h.run_id=? AND h.market!='GLOBAL'
  ORDER BY h.rowid`).all(run.id).map(c=>({...c,provider:'news',published:publicationDates.get(c.id+c.market)}));
 const selected=run.quality.types;
 const choices=sites.filter(s=>!selected.length||selected.includes(s.type)).map(s=>({...s,host:identity(new URL(s.url).hostname),provider:'platform',market:'GLOBAL'}));
 const recent=c=>prior.reviews.get(c.id??prior.ids.get(identity(c.host)))?.at??'';
 // Rotate previously checked sites behind unexamined ones. Interleave sources.
 const queue=[],seen=new Set();
 // Prefer actual review/roundup headlines over vendor announcements.
 news.sort((a,b)=>Number(/review|best |vergleich|test |评测|推荐|比較|レビュー/i.test(b.title))-Number(/review|best |vergleich|test |评测|推荐|比較|レビュー/i.test(a.title)));
 for(const group of [choices,news,communityRows])group.sort((a,b)=>recent(a).localeCompare(recent(b)));
 // Avoid letting the fastest responding market occupy every news slot.
 const editions=run.items.map(item=>news.filter(c=>c.market===item.market)),balanced=[];
 while(editions.some(group=>group.length))for(const group of editions)if(group.length)balanced.push(group.shift());
 const groups=[choices,balanced,communityRows];
 while(groups.some(g=>g.length))for(const group of groups){
  const c=group.shift();if(!c)continue;
  const key=identity(c.host);
  if(seen.has(key)||prior.withheld.has(key))continue;
  seen.add(key);queue.push(c);
 }
 const batch=[];
 const write=(id,data)=>db.prepare('INSERT OR REPLACE INTO channel_reviews VALUES(?,?,?)').run(id,run.id,JSON.stringify(data));
 for(const c of queue.slice(0,8)){
  if(screen.status!=='running')break;
  await searching(async()=>{
   if(!allow(1))return;
   let page,first=true;
   const beforeRequest=()=>{if(interrupted()||Date.now()>=deadline)throw Error('stopped');if(!first&&!allow(1))throw Error('channel limit');first=false};
   try{
    page=await inspect(c.url,{beforeRequest,timeoutMs:Math.min(9000,remaining())});
    if(page.entryUrl&&page.entryUrl!==page.url&&new URL(page.entryUrl).origin===new URL(page.url).origin){
     const target=page.entryUrl;
     // A homepage link alone cannot prove the destination still accepts pitches.
     page={...page,linkedEntry:target,entryUrl:'',kind:page.email?'email':'unknown',linkedKind:page.kind};
     if(room()>1&&allow(1)){
      first=true;
      try{
       const entry=await inspect(target,{beforeRequest,timeoutMs:Math.min(9000,remaining())});
       page={...(page.location?{location:page.location}:{}),...entry,entryUrl:entry.url,kind:entry.kind==='form'?'form':page.linkedKind,
        closed:entry.closed||page.closed,email:entry.email||page.email,originUrl:page.url,originTitle:page.title,originText:page.text.slice(0,500)};
      }catch{screen.failed++}
     }
    }
   }
   catch{
    const id=c.id??prior.ids.get(identity(c.host)),old=prior.reviews.get(id);
    if(old&&!interrupted()&&screen.status==='running')store.transaction(()=>write(id,{...old,unreachable:true,score:null,points:null,reason:'',evidence:null}));
    screen.failed++;save();return;
   }
   if(interrupted()){screen.status='skipped';return}
   store.transaction(()=>{
    if(c.provider==='platform'){
     c.id=recordHit(db,run,{...c,title:page.title,sourceUrl:page.url},'GLOBAL',c.name,now()).id;
     screen.platforms++;
    }
    const data={...page,date:c.published||page.date,dateSource:c.published?'news':'page',id:c.id,name:c.name,market:c.market,provider:c.provider,type:c.type??'',
     sourceTitle:c.provider==='platform'?'':c.title,sourceUrl:c.sourceUrl??page.url,score:null,at:now(),
     productVersion:run.productVersion,approvedId:run.approvedId,sourceVersion:run.sourceVersion,ruleVersion:1};
    write(c.id,data);batch.push(data);screen.checked++;discovery.save(run);
   });
  });
 }
 if(!batch.length){if(screen.status==='running')screen.status=screen.failed?'failed':'empty';return}
 await planning(async()=>{
  if(!allow())return;
  run.scoring={ids:batch.map(c=>c.id),day:localDay(live.clock(),cfg.timezone)};
  save();
  await scoreBatch(discovery,run,interrupted);
 });
}

// Rehydrate the exact ordered evidence for this run, including on a later readback.
export async function scoreBatch(discovery,run,interrupted,resumeOnly=false){
 const {store,db,channelOptions={}}=discovery;
 const {score=scoreChannels}=channelOptions;
 const screen=run.screen;
 const read=db.prepare('SELECT body FROM channel_reviews WHERE candidate_id=? AND run_id=?');
 const batch=run.scoring.ids.map(id=>JSON.parse(read.get(id,run.id).body));
 if(interrupted()){screen.status='skipped';return}
 let rows;
 try{
  rows=await score({product:run.productSnapshot,channels:batch,day:run.scoring.day,markets:run.items.map(i=>i.market),resumeOnly});
 }catch(error){
  if(error?.code==='MAH_PENDING'){screen.status='pending';throw error}
  screen.status='failed';return;
 }
 if(interrupted()){screen.status='skipped';return}
 store.transaction(()=>{
  for(const data of batch){
   const result=rows.find(r=>r.id===data.id);
   if(!result)continue;
   db.prepare('UPDATE channel_reviews SET body=? WHERE candidate_id=? AND run_id=?').run(JSON.stringify({...data,...result}),data.id,run.id);
   screen.scored++;
  }
  screen.status=screen.scored===batch.length?'completed':screen.scored?'partial':'failed';
  discovery.save(run);
 });
}
