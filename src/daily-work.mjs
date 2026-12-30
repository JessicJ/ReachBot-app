// MAH owns invocation times. This module performs one admitted business operation.
function nextDiscovery(live){
 const state=live.state(),plan=state.marketPlan;
 const first=(plan?.items??[]).filter(x=>x.nextAt&&x.zone&&x.status!=='pending').sort((a,b)=>a.nextAt.localeCompare(b.nextAt))[0];
 if(plan?.status==='ready'&&first)return {time:state.schedule.time,zone:first.zone};
 return {time:state.schedule?.time??'10:00',zone:live.store?.config().timezone??'UTC'};
}
function discoveryResult(store,runId,state){
 const planId=state.schedule.planId;
 const rows=store.db.prepare(`SELECT n.status FROM news_runs n
  JOIN daily_discovery_scope d ON d.run_id=? AND n.rowid>d.after_row
  LEFT JOIN market_batches b ON b.id=n.id
  WHERE n.scheduled_day IS NOT NULL AND json_extract(b.body,'$.scheduleId') IS ?`).all(runId,planId??null);
 const statuses=rows.map(row=>row.status);
 if(!statuses.length)return 'planned';
 if(statuses.some(s=>['running','planning','pending'].includes(s)))return 'pending';
 if(statuses.every(s=>s==='completed'))return 'completed';
 return statuses.some(s=>s==='completed'||s==='partial')?'partial':'failed';
}
export async function runDailyWork(kind,{store,runId,library,briefs,live,campaign,automation,valid,resuming=false,language='zh-CN'}){
 store.assertProject();
 if(!valid())return {result:'failed'};
 if(kind==='website'){
  const before=briefs.state(),product=library.getProduct();
  if(before.generating||before.collecting)return {result:'pending'};
  try{
   await library.collect(product.version);
   if(!valid())return {result:'failed'};
   const state=briefs.state(),site=state.site;
   library.recordMonitor();
   // Existing unapproved work belongs to its author and is never replaced automatically.
   if(state.draft)return {result:state.draft.sourceVersion===site.version?'review':'partial'};
   if(state.revision!==before.revision)return {result:'partial'};
   if(state.approved?.sourceVersion===site.version||before.site?.version===site.version&&!before.monitor?.error)return {result:'unchanged'};
   await library.importSiteMedia(site.version,product.version);
   if(!valid())return {result:'failed'};
   await briefs.generateDraft({expectedVersion:product.version,sourceVersion:site.version,revision:state.revision,language});
   automation?.onWebsiteChanged?.();
   return {result:'review'};
  }catch(error){
   const pending=error?.code==='MAH_PENDING'||error?.code==='ACTION_BUSY';
   library.recordMonitor(pending?null:error?.code??'WEBSITE_FETCH_FAILED');
   return {result:pending?'pending':'failed'};
  }
 }
 if(kind!=='discovery')throw new Error('DAILY_KIND_INVALID');
 try{
  await live.tick({resuming,resumeScores:resuming&&live.state().marketPlan?.status==='ready'});
  if(!valid())return {result:'failed'};
  // A complete market cycle needs a fresh destination plan for its next MAH invocation.
  const plan=live.state().marketPlan;
  if(plan?.status==='pending'&&!plan.retryAt)await live.tick();
  if(!valid())return {result:'failed'};
  campaign?.wake();
  const state=live.state();
  if(state.marketPlan?.status==='pending')return {result:'pending'};
  if(state.marketPlan?.items?.some(i=>i.status==='pending')){
   return {result:'pending',next:state.marketPlan.items.some(i=>i.status!=='pending'&&i.nextAt)?nextDiscovery(live):null};
  }
  return {result:state.marketPlan?.status==='failed'?'failed':discoveryResult(store,runId,state),next:nextDiscovery(live)};
 }catch(error){return {result:error?.code==='MAH_PENDING'||error?.code==='ACTION_BUSY'?'pending':'failed',next:{time:live.settings().schedule.time,zone:store.config().timezone}};}
}
