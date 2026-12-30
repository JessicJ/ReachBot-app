import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createApp} from '../src/server.mjs';
import {inspectSnapshot} from '../src/channel-sources.mjs';

const hash=s=>createHash('sha256').update(s).digest('hex');

const drain=async campaign=>{
 for(let i=0;i<30;i++){
  const jobs=[...campaign.active.values()].map(x=>x.task);
  if(!jobs.length)return;
  await Promise.all(jobs);
 }
 throw Error('campaign did not settle');
};

function makeDimensions(scoreEach){
 return Object.fromEntries(['headline','fit','value','specificity','tone'].map(k=>[k,{score:scoreEach,reason:'理由 '+k,suggestion:'建议 '+k}]));
}

function createFixture(t,{now='2026-12-20T09:59:00Z',account='owner@example.org',candidates=[],generateDraft,dailyControlFail=false}={}){
 const dir=mkdtempSync(join(tmpdir(),'domore-auto-'));
 const dataPath=join(dir,'data.sqlite');
 const state={
  now:Date.parse(now),
  account,
  gmailConnected:true,
  profileReads:0,
  profileError:null,
  sent:[],
  polled:0,
  approved:true,
  websitePending:false,
  siteVersion:1
 };
 const clock=()=>new Date(state.now);
 const mahCli=async()=>{
  if(dailyControlFail)throw Object.assign(Error('mah unavailable'),{code:'ENOENT'});
  return {stdout:JSON.stringify({id:'sched-1',status:'active',nextAt:new Date(state.now+3600000).toISOString()}),stderr:''};
 };

 let app=null;
 const open=()=>{
  const gmailOptions={
   clock:()=>state.now,
   openBrowser:async url=>{state.openedAuthUrl=url},
   vault:{
    read:async()=>{
     state.profileReads++;
     if(state.profileError)throw state.profileError;
     return state.vaultValue??{
      config:{clientId:'cid.apps.googleusercontent.com',clientSecret:'csec'},
      refreshToken:'rt-1',
      email:state.account
     };
    },
    write:async value=>{state.vaultValue=value},
    remove:async()=>{state.vaultValue=null}
   },
   fetch:async(url,init={})=>{
    const href=String(url);
    if(href.includes('oauth2.googleapis.com/token')){
     return new Response(JSON.stringify({access_token:'at-1',refresh_token:'rt-2',expires_in:3600,scope:'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly'}),{status:200,headers:{'content-type':'application/json'}});
    }
    if(href.includes('/gmail/v1/users/me/profile')){
     state.profileReads++;
     if(state.profileError)throw state.profileError;
     return new Response(JSON.stringify({emailAddress:state.account}),{status:200,headers:{'content-type':'application/json'}});
    }
    if(href.includes('/gmail/v1/users/me/messages/send')){
     const parsed=JSON.parse(init.body);
     const mime=Buffer.from(parsed.raw,'base64url').toString('utf8');
     state.sent.push(mime);
     return new Response(JSON.stringify({id:'msg-'+state.sent.length,threadId:'thr-'+state.sent.length}),{status:200,headers:{'content-type':'application/json'}});
    }
    if(href.includes('/gmail/v1/users/me/threads/')){
     state.polled++;
     return new Response(JSON.stringify({id:'thr-1',messages:[]}),{status:200,headers:{'content-type':'application/json'}});
    }
    throw Error('unexpected fetch: '+href);
   }
  };
  const liveOptions={
   clock,
   planner:({markets})=>markets.map(market=>({market,query:'ReachBot '+market,reason:'Target market'})),
   search:async()=>candidates.map(c=>({host:c.host,url:c.url,name:c.name,sourceUrl:c.sourceUrl,title:c.title})),
   channelOptions:{
    sites:[],
    community:async()=>[],
    inspect:async url=>{
     const found=candidates.find(c=>url.startsWith(c.url));
     return found?.inspect??{url,title:'Editorial',kind:'email',text:'Free submission to our newsroom.',entryUrl:'',email:'editor@'+new URL(url).hostname,fee:'free',feeQuote:'Free submission to our newsroom.',login:'no',loginQuote:'No login required.'};
    },
    score:async({channels})=>channels.map(ch=>{
     const found=candidates.find(c=>ch.url.startsWith(c.url));
     return {id:ch.id,type:found?.type??'tech',score:found?.score??85,points:{product:22},reason:'Fits editorial coverage'};
    })
   }
  };
  const mailOptions={
   clock,
   generateDraft:generateDraft??(async(_prompt,data)=>{
    if(data.draft)return {content:{issues:[],dimensions:makeDimensions(17)}};
    return {content:{subject:'ReachBot story idea',text:'ReachBot automates verified media outreach for small teams.',quote:'newsroom',rationale:'Relevant tech coverage',issues:[]}};
   }),
   generateTranslation:async()=>({content:{subject:'标题',text:'正文'}})
  };
  app=createApp({
   projectId:'auto-test',
   dataPath,
   mahOptions:{run:mahCli},
   gmailOptions,
   liveOptions,
   mailOptions
  });
  app.briefs.state=()=>({
   site:{version:state.siteVersion,url:'https://reachbot.example/'},
   draft:state.websitePending?{id:state.siteVersion+1,sourceVersion:state.siteVersion,content:{positioning:'Updated ReachBot'}}:null,
   approved:state.approved?{id:1,sourceVersion:state.websitePending?state.siteVersion-1:state.siteVersion,content:{positioning:'ReachBot automates outreach',features:'Channel discovery and drafting',difference:'Independent editorial review',audience:'SaaS founders',scenarios:'Launch outreach',keywords:'outreach'}}:null,
   monitor:app.library.monitorState()
  });
  if(state.gmailConnected){
   app.store.db.prepare('UPDATE gmail_connection SET configured=1,connected=1,account_digest=?,account_email=?').run(hash(state.account.toLowerCase()),state.account.toLowerCase());
  }
  return app;
 };

 t.after(async()=>{await app?.close();rmSync(dir,{recursive:true,force:true})});
 open();
 return {
  get app(){return app},
  state,
  dir,
  dataPath,
  open,
  close:async()=>{await app?.close();app=null},
  async listen(){
   const addr=await app.listen();
   const origin=`http://127.0.0.1:${addr.port}`;
   const get=async(path,productId='default')=>fetch(origin+path,{headers:{'x-product-id':productId}});
   const post=async(path,body,productId='default')=>{
    const cur=await (await get('/api/channel-state',productId)).json();
    const res=await fetch(origin+path,{
     method:'POST',
     headers:{'content-type':'application/json','x-csrf-token':cur.csrf,'x-product-id':cur.productId,origin},
     body:JSON.stringify(body)
    });
    return {status:res.status,body:await res.json()};
   };
   return {origin,get,post};
  }
 };
}

