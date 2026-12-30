import {DailyControl} from './daily-control.mjs';
import {DistributionTasks} from './distribution-tasks.mjs';
import {PromotionAutomation} from './automation.mjs';
import {Campaign} from './campaign.mjs';
import {createOperations} from '../public/core/operations.js';
import {MahDispatch} from './mah-dispatch.mjs';
import {planMarkets} from './market-plan.mjs';
import {scoreChannels} from './channel-score.mjs';
import {generateBrief,ProductBriefs} from './product-brief.mjs';
import {Library} from './library.mjs';
import {Gmail} from './gmail.mjs';
import {OutreachDrafts} from './outreach-drafts.mjs';
import {OutreachQueue} from './outreach-queue.mjs';
import {OutreachResults} from './outreach-results.mjs';
import {Mail} from './mail.mjs';
import {downloadBoundAsset} from './manual-form.mjs';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {isIP} from 'node:net';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {DailyReport} from './daily-report.mjs';
import {Store} from './store.mjs';
import {Products} from './products.mjs';
import {LiveDiscovery} from './live.mjs';
import {RunControl} from './run-control.mjs';
import {PublicError,fail,publicAssets} from './config.mjs';
import {progress} from './progress.mjs';
import {ControlledSchedule,schedulePreview} from './schedule.mjs';
import {Discovery,keywordPlans} from './discovery.mjs';
import {EditorialLedger,marketStates} from './editorial-ledger.mjs';
import {LocalWriting} from './local-writing.mjs';
import {Submission} from './submission.mjs';
import {ReplyFollowup} from './reply-followup.mjs';
import {controlledReopen} from './ledger-demo.mjs';
// Keep the page and its API on the same revision until the entry launcher replaces this process.
const publicFiles=Object.freeze(Object.fromEntries(publicAssets.map(({path,file,type})=>
 [path,{type,bytes:readFileSync(new URL(`../public/${file}`,import.meta.url))}])));
// A busy host serves these exact bytes even while the checkout is changing.
export const frozenAssetHashes=Object.freeze(Object.fromEntries(Object.entries(publicFiles).map(([path,{bytes}])=>
 [path,createHash('sha256').update(bytes).digest('hex')])));
