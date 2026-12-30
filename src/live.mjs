import {randomUUID} from 'node:crypto';
import {isIP} from 'node:net';
import {fail,localDay} from './config.mjs';

import {MarketDiscovery,initMarkets,batchState,editions} from './market-discovery.mjs';
import {catalog} from './market-plan.mjs';
const invalid=()=>fail('BODY_INVALID','请检查关键词、市场、时间和渠道资料。');
const conflict=()=>fail('CONFIG_CONFLICT','记录已变化，请刷新后核对。',409);
function fields(value,keys){
 if(!value || typeof value!=='object' || Array.isArray(value) ||
    Object.keys(value).sort().join(' ')!==keys.split(' ').sort().join(' ')) invalid();
}
function publicLink(value){
 try{
  const u=new URL(value);
  const host=u.hostname.replace(/\.$/,'');
  if(u.protocol==='https:' && !u.username && !u.password && !u.port && host.includes('.') &&
     !isIP(host) && !host.startsWith('[') && !/\.(local|localhost|internal)$/i.test(host))return u;
 }catch{}
}
function decode(value){
 return value.trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/,'$1')
  .replace(/&(amp|quot|apos|lt|gt|#x[\da-f]{1,6}|#\d{1,7});/gi,(_,key)=>{
   const code=key.startsWith('#')?Number('0'+key.slice(1)):NaN;
   if(Number.isInteger(code)&&code>0&&code<=0x10ffff)return String.fromCodePoint(code);
   return ({amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'})[key]??'';
  });
}
// Only read the publisher and article links. Only explicit screening may read a publisher website.
export function readNews(xml){
 if(!xml.includes('<rss ')||!xml.includes('</channel>')||!xml.includes('</rss>'))throw Error('feed');
 const sources=new Map();
 let seen=false;
 for(const [,item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)){
  seen=true;
  const source=item.match(/<source\s+url="([^"]+)">([^<]+)<\/source>/);
  const title=decode(item.match(/<title>([\s\S]*?)<\/title>/)?.[1]??'');
  const article=publicLink(decode(item.match(/<link>([^<]+)<\/link>/)?.[1]??''));
  const site=source&&publicLink(decode(source[1]));
  if(!site||!article||article.hostname!=='news.google.com'||!title||article.href.length>4096)continue;
  const host=site.hostname.replace(/^www\./,'');
  const published=Date.parse(item.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1]??'');
  if(!sources.has(host))sources.set(host,{host,name:decode(source[2]).slice(0,160),url:site.origin,
    title:title.slice(0,500),sourceUrl:article.href,...(Number.isFinite(published)?{published:new Date(published).toISOString()}:{})});
 }
 if(seen&&!sources.size)throw Error('unreadable');
 return [...sources.values()].slice(0,30);
}
export async function searchNews(query,market,signal,fetchImpl=fetch){
 const params=new URLSearchParams({q:query,hl:editions[market],gl:market,ceid:catalog.find(c=>c.code===market)?.ceid??market+':'+editions[market].split('-')[0]});
 let url='https://news.google.com/rss/search?'+params,response;
 for(let hops=0;hops<3;hops++){
  response=await fetchImpl(url,{signal,redirect:'manual'});
  if(response.status>=300&&response.status<400){
   const loc=response.headers.get('location');
   await response.body?.cancel();
   let next;
   try{next=loc?new URL(loc,url):null;}catch{next=null;}
   if(!next||next.origin!=='https://news.google.com'||!next.pathname.startsWith('/rss/'))throw Object.assign(Error('redirect'),{status:response.status});
   url=next.href;
   continue;
  }
  break;
 }
 if(!response?.ok){await response?.body?.cancel();throw Object.assign(Error('search'),{status:response?.status});}
 let size=0;
 const chunks=[];
 for await(const chunk of response.body){
  if((size+=chunk.length)>2_000_000)throw Error('size');
  chunks.push(chunk);
 }
 return readNews(Buffer.concat(chunks).toString('utf8'));
}

export function initLive(db,time){
   db.exec(`
    CREATE TABLE IF NOT EXISTS news_settings(
     id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, schedule TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS news_runs(
     id TEXT PRIMARY KEY, query TEXT NOT NULL, market TEXT NOT NULL, at TEXT NOT NULL,
     status TEXT NOT NULL, added INTEGER NOT NULL, scheduled_day TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS news_candidates(
     id TEXT PRIMARY KEY, host TEXT UNIQUE NOT NULL, name TEXT, url TEXT, sourceUrl TEXT,
     title TEXT, query TEXT, market TEXT, at TEXT, status TEXT, draft TEXT, entryUrl TEXT, version INTEGER);
   `);
   initMarkets(db);
   db.prepare('INSERT OR IGNORE INTO news_settings VALUES(1,1,?)')
    .run(JSON.stringify({enabled:false,time:time,query:'',market:'GB'}));
}