test('passive read stays side-effect free, validates prerequisites/CAS and isolates per-product automation',async t=>{
 const x=createFixture(t);
 x.state.approved=false;
 x.state.gmailConnected=false;
 x.app.store.db.prepare('UPDATE gmail_connection SET configured=0,connected=0,account_digest=NULL,account_email=NULL').run();
 const http=await x.listen();

 // Passive GET never writes promotion_automation or reads Keychain
 const initial=await (await http.get('/api/channel-state')).json();
 assert.equal(initial.automation.enabled,false);
 assert.equal(initial.automation.activeStageCount,5);
 assert.equal(initial.automation.totalStages,5);
 assert.equal(initial.automation.minEditorialScore,75);
 assert.equal(x.state.profileReads,0);
 assert.equal(x.app.store.db.prepare('SELECT count(*) n FROM promotion_automation').get().n,0);

 // Missing profile -> AUTOMATION_PREREQ_PROFILE
 const noProfile=await http.post('/api/automation',{expectedVersion:1,enabled:true});
 assert.equal(noProfile.status,409);
 assert.equal(noProfile.body.code,'AUTOMATION_PREREQ_PROFILE');

 // Approved profile without Gmail -> AUTOMATION_PREREQ_GMAIL when sending/replies enabled
 x.state.approved=true;
 const noGmail=await http.post('/api/automation',{expectedVersion:1,enabled:true});
 assert.equal(noGmail.status,409);
 assert.equal(noGmail.body.code,'AUTOMATION_PREREQ_GMAIL');

 // Turning on ONLY discovery + drafting + website works WITHOUT Gmail!
 const partialOn=await http.post('/api/automation',{expectedVersion:1,enabled:true,stages:{sending:{enabled:false},replies:{enabled:false}}});
 assert.equal(partialOn.status,200);
 assert.equal(partialOn.body.automation.enabled,true);
 assert.equal(partialOn.body.automation.activeStageCount,3);

 // Stale expectedVersion -> AUTOMATION_CONFLICT
 const stale=await http.post('/api/automation',{expectedVersion:1,enabled:false});
 assert.equal(stale.status,409);
 assert.equal(stale.body.code,'AUTOMATION_CONFLICT');

 // Validation rejects out-of-range values
 const badLimit=await http.post('/api/automation',{expectedVersion:2,stages:{drafting:{maxPerRun:51}}});
 assert.equal(badLimit.status,400);
 assert.equal(badLimit.body.code,'BODY_INVALID');

 // Updating dailyLimit syncs with config.dailyDeliveries
 const limitRes=await http.post('/api/automation',{expectedVersion:2,stages:{sending:{dailyLimit:7}}});
 assert.equal(limitRes.status,200);
 assert.equal(limitRes.body.automation.stages.sending.dailyLimit,7);
 const afterLimit=await (await http.get('/api/channel-state')).json();
 assert.equal(afterLimit.config.dailyDeliveries,7);

 // Per-product isolation: second product has completely independent automation state
 const created=await http.post('/api/products/create',{name:'Second Product',siteUrl:'https://second.example/',domain:'Tools',audience:'Devs',signature:'',expectedVersion:1});
 assert.equal(created.status,200);
 const secondId=created.body.product.id;
 const secondState=await (await http.get('/api/channel-state',secondId)).json();
 assert.equal(secondState.automation.enabled,false);
 assert.equal(secondState.automation.stages.sending.dailyLimit,3);
 assert.equal(afterLimit.automation.enabled,true);
});

