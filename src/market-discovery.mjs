import {initChannels,recommend} from './channel-ranking.mjs';
import {isDeepStrictEqual} from 'node:util';
import {recordHit,scoreBatch,screenChannels,validQuality,normalizeQuality} from './channel-quality.mjs';
import {randomUUID} from 'node:crypto';
import {fail,localDay} from './config.mjs';
import {marketZone,nextMarketTime,localDate} from '../public/core/market-time.js';
import {catalog,planMarkets,validatePlan} from './market-plan.mjs';

export const editions=Object.fromEntries(catalog.filter(x=>x.language).map(x=>[x.code,x.language]));
const codes=Object.keys(editions);
const active=new Set();
function failureKind(error){
 if(error.name==='TimeoutError'||error.name==='AbortError')return 'timeout';
 if(error.status===429)return 'limited';
 if(error.status)return 'source';
 if(['unreadable','feed','size'].includes(error.message))return 'format';
 return 'network';
}
const invalid=()=>fail('MARKET_INVALID','请检查市场范围或推广要求。');
const busy=()=>fail('ACTION_BUSY','已有发现任务正在运行。',409);
const changed=()=>fail('CONFIG_CONFLICT','策略已变化，请刷新后重试。',409);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(' ')===keys.split(' ').sort().join(' ');
function markets(list,max){
 if(!Array.isArray(list)||list.length>max||new Set(list).size!==list.length||list.some(x=>typeof x!=='string'||!Object.hasOwn(editions,x)))invalid();
 return list;
}
function strategy(body,schedule){
 const enhanced=body?.quality!==undefined;
 if(enhanced&&!validQuality(body.quality))invalid();
 if(!exact(body,'mode markets exclude brief expectedVersion'+(enhanced?' quality':'')+(schedule?' enabled time':'')+(schedule&&body.timeMode!==undefined?' timeMode':'')))invalid();
 if(body.timeMode!==undefined&&body.timeMode!=='market')invalid();
 const {mode,brief}=body;
 if(!['manual','auto','hybrid'].includes(mode)||typeof brief!=='string'||brief.length>500||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(brief))invalid();
 const selected=markets(body.markets,mode==='auto'?0:mode==='manual'?12:8);
 const exclude=markets(body.exclude,codes.length);
 if((mode!=='auto'&&!selected.length)||selected.some(x=>exclude.includes(x)))invalid();
 const remaining=codes.length-exclude.length-selected.length;
 if((mode==='auto'&&remaining<2)||(mode==='hybrid'&&!remaining))invalid();
 return {mode,markets:selected,exclude,brief:brief.trim(),...(enhanced?{quality:normalizeQuality(body.quality)}:{})};
}
export function initMarkets(db){
 // Keep the legacy NOT NULL column for existing databases. Only strategy is used.
 db.exec(`
 CREATE TABLE IF NOT EXISTS market_preferences(id INTEGER PRIMARY KEY CHECK(id=1),strategy TEXT,groups_json TEXT NOT NULL);
 INSERT OR IGNORE INTO market_preferences VALUES(1,NULL,'[]');
 CREATE TABLE IF NOT EXISTS market_batches(id TEXT PRIMARY KEY REFERENCES news_runs(id),pid INTEGER NOT NULL,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS market_clock_plans(id TEXT PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS market_hits(candidate_id TEXT NOT NULL REFERENCES news_candidates(id),run_id TEXT NOT NULL REFERENCES news_runs(id),
 market TEXT NOT NULL,query TEXT NOT NULL,title TEXT NOT NULL,source_url TEXT NOT NULL,at TEXT NOT NULL,
 PRIMARY KEY(candidate_id,run_id,market));`);
 initChannels(db);
}