function publicSource(s){return typeof s==='string'?s:pick(s,['id','kind','url','title','excerpt','fetchedAt','links']);}
function publicEvidence(e){return pick(e,['sourceId','excerpt','url']);}
function publicReview(r){return r?pick(r,['rationale','displayRationale']):null;}
function publicRecord(r){return {...pick(r,['id','name','market','language','editorialId','address','officialHost','unknownReason']),ownership:r.ownership?pick(r.ownership,['sourceId','excerpt','rationale']):null,evidence:(r.evidence??[]).map(publicEvidence),review:publicReview(r.review),decision:pick(r.decision??{},['status','purpose','rationale','skipReason']),sources:(r.sources??[]).map(publicSource),requirements:(r.requirements??[]).map(q=>({...pick(q,['text']),evidence:(q.evidence??[]).map(publicEvidence)}))};}
const configKeys=['schemaVersion','markets','time','timezone','dailyDeliveries','runCalls','dailyCalls','searchRequests','searchSeconds','reportLocation','confirmed'];
function publicWindow(w){return w?{...pick(w,['id','startedAt','endedAt','requestCount','elapsedMs','closeReason']),configSnapshot:pick(w.configSnapshot??{},configKeys)}:null;}
function publicDiscoveryRun(r){return {configSnapshot:pick(r.configSnapshot??{},configKeys),...pick(r,['id','topicId','market','language','mode','round','scope','keywordIndex','cursor','requestCount','elapsedMs','newCount','status','pauseReason','createdAt','updatedAt','searchComplete','zeroNewRounds','roundNewCount','waiting','marketStatus','marketStatusLabel']),active:r.active?{requestId:r.active.requestId}:null,window:publicWindow(r.window),windows:(r.windows??[]).map(publicWindow),keywords:(r.keywords??[]).map(k=>pick(k,['category','query'])),rounds:(r.rounds??[]).map(x=>({...pick(x,['round','newCount','completedAt','scope']),keywords:(x.keywords??[]).map(k=>pick(k,['category','query']))})),requests:(r.requests??[]).map(q=>({...pick(q,['id','round','query','cursor','status','newCount','ledgerNewCount','startedAt','finishedAt']),sources:(q.sources??[]).map(publicSource)})),records:(r.records??[]).map(publicRecord)};}
function publicLedgerRun(run){return {...publicDiscoveryRun(run),editorials:run.editorials.map(e=>({...pick(e,['id','name','status','identityStatus','preferredRecordId','preferredReason','independentOf']),review:e.review?pick(e.review,['rationale','displayRationale']):null,independence:e.independence?pick(e.independence,['rationale']):null,entries:e.entries.map(x=>({alias:x.alias,record:publicRecord(x.record),identityReview:x.identityReview?{package:{evidence:(x.identityReview.package?.evidence??[]).map(v=>pick(v,['sourceId','excerpt']))}}:null})),intent:e.intent?pick(e.intent,['id','status','createdAt','updatedAt']):null,disposition:e.disposition?pick(e.disposition,['status','reason','createdAt']):null})),history:run.history.map(e=>pick(e,['kind','createdAt','reason','status','before','after']))};}
function pick(value,keys){return Object.fromEntries(keys.filter(k=>value[k]!==undefined).map(k=>[k,value[k]]));}
function parsePublicExternalUrl(value){
 if(typeof value!=='string'||!value||value.length>2048||/[\x00-\x1f]/.test(value))fail('EXTERNAL_URL_INVALID','请提供有效的公开网页链接。');
 let u;
 try{u=new URL(value);}catch{fail('EXTERNAL_URL_INVALID','请提供有效的公开网页链接。');}
 const host=u.hostname.replace(/\.$/,'').toLowerCase();
 if(!['https:','http:'].includes(u.protocol)||u.username||u.password||!host.includes('.')||isIP(host)||host.startsWith('[')||host==='localhost'||/\.(local|localhost|internal)$/i.test(host))
  fail('EXTERNAL_URL_INVALID','仅允许在默认浏览器中打开公开的 http 或 https 网页链接。');
 return u.href;
}
function defaultOpenExternal(url){
 const cmd=process.platform==='darwin'?'/usr/bin/open':process.platform==='linux'?'xdg-open':null;
 if(!cmd)return Promise.reject(Error('unsupported'));
 return new Promise((resolve,reject)=>{
  execFile(cmd,[url],{timeout:5000},error=>error?reject(error):resolve(true));
 });
}
export function createApp({dataPath,projectId,projectRoot=fileURLToPath(new URL('../../../',import.meta.url)),mahOptions={},entryInstanceId,port=0,submissionOptions={},replyOptions={},runControlOptions={},dailyReportOptions={},scheduleOptions={},assetDownloadOptions={},liveOptions={},libraryOptions={},gmailOptions={},mailOptions={},openExternal=defaultOpenExternal,productContext=null}={}){
 if(typeof projectId!=='string'||!projectId.trim())fail('PROJECT_REQUIRED','请提供明确的当前项目身份。');
 if(!dataPath)fail('DATA_LOCATION','请为当前项目指定仓库外的私有数据目录。');
 const productId=productContext?.productId??'default';
 const store=new Store(dataPath,{projectId:productId==='default'?projectId:`${projectId}:product:${productId}`});const csrf=randomBytes(32).toString('hex');
 const products=productContext?.products??new Products(store,dataPath);
 const canImportSnapshot=()=>productId==='default'&&new URL(products.get(productId).siteUrl).origin==='https://app.domore.bot';
 const contexts=productContext?.contexts??new Map();
 const dispatch=new MahDispatch({...mahOptions,store,projectRoot,projectId});
 const generate=dispatch.generate.bind(dispatch);
 const library=new Library(store,()=>products.get(productId),libraryOptions);
 const briefs=new ProductBriefs(store,library,()=>products.get(productId),libraryOptions.generateBrief??((site,language,bindTask)=>generateBrief(site,language,{generate,bindTask})),dispatch);
 const gmail=new Gmail(store,gmailOptions);
 const mail=new Mail(store,gmail,library,mailOptions);
 const live=new LiveDiscovery(store,{...liveOptions,planner:liveOptions.planner??(input=>planMarkets(input,{generate})),channelOptions:{...liveOptions.channelOptions,score:liveOptions.channelOptions?.score??(input=>scoreChannels(input,{generate}))},context:()=>{
  const {approved,site}=briefs.state();
  return {product:products.get(productId),approved,site};
 }});
 const drafts=new OutreachDrafts({store,live,briefs,product:()=>products.get(productId),clock:mail.clock,generate:mailOptions.generateDraft??generate});
 const campaign=new Campaign({store,drafts,generate:mailOptions.generateTranslation??generate});
 mail.reviewDraft=id=>drafts.get(id);
 const daily=new DailyControl({store,dispatch,productId,library,briefs,live,campaign});
 const results=new OutreachResults({store,clock:mail.clock});
 const distributionTasks=new DistributionTasks(store,{clock:mail.clock});
 const queue=new OutreachQueue({store,mail,drafts,live,reviewMode:()=>campaign.preferences().mode});
 const automation=new PromotionAutomation({store,live,library,briefs,gmail,mail,drafts,campaign,queue,daily,product:()=>products.get(productId),clock:mail.clock});
 daily.automation=automation;
 campaign.automation=automation;
 queue.automation=automation;
 mail.shouldPoll=()=>automation.shouldPollReplies();
 mail.onCircuitBreak=reason=>{
  if(reason==='gmail_disconnected')void automation.onGmailDisconnected().catch(()=>{});
  else automation.pause(reason);
 };
 gmail.onConnected=email=>automation.onGmailConnected(email);
 // Only reuse public headlines already collected for this product and publisher.
 // A later search must not change the evidence for a pending review.
 const headlines=store.db.prepare(`SELECT title FROM market_hits
  WHERE candidate_id=? AND market!='GLOBAL' AND (? IS NULL OR at<=?) AND trim(title)!=''
  GROUP BY title ORDER BY max(rowid) DESC LIMIT 5`);
 drafts.relatedHeadlines=(id,asOf=null)=>headlines.all(id,asOf,asOf).map(hit=>hit.title);
 drafts.hasActiveGrant=id=>queue.list().some(job=>job.candidateId===id&&['queued','sending','unknown'].includes(job.status));
 const control=new RunControl({...submissionOptions,...runControlOptions,store});
 const discovery=new Discovery({store,clock:runControlOptions.clock??submissionOptions.clock});
 const ledger=new EditorialLedger({store,clock:runControlOptions.clock??submissionOptions.clock});
 const writing=new LocalWriting({store,ledger,clock:runControlOptions.clock??submissionOptions.clock});
 const submission=new Submission({...submissionOptions,store,ledger,writing,control});
 const replies=new ReplyFollowup({clock:runControlOptions.clock??submissionOptions.clock,...replyOptions,store,ledger,submission});
 control.attach({submission,replies,discovery,writing});
 const dailyReport=new DailyReport({store,clock:runControlOptions.clock??submissionOptions.clock,...dailyReportOptions});
 const schedule=new ControlledSchedule({store,control,clock:scheduleOptions.clock??runControlOptions.clock??submissionOptions.clock,port:{
  preview:definition=>definition,
  ...(scheduleOptions.port??{}),
  trigger:async(_trigger,{credential,assertCurrent})=>{
   const submitted=[],polled=[];
   for(const draft of writing.list()){
    if(draft.checks.at(-1)?.status!=='ready')continue;
    const prior=store.db.prepare('SELECT id FROM editorial_intents WHERE editorial_id=? AND topic_id=?').get(draft.input.editorial.id,draft.input.topic.id);
    if(prior)continue;
    const intent=await submission.submit({draftId:draft.id},{execution:credential});
    submitted.push({id:intent.id,status:intent.status});
   }
   for(const row of store.db.prepare('SELECT id FROM editorial_intents').all()){
    const intent=submission.get(row.id);
    if(intent.status==='sent'&&intent.binding?.method==='email'){
     await replies.poll(intent.id,{execution:credential});
     polled.push({id:intent.id,status:replies.sync(intent.id).status});
    }
   }
   assertCurrent();
   const report=dailyReport.generate();
   return {submitted,polled,reportId:report.id,reportStatus:report.status};
  }
 }});

 // 页面状态唯一来源：同一 SQLite 只读快照，不调用授权端口。
 const channelState=()=>store.readTransaction(()=>{
  const config=store.config(),run=control.read(),now=(runControlOptions.clock??submissionOptions.clock??(()=>new Date()))();
  const savedReports=new Map(store.db.prepare('SELECT id,body FROM daily_reports ORDER BY rowid').all().map(row=>[row.id,JSON.parse(row.body)]));
  const reports={history:dailyReport.history().map(attempt=>({...attempt,report:savedReports.get(attempt.id)??null})),latest:store.db.prepare('SELECT body FROM daily_reports ORDER BY rowid DESC LIMIT 1').get(),location:config.reportLocation,reportDate:dailyReport.clock?new Intl.DateTimeFormat('en-CA',{timeZone:config.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(dailyReport.clock()):null,generateAvailable:config.confirmed,formalEnabled:false};
  reports.latest=reports.latest?JSON.parse(reports.latest.body):null;
  const mailState=mail.state();
  const latest=drafts.list();
  mailState.outreach={drafts:latest,campaign:campaign.state(latest),jobs:queue.list(),...results.state(mailState.threads)};
  const materials=canImportSnapshot()?store.materials():null;
  const libraryView=briefs.state();
  libraryView.monitor={...libraryView.monitor,automation:daily.view('website')};
  return {...(entryInstanceId?{entryInstanceId}:{}),projectId,productId,product:products.get(productId),products:products.list(),automation:automation.state(),distributionTasks:distributionTasks.list(),formArchives:distributionTasks.listArchives(),library:libraryView,gmail:gmail.state(),mail:mailState,live:{...live.state(),automation:daily.view('discovery'),aiTasks:dispatch.list()},snapshotAt:now.toISOString(),today:dailyReport.current(now),csrf,config,configVersion:store.configVersion(),formalEnabled:mailState.enabled,progress:progress(),usage:{mode:'calls',actualTokens:null},schedule:{definition:schedulePreview(config),binding:run?.schedule?{status:run.schedule.status,boundAt:run.schedule.boundAt??null}:null,formalEnabled:false,execution:run?.scheduledRun??null},runControl:control.project(),submission:submission.project(),replies:replies.project(),writing:{drafts:writing.list().map(d=>writing.publicDraft(d)),simulation:true},ledger:{runs:ledger.list().map(publicLedgerRun),states:marketStates,simulation:true},discovery:{runs:discovery.list().filter(r=>!r.topicId).map(publicDiscoveryRun),plans:keywordPlans,simulation:true},canImportSnapshot:canImportSnapshot(),materials,snapshotAssetPreferences:materials?library.snapshotPreferences(materials.version):{},removedSnapshotAssets:materials?library.removedSnapshotAssets(materials.version):[],materialHistory:store.materialHistory(),reports};
 });

 const operations=createOperations();
 const server=createServer(async(req,res)=>{
  let release;
  const claim=body=>{
   release=operations.acquire(req.url,body);
   if(!release)fail('ACTION_BUSY','相关操作正在进行，请稍后重试。',409);
  };
  const json=(status,value)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(value))};try{
  const origin=`http://127.0.0.1:${(productContext?.server()??server).address().port}`;
  if(req.headers.host!==new URL(origin).host)fail('ORIGIN_DENIED','请从本机工具页面访问。',403);
  if(!productContext&&req.url.startsWith('/api/')){const selected=req.headers['x-product-id']??'default';products.get(selected);if(selected!=='default')return runtime(selected).handle(req,res);}
  res.setHeader('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'");res.setHeader('x-content-type-options','nosniff');
  if(req.method==='GET'&&req.url.startsWith('/api/mail/translation?')){
   if(req.headers['x-csrf-token']!==csrf||(req.headers.origin&&req.headers.origin!==origin))fail('CSRF_DENIED','请重新载入页面。',403);
   const params=new URL(req.url,origin).searchParams;
   const query={candidateId:params.get('candidateId'),version:Number(params.get('version'))};
   return json(200,{projectId,productId,...campaign.translation(query)});
  }
  if(req.method==='GET'&&['/api/library/progress','/api/workbench/progress'].includes(req.url)){
   if(req.headers['x-csrf-token']!==csrf||(req.headers.origin&&req.headers.origin!==origin))fail('CSRF_DENIED','请重新载入页面。',403);
   return json(200,store.readTransaction(()=>{
    return {projectId,productId,...briefs.status(),...library.progress(),
     campaignRevision:campaign.revision(),aiTasks:dispatch.list(),marketStatus:live.settings().lastRun?.status??null};
   }));
  }
  if(req.method==='GET'&&req.url==='/api/live/progress'){
   if(req.headers['x-csrf-token']!==csrf||(req.headers.origin&&req.headers.origin!==origin))fail('CSRF_DENIED','请重新载入页面。',403);
   return json(200,store.readTransaction(()=>({projectId,productId,...live.settings(),marketPlan:live.smart.publicClockPlan()})));
  }
  if(req.method==='GET'&&/^\/api\/library\/version\/[1-9]\d*$/.test(req.url)){
   if(req.headers['x-csrf-token']!==csrf||(req.headers.origin&&req.headers.origin!==origin))fail('CSRF_DENIED','请重新载入页面。',403);
   return json(200,{site:library.siteVersion(Number(req.url.split('/').at(-1)))});
  }
  if(req.method==='GET'&&req.url.startsWith('/api/library/file/')){
   if(req.headers['x-csrf-token']!==csrf||(req.headers.origin&&req.headers.origin!==origin))fail('CSRF_DENIED','请重新载入页面。',403);
   const file=library.file(req.url.slice('/api/library/file/'.length));
   res.writeHead(200,{'content-type':file.type,'content-length':file.bytes.length,'cache-control':'no-store','content-disposition':'attachment'});
   return res.end(file.bytes);
  }
  if(req.method==='POST'&&/^\/api\/(?:library\/(?:sync|collect|upload|remove|manage|remove-snapshot|generate|review|monitor|import-media)|gmail\/(?:configure|connect|disconnect)|mail\/(?:enable|stop|poll|send|cancel|block|verify|prepare|preferences|translate|campaign|recheck-draft|edit-draft|authorize|outcome|revoke))$/.test(req.url)){
   if(req.headers.origin!==origin||req.headers['x-csrf-token']!==csrf)fail('CSRF_DENIED','请重新载入页面。',403);
   const [,,group,action]=req.url.split('/');
   const upload=action==='upload';
   const limit=upload?20*1024*1024:action==='edit-draft'?131072:action==='send'||action==='review'?65536:16384;
   if(!upload&&req.headers['content-type']!=='application/json')fail('BODY_INVALID','请检查提交的数据。',415);
   if(Number(req.headers['content-length'])>limit)fail('BODY_TOO_LARGE','文件或内容过大。',413);
   let size=0;
   const chunks=[];
   for await(const chunk of req){
    if((size+=chunk.length)>limit)fail('BODY_TOO_LARGE','文件或内容过大。',413);
    chunks.push(chunk);
   }
   const raw=Buffer.concat(chunks);
   store.assertProject();
   if(upload){
    let name;
    try{name=decodeURIComponent(req.headers['x-file-name']??'')}catch{fail('ASSET_INVALID','文件名无效。')}
    const asset=library.upload(name,req.headers['content-type'],raw);
    return json(200,{id:asset.id});
   }
   let body;
   try{body=JSON.parse(raw.toString('utf8'))}catch{fail('BODY_INVALID','请检查提交的数据。')}
   if(!body||typeof body!=='object'||Array.isArray(body))fail('BODY_INVALID','请检查提交的数据。');
   claim(body);
   if(group==='library'){
    const fields={
     sync:['expectedVersion','revision','language'],collect:['expectedVersion'],remove:['id'],manage:['items','changes'],'remove-snapshot':['id','version'],monitor:['expectedVersion','enabled'],
     'import-media':['id','sourceVersion','expectedVersion'],
     generate:['expectedVersion','sourceVersion','revision','language'],
     review:['expectedVersion','sourceVersion','revision','approve','content']
    }[action];
    if(Object.keys(body).length!==fields.length||fields.some(key=>!Object.hasOwn(body,key)))fail('BODY_INVALID','请检查资料。');
    if(action==='sync'){
     const synced=await briefs.sync(body);
     if(automation.isWebsitePendingReview())automation.onWebsiteChanged();
     return json(200,synced);
    }
    if(action==='generate'){
     const generated=await briefs.generateDraft(body);
     if(automation.isWebsitePendingReview())automation.onWebsiteChanged();
     return json(200,generated);
    }
    if(action==='review'){
     briefs.assertIdle();
     const saved=briefs.save(body);
     if(body.approve){campaign.wake();automation.onProfileApproved();}
     return json(200,saved);
    }
    if(action==='import-media'){
     const asset=await library.importMedia(body.id,body.sourceVersion,body.expectedVersion);
     return json(200,{id:asset.id});
    }
    if(action==='monitor')await daily.change('website',()=>library.monitor(body.enabled,body.expectedVersion));
    if(action==='collect'){
     briefs.assertIdle();
     await library.collect(body.expectedVersion);
     const version=library.state().site?.version;
     if(version)await library.importSiteMedia(version,body.expectedVersion);
     return json(200,{ok:true,version});
    }
    if(action==='remove')library.remove(body.id);
    if(action==='manage'){
     if(Array.isArray(body.items)&&body.items.some(item=>item?.snapshotVersion!==null)&&!canImportSnapshot())fail('MATERIALS_UNAVAILABLE','此产品没有可用的资料快照。',409);
     library.manageAssets(body.items,body.changes);
    }
    if(action==='remove-snapshot'){
     if(!canImportSnapshot())fail('MATERIALS_UNAVAILABLE','此产品没有可用的资料快照。',409);
     library.removeSnapshotAsset(body.id,body.version);
    }
    return json(200,{ok:true});
   }
   if(group==='gmail'){
    if(action!=='configure'&&Object.keys(body).length)fail('BODY_INVALID','请检查授权操作。');
    if(action==='configure'){
     await mail.action('stop',{});
     await automation.onGmailDisconnected();
     await gmail.configure(body);
    }else if(action==='connect'){
     await mail.action('stop',{});
     await automation.onGmailDisconnected();
     await gmail.connect();
    }
    else{
     await mail.action('stop',{});
     await automation.onGmailDisconnected();
     await gmail.disconnect();
    }
    return json(200,{ok:true});
   }
   if(['preferences','translate','campaign'].includes(action))return json(200,campaign.action(action,body));
   if(action==='recheck-draft')return json(200,await drafts.recheck(body));
   if(action==='authorize')return json(200,{ok:true,ids:await queue.authorize(body)});
   if(action==='prepare')await drafts.prepare(body);
   else if(action==='edit-draft')drafts.edit(body);
   else if(action==='revoke')queue.revoke(body);
   else if(action==='outcome')results.save(body);
   else await mail.action(action,body);
   return json(200,{ok:true});
  }
  if(req.method==='GET'&&req.url.startsWith('/api/submission/asset?')){
   if(req.headers['x-csrf-token']!==csrf||(req.headers.origin&&req.headers.origin!==origin))fail('CSRF_DENIED','页面验证已失效，请刷新后重试。',403);
   const params=new URL(req.url,origin).searchParams;
   if([...params.keys()].sort().join(' ')!=='assetId intentId'||['assetId','intentId'].some(k=>!params.get(k)||params.get(k).length>100))fail('BODY_INVALID','请选择已有投稿附件。');
   const asset=await downloadBoundAsset(submission.get(params.get('intentId')),params.get('assetId'),assetDownloadOptions);
   res.writeHead(200,{'content-type':asset.type,'content-length':asset.bytes.length,'content-disposition':`attachment; filename="${asset.filename}"`,'cache-control':'no-store'});return res.end(asset.bytes);
  }
  if(req.method==='GET'&&(req.url==='/api/channel-state'||req.url==='/api/state'||['/api/daily-report','/api/schedule','/api/run-control','/api/submission','/api/reply-followup','/api/local-writing','/api/editorial-ledger','/api/discovery','/api/materials','/api/materials/history'].includes(req.url)||/^\/api\/daily-report\/[a-f0-9-]{36}$/.test(req.url)||/^\/api\/materials\/[1-9][0-9]*$/.test(req.url))){
   if((!['/api/channel-state','/api/state'].includes(req.url)&&req.headers['x-csrf-token']!==csrf)||(req.headers.origin&&req.headers.origin!==origin))fail('CSRF_DENIED','页面验证已失效，请刷新后重试。',403);
   if(req.url==='/api/channel-state')void daily.refresh().catch(()=>{});
   // Passive state reads must never ask macOS for Gmail credentials.
   return json(200,store.readTransaction(()=>{
    const state=channelState();
    if(req.url==='/api/channel-state')return state;
    if(req.url==='/api/state')return {projectId,productId,config:state.config,configVersion:state.configVersion,formalEnabled:state.formalEnabled,csrf,progress:state.progress,usage:state.usage,schedule:state.schedule.definition};
    const fields={'/api/daily-report':'reports','/api/schedule':'schedule','/api/run-control':'runControl','/api/submission':'submission','/api/reply-followup':'replies','/api/local-writing':'writing','/api/editorial-ledger':'ledger','/api/discovery':'discovery'};
    if(fields[req.url])return state[fields[req.url]];
    if(req.url==='/api/materials/history')return {history:state.materialHistory};
    if(req.url.startsWith('/api/materials'))return {materials:req.url==='/api/materials'?state.materials:store.materials(Number(req.url.split('/').at(-1)))};
    return dailyReport.get(req.url.split('/').at(-1));
   }));
  }
  if(req.method==='POST'&&['/api/open-external','/api/automation','/api/tasks/create','/api/tasks/update','/api/tasks/toggle','/api/tasks/delete','/api/forms/archive','/api/products/create','/api/products/update','/api/live/search','/api/live/strategy','/api/live/pause','/api/live/save','/api/live/schedule','/api/schedule/bind','/api/schedule/tick','/api/daily-report/generate','/api/run-control/enable','/api/run-control/recover','/api/run-control/stop','/api/reply-followup/poll','/api/reply-followup/step','/api/reply-followup/recover','/api/reply-followup/followup','/api/reply-followup/verify','/api/submission/submit','/api/submission/verify','/api/submission/controlled-switch','/api/local-writing/demo','/api/local-writing/restore-materials','/api/materials/import','/api/config','/api/stop','/api/enable','/api/discovery/create','/api/discovery/step','/api/discovery/recover','/api/discovery/resume','/api/editorial-ledger/create','/api/editorial-ledger/step','/api/editorial-ledger/resume','/api/editorial-ledger/recover','/api/editorial-ledger/submit','/api/editorial-ledger/disposition','/api/editorial-ledger/wait','/api/editorial-ledger/reopen'].includes(req.url)){
   if(req.headers.origin!==origin||req.headers['x-csrf-token']!==csrf)fail('CSRF_DENIED','页面验证已失效，请刷新后重试。',403);
   if(req.headers['content-type']!=='application/json')fail('BODY_INVALID','请使用有效的配置格式。',415);
   const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>8192)fail('BODY_TOO_LARGE','配置内容过大，请缩减后重试。',413);chunks.push(chunk)}
   let body;try{body=JSON.parse(Buffer.concat(chunks).toString())}catch{fail('BODY_INVALID','配置内容无法读取，请检查后重试。')}
   if(req.url==='/api/open-external'){
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||!Object.hasOwn(body,'url'))fail('EXTERNAL_URL_INVALID','请提供有效的公开网页链接。');
    const targetUrl=parsePublicExternalUrl(body.url);
    try{await openExternal(targetUrl);}catch{fail('BROWSER_UNAVAILABLE','无法唤起系统默认浏览器，请复制链接手动打开。',503);}
    return json(200,{ok:true,url:targetUrl});
   }
   // Scheduled runs already arbitrate concurrent ticks and stop/restart by generation.
   if(req.url==='/api/automation'||req.url.startsWith('/api/tasks/')||req.url.startsWith('/api/forms/')||req.url.startsWith('/api/live/')||req.url.startsWith('/api/products/'))claim(body);
   if(req.url==='/api/automation'){
    return json(200,{automation:await automation.update(body)});
   }
   if(req.url.startsWith('/api/tasks/')){
    const action=req.url.split('/').at(-1);
    if(action==='create')return json(200,distributionTasks.create(body));
    if(action==='update')return json(200,distributionTasks.update(body));
    if(action==='toggle')return json(200,distributionTasks.toggle(body));
    return json(200,distributionTasks.remove(body));
   }
   if(req.url==='/api/forms/archive'){
    return json(200,distributionTasks.archiveForm(body));
   }
   if(req.url.startsWith('/api/products/')){briefs.assertIdle();const product=products.save(productId,body,{create:req.url.endsWith('/create')});if(req.url.endsWith('/create'))runtime(product.id);
    else if(daily.mah.binding('website')?.enabled&&!library.monitorState().enabled)await daily.change('website',()=>{});
    return json(200,{product});}
   if(req.url.startsWith('/api/live/')){
    const action=req.url.split('/').at(-1),apply=()=>campaign.discovery(action,body);
    if(['schedule','pause'].includes(action))return json(200,await daily.change('discovery',apply));
    const result=await apply();
    if(action==='strategy'&&live.settings().schedule?.enabled){
     try{await daily.bind('discovery')}catch(error){if(error?.code!=='MAH_SCHEDULE_UNAVAILABLE')throw error}
    }
    return json(200,result);
   }
   if(req.url.startsWith('/api/schedule/')){
    const binding=req.url==='/api/schedule/bind';
    if(!body||typeof body!=='object'||Array.isArray(body)||
       Object.keys(body).some(key=>binding||key!=='scheduledFor')||
       (Object.hasOwn(body,'scheduledFor')&&typeof body.scheduledFor!=='string'))fail('BODY_INVALID','请只提交计划时刻，不要上传权限或执行结果。');
    const result=binding?await schedule.bind():await schedule.tick(body);
    return json(200,{...result,schedule:schedule.view()});
   }
   if(req.url==='/api/daily-report/generate'){
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||typeof body.date!=='string')fail('BODY_INVALID','请选择日报日期；不能上传内容或状态。');
    return json(200,dailyReport.generate(body));
   }
   if(req.url.startsWith('/api/run-control/')){
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length)fail('BODY_INVALID','请选择明确的开启、停止或恢复动作，无需上传权限或运行状态。');
    const action=req.url.split('/').at(-1);
    if(action==='enable')control.enable({explicit:true});else if(action==='recover')await control.recover();else control.stop();
    return json(200,control.view());
   }
   if(req.url.startsWith('/api/reply-followup/')){
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||typeof body.intentId!=='string'||!body.intentId.length||body.intentId.length>100)fail('BODY_INVALID','请选择已有投稿记录；不能上传邮件判断、权限或结果。');
    const action=req.url.split('/').at(-1);
    if(action==='followup')await submission.followup(body.intentId);else if(action==='verify')await submission.verifyFollowup(body.intentId);else await replies[action](body.intentId);
    return json(200,replies.view());
   }
   if(req.url.startsWith('/api/submission/')){
    const action=req.url.split('/').at(-1),key=action==='submit'?'draftId':action==='verify'?'intentId':'enabled';
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||!Object.hasOwn(body,key)||(key==='enabled'?typeof body[key]!=='boolean':typeof body[key]!=='string'||!body[key].length||body[key].length>100))fail('BODY_INVALID','请选择已审稿件、已有投稿记录或有效开关。');
    if(action==='submit')await submission.submit({draftId:body.draftId});else if(action==='verify')await submission.verify(body.intentId);else submission.setControlledEnabled(body.enabled);
    return json(200,submission.view());
   }
   if(req.url.startsWith('/api/local-writing/')){
    const action=req.url.split('/').at(-1),key=action==='demo'?'variant':'draftId';
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||typeof body[key]!=='string'||!body[key].length||body[key].length>100)fail('BODY_INVALID','请选择已有模拟输入或稿件。');
    if(action==='demo'&&!['de','en','images','unknown','rejected','mail-de','mail-en'].includes(body.variant))fail('BODY_INVALID','请选择已提供的模拟写作输入。');
    if(action==='demo')await writing.demo({variant:body.variant});else await writing.restoreMaterials(body.draftId);
    return json(200,writing.view());
   }
   if(req.url.startsWith('/api/editorial-ledger/')){
    const action=req.url.split('/').at(-1);
    const expected=action==='create'?['market']:action==='submit'?['draftId','editorialId','roundId']:action==='disposition'?['editorialId','roundId','status']:['roundId'];
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(' ')!==expected.sort().join(' ')||expected.some(k=>typeof body[k]!=='string'||body[k].length>100||!body[k].length))fail('BODY_INVALID','请选择模拟市场、编辑部或已有进度。');
    if(action!=='create'&&!discovery.read(body.roundId).topicId)fail('BODY_INVALID','请选择编辑部联系与市场进度中的记录。');
    if(action==='disposition'&&!['pending_materials','round_unsuitable','temporary_skip','pending_verification','conditional_recontact','do_not_contact'].includes(body.status))fail('BODY_INVALID','请选择已提供的模拟处理结果。');
    const run=action==='create'?ledger.create({market:body.market}):action==='step'?await ledger.step(body.roundId):action==='resume'?ledger.resume(body.roundId):action==='recover'?ledger.recover(body.roundId):action==='submit'?await ledger.submit(body.roundId,body.editorialId,body.draftId):action==='disposition'?ledger.action(body.roundId,body.status,body.editorialId):action==='wait'?ledger.action(body.roundId,'wait'):controlledReopen(ledger,body.roundId);
    return json(200,{run:publicLedgerRun(run),simulation:true});
   }
   if(req.url.startsWith('/api/discovery/')){
    const action=req.url.split('/').at(-1),key=action==='create'?'market':'runId';
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||typeof body[key]!=='string')fail('BODY_INVALID','请选择模拟市场或已有搜索记录。');
    if(action!=='create'&&discovery.read(body.runId).topicId)fail('BODY_INVALID','请从编辑部联系与市场进度继续此记录。');
    const run=action==='create'?discovery.create({market:body.market,mode:'simulation'}):action==='recover'?discovery.recover(body.runId):action==='resume'?discovery.resume(body.runId):await discovery.step(body.runId);
    return json(200,{run:publicDiscoveryRun(run),simulation:true});
   }
   if(req.url==='/api/materials/import'){if(!canImportSnapshot())fail('MATERIALS_UNAVAILABLE','此产品尚未提供已核对的官网资料。',409);if(!body||Object.keys(body).length!==1||!Object.hasOwn(body,'parentVersion')||(body.parentVersion!==null&&(!Number.isSafeInteger(body.parentVersion)||body.parentVersion<1)))fail('BODY_INVALID','请刷新资料页后重新导入。');const snapshot=JSON.parse(readFileSync(new URL('./official-snapshot.json',import.meta.url),'utf8'));return json(200,{materials:store.importMaterials(snapshot,body.parentVersion)});}
   if(req.url==='/api/enable')fail('FORMAL_DISABLED','正式发送尚未开放。',403);
   if(req.url==='/api/stop'){if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length)fail('BODY_INVALID','停止操作无需附加配置。');automation.emergencyStop();await mail.action('stop',{});submission.setControlledEnabled(false);return json(200,{formalEnabled:false,submission:submission.view()})}
   if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(' ')!=='config expectedVersion'||!Number.isSafeInteger(body.expectedVersion)||body.expectedVersion<1)fail('BODY_INVALID','请提交配置及其已读取的保存版本。');
   const saved=store.saveConfigState(body.config,body.expectedVersion);
   return json(200,{...saved,formalEnabled:mail.state().enabled,schedule:schedulePreview(saved.config)});
  }
  // 仅登记生产模块；不按前缀开放目录，也不提供预览资源或旧样式别名。
  const pathname=new URL(req.url,origin).pathname;
  if(req.method==='GET'&&req.url.split('?')[0]===pathname&&Object.hasOwn(publicFiles,pathname)){const {bytes,type}=publicFiles[pathname];res.writeHead(200,{'content-type':type,'cache-control':'no-store'});return res.end(bytes)}
  json(404,{code:'NOT_FOUND',message:'页面不存在。'});
 }catch(e){json(e instanceof PublicError?e.status:500,{code:e instanceof PublicError?e.code:'INTERNAL_ERROR',message:e instanceof PublicError?e.message:'暂时无法完成操作，请稍后重试。',...(e instanceof PublicError&&e.errors?{errors:e.errors}:{})})}finally{release?.()}});
 control.attach({schedule});
 let closing=false;
 const pending=new Set();
 function runtime(id){
  if(id==='default')return result;
  if(!contexts.has(id)){contexts.set(id,createApp({dataPath:products.path(id),projectId,projectRoot,mahOptions,entryInstanceId,submissionOptions,replyOptions,runControlOptions,dailyReportOptions,scheduleOptions,assetDownloadOptions,liveOptions,libraryOptions,gmailOptions,mailOptions,openExternal,productContext:{productId:id,products,contexts,server:()=>productContext?.server()??server}}));contexts.get(id).daily.start()}
  return contexts.get(id);
 }
 const tick=async()=>{if(closing)return;for(const product of products.list()){const target=runtime(product.id);const work=(async()=>{await target.automation.tick();await Promise.allSettled([target.daily.receive(),target.mail.tick(),target.queue.tick()]);})();pending.add(work);work.finally(()=>pending.delete(work));}await Promise.all([...pending]);};
 function recoverTasks(){
  if(closing)return;
  for(const target of [result,...contexts.values()]){
   target.campaign.wake();
   const work=Promise.allSettled([target.briefs.recover(),target.dispatch.observe()]);
   pending.add(work);work.finally(()=>pending.delete(work));
  }
 }
 let timer,recoveryTimer;
 // The host checks this again in the same event-loop turn that stops accepting work.
 function restartIdle(){
  if(closing||pending.size)return false;
  for(const target of [result,...contexts.values()]){
   const manualMailActive=target.mail.state().enabled&&!target.automation.isEnabled();
   if(target.daily.busy||target.campaign.active.size||target.live.smart.active||target.dispatch.active.size||target.gmail.state().authorizing||manualMailActive||target.mail.working||Boolean(target.mail.polling)||target.automation.ticking||
      target.control.project().executionOwned!==false||target.library.collecting||target.briefs.running||target.drafts.running.size||target.queue.running)return false;
  }
  return true;
 }
 const result={daily,automation,campaign,dispatch,handle:server.listeners('request')[0],restartIdle,briefs,drafts,queue,results,channelState,store,control,dailyReport,discovery,ledger,writing,submission,replies,schedule,live,library,mail,gmail,server,products,productId,tick,listen:()=>new Promise(resolve=>server.listen(port,'127.0.0.1',()=>{if(!productContext){daily.start();for(const product of products.list())runtime(product.id);timer=setInterval(tick,60000);timer.unref();recoverTasks();recoveryTimer=setInterval(recoverTasks,15000);recoveryTimer.unref();}resolve(server.address());})),close:async()=>{closing=true;clearInterval(timer);clearInterval(recoveryTimer);if(!productContext){await new Promise(resolve=>server.close(resolve));await Promise.all([...pending]);for(const context of contexts.values()){await Promise.allSettled([...context.daily.jobs]);await context.campaign.stop();context.gmail.close();context.store.close();}}await Promise.allSettled([...daily.jobs]);await campaign.stop();gmail.close();store.close();}};
 return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{const app=createApp({projectId:process.env.DOMORE_PROJECT_ID,projectRoot:process.env.DOMORE_PROJECT_ROOT,dataPath:process.env.DOMORE_DATA_PATH,port:Number(process.env.PORT??4317)});const address=await app.listen();console.log(`渠道运营：http://127.0.0.1:${address.port}/?${new URLSearchParams({projectId:process.env.DOMORE_PROJECT_ID})}`);for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close().then(()=>process.exit(0)));}catch(error){console.error(error instanceof PublicError?error.message:'暂时无法启动，请核实运行环境和私有数据目录。');process.exitCode=1;}}