test('discovery auto-chains recommendation filter, maxPerRun cap, drafting, independent review and single rewrite',async t=>{
 let draftCalls=0,reviewCalls=0,rewriteCalls=0;
 const scoresByName=new Map([
  ['Pass News',[18]],        // 90 -> passes first review
  ['Retry News',[12,17]],    // 60 -> triggers 1 rewrite -> 85 passes!
  ['Fail News',[11,13]],     // 55 -> triggers 1 rewrite -> 65 still fails, stops at 1 rewrite!
  ['Extra News',[18]]        // capped out when maxPerRun=3
 ]);
 const reviewCountByName=new Map();

 const candidates=[
  {host:'pass.news.org',url:'https://pass.news.org',name:'Pass News',sourceUrl:'https://pass.news.org/a',title:'Pass News',score:92},
  {host:'retry.news.org',url:'https://retry.news.org',name:'Retry News',sourceUrl:'https://retry.news.org/a',title:'Retry News',score:88},
  {host:'fail.news.org',url:'https://fail.news.org',name:'Fail News',sourceUrl:'https://fail.news.org/a',title:'Fail News',score:84},
  {host:'paid.news.org',url:'https://paid.news.org',name:'Paid News',sourceUrl:'https://paid.news.org/a',title:'Paid News',score:95,
   inspect:{url:'https://paid.news.org',title:'Paid',kind:'email',text:'Submission fee is $99.',entryUrl:'',email:'editor@paid.news.org',fee:'paid',feeQuote:'Submission fee is $99.',login:'no'}},
  {host:'extra.news.org',url:'https://extra.news.org',name:'Extra News',sourceUrl:'https://extra.news.org/a',title:'Extra News',score:80}
 ];

 const x=createFixture(t,{
  candidates,
  generateDraft:async(_prompt,data)=>{
   if(data.draft){
    reviewCalls++;
    const name=data.channel.name;
    const idx=reviewCountByName.get(name)??0;
    reviewCountByName.set(name,idx+1);
    const list=scoresByName.get(name)??[17];
    const each=list[Math.min(idx,list.length-1)];
    return {content:{issues:[],dimensions:makeDimensions(each)}};
   }
   if(data.revisionRequest){
    rewriteCalls++;
    return {content:{subject:'Improved ReachBot pitch',text:'Concrete scenario showing how ReachBot automates verified newsroom outreach.',quote:'newsroom',rationale:'Revised based on review',issues:[]}};
   }
   draftCalls++;
   return {content:{subject:'ReachBot pitch',text:'ReachBot automates verified newsroom outreach for small teams.',quote:'newsroom',rationale:'Initial draft',issues:[]}};
  }
 });

 // Cap drafting to 3 per run (paid.news.org is excluded, so pass, retry, fail are picked; extra is capped out!)
 await x.app.automation.update({expectedVersion:1,stages:{drafting:{maxPerRun:3}}});

 // Search without passing explicit prepareEmails -> automatically drafts & reviews!
 await x.app.campaign.discovery('search',{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]},expectedVersion:x.app.live.state().version});
 await drain(x.app.campaign);

 // Exactly 3 drafts created (paid excluded, extra capped by maxPerRun=3)
 assert.equal(draftCalls,3);
 assert.equal(rewriteCalls,2); // retry + fail each rewritten ONCE
 assert.equal(reviewCalls,5);  // 3 initial reviews + 2 post-rewrite reviews

 const drafts=new Map(x.app.drafts.list().map(d=>[new URL(x.app.live.state().candidates.find(c=>c.id===d.candidateId).url).hostname,d]));
 assert.equal(drafts.has('paid.news.org'),false);
 assert.equal(drafts.has('extra.news.org'),false);
 assert.equal(drafts.get('pass.news.org').review.editorial.score,90);
 assert.equal(drafts.get('retry.news.org').review.editorial.score,85);
 assert.equal(drafts.get('retry.news.org').version,4); // v1 draft -> v2 review -> v3 rewrite -> v4 review
 assert.equal(drafts.get('fail.news.org').review.editorial.score,65);

 // Enable Full-Auto with dailyLimit=2 -> only pass (90) and retry (85) qualify; fail (65) is rejected by score >= 75 gate!
 await x.app.automation.update({expectedVersion:2,enabled:true,stages:{sending:{dailyLimit:2,sendTime:'10:00'}}});
 const jobs=x.app.queue.list();
 const queuedHosts=jobs.filter(j=>j.status==='queued'&&j.mode==='autopilot').map(j=>new URL(x.app.live.state().candidates.find(c=>c.id===j.candidateId).url).hostname).sort();
 assert.deepEqual(queuedHosts,['pass.news.org','retry.news.org']);
});