// Bound concurrency across products. Reserve budget only after acquiring a slot.
function pool(limit){
 let used=0;
 const waiting=[];
 return async work=>{
  if(used===limit)await new Promise(resolve=>waiting.push(resolve));else used++;
  try{return await work()}finally{if(waiting.length)waiting.shift()();else used--}
 };
}
const planning=pool(2),searching=pool(4);
const ongoing=x=>x==='running'||x==='planning';
function ownerAlive(pid,id){
 if(pid===process.pid)return active.has(id);
 try{process.kill(pid,0);return true}catch(error){return error.code!=='ESRCH'}
}
export function batchState(db,row){
 const batch=db.prepare('SELECT body,pid FROM market_batches WHERE id=?').get(row.id);
 if(!batch)return null;
 const run=JSON.parse(batch.body);
 delete run.planningInput;
 delete run.budgetId;
 delete run.scoring;
 delete run.productSnapshot; // historical evidence remains local; polling needs only the version
 if(ongoing(run.status)&&!ownerAlive(batch.pid,run.id)){
  run.status='interrupted';
  if(run.screen?.status==='running')run.screen.status='skipped';
  for(const item of run.items)if(['pending','running'].includes(item.status))item.status='skipped';
 }
 return run;
}
function productBasis({product,approved,site}){
 const {name,domain,audience}=product;
 const facts={name,domain,audience};
 if(approved){
  for(const key of ['positioning','features','difference','scenarios','keywords','audience'])facts[key]=approved.content[key];
 }else if(site)facts.website=[site.title,site.description,site.text].filter(Boolean).join(' ').slice(0,1000);
 return {facts,basis:approved?'approved':site?'website':'product',productVersion:product.version,approvedId:approved?.id??null,sourceVersion:approved?.sourceVersion??site?.version??null};
}
export class MarketDiscovery{
 constructor(live,{context,planner=planMarkets,channelOptions}){
  this.channelOptions=channelOptions;
  this.live=live;this.db=live.db;this.store=live.store;
  this.context=context??(()=>({product:JSON.parse(this.db.prepare("SELECT body FROM products WHERE id='default'").get().body)}));
  this.planner=planner;
 }
 recommendations(candidates,policy,scope){
  return recommend(this.db,candidates,policy,productBasis(this.context()),this.live.clock(),scope);
 }
 preferences(){
  const row=this.db.prepare('SELECT strategy FROM market_preferences WHERE id=1').get();
  return {catalog,strategy:JSON.parse(row.strategy),basis:productBasis(this.context()).basis,marketPlan:this.publicClockPlan()};
 }
 saveStrategy(body){
  this.store.transaction(()=>{
   const {schedule,version,lastRun}=this.live.settings();
   if(body?.expectedVersion!==version)changed();
   if(ongoing(lastRun?.status))busy();
   const value=strategy(body,false);
   this.db.prepare('UPDATE market_preferences SET strategy=?').run(JSON.stringify(value));
   if(schedule?.enabled&&schedule.timeMode==='market'){
    const {time,enabled,timeMode,planId,enabledAt,...policy}=schedule;
    const keep=isDeepStrictEqual(policy,value);
    this.db.prepare('UPDATE news_settings SET schedule=?,version=version+1').run(JSON.stringify({...value,time,enabled,timeMode,planId:keep?planId:randomUUID(),enabledAt:keep?enabledAt:this.live.clock().toISOString()}));
    if(!keep&&this.setCampaignPlan&&this.live.settings().schedule.planId){
     const existingPlan=this.db.prepare('SELECT plan FROM campaign_schedule').get()?.plan;
     if(existingPlan===planId)this.setCampaignPlan(this.live.settings().schedule.planId);
    }
   }else{
    this.db.exec('UPDATE news_settings SET version=version+1');
   }
  });
 }
 edit(action,body,prepareEmails=false){
  this.store.transaction(()=>{
   const {schedule,version,lastRun}=this.live.settings();
   if(body?.expectedVersion!==version)changed();
   if(action==='pause'){
    if(!exact(body,'expectedVersion'))invalid();
    this.db.prepare('UPDATE news_settings SET schedule=?,version=version+1').run(JSON.stringify({...schedule,enabled:false}));
    this.setCampaignPlan?.(null);
    return;
   }
   if(ongoing(lastRun?.status))busy();
   const value=strategy(body,true);
   if(typeof body.enabled!=='boolean'||typeof body.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.time))invalid();
   const {time,enabled,timeMode,planId,enabledAt,...policy}=schedule;
   const keep=enabled&&body.enabled&&timeMode==='market'&&body.timeMode==='market'&&isDeepStrictEqual(policy,value);
   const plan=keep&&this.clockPlan();
   if(plan?.status==='ready'&&time!==body.time){
    if(this.active||plan.items.some(item=>item.status==='pending'))busy();
    const now=this.live.clock();
    for(const item of plan.items){
     if(!item.zone)continue;
     let next=nextMarketTime(now,body.time,item.zone);
     // A freshly planned cycle no longer has lastDay. The durable claim still does.
     const day=localDate(new Date(next),item.zone);
     if(this.db.prepare('SELECT 1 FROM news_runs WHERE scheduled_day=?').get('market:'+planId+':'+item.market+':'+day)){
      next=nextMarketTime(new Date(next),body.time,item.zone);
     }
     item.nextAt=next;
    }
    this.db.prepare('UPDATE market_clock_plans SET body=? WHERE id=?').run(JSON.stringify(plan),planId);
   }
   this.db.prepare('UPDATE news_settings SET schedule=?,version=version+1').run(JSON.stringify({...value,time:body.time,enabled:body.enabled,...(body.timeMode==='market'?{timeMode:'market',planId:keep?planId:randomUUID(),enabledAt:keep?enabledAt:this.live.clock().toISOString()}: {})}));
   this.db.prepare('UPDATE market_preferences SET strategy=?').run(JSON.stringify(value));
   this.setCampaignPlan?.(prepareEmails&&body.enabled?this.live.settings().schedule.planId:null);
  });
 }
 clockPlan(){
  const id=this.live.settings().schedule?.planId;
  const row=id&&this.db.prepare('SELECT body FROM market_clock_plans WHERE id=?').get(id);
  return row?JSON.parse(row.body):null;
 }
 publicClockPlan(){
  const plan=this.clockPlan();
  if(!plan)return null;
  return {id:plan.id,status:plan.status,error:plan.error??null,retryAt:plan.retryAt??null,items:(plan.items??[]).map(item=>({
   market:item.market,zone:item.zone,nextAt:item.nextAt,lastDay:item.lastDay??null,status:item.status
  }))};
 }
 get active(){return Boolean(this.tickingClock||this.planningClock)}
 async tickMarkets(resumeScores=false){
  if(this.tickingClock)return;
  this.tickingClock=true;
  try{return await this.runMarketClock(resumeScores)}finally{this.tickingClock=false}
 }
 async runMarketClock(resumeScores=false){
  const initial=this.live.settings().schedule;
  if(!initial.enabled||initial.timeMode!=='market')return;
  const id=initial.planId,now=this.live.clock(),basis=productBasis(this.context());
  let plan=this.clockPlan();
  const valid=()=>{const s=this.live.settings().schedule;return s.enabled&&s.planId===id&&isDeepStrictEqual(productBasis(this.context()),basis)};
  if(plan&&!isDeepStrictEqual(plan.basis,basis)){
   plan={id,status:'pending',basis,items:[]};
   this.db.prepare('UPDATE market_clock_plans SET body=? WHERE id=?').run(JSON.stringify(plan),id);
  }
  if(plan?.retryAt&&plan.retryAt>now.toISOString())return;
  if(!plan||['pending','failed','stale'].includes(plan.status)){
   if(this.planningClock)return;
   this.planningClock=true;
   try{
    if(!plan){
     plan={id,status:'pending',basis,items:[],anchor:initial.enabledAt??now.toISOString()};
     this.db.prepare('INSERT OR IGNORE INTO market_clock_plans VALUES(?,?)').run(id,JSON.stringify(plan));
    }
    const {time,enabled,timeMode,planId,enabledAt,...policy}=initial;
    const input={...policy,product:basis.facts,history:this.history(),day:localDay(now,this.store.config().timezone),limit:Math.min(12,codes.length-policy.exclude.length),resumeOnly:Boolean(plan.input)};
    if(plan.status!=='pending')delete plan.input;
    plan.status='pending';
    if(!plan.input){
     plan.input={...input,resumeOnly:false};
     // A recurring schedule is not a single lifetime run. All markets in
     // one round share the same run budget as the planner for that round.
     plan.budgetId=randomUUID();
     plan.anchor??=now.toISOString();
     this.store.transaction(()=>{
      this.store.reserveCallInTransaction(plan.budgetId,now,this.store.config());
      this.db.prepare('UPDATE market_clock_plans SET body=? WHERE id=?').run(JSON.stringify(plan),id);
     });
    }
    const rows=await planning(()=>this.planner({...plan.input,resumeOnly:input.resumeOnly}));
    const checked=validatePlan(rows,plan.input);
    if(!valid()){
     // The next tick rebuilds input from the current product and schedule.
     return;
    }
    plan.items=checked.map(row=>{const zone=marketZone(row.market);return {...row,zone,nextAt:zone?nextMarketTime(new Date(plan.anchor??now),time,zone):null,status:zone?'waiting':'unsupported'}});
    plan.status='ready';delete plan.anchor;delete plan.input;delete plan.error;delete plan.retryAt;
    this.db.prepare('UPDATE market_clock_plans SET body=? WHERE id=?').run(JSON.stringify(plan),id);
   }catch(error){
    if(plan){
     plan.error=error.code??'AI_UNAVAILABLE';
     plan.retryAt=new Date(+this.live.clock()+60000).toISOString();
     if(error.code!=='MAH_PENDING'){plan.status='failed';delete plan.input}
     this.db.prepare('UPDATE market_clock_plans SET body=? WHERE id=?').run(JSON.stringify(plan),id);
    }
    return;
   }finally{this.planningClock=false}
  }
  if(!isDeepStrictEqual(plan.basis,basis)){
   plan.status='stale';plan.error='PRODUCT_CHANGED';
   this.db.prepare('UPDATE market_clock_plans SET body=? WHERE id=?').run(JSON.stringify(plan),id);return;
  }
  if(plan.status!=='ready'||!valid())return;
  if(ongoing(this.live.settings().lastRun?.status))return;
  for(const item of plan.items){
   if(!valid())return;
   // An outstanding score may be read again, but another market needs its own trigger.
   if(resumeScores&&item.status!=='pending')continue;
   if(!item.nextAt||item.nextAt>this.live.clock().toISOString())continue;
   // The unique news_runs key and its market_batches row are created in
   // one transaction. No separate claim can consume the date without a run.
   const day=localDate(new Date(item.nextAt),item.zone);
   const key='market:'+id+':'+item.market+':'+day;
   const {time,enabled,timeMode,planId,enabledAt,...policy}=initial;
   await this.start({...policy,expectedVersion:this.live.settings().version},key,{
    rows:[item],planId:id,budgetId:plan.budgetId,
    remaining:plan.items.filter(other=>!other.lastDay&&other!==item).length
   });
   const claimed=this.db.prepare('SELECT id FROM news_runs WHERE scheduled_day=?').get(key);
   const result=claimed&&batchState(this.db,claimed);
   if(!result||ongoing(result.status))continue;
   item.status=result.status;
   if(result.status==='pending'){
    this.db.prepare('UPDATE market_clock_plans SET body=? WHERE id=?').run(JSON.stringify(plan),id);
    continue;
   }
   item.lastDay=day;
   item.nextAt=nextMarketTime(this.live.clock(),initial.time,item.zone);
   this.db.prepare('UPDATE market_clock_plans SET body=? WHERE id=?').run(JSON.stringify(plan),id);
  }
  // Refresh the destination plan after a complete local-day cycle. The next
  // cycle receives recent search history and is persisted before any queries.
  const supported=plan.items.filter(item=>item.zone);
  if(valid()&&supported.length&&supported.every(item=>item.lastDay&&item.status!=='pending')){
   plan.status='pending';delete plan.input;
   this.db.prepare('UPDATE market_clock_plans SET body=? WHERE id=?').run(JSON.stringify(plan),id);
  }
 }
 history(){
  const runs=this.db.prepare('SELECT body FROM market_batches ORDER BY rowid DESC LIMIT 10').all();
  return runs.flatMap(row=>JSON.parse(row.body).items.filter(i=>['completed','empty'].includes(i.status)).map(({market,query,added})=>({market,query,added}))).slice(0,36);
 }
 save(run){
  this.db.prepare('UPDATE market_batches SET body=? WHERE id=?').run(JSON.stringify(run),run.id);
  this.db.prepare('UPDATE news_runs SET status=?,added=? WHERE id=?').run(run.status,run.added,run.id);
 }
 async start(body,scheduledDay=null,prepared=null,prepareEmails=false){
  const policy=strategy(body,false),now=this.live.clock(),cfg=this.store.config();
  let id=randomUUID(),resuming=false;
  const day=scheduledDay??localDay(now,cfg.timezone);
  const history=this.history();
  const {facts,...snapshot}=productBasis(this.context());
  let run={id,at:now.toISOString(),...policy,...snapshot,productSnapshot:facts,scheduled:Boolean(scheduledDay),status:'planning',added:0,error:null,items:[]};
  if(prepared?.budgetId){
   run.scheduleId=prepared.planId;
   run.budgetId=prepared.budgetId;
   // Later destinations retain one search, one page check and one score.
   cfg.runCalls=Math.max(1,cfg.runCalls-prepared.remaining*(policy.quality?3:1));
   cfg.dailyCalls=Math.max(1,cfg.dailyCalls-prepared.remaining*(policy.quality?3:1));
  }
  run.planningInput={history,day,limit:Math.min(12,codes.length-policy.exclude.length)};
  const claimed=this.store.transaction(()=>{
   const {version,lastRun}=this.live.settings();
   if(body.expectedVersion!==version)changed();
   const existing=scheduledDay&&this.db.prepare('SELECT id FROM news_runs WHERE scheduled_day=?').get(day);
   if(ongoing(lastRun?.status))busy();
   const pending=existing?batchState(this.db,existing):!scheduledDay&&!lastRun?.scheduleId?lastRun:null;
   if(pending&&(pending.error==='MAH_PENDING'||existing&&pending.status==='interrupted')&&
      Object.entries({...policy,quality:policy.quality,...snapshot}).every(([key,value])=>isDeepStrictEqual(value,pending[key]))){
    const prior=JSON.parse(this.db.prepare('SELECT body FROM market_batches WHERE id=?').get(pending.id).body);
    // An interrupted run with its initial planningInput has not started
    // searching yet. A persisted scoring request only retrieves MAH's result.
    if(prior.scoring||prior.planningInput){
     run=prior;id=run.id;resuming=true;
     run.error=null;
     run.status=run.scoring?'running':'planning';
     if(run.scoring)run.screen.status='running';
     this.db.prepare('UPDATE market_batches SET pid=? WHERE id=?').run(process.pid,id);
     this.save(run);
     this.db.exec('UPDATE news_settings SET version=version+1');
     return true;
    }
   }
   if(existing)return false;
   this.db.prepare('INSERT INTO news_runs VALUES(?,?,?,?,?,?,?)').run(id,'',policy.mode,run.at,run.status,0,scheduledDay);
   this.db.prepare('INSERT INTO market_batches VALUES(?,?,?)').run(id,process.pid,JSON.stringify(run));
   this.registerCampaign?.(run,prepareEmails);
   if(!scheduledDay)this.db.prepare('UPDATE market_preferences SET strategy=?').run(JSON.stringify(policy));
   this.db.exec('UPDATE news_settings SET version=version+1');
   return true;
  });
  if(!claimed)return;
  active.add(id);
  const current=()=>{
   const basis=productBasis(this.context());
   return basis.productVersion===run.productVersion&&basis.approvedId===run.approvedId&&basis.sourceVersion===run.sourceVersion;
  };
  const stopped=()=>scheduledDay&&(!this.live.settings().schedule.enabled||prepared&&this.live.settings().schedule.planId!==prepared.planId);
  const room=()=>{
   const limits=this.store.config(),today=localDay(this.live.clock(),limits.timezone);
   return Math.min(Math.min(cfg.runCalls,limits.runCalls)-this.db.prepare('SELECT count(*) n FROM calls WHERE run_id=?').get(run.budgetId??id).n,
    Math.min(cfg.dailyCalls,limits.dailyCalls)-this.db.prepare('SELECT count(*) n FROM calls WHERE day=?').get(today).n);
  };
  const reserve=(keep=0)=>this.store.transaction(()=>{
   if(keep>0&&room()<=keep)fail('BUDGET_EXHAUSTED','调用额度已用完。');
   return this.store.reserveCallInTransaction(run.budgetId??id,this.live.clock(),cfg);
  });
  try{
   if(resuming&&run.scoring){
    await planning(()=>scoreBatch(this,run,()=>!current(),true));
    if(!current())run.error='PRODUCT_CHANGED';
   }else{
    const input={...policy,product:run.productSnapshot,...run.planningInput,resumeOnly:resuming};
    const rows=prepared?.rows??await planning(async()=>{
     if(stopped()||!current())return null;
     if(!resuming)reserve();
     return validatePlan(await this.planner(input),input);
    });
    if(!current()){run.error='PRODUCT_CHANGED';run.status='failed';return}
    if(!rows||stopped()){run.status='interrupted';return}
    delete run.planningInput;
    run.items=rows.map(({market,query,reason})=>({market,query,reason,status:'pending',added:0,found:0}));
    run.status='running';this.store.transaction(()=>this.save(run));
    const deadline=Date.now()+cfg.searchSeconds*1000;
    const queue=run.items.slice(),publicationDates=new Map();
    // Keep page checks and one batch score outside the search/retry budget.
    // Available capacity grows the page allowance up to eight checks.
    const checkReserve=run.quality?Math.min(9,Math.max(2,Math.floor(room()/2))):0;
    let cursor=0;
    const worker=async()=>{
     while(cursor<queue.length){
      const index=cursor++,item=queue[index];
      await searching(async()=>{
       if(stopped()||!current()){
        item.status='skipped';if(!current())run.error='PRODUCT_CHANGED';return;
       }
       if(index>=cfg.searchRequests||Date.now()>=deadline){item.status='budget';return}
       try{reserve(checkReserve)}catch(e){if(e.code!=='BUDGET_EXHAUSTED')throw e;item.status='budget';return}
       item.attempts=(item.attempts??0)+1;
       item.error=null;
       item.status='running';this.store.transaction(()=>this.save(run));
       let results;
       try{results=await this.live.search(item.query,item.market,AbortSignal.timeout(Math.max(1,Math.min(20000,deadline-Date.now()))))}
       catch(error){
        item.error=failureKind(error);
        const transient=error.status>=500||item.error==='timeout'||error instanceof TypeError||Boolean(error.cause?.code);
        // Retry a transient read only after every requested market has a first chance.
        if(transient&&item.attempts===1&&queue.length<cfg.searchRequests&&Date.now()<deadline){
         item.status='pending';queue.push(item);
        }else item.status='failed';
        this.store.transaction(()=>this.save(run));return;
       }
       if(!current()){item.status='skipped';run.error='PRODUCT_CHANGED';return}
       this.store.transaction(()=>{
        item.found=results.length;
        item.status=results.length?'completed':'empty';
        const at=this.live.clock().toISOString();
        for(const r of results){
         const hit=recordHit(this.db,run,r,item.market,item.query,at);
         item.added+=hit.added;
         if(r.published)publicationDates.set(hit.id+item.market,r.published);
        }
        this.save(run);
       });
      });
     }
    };
    const outcomes=await Promise.allSettled([worker(),worker(),worker()]);
    if(outcomes.some(x=>x.status==='rejected'))throw Error('market worker');
    if(run.quality&&run.items.every(item=>item.status==='budget')){
     run.screen={status:'budget',community:'budget',platforms:0,failed:0,checked:0,scored:0};
    }else if(run.quality&&!stopped()&&current()){
     await screenChannels(this,run,{room,reserve,current,stopped,deadline,cfg,planning,searching,publicationDates});
     if(!current())run.error='PRODUCT_CHANGED';
    }
   }
   const ok=run.items.filter(i=>['completed','empty'].includes(i.status)).length;
   run.status=ok===run.items.length?'completed':ok?'partial':run.items.every(i=>i.status==='budget')?'budget':run.items.some(i=>i.status==='skipped')?'interrupted':'failed';
   if(run.screen){
    const s=run.screen;
    if(s.status==='skipped')run.status='interrupted';
    else if(s.status==='completed'&&ok<run.items.length)run.status='partial';
    else if(run.status==='completed'&&(s.failed||['failed','budget'].includes(s.community)||['partial','failed','budget'].includes(s.status)))run.status='partial';
   }
  }catch(error){
   run.status=error.code==='MAH_PENDING'?'pending':error.code==='BUDGET_EXHAUSTED'?'budget':'failed';
   if(error.code==='MAH_PENDING')run.error='MAH_PENDING';
   for(const item of run.items)if(ongoing(item.status)||item.status==='pending')item.status=error.code==='MAH_PENDING'?'pending':'failed';
   if(run.status==='failed'&&run.items.length===0)run.error=error.code==='NO_NEW_QUERY'?'NO_NEW_QUERY':'AI_UNAVAILABLE';
  }finally{
   active.delete(id);
   this.store.transaction(()=>{
    this.save(run);
    this.db.exec('UPDATE news_settings SET version=version+1');
   });
   this.afterRun?.();
  }
 }
}
