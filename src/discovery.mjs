import {requireControl} from './run-control.mjs';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fail} from './config.mjs';
import {digest} from './materials.mjs';

export const scope=['应用评测','软件推荐','科技媒体应用栏目','同类编辑通讯'];
export const keywordPlans={
 DE:{language:'de',queries:['Apps testen Redaktion Kontakt','Software Empfehlungen Redaktion einreichen','Technik Apps Rubrik Redaktion','Apps Newsletter Redaktion Vorschlag']},
 GB:{language:'en',queries:['app reviews editorial contact','software recommendations submit to editors','technology apps column editorial','apps newsletter editorial submissions']}
};
const categories=['app_reviews','software_recommendations','technology_apps','editorial_newsletters'];
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
const invalid=()=>fail('DISCOVERY_INVALID','发现资料或审查不完整，请由负责 Agent 核实。');
const keys=(x,names)=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).sort().join(' ')!==names.split(' ').sort().join(' '))invalid()};
const instant=x=>nonempty(x)&&Number.isFinite(Date.parse(x));
function webUrl(value){let u;try{u=new URL(value)}catch{invalid()}if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||u.href!==value)invalid();return u;}
const statuses={editorial:'eligible',ambiguous:'pending',lead:'pending',advertising:'skipped',support:'skipped',refused:'skipped',paid_only:'skipped'};
// 此处只校验负责 Agent 已作出的判断及其证据关联，不从页面关键词推断用途。
export function validateDiscoveryResult(input,{market,language,simulation=false}={}){
 const value=structuredClone(input);keys(value,'package review');const p=value.package,r=value.review;
 keys(p,'schemaVersion market language sources records nextCursor');keys(r,'packageDigest agent model reviewedAt rationale obligations limitations items');
 if(p.schemaVersion!==1||p.market!==market||p.language!==language||!Array.isArray(p.sources)||p.sources.length>40||!Array.isArray(p.records)||p.records.length>40||!(p.nextCursor===null||nonempty(p.nextCursor)&&p.nextCursor.length<=200))invalid();
 const sources=new Map();
 for(const s of p.sources){keys(s,'id url kind title fetchedAt contentDigest excerpt links');const u=webUrl(s.url);if(sources.has(s.id)||!nonempty(s.id)||!['official','third_party'].includes(s.kind)||!nonempty(s.title)||!instant(s.fetchedAt)||s.contentDigest!==digest(s.excerpt)||!nonempty(s.excerpt)||s.excerpt.length>12000||!Array.isArray(s.links)||s.links.length>30)invalid();if(simulation&&!u.hostname.endsWith('.test'))invalid();for(const link of s.links){let a;try{a=new URL(link)}catch{invalid()}if(!['https:','mailto:'].includes(a.protocol)||a.username||a.password)invalid()}sources.set(s.id,s);}
 const evidence=(items,officialHost=null)=>{if(!Array.isArray(items)||!items.length)invalid();for(const e of items){keys(e,'sourceId excerpt');const source=sources.get(e.sourceId);if(!source||!nonempty(e.excerpt)||!source.excerpt.includes(e.excerpt)||officialHost&&(source.kind!=='official'||webUrl(source.url).hostname!==officialHost))invalid()}};
 const ids=new Set();
 for(const record of p.records){
  keys(record,'id name market language editorialId address officialHost ownership evidence requirements decision unknownReason');
  if(!nonempty(record.id)||ids.has(record.id)||!nonempty(record.name)||record.market!==market||record.language!==language||!nonempty(record.editorialId)||!Array.isArray(record.requirements))invalid();ids.add(record.id);
  const d=record.decision;keys(d,'purpose status rationale skipReason');
  if(!Object.hasOwn(statuses,d.purpose)||d.status!==statuses[d.purpose]||!nonempty(d.rationale)||(d.status==='skipped'?!nonempty(d.skipReason):d.skipReason!==null))invalid();
  if(record.officialHost===null){if(d.purpose!=='lead'||record.ownership!==null||record.address!==null||!nonempty(record.unknownReason))invalid();evidence(record.evidence);if(record.evidence.some(e=>sources.get(e.sourceId).kind!=='third_party'))invalid();}
  else {
   const host=webUrl('https://'+record.officialHost+'/').hostname;if(host!==record.officialHost)invalid();if(simulation&&!host.endsWith('.test'))invalid();
   const ownership=record.ownership;keys(ownership,'sourceId excerpt rationale');if(!nonempty(ownership.rationale))invalid();evidence([{sourceId:ownership.sourceId,excerpt:ownership.excerpt}],host);evidence(record.evidence,host);
   if(record.address!==null){let a;try{a=new URL(record.address)}catch{invalid()}if(!['https:','mailto:'].includes(a.protocol)||a.username||a.password||a.hash||a.port||!record.evidence.some(e=>sources.get(e.sourceId).links.includes(record.address)))invalid();if(a.protocol==='https:'&&a.hostname!==host)invalid();}
   if(d.status==='eligible'&&(!nonempty(record.address)||record.unknownReason!==null))invalid();
   if(record.address===null&&!nonempty(record.unknownReason))invalid();
  }
  for(const requirement of record.requirements){keys(requirement,'text evidence');if(!nonempty(requirement.text))invalid();evidence(requirement.evidence,record.officialHost);}
 }
 if(r.packageDigest!==digest(p)||!nonempty(r.agent)||!nonempty(r.model)||!instant(r.reviewedAt)||!nonempty(r.rationale)||!Array.isArray(r.obligations)||!r.obligations.length||r.obligations.some(x=>!nonempty(x))||!Array.isArray(r.limitations)||!r.limitations.length||r.limitations.some(x=>!nonempty(x))||!Array.isArray(r.items)||r.items.length!==ids.size)invalid();
 const reviewed=new Set();for(const item of r.items){keys(item,'id rationale evidenceRefs');if(!ids.has(item.id)||reviewed.has(item.id)||!nonempty(item.rationale)||!Array.isArray(item.evidenceRefs)||!item.evidenceRefs.length||item.evidenceRefs.some(id=>!sources.has(id)))invalid();const record=p.records.find(record=>record.id===item.id),required=new Set([...record.evidence.map(e=>e.sourceId),...record.requirements.flatMap(q=>q.evidence.map(e=>e.sourceId)),...(record.ownership?[record.ownership.sourceId]:[])]);if(item.evidenceRefs.length!==required.size||item.evidenceRefs.some(id=>!required.has(id)))invalid();reviewed.add(item.id);}
 return value;
}
const supplementalPlans=JSON.parse(readFileSync(new URL('./editorial-keyword-fixtures.json',import.meta.url),'utf8'));
const fixtures=JSON.parse(readFileSync(new URL('./discovery-fixtures.json',import.meta.url),'utf8'));
export async function controlledAdapter({market,language,keywordIndex,cursor,mode,round=1}){
 if(mode!=='simulation')fail('SEARCH_ADAPTER_DENIED','当前搜索端口仅提供模拟验证。',403);
 if(cursor!==null)invalid();
 return keywordIndex===0&&round===1?structuredClone(fixtures[market]):{package:{schemaVersion:1,market,language,sources:[],records:[],nextCursor:null},review:{packageDigest:digest({schemaVersion:1,market,language,sources:[],records:[],nextCursor:null}),agent:'codex',model:'gpt-6.1-sol',reviewedAt:'2026-11-27T05:08:41Z',rationale:'该受控查询故意返回空结果，用于验证正常推进，不代表真实媒体搜索。',obligations:['空结果不得解释为市场覆盖或本轮市场结束。'],limitations:['仅模拟资料。'],items:[]}};
}
const body=row=>row?JSON.parse(row.body):null;
const newWindow=(configSnapshot,now)=>({id:randomUUID(),startedAt:now,requestCount:0,elapsedMs:0,closeReason:null,endedAt:null,configSnapshot});
const alive=pid=>{try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}};
export class Discovery {
 constructor({store,adapter=controlledAdapter,clock=()=>new Date(),onReserved,onBeforeRequest}={}){this.store=store;this.adapter=adapter;this.clock=clock;this.onReserved=onReserved;this.onBeforeRequest=onBeforeRequest;this.owner=randomUUID();}
 now(){const d=this.clock();if(!(d instanceof Date)||!Number.isFinite(+d))fail('CLOCK_INVALID','搜索时钟无法读取。');return d;}
 read(id){const run=body(this.store.db.prepare('SELECT body FROM discovery_runs WHERE id=?').get(id));if(!run)fail('DISCOVERY_NOT_FOUND','搜索记录不存在。',404);return run;}
 updateElapsed(run,now){if(run.window.endedAt===null)run.window.elapsedMs=Math.max(run.window.elapsedMs,+now-Date.parse(run.window.startedAt));run.elapsedMs=run.windows.reduce((total,w)=>total+w.elapsedMs,0)+(run.window.endedAt===null?run.window.elapsedMs:0);}
 closeWindow(run,reason,now){if(run.window.endedAt!==null)return;this.updateElapsed(run,now);run.window.closeReason=reason;run.window.endedAt=now.toISOString();run.windows.push(structuredClone(run.window));}
 write(run){const previous=this.ledger&&run.topicId?this.read(run.id):null;const before=previous?this.ledger.state(previous):null;this.store.db.prepare('UPDATE discovery_runs SET body=? WHERE id=?').run(JSON.stringify(run),run.id);if(previous)this.ledger.recordTransition(run,before);}
 get(id){const run=this.read(id);return {...run,requests:this.store.db.prepare('SELECT body FROM discovery_requests WHERE run_id=? ORDER BY rowid').all(id).map(body),records:this.store.db.prepare('SELECT body FROM discovery_records WHERE run_id=? ORDER BY rowid').all(id).map(body)};}
 list(){return this.store.db.prepare('SELECT id FROM discovery_runs ORDER BY rowid DESC').all().map(x=>this.get(x.id));}
 gate(run){const cfg=this.store.config();if(!cfg.markets.includes(run.market)||run.mode==='formal'&&!cfg.confirmed)fail('SEARCH_UNCONFIRMED','正式搜索仅允许当前已确认配置中的市场。',403);return cfg;}
 create({market,mode='simulation',topicId}={}){
  if(!['simulation','formal'].includes(mode))fail('SEARCH_MODE_INVALID','请选择明确的搜索模式。');
  const plan=keywordPlans[market];if(!plan)fail('KEYWORDS_REQUIRED','该市场尚无已核实的当地语言关键词。');
  return this.store.transaction(()=>{const cfg=this.gate({market,mode}),now=this.now().toISOString();if(topicId){const prior=this.store.db.prepare('SELECT run_id FROM editorial_markets WHERE market=? AND topic_id=?').get(market,topicId);if(prior)return this.get(prior.run_id);}const run={id:randomUUID(),...(topicId?{topicId,searchComplete:false,zeroNewRounds:0,roundNewCount:0,rounds:[],waiting:false}:{}),market,language:plan.language,mode,round:1,configSnapshot:cfg,window:newWindow(cfg,now),windows:[],keywords:plan.queries.map((query,i)=>({category:categories[i],query})),scope:[...scope],keywordIndex:0,cursor:null,requestCount:0,elapsedMs:0,newCount:0,status:'ready',pauseReason:null,createdAt:now,updatedAt:now,active:null};this.store.db.prepare('INSERT INTO discovery_runs VALUES(?,?)').run(run.id,JSON.stringify(run));if(topicId)this.store.db.prepare('INSERT INTO editorial_markets VALUES(?,?,?)').run(market,topicId,run.id);return this.get(run.id)});
 }
 supplementalKeywords(market,round){const plan=supplementalPlans[market][(round-2)%2];return plan.package.queries.map((query,i)=>({category:categories[i],query}));}