test('autopilot sending persists across restarts, stays passive on GET, sends once on tick and trips circuit breakers',async t=>{
 const candidates=[
  {host:'alpha.news.org',url:'https://alpha.news.org',name:'Alpha News',sourceUrl:'https://alpha.news.org/a',title:'Alpha',score:90},
  {host:'beta.news.org',url:'https://beta.news.org',name:'Beta News',sourceUrl:'https://beta.news.org/a',title:'Beta',score:88}
 ];
 const x=createFixture(t,{now:'2026-12-20T09:59:00Z',candidates});
 await x.app.campaign.discovery('search',{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]},expectedVersion:x.app.live.state().version});
 await drain(x.app.campaign);

 // Turn Full-Auto ON with sendTime 10:00 (now is 09:59 UTC; US market is America/New_York UTC-5 so 10:00 local = 15:00 UTC)
 await x.app.automation.update({expectedVersion:1,enabled:true,stages:{sending:{dailyLimit:1,sendTime:'10:00'}}});
 const initialJobs=x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot');
 assert.equal(initialJobs.length,1);
 const dueAt=Date.parse(initialJobs[0].due);

 // Simulate full computer / service restart!
 await x.close();
 x.state.profileReads=0;
 x.open();
 const http=await x.listen();

 // Passive read after restart MUST NOT touch Keychain or Gmail!
 const afterRestart=await (await http.get('/api/channel-state')).json();
 assert.equal(afterRestart.automation.enabled,true);
 assert.equal(afterRestart.automation.account,'owner@example.org');
 assert.equal(x.state.profileReads,0);
 assert.equal(x.state.sent.length,0);

 // Advance past dueAt and run tick() -> verifies Gmail, restores persistent session, sends EXACTLY ONCE!
 x.state.now=dueAt+60000;
 await x.app.tick();
 assert.equal(x.state.sent.length,1);
 assert.ok(x.state.profileReads>=1);
 // Second tick must NOT resend
 await x.app.tick();
 assert.equal(x.state.sent.length,1);

 // Increase dailyLimit to 3 -> beta.news.org's fresh draft gets queued for autopilot sending
 await x.app.automation.update({expectedVersion:x.app.automation.state().version,stages:{sending:{dailyLimit:3}}});
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,1);

 // Restart with changed Gmail account (reconnected to other@example.org while automation bound to owner@example.org)
 await x.close();
 x.state.account='other@example.org';
 x.open();
 await x.app.tick();
 assert.equal(x.app.automation.state().pausedReason,'gmail_account_changed');
 assert.equal(x.state.sent.length,1); // Did NOT send second email
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,0);
 assert.equal(x.app.automation.shouldPollReplies(),false);

 // Restart with Keychain error -> trips keychain_blocked
 x.state.account='owner@example.org';
 await x.close();
 x.open();
 await x.app.automation.update({expectedVersion:x.app.automation.state().version,enabled:true,resume:true});
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,1);
 await x.close();
 x.state.profileError=Object.assign(Error('denied'),{code:'GMAIL_KEYCHAIN_DENIED'});
 x.open();
 await x.app.tick();
 assert.equal(x.app.automation.state().pausedReason,'keychain_blocked');
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,0);

 // Resume, then simulate website content update -> pauses drafting/sending & cancels autopilot jobs while reply polling stays active!
 x.state.profileError=null;
 await x.app.automation.update({expectedVersion:x.app.automation.state().version,enabled:true,resume:true});
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,1);
 x.state.siteVersion=2;
 x.state.websitePending=true;
 x.app.automation.onWebsiteChanged();
 const pausedSite=x.app.automation.state();
 assert.equal(pausedSite.pausedReason,'website_updated');
 assert.equal(x.app.automation.canAutoDraft(),false);
 assert.equal(x.app.automation.canDispatchAutopilot(),false);
 assert.equal(x.app.automation.shouldPollReplies(),true);
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,0);

 // Approving updated profile automatically resumes Full-Auto, while old siteVersion=1 draft stays stale and is NOT auto-sent!
 x.state.websitePending=false;
 x.app.automation.onProfileApproved();
 assert.equal(x.app.automation.state().pausedReason,null);
 assert.equal(x.app.automation.canDispatchAutopilot(),true);
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,0);

 // Emergency stop turns off automation
 x.app.automation.emergencyStop();
 assert.equal(x.app.automation.state().enabled,false);
});

