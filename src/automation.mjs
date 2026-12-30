import {identity,suppressedAlias} from './channel-ranking.mjs';
import {fail} from './config.mjs';
import {outreachStopped} from './outreach-results.mjs';

export const AUTO_REVIEW_MIN_SCORE=75;

const HHMM=/^([01]\d|2[0-3]):[0-5]\d$/;
const hour=3600000;
const invalid=()=>fail('BODY_INVALID','请核对全自动推广设置。');
const conflict=()=>fail('AUTOMATION_CONFLICT','自动推广设置已更新，请刷新后重试。',409);
const defaultStrategy=()=>({mode:'auto',markets:[],exclude:[],brief:'',quality:{preference:'auto',types:[]}});

export function initAutomation(db){
 db.exec(`CREATE TABLE IF NOT EXISTS promotion_automation(
  id INTEGER PRIMARY KEY CHECK(id=1),
  version INTEGER NOT NULL DEFAULT 1,
  activation INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL
 );`);
}

function defaultBody(store,live){
 const schedule=live?.settings?.().schedule??{};
 const dailyLimit=store?.config?.().dailyDeliveries??3;
 return {
  enabled:false,
  pausedReason:null,
  pausedAt:null,
  account:null,
  stages:{
   discovery:{enabled:true,time:HHMM.test(schedule.time??'')?schedule.time:'10:00'},
   drafting:{enabled:true,maxPerRun:5},
   sending:{enabled:true,dailyLimit,sendTime:'10:00'},
   replies:{enabled:true},
   website:{enabled:true,time:'09:00'}
  }
 };
}

function normalizeBody(raw,fallback){
 const s=raw?.stages??{};
 const f=fallback.stages;
 const time=(v,d)=>typeof v==='string'&&HHMM.test(v)?v:d;
 const bool=(v,d)=>typeof v==='boolean'?v:d;
 const int=(v,min,max,d)=>Number.isSafeInteger(v)&&v>=min&&v<=max?v:d;
 return {
  enabled:Boolean(raw?.enabled),
  pausedReason:typeof raw?.pausedReason==='string'?raw.pausedReason:null,
  pausedAt:typeof raw?.pausedAt==='string'?raw.pausedAt:null,
  account:typeof raw?.account==='string'&&raw.account?raw.account.toLowerCase():null,
  stages:{
   discovery:{enabled:bool(s.discovery?.enabled,f.discovery.enabled),time:time(s.discovery?.time,f.discovery.time)},
   drafting:{enabled:bool(s.drafting?.enabled,f.drafting.enabled),maxPerRun:int(s.drafting?.maxPerRun,1,50,f.drafting.maxPerRun)},
   sending:{enabled:bool(s.sending?.enabled,f.sending.enabled),dailyLimit:int(s.sending?.dailyLimit,1,100,f.sending.dailyLimit),sendTime:time(s.sending?.sendTime,f.sending.sendTime)},
   replies:{enabled:bool(s.replies?.enabled,f.replies.enabled)},
   website:{enabled:bool(s.website?.enabled,f.website.enabled),time:time(s.website?.time,f.website.time)}
  }
 };
}