 reopenWindowInTransaction(run){if(!this.store.db.isTransaction)fail('TRANSACTION_REQUIRED','重开须在事务中保存。');const cfg=this.gate(run),now=this.now();this.closeWindow(run,'reopened',now);run.window=newWindow(cfg,now.toISOString());run.status='ready';run.pauseReason=null;}
 resume(id){return this.store.transaction(()=>{const run=this.read(id),cfg=this.gate(run);if(run.status!=='paused'||run.active)fail('SEARCH_RESUME_DENIED','只有暂停且没有进行中请求的搜索才能继续下一预算窗口。',409);const now=this.now();this.closeWindow(run,run.pauseReason,now);run.window=newWindow(cfg,now.toISOString());run.status='ready';run.pauseReason=null;run.updatedAt=now.toISOString();this.write(run);return this.get(id)});}
 recover(id){
  return this.store.transaction(()=>{const run=this.read(id);if(!run.active)return this.get(id);if(alive(run.active.pid))fail('SEARCH_BUSY','搜索请求仍由运行中的进程持有，请稍后查看。',409);
   const now=this.now(),request=body(this.store.db.prepare('SELECT body FROM discovery_requests WHERE id=?').get(run.active.requestId));request.status='interrupted';request.finishedAt=now.toISOString();request.errorCode='PROCESS_INTERRUPTED';this.store.db.prepare('UPDATE discovery_requests SET body=? WHERE id=?').run(JSON.stringify(request),request.id);this.updateElapsed(run,now);run.active=null;run.status='paused';run.pauseReason='interrupted';run.updatedAt=now.toISOString();this.write(run);return this.get(id)});
 }
 async step(id){
  const control=requireControl(this.store),credential=control.credential();let usage;
  let request,run,remaining;
  const reserved=this.store.transaction(()=>{
   run=this.read(id);const cfg=this.gate(run);if(run.active)fail('SEARCH_BUSY','该搜索位置正在处理中。',409);if(run.status==='completed'||run.window.endedAt!==null)return false;
   const now=this.now(),requestLimit=Math.min(cfg.searchRequests,run.window.configSnapshot.searchRequests),timeLimit=Math.min(cfg.searchSeconds,run.window.configSnapshot.searchSeconds)*1000;
   this.updateElapsed(run,now);
   if(run.window.requestCount>=requestLimit||run.window.elapsedMs>=timeLimit){run.status='paused';run.pauseReason=run.window.requestCount>=requestLimit?'requests':'time';this.closeWindow(run,run.pauseReason,now);run.updatedAt=now.toISOString();this.write(run);return false;}
   try{usage=control.reserveCallInTransaction(credential,{domain:'media',objectId:run.id,operation:'discovery',objects:[],limits:run.window.configSnapshot})}catch(e){if(e.code!=='BUDGET_EXHAUSTED')throw e;run.status='paused';run.pauseReason='calls';this.closeWindow(run,'calls',now);run.updatedAt=now.toISOString();this.write(run);return false;}
   request={id:randomUUID(),callId:usage.callId,businessRunId:credential.id,generation:credential.generation,round:run.round,market:run.market,scope:[...run.scope],...(run.topicId?{topicId:run.topicId}:{}),windowId:run.window.id,query:run.keywords[run.keywordIndex].query,keywordIndex:run.keywordIndex,cursor:run.cursor,startedAt:now.toISOString(),finishedAt:null,status:'reserved',sources:[],newCount:0,errorCode:null};
   run.requestCount++;run.window.requestCount++;run.status='running';run.pauseReason=null;run.active={requestId:request.id,pid:process.pid,owner:this.owner,startedAt:request.startedAt};run.updatedAt=request.startedAt;this.store.db.prepare('INSERT INTO discovery_requests VALUES(?,?,?)').run(request.id,id,JSON.stringify(request));this.write(run);remaining=timeLimit-run.window.elapsedMs;return true;
  });
  if(!reserved)return this.get(id);
  // 注入点位于事务提交之后；强制进程退出仍保留未知意图与全部预留。
  if(this.onReserved)await this.onReserved({run:structuredClone(run),request:structuredClone(request)});
  const controller=new AbortController();let timer,result,error;
  try{if(this.onBeforeRequest)await this.onBeforeRequest({run:structuredClone(run),request:structuredClone(request)});result=await Promise.race([this.store.transaction(()=>control.startInTransaction(credential,()=>this.adapter({market:run.market,language:run.language,mode:run.mode,round:run.round,query:request.query,keywordIndex:request.keywordIndex,cursor:request.cursor,signal:controller.signal}))),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Object.assign(Error('搜索超时'),{code:'SEARCH_TIMEOUT'}))},remaining)})]);result=validateDiscoveryResult(result,{market:run.market,language:run.language,simulation:run.mode==='simulation'});}catch(e){error=e}finally{clearTimeout(timer);}
  try{return this.store.transaction(()=>{
   const current=this.read(id);if(current.active?.requestId!==request.id||current.active.owner!==this.owner)fail('SEARCH_OWNERSHIP','搜索执行权已变化，请刷新后查看。',409);
   const now=this.now();if(error?.code==='SEARCH_TIMEOUT')current.window.elapsedMs+=remaining;this.updateElapsed(current,now);request.finishedAt=now.toISOString();
   const cfg=this.store.config(),timeLimit=Math.min(cfg.searchSeconds,current.window.configSnapshot.searchSeconds)*1000;
   if(!error&&current.window.elapsedMs>timeLimit)error={code:'SEARCH_TIMEOUT'};
   if(error){request.status='failed';request.errorCode=['SEARCH_TIMEOUT','DISCOVERY_INVALID','SEARCH_ADAPTER_DENIED'].includes(error.code)?error.code:'SEARCH_FAILED';current.status='paused';current.pauseReason=request.errorCode==='SEARCH_TIMEOUT'?'time':'retry';if(current.pauseReason==='time')this.closeWindow(current,'time',now);}
   else {
    request.status='succeeded';request.sources=result.package.sources;request.package=result.package;request.review=result.review;request.resultDigest=digest(result.package);
    for(const record of result.package.records){const value={...record,simulation:run.mode==='simulation',query:request.query,requestId:request.id,sources:result.package.sources.filter(s=>record.evidence.some(e=>e.sourceId===s.id)||record.requirements.some(q=>q.evidence.some(e=>e.sourceId===s.id))||record.ownership?.sourceId===s.id),review:{...result.review,items:result.review.items.filter(i=>i.id===record.id)}};const added=this.store.db.prepare('INSERT OR IGNORE INTO discovery_records VALUES(?,?,?)').run(id,record.id,JSON.stringify(value)).changes;request.newCount+=Number(added);}
    if(current.topicId){if(!this.ledger)fail('LEDGER_REQUIRED','请从编辑部账本继续此轮搜索。');request.newCount=this.ledger.ingestInTransaction(current,result.package.records);current.roundNewCount+=request.newCount;}
    current.newCount+=request.newCount;if(result.package.nextCursor===null){current.keywordIndex++;current.cursor=null}else current.cursor=result.package.nextCursor;
    if(current.topicId&&current.keywordIndex===current.keywords.length){current.rounds.push({round:current.round,market:current.market,topicId:current.topicId,scope:[...current.scope],requestIds:this.store.db.prepare('SELECT body FROM discovery_requests WHERE run_id=?').all(current.id).map(body).filter(r=>r.round===current.round).map(r=>r.id),keywords:structuredClone(current.keywords),newCount:current.roundNewCount,completedAt:now.toISOString(),keywordReview:current.round>1?structuredClone(supplementalPlans[current.market][(current.round-2)%2]):{package:{market:current.market,language:current.language,queries:current.keywords.map(k=>k.query)},review:{agent:'codex',model:'gpt-6.1-sol',rationale:'沿用阶段03已审查的首轮当地语言查询。',obligations:['完整成功后记录轮次。'],limitations:['仅模拟搜索。']}}});if(current.round>1)current.zeroNewRounds=current.roundNewCount===0?current.zeroNewRounds+1:0;if(current.round>1&&current.zeroNewRounds>=2){current.searchComplete=true;}else {current.round++;current.keywordIndex=0;current.cursor=null;current.roundNewCount=0;current.keywords=this.supplementalKeywords(current.market,current.round);}}
    current.status=current.topicId?(current.searchComplete?'completed':'ready'):current.keywordIndex===current.keywords.length?'completed':'ready';current.pauseReason=null;if(current.status==='completed')this.closeWindow(current,'completed',now);else if(current.window.requestCount>=Math.min(cfg.searchRequests,current.window.configSnapshot.searchRequests)||current.window.elapsedMs>=timeLimit){current.status='paused';current.pauseReason=current.window.requestCount>=Math.min(cfg.searchRequests,current.window.configSnapshot.searchRequests)?'requests':'time';this.closeWindow(current,current.pauseReason,now);}
   }
   if(current.topicId&&this.ledger)this.ledger.history('market_progress',null,current.topicId,{runId:current.id,round:current.round,status:current.status,pauseReason:current.pauseReason,searchComplete:current.searchComplete,zeroNewRounds:current.zeroNewRounds});
   control.settle(usage.callId,request.status==='succeeded'?'succeeded':'failed',request.status==='succeeded'?{objects:result.package.records.map(r=>r.id)}:{errorCode:request.errorCode});current.active=null;current.updatedAt=now.toISOString();this.store.db.prepare('UPDATE discovery_requests SET body=? WHERE id=?').run(JSON.stringify(request),request.id);this.write(current);return this.get(id);
  });}catch(error){if(!run.topicId){control.settle(usage.callId,'failed');throw error;}return this.store.transaction(()=>{const current=this.read(id);if(current.active?.requestId!==request.id||current.active.owner!==this.owner)throw error;const failed=body(this.store.db.prepare('SELECT body FROM discovery_requests WHERE id=?').get(request.id));failed.status='failed';failed.errorCode='LEDGER_RESULT_INVALID';control.settle(usage.callId,'failed',{errorCode:failed.errorCode});failed.finishedAt=this.now().toISOString();current.active=null;current.status='paused';current.pauseReason='retry';current.updatedAt=failed.finishedAt;this.store.db.prepare('UPDATE discovery_requests SET body=? WHERE id=?').run(JSON.stringify(failed),failed.id);this.write(current);return this.get(id);});}
 }
}