test('manually revoking a queued autopilot job prevents automatic re-queueing of that draft version',async t=>{
 const candidates=[{host:'revoked.news.org',url:'https://revoked.news.org',name:'Revoked News',sourceUrl:'https://revoked.news.org/a',title:'Revoked',score:91}];
 const x=createFixture(t,{now:'2026-12-20T09:59:00Z',candidates});
 await x.app.campaign.discovery('search',{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]},expectedVersion:x.app.live.state().version});
 await drain(x.app.campaign);
 await x.app.automation.update({expectedVersion:1,enabled:true,stages:{sending:{dailyLimit:3,sendTime:'10:00'}}});
 const queued=x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot');
 assert.equal(queued.length,1);
 x.app.queue.revoke({id:queued[0].id});
 assert.equal(x.app.queue.list().find(j=>j.id===queued[0].id).status,'cancelled');
 // Next tick / scheduleEligible must NOT re-queue the revoked draft version
 assert.equal(x.app.automation.scheduleEligible(),0);
 await x.app.tick();
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued').length,0);
});

test('broadened editorial email extraction finds same-domain editorial addresses and rejects non-editorial or third-party addresses',()=>{
 const fromMailto=inspectSnapshot({
  url:'https://techpress.org/contact',
  title:'Contact TechPress',
  html:'<html><body><a href="mailto:ads@techpress.org">Advertising</a><a href="mailto:tips@techpress.org">Email us</a></body></html>',
  text:'Contact TechPress.'
 });
 assert.equal(fromMailto.email,'tips@techpress.org');
 assert.equal(fromMailto.kind,'email');

 const fromPlainText=inspectSnapshot({
  url:'https://indieblog.org/submit',
  title:'Submit a story',
  html:'<html><body><p>Send your product pitch to submissions@indieblog.org for free submission.</p></body></html>',
  text:'Send your product pitch to submissions@indieblog.org for free submission.'
 });
 assert.equal(fromPlainText.email,'submissions@indieblog.org');
 assert.equal(fromPlainText.fee,'free');

 const rejectsBad=inspectSnapshot({
  url:'https://indieblog.org/about',
  title:'About',
  html:'<html><body><a href="mailto:sales@indieblog.org">Editorial</a><p>Pitch editorial@otherdomain.com or support@indieblog.org.</p></body></html>',
  text:'Pitch editorial@otherdomain.com or support@indieblog.org.'
 });
 assert.equal(rejectsBad.email,'');
});

test('auto-rewrite sends targeted weak-dimension diagnostics with scores and preserves strong dimensions',async t=>{
 let capturedRevision='';
 const candidates=[{host:'diag.news.org',url:'https://diag.news.org',name:'Diag News',sourceUrl:'https://diag.news.org/a',title:'Diag News',score:90}];
 let reviewAttempt=0;
 const x=createFixture(t,{
  candidates,
  generateDraft:async(_prompt,data)=>{
   if(data.draft){
    reviewAttempt++;
    if(reviewAttempt===1){
     return {content:{issues:[],dimensions:{
      headline:{score:18,reason:'标题紧扣痛点',suggestion:'可保留'},
      fit:{score:17,reason:'契合渠道定位',suggestion:'可保留'},
      value:{score:11,reason:'开头像模板介绍',suggestion:'首句直接写读者痛点'},
      specificity:{score:10,reason:'缺少具体工作流场景',suggestion:'补一个实际会议整理场景'},
      tone:{score:14,reason:'略显书面推广感',suggestion:'改用更克制的事实表达'}
     }}};
    }
    return {content:{issues:[],dimensions:makeDimensions(17)}};
   }
   if(data.revisionRequest){
    capturedRevision=data.revisionRequest;
    return {content:{subject:'ReachBot pitch',text:'Concrete workflow pitch focused on verified newsroom outreach.',quote:'newsroom',rationale:'Targeted rewrite',issues:[]}};
   }
   return {content:{subject:'ReachBot pitch',text:'ReachBot automates verified newsroom outreach.',quote:'newsroom',rationale:'Initial draft',issues:[]}};
  }
 });
 await x.app.campaign.discovery('search',{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]},expectedVersion:x.app.live.state().version});
 await drain(x.app.campaign);
 assert.match(capturedRevision,/场景与差异（10\/20）：缺少具体工作流场景/);
 assert.match(capturedRevision,/读者价值（11\/20）：开头像模板介绍/);
 assert.match(capturedRevision,/保留原有优势：标题、渠道匹配/);
 assert.doesNotMatch(capturedRevision,/标题（18\/20）/);
});