function validatePatch(body){
 if(!body||typeof body!=='object'||Array.isArray(body))invalid();
 const allowed=['expectedVersion','enabled','stages','resume'];
 if(!Object.hasOwn(body,'expectedVersion')||!Number.isSafeInteger(body.expectedVersion)||body.expectedVersion<1)invalid();
 if(Object.keys(body).some(k=>!allowed.includes(k)))invalid();
 if(Object.hasOwn(body,'enabled')&&typeof body.enabled!=='boolean')invalid();
 if(Object.hasOwn(body,'resume')&&typeof body.resume!=='boolean')invalid();
 if(Object.hasOwn(body,'stages')){
  const s=body.stages;
  if(!s||typeof s!=='object'||Array.isArray(s))invalid();
  const stageKeys=['discovery','drafting','sending','replies','website'];
  if(Object.keys(s).some(k=>!stageKeys.includes(k)))invalid();
  const check=(obj,keys)=>{if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!keys.includes(k)))invalid()};
  if(s.discovery!==undefined){
   check(s.discovery,['enabled','time']);
   if(Object.hasOwn(s.discovery,'enabled')&&typeof s.discovery.enabled!=='boolean')invalid();
   if(Object.hasOwn(s.discovery,'time')&&(typeof s.discovery.time!=='string'||!HHMM.test(s.discovery.time)))invalid();
  }
  if(s.drafting!==undefined){
   check(s.drafting,['enabled','maxPerRun']);
   if(Object.hasOwn(s.drafting,'enabled')&&typeof s.drafting.enabled!=='boolean')invalid();
   if(Object.hasOwn(s.drafting,'maxPerRun')&&(!Number.isSafeInteger(s.drafting.maxPerRun)||s.drafting.maxPerRun<1||s.drafting.maxPerRun>50))invalid();
  }
  if(s.sending!==undefined){
   check(s.sending,['enabled','dailyLimit','sendTime']);
   if(Object.hasOwn(s.sending,'enabled')&&typeof s.sending.enabled!=='boolean')invalid();
   if(Object.hasOwn(s.sending,'dailyLimit')&&(!Number.isSafeInteger(s.sending.dailyLimit)||s.sending.dailyLimit<1||s.sending.dailyLimit>100))invalid();
   if(Object.hasOwn(s.sending,'sendTime')&&(typeof s.sending.sendTime!=='string'||!HHMM.test(s.sending.sendTime)))invalid();
  }
  if(s.replies!==undefined){
   check(s.replies,['enabled']);
   if(Object.hasOwn(s.replies,'enabled')&&typeof s.replies.enabled!=='boolean')invalid();
  }
  if(s.website!==undefined){
   check(s.website,['enabled','time']);
   if(Object.hasOwn(s.website,'enabled')&&typeof s.website.enabled!=='boolean')invalid();
   if(Object.hasOwn(s.website,'time')&&(typeof s.website.time!=='string'||!HHMM.test(s.website.time)))invalid();
  }
 }
}