export class LiveDiscovery {
 constructor(store,{clock=()=>new Date(),search=searchNews,...options}={}){
  this.store=store;
  this.clock=clock;
  this.search=search;
  this.db=store.db;
  this.smart=new MarketDiscovery(this,options);
 }
 settings(){
  const row=this.db.prepare('SELECT version,schedule FROM news_settings').get();
  const rowRun=this.db.prepare('SELECT id,status,at,query,market,added FROM news_runs ORDER BY rowid DESC LIMIT 1').get();
  const batch=rowRun&&batchState(this.db,rowRun);
  if(batch)return {version:row.version,schedule:JSON.parse(row.schedule),lastRun:batch};
  const lastRun=rowRun??null;
  if(lastRun?.status==='running'&&+this.clock()-Date.parse(lastRun.at)>60000)lastRun.status='failed';
  return {version:row.version,schedule:JSON.parse(row.schedule),lastRun};
 }
 state(){
  return this.store.readTransaction(()=>{
   const candidates=this.db.prepare('SELECT id,name,url,sourceUrl,title,query,market,at,status,draft,entryUrl,version FROM news_candidates ORDER BY rowid DESC').all();
   const matches=new Map();
   // Keep all observations on disk; show the most recent article for each edition.
   for(const hit of this.db.prepare(`SELECT candidate_id,market,query,title,source_url AS sourceUrl,at
     FROM market_hits WHERE rowid IN (SELECT max(rowid) FROM market_hits GROUP BY candidate_id,market)
     ORDER BY rowid DESC`).all()){
    if(!matches.has(hit.candidate_id))matches.set(hit.candidate_id,[]);
    matches.get(hit.candidate_id).push(hit);
   }
   for(const c of candidates){
    c.observations=matches.get(c.id)??[];
    c.markets=[...new Set([c.market,...c.observations.map(hit=>hit.market)])];
   }
   const settings=this.settings(),prefs=this.smart.preferences();
   let lastRunCandidateIds=null;
   if(settings.lastRun?.id){
    const isBatch=Boolean(this.db.prepare('SELECT 1 FROM market_batches WHERE id=?').get(settings.lastRun.id));
    if(isBatch){
     const ids=new Set([
      ...this.db.prepare('SELECT candidate_id FROM market_hits WHERE run_id=?').all(settings.lastRun.id).map(r=>r.candidate_id),
      ...this.db.prepare('SELECT candidate_id FROM channel_reviews WHERE run_id=?').all(settings.lastRun.id).map(r=>r.candidate_id)
     ]);
     lastRunCandidateIds=[...ids];
    }else{
     lastRunCandidateIds=this.db.prepare('SELECT id FROM news_candidates WHERE at=? AND query=? AND market=?')
      .all(settings.lastRun.at,settings.lastRun.query,settings.lastRun.market).map(r=>r.id);
    }
   }
   const scope=settings.lastRun?.scheduleId&&settings.lastRun.scheduleId===prefs.marketPlan?.id
    ?prefs.marketPlan.items:settings.lastRun?.items;
   const recommendations=this.smart.recommendations(candidates,settings.lastRun?.quality??prefs.strategy?.quality,scope?.map(i=>i.market));
   return {...settings,...prefs,candidates,recommendations,lastRunCandidateIds};
  });
 }
 async action(action,body,prepareEmails=false){
  if(action==='strategy'){
   this.smart.saveStrategy(body);
  }else if(action==='pause'||action==='schedule'&&body?.mode!==undefined){
   this.smart.edit(action,body,prepareEmails);
  }else if(action==='search'&&body?.mode!==undefined){
   await this.smart.start(body,null,null,prepareEmails);
  }else if(action==='save'){
   fields(body,'id status draft entryUrl expectedVersion');
   const {id,status,draft,entryUrl,expectedVersion}=body;
   if(typeof id!=='string'||!['pending','shortlisted','skipped','submitted'].includes(status)||
     typeof draft!=='string'||draft.length>1500||typeof entryUrl!=='string'||entryUrl.length>1500||
     (entryUrl&&!publicLink(entryUrl))||!Number.isSafeInteger(expectedVersion))invalid();
   this.store.transaction(()=>{
    this.store.assertProject();
    if(!this.db.prepare('UPDATE news_candidates SET status=?, draft=?, entryUrl=?, version=version+1 WHERE id=? AND version=?')
     .run(status,draft,entryUrl?publicLink(entryUrl).href:'',id,expectedVersion).changes)conflict();
   });
  }else{
   if(!['search','schedule'].includes(action))invalid();
   fields(body,action==='search'?'query market expectedVersion':'query market expectedVersion time enabled');
   const {market,enabled,time,expectedVersion}=body;
   if(typeof body.query!=='string'||typeof market!=='string'||!Object.hasOwn(editions,market))invalid();
   const query=body.query.trim();
   if(!query||query.length>120||/[\x00-\x1f]/.test(query))invalid();
   if(action==='schedule'){
    if(typeof enabled!=='boolean'||typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))invalid();
    this.store.transaction(()=>{
     this.store.assertProject();
     if(this.settings().version!==expectedVersion)conflict();
     this.db.prepare('UPDATE news_settings SET version=version+1,schedule=?').run(JSON.stringify({query,market,time,enabled}));
    });
   }else await this.run(query,market,expectedVersion);
  }
  return {live:this.state()};
 }
 async tick({resumeScores=false,resuming=false}={}){
  const {schedule,version}=this.store.readTransaction(()=>this.settings());
  if(!schedule.enabled)return;
  if(schedule.timeMode==='market')return this.smart.tickMarkets(resumeScores);
  if(resuming){
   if(!schedule.mode)return;
   const last=this.settings().lastRun;
   if(last?.error!=='MAH_PENDING'||!last.scheduled||last.scheduleId)return;
   const prior=this.db.prepare('SELECT scheduled_day FROM news_runs WHERE id=?').get(last.id);
   const {time,enabled,...policy}=schedule;
   if(prior?.scheduled_day)return this.smart.start({...policy,expectedVersion:version},prior.scheduled_day);
   return;
  }
  const now=this.clock(),timeZone=this.store.config().timezone;
  const time=new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
  if(time<schedule.time)return;
  const day=localDay(now,timeZone);
  if(schedule.mode){
   if(this.db.prepare('SELECT 1 FROM news_runs WHERE scheduled_day=?').get(day))return;
   const {time:scheduledTime,enabled,...policy}=schedule;
   await this.smart.start({...policy,expectedVersion:version},day);
  }else await this.run(schedule.query,schedule.market,version,day);
 }
 async run(query,market,expectedVersion,day=null){
  const id=randomUUID(),now=this.clock(),at=now.toISOString();
  const timeout=this.store.transaction(()=>{
   this.store.assertProject();
   const {version,lastRun}=this.settings();
   if(version!==expectedVersion)conflict();
   if(day&&this.db.prepare('SELECT 1 FROM news_runs WHERE scheduled_day=?').get(day))return 0;
   if(['planning','running'].includes(lastRun?.status))fail('ACTION_BUSY','正在查询，请稍后刷新。',409);
   this.db.exec("UPDATE news_runs SET status='failed' WHERE status='running'");
   try{this.store.reserveCallInTransaction(id,now);}
   catch(error){
    if(!day||error.code!=='BUDGET_EXHAUSTED')throw error;
    this.db.prepare("INSERT INTO news_runs VALUES(?,?,?,?,'budget',0,?)").run(id,query,market,at,day);
    this.db.exec('UPDATE news_settings SET version=version+1');
    return 0;
   }
   this.db.prepare("INSERT INTO news_runs VALUES(?,?,?,?,'running',0,?)").run(id,query,market,at,day);
   this.db.exec('UPDATE news_settings SET version=version+1');
   return Math.min(20000,this.store.config().searchSeconds*1000);
  });
  if(!timeout)return;
  let rows;
  try{rows=await this.search(query,market,AbortSignal.timeout(timeout));}catch{rows=null;}
  this.store.transaction(()=>{
   this.store.assertProject();
   if(this.db.prepare('SELECT status FROM news_runs WHERE id=?').get(id)?.status!=='running')return;
   const add=this.db.prepare(`INSERT INTO news_candidates VALUES(?,?,?,?,?,?,?,?,?,'pending','','',1)
     ON CONFLICT(host) DO NOTHING`);
   let added=0;
   for(const r of rows??[])added+=add.run(randomUUID(),r.host,r.name,r.url,r.sourceUrl,r.title,query,market,at).changes;
   this.db.prepare('UPDATE news_runs SET status=?,added=? WHERE id=?').run(rows?'completed':'failed',added,id);
   this.db.exec('UPDATE news_settings SET version=version+1');
  });
 }
}