test('disconnecting Gmail turns Full-Auto OFF, requires manual re-enable after reconnect, and cleans legacy gmail_disconnected state on tick',async t=>{
 const candidates=[{host:'reconnect.news.org',url:'https://reconnect.news.org',name:'Reconnect News',sourceUrl:'https://reconnect.news.org/a',title:'Reconnect',score:92}];
 const x=createFixture(t,{now:'2026-12-20T09:59:00Z',candidates});
 await x.app.campaign.discovery('search',{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]},expectedVersion:x.app.live.state().version});
 await drain(x.app.campaign);
 await x.app.automation.update({expectedVersion:1,enabled:true,stages:{sending:{dailyLimit:3,sendTime:'10:00'}}});
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,1);

 // Disconnect turns Full-Auto OFF (enabled=false, pausedReason=null), cancels autopilot jobs, and deactivates mail session
 x.app.store.db.prepare('UPDATE gmail_connection SET connected=0,account_email=NULL').run();
 await x.app.automation.onGmailDisconnected();
 assert.equal(x.app.automation.state().enabled,false);
 assert.equal(x.app.automation.state().pausedReason,null);
 assert.equal(x.app.mail.sessionEnabled,false);
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,0);

 // Reconnecting Gmail does NOT auto-enable Full-Auto; user manually turns it back ON
 x.app.store.db.prepare('UPDATE gmail_connection SET connected=1,account_digest=?,account_email=?').run(hash('owner@example.org'),'owner@example.org');
 x.app.gmail.onConnected('owner@example.org');
 assert.equal(x.app.automation.state().enabled,false);
 assert.equal(x.app.automation.state().pausedReason,null);
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,0);

 // Manual re-enable restores Full-Auto and queues eligible autopilot drafts
 await x.app.automation.update({expectedVersion:x.app.automation.state().version,enabled:true});
 assert.equal(x.app.automation.state().enabled,true);
 assert.equal(x.app.mail.sessionEnabled,true);
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,1);

 // Background tick detecting Gmail disconnected also turns Full-Auto OFF cleanly
 x.app.store.db.prepare('UPDATE gmail_connection SET connected=0,account_email=NULL').run();
 await x.app.tick();
 assert.equal(x.app.automation.state().enabled,false);
 assert.equal(x.app.automation.state().pausedReason,null);
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,0);

 // Legacy persisted gmail_disconnected state heals to enabled=false on tick while passive GET stays read-only
 x.app.store.db.prepare('UPDATE gmail_connection SET connected=1,account_digest=?,account_email=?').run(hash('owner@example.org'),'owner@example.org');
 await x.app.automation.update({expectedVersion:x.app.automation.state().version,enabled:true});
 x.app.automation.pause('gmail_disconnected');
 assert.equal(x.app.automation.state().pausedReason,'gmail_disconnected');
 await x.close();
 x.state.profileReads=0;
 x.open();
 const http=await x.listen();
 const passive=await (await http.get('/api/channel-state')).json();
 assert.equal(passive.automation.pausedReason,'gmail_disconnected');
 assert.equal(x.state.profileReads,0);
 await x.app.tick();
 assert.equal(x.app.automation.state().enabled,false);
 assert.equal(x.app.automation.state().pausedReason,null);
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,0);

 // Non-Gmail-only automation stays enabled when Gmail disconnects
 await x.app.automation.update({expectedVersion:x.app.automation.state().version,enabled:true,stages:{sending:{enabled:false},replies:{enabled:false}}});
 x.app.store.db.prepare('UPDATE gmail_connection SET connected=0,account_email=NULL').run();
 await x.app.automation.onGmailDisconnected();
 assert.equal(x.app.automation.state().enabled,true);
 assert.equal(x.app.automation.state().pausedReason,null);
});