export class PromotionAutomation{
 constructor({store,live,library,briefs,gmail,mail,drafts,campaign,queue,daily,product,clock=()=>new Date()}){
  Object.assign(this,{store,db:store.db,live,library,briefs,gmail,mail,drafts,campaign,queue,daily,product,clock});
  this.scheduleError=null;
  this.ticking=false;
 }
 writeRow(version,activation,body){
  this.db.prepare(`INSERT INTO promotion_automation(id,version,activation,body) VALUES(1,?,?,?)
   ON CONFLICT(id) DO UPDATE SET version=excluded.version,activation=excluded.activation,body=excluded.body`)
   .run(version,activation,JSON.stringify(body));
 }
 read(){
  const row=this.db.prepare('SELECT version,activation,body FROM promotion_automation WHERE id=1').get();
  const fallback=defaultBody(this.store,this.live);
  const parsed=row?normalizeBody(JSON.parse(row.body),fallback):fallback;
  // Keep dailyLimit aligned with the canonical config dailyDeliveries.
  const cfgLimit=this.store.config().dailyDeliveries;
  parsed.stages.sending.dailyLimit=cfgLimit;
  return {version:row?.version??1,activation:row?.activation??0,...parsed};
 }
 isEnabled(){return this.read().enabled}
 stages(){return this.read().stages}
 websiteTime(){return this.read().stages.website.time}
 isWebsitePendingReview(){
  const b=this.briefs?.state?.();
  return Boolean(b?.site&&b?.draft&&(!b.approved||b.approved.sourceVersion!==b.site.version));
 }
 profileApproved(){
  const b=this.briefs?.state?.();
  return Boolean(b?.approved&&b?.site&&b.approved.sourceVersion===b.site.version);
 }
 canAutoDraft(){
  const cur=this.read();
  if(this.isWebsitePendingReview())return false;
  if(!this.profileApproved())return false;
  if(!cur.enabled)return true;
  if(cur.pausedReason==='website_updated')return false;
  return cur.stages.drafting.enabled;
 }
 canDispatchAutopilot(activation){
  const cur=this.read();
  if(!cur.enabled||cur.pausedReason||!cur.stages.sending.enabled)return false;
  if(this.isWebsitePendingReview()||!this.profileApproved())return false;
  if(activation!==undefined&&cur.activation!==activation)return false;
  return true;
 }
 shouldPollReplies(){
  const cur=this.read();
  if(!cur.enabled)return true; // Manual session controls itself when automation is off.
  if(['gmail_disconnected','gmail_account_changed','keychain_blocked'].includes(cur.pausedReason))return false;
  return cur.stages.replies.enabled;
 }
 state(){
  const cur=this.read();
  const profileApproved=this.profileApproved();
  const websitePendingReview=this.isWebsitePendingReview();
  const gmailState=this.gmail?.state?.()??{connected:false};
  const gmailAccount=this.mail?.sender||(gmailState.connected?(this.gmail?.connectedAccount?.()??null):null);
  const prod=this.product?.();
  const stageList=Object.values(cur.stages);
  return {
   version:cur.version,
   activation:cur.activation,
   enabled:cur.enabled,
   pausedReason:cur.pausedReason,
   pausedAt:cur.pausedAt,
   account:cur.account,
   scheduleError:this.scheduleError,
   stages:cur.stages,
   activeStageCount:stageList.filter(s=>s.enabled).length,
   totalStages:stageList.length,
   minEditorialScore:AUTO_REVIEW_MIN_SCORE,
   prerequisites:{
    profileApproved,
    websitePendingReview,
    gmailConnected:Boolean(gmailState.connected),
    gmailAccount,
    hasWebsiteUrl:Boolean(prod?.siteUrl)
   }
  };
 }
 isDraftEligibleForAutopilot(draft,candidate){
  if(!draft||draft.kind!=='email'||draft.stale||!draft.to||!draft.subject?.trim()||!draft.text?.trim())return false;
  if(draft.review?.checked!==true||!Array.isArray(draft.review.issues)||draft.review.issues.length>0)return false;
  const score=draft.review.editorial?.score;
  if(!Number.isFinite(score)||score<AUTO_REVIEW_MIN_SCORE)return false;
  if(!candidate||candidate.version!==draft.candidateVersion||['skipped','submitted'].includes(candidate.status))return false;
  const q=candidate.quality;
  if(!q||q.closed||q.unreachable||q.login==='yes'||q.fee==='paid'||q.fee==='quote')return false;
  const age=+this.clock()-Date.parse(q.at);
  if(!Number.isFinite(age)||age<0||age>30*24*hour)return false;
  if(!q.email||q.email.toLowerCase()!==draft.to.toLowerCase())return false;
  let host;
  try{host=new URL(q.url).hostname}catch{return false}
  if(identity(host)!==identity(draft.to.split('@').at(-1)))return false;
  if(suppressedAlias(this.db,candidate.id)||outreachStopped(this.db,candidate.id))return false;
  if(this.db.prepare('SELECT 1 FROM gmail_blocked_recipients WHERE recipient=?').get(draft.to.toLowerCase()))return false;
  if(this.db.prepare('SELECT 1 FROM gmail_deliveries WHERE candidate_id=? OR recipient=?').get(candidate.id,draft.to.toLowerCase()))return false;
  if(this.db.prepare("SELECT 1 FROM outreach_jobs WHERE candidate_id=? AND status IN ('queued','sending','sent','unknown')").get(candidate.id))return false;
  return true;
 }
 scheduleEligible(){
  const cur=this.read();
  if(!this.canDispatchAutopilot()||!this.mail?.sessionEnabled||!this.mail?.sender)return 0;
  if(cur.account&&this.mail.sender.toLowerCase()!==cur.account.toLowerCase())return 0;
  const liveState=this.live.state();
  const candidates=new Map(liveState.candidates.map(c=>[c.id,c]));
  const recOrder=new Map((liveState.recommendations??[]).map((id,i)=>[id,i]));
  const eligible=this.drafts.list()
   .filter(d=>{
    const c=candidates.get(d.candidateId);
    if(!c)return false;
    // If recommendations were evaluated (scored channels exist), require channel to be recommended.
    if(c.quality?.score!==undefined&&c.quality?.score!==null&&!recOrder.has(c.id))return false;
    return this.isDraftEligibleForAutopilot(d,c);
   })
   .sort((a,b)=>(recOrder.get(a.candidateId)??1e9)-(recOrder.get(b.candidateId)??1e9)||(b.review?.editorial?.score??0)-(a.review?.editorial?.score??0));
  let queued=0;
  for(const draft of eligible){
   const candidate=candidates.get(draft.candidateId);
   const id=this.queue.enqueueAutomatic(draft,candidate,{
    sendTime:cur.stages.sending.sendTime,
    sender:this.mail.sender,
    activation:cur.activation
   });
   if(id)queued++;
   else break; // Daily cap reached or no remaining capacity.
  }
  return queued;
 }
 onDraftReady(candidateId,draft){
  const cur=this.read();
  if(!this.canDispatchAutopilot()||!this.mail?.sessionEnabled||!this.mail?.sender)return null;
  if(cur.account&&this.mail.sender.toLowerCase()!==cur.account.toLowerCase())return null;
  const liveState=this.live.state();
  const candidate=liveState.candidates.find(c=>c.id===candidateId);
  if(!candidate)return null;
  if(candidate.quality?.score!==undefined&&candidate.quality?.score!==null&&!(liveState.recommendations??[]).includes(candidate.id))return null;
  if(!this.isDraftEligibleForAutopilot(draft,candidate))return null;
  return this.queue.enqueueAutomatic(draft,candidate,{
   sendTime:cur.stages.sending.sendTime,
   sender:this.mail.sender,
   activation:cur.activation
  });
 }
 pause(reason){
  let changed=false;
  this.store.transaction(()=>{
   this.store.assertProject();
   const cur=this.read();
   if(!cur.enabled||cur.pausedReason===reason)return;
   const next={
    enabled:cur.enabled,
    pausedReason:reason,
    pausedAt:this.clock().toISOString(),
    account:cur.account,
    stages:cur.stages
   };
   this.writeRow(cur.version+1,cur.activation+1,next);
   this.queue?.cancelAutopilotInTransaction?.();
   changed=true;
  });
  if(changed&&['gmail_disconnected','gmail_account_changed','keychain_blocked'].includes(reason)){
   this.mail?.deactivateSession?.();
  }
 }
 onWebsiteChanged(){
  const cur=this.read();
  if(cur.enabled&&!cur.pausedReason)this.pause('website_updated');
 }
 onProfileApproved(){
  let resumed=false;
  this.store.transaction(()=>{
   this.store.assertProject();
   const cur=this.read();
   if(!cur.enabled||cur.pausedReason!=='website_updated')return;
   if(!this.profileApproved())return;
   const next={enabled:cur.enabled,pausedReason:null,pausedAt:null,account:cur.account,stages:cur.stages};
   this.writeRow(cur.version+1,cur.activation,next);
   resumed=true;
  });
  if(resumed){
   this.campaign?.wake?.();
   this.scheduleEligible();
  }
 }
 async onGmailDisconnected(){
  let stopped=false;
  let stopDiscovery=false;
  let stopWebsite=false;
  let discoveryTime='10:00';
  this.store.transaction(()=>{
   this.store.assertProject();
   const cur=this.read();
   if(!cur.enabled)return;
   const needsGmail=cur.stages.sending.enabled||cur.stages.replies.enabled||cur.pausedReason==='gmail_disconnected';
   if(!needsGmail)return;
   const next={
    enabled:false,
    pausedReason:null,
    pausedAt:null,
    account:cur.account,
    stages:cur.stages
   };
   this.writeRow(cur.version+1,cur.activation+1,next);
   this.queue?.cancelAutopilotInTransaction?.();
   stopped=true;
   stopDiscovery=Boolean(cur.stages.discovery.enabled);
   stopWebsite=Boolean(cur.stages.website.enabled);
   discoveryTime=cur.stages.discovery.time;
  });
  if(!stopped)return;
  this.scheduleError=null;
  this.mail?.deactivateSession?.();
  if(stopDiscovery){try{await this.syncDiscoverySchedule(false,discoveryTime)}catch{}}
  if(stopWebsite){try{await this.syncWebsiteSchedule(false)}catch{}}
 }
 onGmailConnected(email){
  const normalized=typeof email==='string'?email.trim().toLowerCase():'';
  if(!normalized)return;
  let resumed=false;
  let activateMail=false;
  let scheduleSending=false;
  let legacyDisconnected=false;
  this.store.transaction(()=>{
   this.store.assertProject();
   const cur=this.read();
   if(!cur.enabled)return;
   if(cur.pausedReason==='gmail_disconnected'){
    legacyDisconnected=true;
    return;
   }
   if(!['keychain_blocked','gmail_account_changed'].includes(cur.pausedReason))return;
   const accountChanged=Boolean(cur.account&&cur.account.toLowerCase()!==normalized);
   if(accountChanged){
    if(cur.pausedReason!=='gmail_account_changed'){
     const next={
      enabled:cur.enabled,
      pausedReason:'gmail_account_changed',
      pausedAt:this.clock().toISOString(),
      account:cur.account,
      stages:cur.stages
     };
     this.writeRow(cur.version+1,cur.activation+1,next);
     this.queue?.cancelAutopilotInTransaction?.();
    }
    return;
   }
   const needsProfile=cur.stages.drafting.enabled||cur.stages.sending.enabled;
   if(needsProfile&&!this.profileApproved()){
    const reason=this.isWebsitePendingReview()?'website_updated':'profile_unapproved';
    const next={
     enabled:cur.enabled,
     pausedReason:reason,
     pausedAt:this.clock().toISOString(),
     account:normalized,
     stages:cur.stages
    };
    this.writeRow(cur.version+1,cur.activation,next);
    return;
   }
   const next={
    enabled:cur.enabled,
    pausedReason:null,
    pausedAt:null,
    account:normalized,
    stages:cur.stages
   };
   this.writeRow(cur.version+1,cur.activation,next);
   resumed=true;
   activateMail=Boolean(cur.stages.sending.enabled||cur.stages.replies.enabled);
   scheduleSending=Boolean(cur.stages.sending.enabled);
  });
  if(legacyDisconnected){
   void this.onGmailDisconnected().catch(()=>{});
   return;
  }
  if(resumed){
   if(activateMail)this.mail?.activatePersistentSession?.(normalized);
   this.campaign?.wake?.();
   if(scheduleSending)this.scheduleEligible();
  }
 }
 emergencyStop(){
  this.store.transaction(()=>{
   this.store.assertProject();
   const cur=this.read();
   if(!cur.enabled&&!cur.pausedReason)return;
   const next={enabled:false,pausedReason:null,pausedAt:null,account:cur.account,stages:cur.stages};
   this.writeRow(cur.version+1,cur.activation+1,next);
   this.queue?.cancelAutopilotInTransaction?.();
  });
 }
 async update(body){
  validatePatch(body);
  const current=this.read();
  if(body.expectedVersion!==current.version)conflict();
  const nextStages={
   discovery:{...current.stages.discovery,...(body.stages?.discovery??{})},
   drafting:{...current.stages.drafting,...(body.stages?.drafting??{})},
   sending:{...current.stages.sending,...(body.stages?.sending??{})},
   replies:{...current.stages.replies,...(body.stages?.replies??{})},
   website:{...current.stages.website,...(body.stages?.website??{})}
  };
  const nextEnabled=body.enabled!==undefined?body.enabled:current.enabled;
  const resuming=Boolean(body.resume)||(!current.enabled&&nextEnabled);
  let nextAccount=current.account;
  let nextPausedReason=nextEnabled?current.pausedReason:null;
  let nextPausedAt=nextEnabled?current.pausedAt:null;

  // Check prerequisites when turning ON, resuming, or enabling gated stages while ON.
  const needsProfile=nextEnabled&&(nextStages.drafting.enabled||nextStages.sending.enabled);
  const needsGmail=nextEnabled&&(nextStages.sending.enabled||nextStages.replies.enabled);
  const activatingGmail=needsGmail&&(resuming||!current.enabled||(!current.stages.sending.enabled&&nextStages.sending.enabled)||(!current.stages.replies.enabled&&nextStages.replies.enabled)||Boolean(current.pausedReason));
  if(needsProfile&&(resuming||!current.enabled||(!current.stages.drafting.enabled&&nextStages.drafting.enabled)||(!current.stages.sending.enabled&&nextStages.sending.enabled))){
   if(!this.profileApproved()){
    fail('AUTOMATION_PREREQ_PROFILE','请先在「产品与素材」确认最新官网档案。',409);
   }
  }
  if(activatingGmail){
   if(!this.gmail?.state?.().connected){
    fail('AUTOMATION_PREREQ_GMAIL','请先在设置中连接 Gmail 账号。',409);
   }
   this.mail.retryKeychain();
   nextAccount=await this.mail.activatePersistent();
   if(resuming||['gmail_disconnected','gmail_account_changed','keychain_blocked','website_updated','profile_unapproved'].includes(nextPausedReason)){
    if(!needsProfile||this.profileApproved()){nextPausedReason=null;nextPausedAt=null;}
   }
  }else if(resuming&&nextEnabled){
   nextPausedReason=null;nextPausedAt=null;
  }

  const stoppingSending=!nextEnabled||!nextStages.sending.enabled||(current.account&&nextAccount&&current.account!==nextAccount);
  const dailyLimitChanged=nextStages.sending.dailyLimit!==this.store.config().dailyDeliveries;
  const discoveryChanged=(current.enabled&&current.stages.discovery.enabled)!==(nextEnabled&&nextStages.discovery.enabled)||
   (nextEnabled&&nextStages.discovery.enabled&&current.stages.discovery.time!==nextStages.discovery.time);
  const websiteChanged=(current.enabled&&current.stages.website.enabled)!==(nextEnabled&&nextStages.website.enabled)||
   (nextEnabled&&nextStages.website.enabled&&current.stages.website.time!==nextStages.website.time);

  this.store.transaction(()=>{
   this.store.assertProject();
   const latest=this.read();
   if(latest.version!==body.expectedVersion)conflict();
   if(dailyLimitChanged){
    if(this.store.controlledEnabled())fail('CONFIG_RUNNING','请先停止受控运行，再修改每日发信上限。',409);
    const cfg={...this.store.config(),dailyDeliveries:nextStages.sending.dailyLimit};
    this.db.prepare('UPDATE settings SET config=?,config_revision=config_revision+1 WHERE id=1').run(JSON.stringify(cfg));
   }
   const nextBody={
    enabled:nextEnabled,
    pausedReason:nextPausedReason,
    pausedAt:nextPausedAt,
    account:nextAccount,
    stages:nextStages
   };
   const nextActivation=stoppingSending?latest.activation+1:latest.activation;
   this.writeRow(latest.version+1,nextActivation,nextBody);
   if(stoppingSending)this.queue?.cancelAutopilotInTransaction?.();
  });

  if(!nextEnabled||(!nextStages.sending.enabled&&!nextStages.replies.enabled)){
   await this.mail.action('stop',{});
  }

  // Synchronize per-product MAH daily schedules (discovery & website).
  this.scheduleError=null;
  if(discoveryChanged){
   await this.syncDiscoverySchedule(nextEnabled&&nextStages.discovery.enabled,nextStages.discovery.time);
  }else if(nextEnabled&&nextStages.discovery.enabled&&current.stages.drafting.enabled!==nextStages.drafting.enabled){
   this.campaign?.syncScheduleIntent?.(nextStages.drafting.enabled);
  }
  if(websiteChanged){
   await this.syncWebsiteSchedule(nextEnabled&&nextStages.website.enabled);
  }
  if(!nextEnabled)this.scheduleError=null;
  if(nextEnabled&&!nextPausedReason){
   if(nextStages.drafting.enabled)this.campaign?.wake?.();
   if(nextStages.sending.enabled)this.scheduleEligible();
  }
  return this.state();
 }
 async syncDiscoverySchedule(shouldEnable,time){
  const apply=()=>{
   const currentLive=this.live.settings();
   if(!shouldEnable){
    if(currentLive.schedule?.enabled)return this.live.action('pause',{expectedVersion:currentLive.version});
    return;
   }
   const prefs=this.live.smart.preferences();
   const base=prefs.strategy??(currentLive.schedule?.mode?{
    mode:currentLive.schedule.mode,
    markets:currentLive.schedule.markets??[],
    exclude:currentLive.schedule.exclude??[],
    brief:currentLive.schedule.brief??'',
    ...(currentLive.schedule.quality?{quality:currentLive.schedule.quality}:{})
   }:defaultStrategy());
   return this.live.action('schedule',{
    ...base,
    time,
    enabled:true,
    timeMode:'market',
    expectedVersion:currentLive.version
   },this.stages().drafting.enabled);
  };
  try{
   if(this.daily)await this.daily.change('discovery',apply);
   else await apply();
  }catch(error){
   if(error?.code==='MAH_SCHEDULE_UNAVAILABLE')this.scheduleError='MAH_SCHEDULE_UNAVAILABLE';
   else throw error;
  }
 }
 async syncWebsiteSchedule(shouldEnable){
  const product=this.product?.();
  if(!product?.siteUrl)return;
  const apply=()=>{
   const cur=this.library.monitorState();
   if(cur.enabled===shouldEnable&&!shouldEnable)return;
   return this.library.monitor(shouldEnable,product.version);
  };
  try{
   if(this.daily)await this.daily.change('website',apply);
   else await apply();
  }catch(error){
   if(error?.code==='MAH_SCHEDULE_UNAVAILABLE')this.scheduleError='MAH_SCHEDULE_UNAVAILABLE';
   else throw error;
  }
 }
 async tick(){
  if(this.ticking)return;
  const cur=this.read();
  if(!cur.enabled)return;
  this.ticking=true;
  try{
   if(this.isWebsitePendingReview()&&cur.pausedReason!=='website_updated'){
    this.pause('website_updated');
   }
   let refreshed=this.read();
   if(refreshed.pausedReason==='gmail_disconnected'){
    await this.onGmailDisconnected();
    return;
   }
   const needMailForSend=refreshed.stages.sending.enabled&&!refreshed.pausedReason;
   const needMailForReplies=refreshed.stages.replies.enabled&&!['gmail_disconnected','gmail_account_changed','keychain_blocked'].includes(refreshed.pausedReason);
   if(needMailForSend||needMailForReplies){
    if(!this.gmail.state().connected){
     await this.onGmailDisconnected();
     return;
    }
    if(!this.mail.sessionEnabled){
     try{
      const account=await this.gmail.profile();
      const normalized=account.toLowerCase();
      if(refreshed.account&&normalized!==refreshed.account.toLowerCase()){
       this.pause('gmail_account_changed');
       return;
      }
      this.mail.activatePersistentSession(normalized);
     }catch(error){
      if(/^GMAIL_(KEYCHAIN|HELPER)_/.test(error?.code??''))this.pause('keychain_blocked');
      else if(['GMAIL_AUTH_REQUIRED','AUTH_REQUIRED'].includes(error?.code))await this.onGmailDisconnected();
      return;
     }
    }
   }
   if(this.canDispatchAutopilot()&&this.mail.sessionEnabled){
    this.scheduleEligible();
   }
  }finally{
   this.ticking=false;
  }
 }
}