test('switching Gmail account via POST /api/gmail/connect while connected stops Full-Auto, cancels autopilot jobs, and authorizes the newly selected account',async t=>{
 const candidates=[{host:'switch.news.org',url:'https://switch.news.org',name:'Switch News',sourceUrl:'https://switch.news.org/a',title:'Switch',score:93}];
 const x=createFixture(t,{now:'2026-12-20T09:59:00Z',candidates});
 await x.app.campaign.discovery('search',{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]},expectedVersion:x.app.live.state().version});
 await drain(x.app.campaign);
 await x.app.automation.update({expectedVersion:1,enabled:true,stages:{sending:{dailyLimit:3,sendTime:'10:00'}}});
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,1);

 const http=await x.listen();
 const started=await http.post('/api/gmail/connect',{});
 assert.equal(started.status,200);
 assert.ok(x.state.openedAuthUrl);
 const authUrl=new URL(x.state.openedAuthUrl);
 assert.equal(authUrl.searchParams.get('prompt'),'consent select_account');
 assert.equal(x.app.automation.state().enabled,false);
 assert.equal(x.app.automation.state().pausedReason,null);
 assert.equal(x.app.mail.sessionEnabled,false);
 assert.equal(x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot').length,0);
 assert.equal(x.app.gmail.state().authorizing,true);

 // Complete OAuth callback with a newly selected Gmail account
 x.state.account='new-sender@example.org';
 const callback=new URL(authUrl.searchParams.get('redirect_uri'));
 callback.searchParams.set('state',authUrl.searchParams.get('state'));
 callback.searchParams.set('code','switch-code');
 const cbRes=await fetch(callback);
 assert.equal(cbRes.status,200);

 const after=await (await http.get('/api/channel-state')).json();
 assert.equal(after.gmail.connected,true);
 assert.equal(after.mail.account,'new-sender@example.org');
 assert.equal(after.automation.enabled,false);
 assert.equal(after.automation.pausedReason,null);
});

test('all 5 automation stages chain end-to-end: discovery -> draft/review -> autopilot send -> reply poll -> website change pause & approve resume',async t=>{
 const candidates=[{host:'chain.news.org',url:'https://chain.news.org',name:'Chain News',sourceUrl:'https://chain.news.org/a',title:'Chain Story',score:91}];
 const x=createFixture(t,{now:'2026-12-20T09:59:00Z',candidates});
 // Enable all 5 stages upfront
 await x.app.automation.update({expectedVersion:1,enabled:true,stages:{
  discovery:{enabled:true,time:'10:00'},
  drafting:{enabled:true,maxPerRun:5},
  sending:{enabled:true,dailyLimit:3,sendTime:'10:00'},
  replies:{enabled:true},
  website:{enabled:true,time:'09:00'}
 }});

 // Stage 1 (Discovery) -> automatically chains into Stage 2 (Draft + Independent Review) -> automatically chains into Stage 3 (Autopilot queue)
 await x.app.campaign.discovery('search',{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]},expectedVersion:x.app.live.state().version});
 await drain(x.app.campaign);
 const drafts=x.app.drafts.list();
 assert.equal(drafts.length,1);
 assert.equal(drafts[0].review.checked,true);
 assert.ok(drafts[0].review.editorial.score>=75);
 const queued=x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot');
 assert.equal(queued.length,1);

 // Stage 3 (Auto Sending) dispatches at local send time -> creates sent thread
 x.state.now=Date.parse(queued[0].due)+60000;
 await x.app.tick();
 assert.equal(x.state.sent.length,1);
 assert.equal(x.app.mail.state().threads.length,1);
 assert.equal(x.app.mail.state().threads[0].status,'sent');

 // Stage 4 (Auto Reply Polling) polls the sent thread on tick while enabled
 const pollsBefore=x.state.polled;
 await x.app.tick();
 assert.ok(x.state.polled>pollsBefore);

 // Stage 5 (Website Sync change) pauses new drafting/sending while keeping Stage 4 reply polling active, then profile approval resumes
 x.state.siteVersion=2;
 x.state.websitePending=true;
 x.app.automation.onWebsiteChanged();
 assert.equal(x.app.automation.state().pausedReason,'website_updated');
 assert.equal(x.app.automation.canAutoDraft(),false);
 assert.equal(x.app.automation.canDispatchAutopilot(),false);
 assert.equal(x.app.automation.shouldPollReplies(),true);
 const pollsDuringWebsitePause=x.state.polled;
 await x.app.tick();
 assert.ok(x.state.polled>pollsDuringWebsitePause);
 x.state.websitePending=false;
 x.app.automation.onProfileApproved();
 assert.equal(x.app.automation.state().pausedReason,null);
 assert.equal(x.app.automation.canAutoDraft(),true);
 assert.equal(x.app.automation.canDispatchAutopilot(),true);
});

test('autopilot sends to non-paid editorial channels with unstated fees (fee=unknown) while still blocking paid and quote channels',async t=>{
 const candidates=[
  {host:'newsroom.example.org',url:'https://newsroom.example.org',name:'Normal Newsroom',sourceUrl:'https://newsroom.example.org/a',title:'Tech News',score:89,
   inspect:{url:'https://newsroom.example.org/contact',title:'Contact',kind:'email',text:'Send tips to tips@newsroom.example.org.',entryUrl:'',email:'tips@newsroom.example.org',fee:'unknown',feeQuote:'',login:'unknown',loginQuote:''}},
  {host:'sponsored.example.org',url:'https://sponsored.example.org',name:'Sponsored Outlet',sourceUrl:'https://sponsored.example.org/a',title:'Sponsored',score:88,
   inspect:{url:'https://sponsored.example.org/advertise',title:'Advertise',kind:'email',text:'Request pricing at media@sponsored.example.org.',entryUrl:'',email:'media@sponsored.example.org',fee:'quote',feeQuote:'Request pricing',login:'no',loginQuote:''}},
  {host:'paywall.example.org',url:'https://paywall.example.org',name:'Paid Outlet',sourceUrl:'https://paywall.example.org/a',title:'Paid',score:90,
   inspect:{url:'https://paywall.example.org/submit',title:'Submit',kind:'email',text:'Submission fee is $50.',entryUrl:'',email:'editor@paywall.example.org',fee:'paid',feeQuote:'Submission fee is $50.',login:'no',loginQuote:''}}
 ];
 const x=createFixture(t,{now:'2026-12-20T09:59:00Z',candidates});
 await x.app.automation.update({expectedVersion:1,enabled:true,stages:{sending:{dailyLimit:5,sendTime:'10:00'}}});
 await x.app.campaign.discovery('search',{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]},expectedVersion:x.app.live.state().version});
 await drain(x.app.campaign);

 // Normal newsroom (fee=unknown) IS queued; quote and paid channels are NOT queued
 const queued=x.app.queue.list().filter(j=>j.status==='queued'&&j.mode==='autopilot');
 assert.equal(queued.length,1);
 const queuedCand=x.app.live.state().candidates.find(c=>c.id===queued[0].candidateId);
 assert.equal(new URL(queuedCand.url).hostname,'newsroom.example.org');

 // Dispatching at local send time succeeds for the fee=unknown editorial channel
 x.state.now=Date.parse(queued[0].due)+60000;
 await x.app.tick();
 assert.equal(x.state.sent.length,1);
 assert.match(x.state.sent[0],/To: tips@newsroom\.example\.org/);
});

test('manual Stage 2 batch drafting refreshes stale drafts after profile updates while preserving fresh drafts',async t=>{
 const candidates=[
  {host:'stale.example.org',url:'https://stale.example.org',name:'Stale Press',sourceUrl:'https://stale.example.org/a',title:'Stale Story',score:85,
   inspect:{url:'https://stale.example.org/contact',title:'Contact',kind:'email',text:'Contact our newsroom at editor@stale.example.org for tips.',entryUrl:'',email:'editor@stale.example.org',fee:'unknown',feeQuote:'',login:'unknown',loginQuote:''}},
  {host:'fresh.example.org',url:'https://fresh.example.org',name:'Fresh Press',sourceUrl:'https://fresh.example.org/a',title:'Fresh Story',score:86,
   inspect:{url:'https://fresh.example.org/contact',title:'Contact',kind:'email',text:'Contact our newsroom at editor@fresh.example.org for tips.',entryUrl:'',email:'editor@fresh.example.org',fee:'unknown',feeQuote:'',login:'unknown',loginQuote:''}}
 ];
 const x=createFixture(t,{now:'2026-12-20T09:59:00Z',candidates});
 await x.app.campaign.discovery('search',{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]},expectedVersion:x.app.live.state().version});
 await drain(x.app.campaign);
 const before=x.app.drafts.list();
 assert.equal(before.length,2);
 assert.ok(before.every(d=>!d.stale&&d.version===2));

 // Advance website profile to v2 -> both drafts become stale
 x.state.siteVersion=2;
 const staleList=x.app.drafts.list();
 assert.ok(staleList.every(d=>d.stale));

 // Manually refresh ONE draft (fresh.example.org) first so one is fresh (v3) and one stays stale (v2)
 const freshCand=x.app.live.state().candidates.find(c=>new URL(c.url).hostname==='fresh.example.org');
 const staleCand=x.app.live.state().candidates.find(c=>new URL(c.url).hostname==='stale.example.org');
 await x.app.drafts.prepare({candidateId:freshCand.id,expectedVersion:freshCand.version,draftVersion:2,language:'auto'});
 assert.equal(x.app.drafts.get(freshCand.id).stale,false);
 assert.equal(x.app.drafts.get(freshCand.id).version,3);
 assert.equal(x.app.drafts.get(staleCand.id).stale,true);

 // Manual Stage 2 batch run refreshes ONLY the stale draft (v2 -> v3 draft -> v4 reviewed) and preserves the fresh draft at v3!
 const res=x.app.campaign.action('campaign',{profileId:1,version:0});
 assert.equal(res.count,1);
 await drain(x.app.campaign);
 assert.equal(x.app.drafts.get(staleCand.id).stale,false);
 assert.equal(x.app.drafts.get(staleCand.id).version,4);
 assert.equal(x.app.drafts.get(staleCand.id).review.checked,true);
 assert.equal(x.app.drafts.get(freshCand.id).version,3);
});
