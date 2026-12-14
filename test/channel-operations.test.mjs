import {setTimeout as delay} from 'node:timers/promises';
import {request as httpRequest} from 'node:http';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,appendFileSync,writeFileSync,readFileSync,existsSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {Store} from '../src/store.mjs';
import {createApp} from '../src/server.mjs';
import {defaults,validateConfig} from '../src/config.mjs';
import {loadAcceptanceModules,startAcceptanceService} from '../scripts/controlled-acceptance.mjs';
const exec=promisify(execFile),serverModule=new URL('../src/server.mjs',import.meta.url).href,storeModule=new URL('../src/store.mjs',import.meta.url).href;
const now=()=>new Date('2026-11-28T12:00:00Z');
function temporary(t){const root=mkdtempSync(join(tmpdir(),'domore-channel-'));t.after(()=>rmSync(root,{recursive:true,force:true}));return join(root,'state.sqlite');}
function snapshot(store){return JSON.stringify(store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,store.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()]));}
function facts(store){const row=store.db.prepare('SELECT body FROM business_control WHERE id=1').get(),r=row?JSON.parse(row.body):null;return {fingerprint:createHash('sha256').update(snapshot(store)).digest('hex'),config:store.config(),configVersion:store.configVersion(),controlledEnabled:store.controlledEnabled(),run:r?{id:r.id,generation:r.generation,status:r.status}:null,counts:Object.fromEntries(['calls','delivery_reservations','editorial_intents','daily_reports','daily_report_attempts','reply_messages'].map(table=>[table,store.db.prepare('SELECT count(*) n FROM '+table).get().n]))};}
function record(t,data){if(process.env.DOMORE_CHANNEL_EVIDENCE_PATH)appendFileSync(process.env.DOMORE_CHANNEL_EVIDENCE_PATH,JSON.stringify({test:t.name,...data})+'\n');}
async function fixture(t,{controlled=false}={}){
 const dataPath=temporary(t);let checks=0,authorized=true,service;
 if(controlled)service=await startAcceptanceService(await loadAcceptanceModules(),{scenario:'empty'});
 const app=createApp({dataPath,projectId:'channel-project',runControlOptions:{clock:now},submissionOptions:controlled?{clock:now,mode:'controlled',serviceOrigin:service.origin,authorization:()=>{checks++;return authorized?{kind:'controlled-reference',permissions:['read','send']}:null}}:{}});
 await app.listen();t.after(async()=>{await app.close();await service?.close();});
 const origin=`http://127.0.0.1:${app.server.address().port}`,state=await fetch(origin+'/api/channel-state').then(r=>r.json()),headers={origin,'content-type':'application/json','x-csrf-token':state.csrf};
 return {app,dataPath,service,origin,headers,state,get:path=>fetch(origin+path,{headers}),post:(path,body,custom=headers)=>fetch(origin+path,{method:'POST',headers:custom,body:JSON.stringify(body)}),revoke:()=>authorized=false,checks:()=>checks};
}
async function child(code,...args){const result=await exec(process.execPath,['--input-type=module','-e',code,...args],{timeout:20000});return JSON.parse(result.stdout);}

test('渠道配置完整十项、严格对象与全部合法运行时区保留原字符串',()=>{
 const config=defaults(),invalid={markets:[],time:'24:00',timezone:'not/a-zone',dailyDeliveries:101,runCalls:1001,dailyCalls:0,searchRequests:1.5,searchSeconds:86401,reportLocation:'other',confirmed:'true'};
 for(const [field,value] of Object.entries(invalid))assert.throws(()=>validateConfig({...config,[field]:value}),e=>e.code==='CONFIG_INVALID'&&typeof e.errors[field]==='string');
 for(const value of [{...config,version:1},{...config,expectedVersion:1},Object.fromEntries(Object.entries(config).filter(([k])=>k!=='time'))])assert.throws(()=>validateConfig(value),{code:'CONFIG_INVALID'});
 const zones=new Set([...(Intl.supportedValuesOf?.('timeZone')??[]),'UTC','Etc/UTC','US/Eastern','+05:30','Asia/Kathmandu']);
 for(const timezone of zones){new Intl.DateTimeFormat('en',{timeZone:timezone});assert.equal(validateConfig({...config,timezone}).timezone,timezone);}
 assert.equal(validateConfig({...config,time:'00:00'}).time,'00:00');assert.equal(validateConfig({...config,time:'23:59'}).time,'23:59');
});

test('统一及旧GET在授权真实失效后保持全库与出站不变，今日事实不依赖旧日报',async t=>{
 const x=await fixture(t,{controlled:true});x.app.store.saveConfig({...x.state.config,timezone:'UTC',confirmed:true});x.app.control.enable({explicit:true});await x.app.control.recover();
 const draft=await x.app.writing.demoMail('en'),intent=await x.app.submission.submit({draftId:draft.id});assert.equal(intent.status,'sent');await x.app.replies.poll(intent.id);
 const old=x.app.dailyReport.generate({date:'2026-11-26'});assert.equal(old.deliveries.length,0);x.revoke();
 for(const object of [x.app.control,x.app.submission,x.app.replies])object.view=()=>{throw Error('读取不应调用业务视图');};
 for(const name of ['authorize','credential'])x.app.control[name]=()=>{throw Error('读取不应调用授权');};x.app.submission.gate=()=>{throw Error('读取不应调用业务门禁');};
 const before=snapshot(x.app.store),beforeFacts=facts(x.app.store),arrivals=x.service.arrivals.length,checks=x.checks();
 for(const path of ['/api/channel-state','/api/state','/api/run-control','/api/submission','/api/reply-followup','/api/daily-report','/api/daily-report/'+old.id,'/api/schedule','/api/local-writing','/api/editorial-ledger','/api/discovery','/api/materials','/api/materials/history','/api/materials/1'])assert.equal((await x.get(path)).status,200,path);
 const state=await x.get('/api/channel-state').then(r=>r.json());assert.equal(state.projectId,'channel-project');assert.equal(state.today.deliveries.length,1);assert.equal(state.reports.latest.id,old.id);assert.equal(state.submission.authorization.checked,false);assert.equal(state.runControl.controlledEnabled,true);assert.equal(state.progress.total,95);assert.equal(state.history.entries.length,11);assert.ok(state.history.entries.some(e=>e.records.some(r=>r.status==='failed')));assert.equal(JSON.stringify(state.history).includes('sourceRationale'),false);
 assert.equal(snapshot(x.app.store),before);assert.equal(x.service.arrivals.length,arrivals);assert.equal(x.checks(),checks);record(t,{before:beforeFacts,after:facts(x.app.store),outboundBefore:arrivals,outboundAfter:x.service.arrivals.length,authorizationChecksBefore:checks,authorizationChecksAfter:x.checks(),today:{date:state.today.date,deliveries:state.today.deliveries.length,replies:state.today.replies.counts},latestSavedReport:{id:old.id,date:old.date}});
});

test('同库读取快照固定配置版本与用量，其他连接保存不能撕裂一次响应',async t=>{
 const x=await fixture(t),writer=new Store(x.dataPath,{projectId:'channel-project'});t.after(()=>writer.close());
 const version=x.app.store.configVersion(),original=x.app.store.config(),read=x.app.store.config.bind(x.app.store);let changed=false;
 x.app.store.config=()=>{const result=read();if(!changed){changed=true;writer.saveConfig({...result,time:'11:37'},version);writer.reserveCall('parallel',now());}return result;};
 const state=await x.get('/api/channel-state').then(r=>r.json());x.app.store.config=read;
 assert.deepEqual(state.config,original);assert.equal(state.configVersion,version);assert.equal(state.runControl.budget.dailyUsed,0);assert.equal(state.today.usage.dailyUsed,0);
 const next=await x.get('/api/channel-state').then(r=>r.json());assert.equal(next.config.time,'11:37');assert.equal(next.configVersion,version+1);assert.equal(next.runControl.budget.dailyUsed,1);record(t,{first:{config:state.config,version:state.configVersion,used:state.runControl.budget.dailyUsed},next:{config:next.config,version:next.configVersion,used:next.runControl.budget.dailyUsed}});
});

test('日报历史逐份投影保存正文，失败尝试不借用最新内容且所有读取保持只读',async t=>{
 const x=await fixture(t,{controlled:true});x.app.store.saveConfig({...x.state.config,timezone:'UTC',confirmed:true});x.app.control.enable({explicit:true});await x.app.control.recover();
 const earlier=x.app.dailyReport.generate({date:'2026-11-26'}),draft=await x.app.writing.demoMail('en');
 await x.app.submission.submit({draftId:draft.id});
 const current=x.app.dailyReport.generate({date:'2026-11-28'});assert.equal(earlier.deliveries.length,0);assert.equal(current.deliveries.length,1);
 x.app.dailyReport.hooks.afterPending=()=>{throw Error('受控日报生成失败');};
 assert.throws(()=>x.app.dailyReport.generate({date:'2026-11-27'}),{code:'REPORT_GENERATION_FAILED'});delete x.app.dailyReport.hooks.afterPending;
 x.app.store.reserveCall('after-saved-report',now());
 const before=snapshot(x.app.store),arrivals=x.service.arrivals.length,state=await x.get('/api/channel-state').then(r=>r.json());
 const reports=await x.get('/api/daily-report').then(r=>r.json());assert.deepEqual(reports,state.reports);
 for(const report of [earlier,current]){
  const entry=state.reports.history.find(item=>item.id===report.id),stored=JSON.parse(x.app.store.db.prepare('SELECT body FROM daily_reports WHERE id=?').get(report.id).body);
  assert.equal(entry.status,'generated');assert.deepEqual(entry.report,stored);assert.deepEqual(entry.report,report);
  assert.deepEqual(await x.get('/api/daily-report/'+report.id).then(r=>r.json()),report);
 }
 const failed=state.reports.history.find(item=>item.status==='failed');assert.ok(failed);assert.equal(failed.date,'2026-11-27');assert.equal(failed.report,null);
 assert.deepEqual(state.reports.latest,current);assert.equal(state.today.usage.dailyUsed,current.usage.dailyUsed+1);assert.equal(state.runControl.budget.dailyUsed,state.today.usage.dailyUsed);
 assert.equal(snapshot(x.app.store),before);assert.equal(x.service.arrivals.length,arrivals);assert.equal(state.formalEnabled,false);
 record(t,{reportDates:state.reports.history.map(item=>({date:item.date,status:item.status,hasBody:item.report!==null})),distinctHistoricalBodies:true,savedSnapshotsUnchanged:true,businessUnchanged:true,outboundBefore:arrivals,outboundAfter:x.service.arrivals.length,formalEnabled:false});
});

test('项目绑定明确且错配与非空旧库不被接管，归属变更时拒绝读取',async t=>{
 const path=temporary(t);assert.throws(()=>createApp({dataPath:path}),{code:'PROJECT_REQUIRED'});assert.throws(()=>createApp({projectId:'p'}),{code:'DATA_LOCATION'});
 let store=new Store(path,{projectId:'first'});store.saveConfig({...defaults(),time:'11:01'});const before=snapshot(store);assert.throws(()=>new Store(path,{projectId:'second'}),{code:'PROJECT_MISMATCH'});assert.equal(snapshot(store),before);store.close();
 const oldPath=temporary(t);store=new Store(oldPath);store.saveConfig({...defaults(),confirmed:true});const old=snapshot(store);assert.throws(()=>new Store(oldPath,{projectId:'guessed'}),{code:'PROJECT_UNBOUND'});assert.equal(snapshot(store),old);store.close();
 const x=await fixture(t);x.app.store.db.prepare('UPDATE project_binding SET project_id=?').run('different');const response=await x.get('/api/channel-state');assert.equal(response.status,409);assert.equal((await response.json()).code,'PROJECT_MISMATCH');assert.equal(statSync(path).mode&0o777,0o600);
});

test('配置HTTP原子拒绝活动运行、拒绝旧版本与无版本旁路，停止后保存不改变资格预算和旧日报',async t=>{
 const x=await fixture(t,{controlled:true});let response=await x.post('/api/config',{config:{...x.state.config,confirmed:true,timezone:'UTC'},expectedVersion:x.state.configVersion});assert.equal(response.status,200);let saved=await response.json();
 x.app.control.enable({explicit:true});await x.app.control.recover();const draft=await x.app.writing.demoMail('en'),intent=await x.app.submission.submit({draftId:draft.id}),report=x.app.dailyReport.generate({date:'2026-11-28'});
 const before=snapshot(x.app.store),beforeFacts=facts(x.app.store),arrivals=x.service.arrivals.length;
 response=await x.post('/api/config',{config:{...saved.config,time:'11:14'},expectedVersion:saved.configVersion-1});assert.equal(response.status,409);assert.equal((await response.json()).code,'CONFIG_RUNNING');assert.equal(snapshot(x.app.store),before);assert.equal(x.service.arrivals.length,arrivals);
 x.app.control.stop();const preserved=()=>JSON.stringify(['calls','delivery_reservations','editorial_intents','daily_reports'].map(table=>x.app.store.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all())),preservedFacts=preserved();
 response=await x.post('/api/config',{...saved.config,time:'11:14'});assert.equal(response.status,400);
 response=await x.post('/api/config',{config:{...saved.config,time:'25:10',dailyCalls:0},expectedVersion:saved.configVersion});assert.equal(response.status,400);const invalid=await response.json();assert.ok(invalid.errors.time&&invalid.errors.dailyCalls);
 response=await x.post('/api/config',{config:{...saved.config,time:'11:14',timezone:'US/Eastern',reportLocation:'history'},expectedVersion:saved.configVersion});assert.equal(response.status,200);saved=await response.json();assert.equal(saved.configVersion,x.state.configVersion+2);assert.equal(x.app.store.controlledEnabled(),false);assert.equal(x.app.control.project().effectiveEnabled,false);assert.equal(preserved(),preservedFacts);assert.equal(x.app.dailyReport.get(report.id).id,report.id);assert.equal(x.app.submission.get(intent.id).status,'sent');
 response=await x.post('/api/config',{config:saved.config,expectedVersion:saved.configVersion-1});assert.equal(response.status,409);assert.equal((await response.json()).code,'CONFIG_CONFLICT');assert.equal(preserved(),preservedFacts);record(t,{before:beforeFacts,after:facts(x.app.store),outboundBefore:arrivals,outboundAfter:x.service.arrivals.length});
});

test('独立进程同库CAS只允许一个窗口获胜，旧版本不会覆盖',async t=>{
 const path=temporary(t),store=new Store(path,{projectId:'cas-project'}),version=store.configVersion();store.close();
 const code=`import {Store} from ${JSON.stringify(storeModule)};const s=new Store(process.argv[1],{projectId:'cas-project'});try{s.saveConfig({...s.config(),time:process.argv[3]},Number(process.argv[2]));console.log(JSON.stringify({saved:true,version:s.configVersion()}));}catch(e){console.log(JSON.stringify({saved:false,code:e.code}));}finally{s.close();}`;
 const results=await Promise.all(Array.from({length:6},(_,i)=>child(code,path,String(version),'11:0'+i)));assert.equal(results.filter(r=>r.saved).length,1);assert.ok(results.filter(r=>!r.saved).every(r=>r.code==='CONFIG_CONFLICT'));
 const reopened=new Store(path,{projectId:'cas-project'});assert.equal(reopened.configVersion(),version+1);assert.equal(reopened.controlledEnabled(),false);record(t,{initialVersion:version,competitors:results,final:facts(reopened)});reopened.close();
});

test('保存后独立服务进程重启原样回读全部配置、关闭状态、用量与不可变旧日报',async t=>{
 const path=temporary(t),code=`import {createApp} from ${JSON.stringify(serverModule)};const app=createApp({dataPath:process.argv[1],projectId:'restart-project',runControlOptions:{clock:()=>new Date('2026-11-28T12:00:00Z')}});if(process.argv[2]==='prepare'){app.store.saveConfig({...app.store.config(),markets:['FR','CA'],time:'23:59',timezone:'Etc/UTC',dailyDeliveries:9,runCalls:99,dailyCalls:100,searchRequests:77,searchSeconds:1234,reportLocation:'history',confirmed:true},app.store.configVersion());app.store.reserveCall('retained',new Date('2026-11-28T12:00:00Z'));app.dailyReport.generate({date:'2026-11-28'});}await app.listen();const origin='http://127.0.0.1:'+app.server.address().port;const state=await fetch(origin+'/api/channel-state').then(r=>r.json());console.log(JSON.stringify({config:state.config,version:state.configVersion,enabled:state.runControl.controlledEnabled,effective:state.runControl.effectiveEnabled,budget:state.runControl.budget,reports:state.reports}));await app.close();`;
 const first=await child(code,path,'prepare'),second=await child(code,path,'read');assert.deepEqual(second,first);assert.equal(second.enabled,false);assert.equal(second.effective,false);assert.equal(second.budget.dailyUsed,1);assert.equal(second.config.timezone,'Etc/UTC');assert.equal(second.reports.history.length,1);record(t,{beforeRestart:first,afterRestart:second});
});

test('其他进程纯读活跃运行事实而不取得执行权，安全保护和正式关闭保持',async t=>{
 const x=await fixture(t,{controlled:true});const home=await fetch(x.origin+'/?projectId=channel-project');assert.equal(home.status,200);assert.match(home.headers.get('content-type'),/text\/html/);x.app.store.saveConfig({...x.state.config,confirmed:true});x.app.control.enable({explicit:true});const before=snapshot(x.app.store),beforeFacts=facts(x.app.store);
 const code=`import {createApp} from ${JSON.stringify(serverModule)};const app=createApp({projectId:'channel-project',dataPath:process.argv[1],runControlOptions:{clock:()=>new Date('2026-11-28T12:00:00Z')},submissionOptions:{mode:'controlled',serviceOrigin:'http://127.0.0.1:4318',authorization:()=>{throw Error('不允许诊断授权')}}});const state=app.channelState();console.log(JSON.stringify(state.runControl));await app.close();`;
 const other=await child(code,x.dataPath);assert.equal(other.effectiveEnabled,true);assert.equal(other.executionOwned,false);assert.equal(other.status,'ready');assert.equal(snapshot(x.app.store),before);record(t,{before:beforeFacts,after:facts(x.app.store),otherProcess:{status:other.status,effectiveEnabled:other.effectiveEnabled,executionOwned:other.executionOwned}});
 assert.equal((await x.post('/api/config',{config:x.state.config,expectedVersion:1},{...x.headers,origin:'https://other.test'})).status,403);
 assert.equal(await new Promise((resolve,reject)=>{const req=httpRequest(x.origin+'/api/channel-state',{headers:{host:'other.test'}},res=>{res.resume();resolve(res.statusCode)});req.on('error',reject);req.end()}),403);assert.equal((await x.get('/api/submission')).headers.get('content-security-policy').includes("frame-ancestors 'none'"),true);
 assert.equal((await x.post('/api/enable',{})).status,403);assert.equal((await x.post('/api/submission/submit',{draftId:'missing',status:'sent'})).status,400);
});


test('独立进程开启与配置保存使用同一写锁，任何胜出顺序都不产生配置漂移',async t=>{
 const path=temporary(t),store=new Store(path,{projectId:'race-project'});store.saveConfig({...defaults(),confirmed:true,timezone:'UTC'});const version=store.configVersion(),before=facts(store);store.close();
 const prefix=path+'.race',code=`import fs from 'node:fs';import {setTimeout as wait} from 'node:timers/promises';import {createApp} from ${JSON.stringify(serverModule)};const [path,prefix,action,version]=process.argv.slice(1);const app=createApp({projectId:'race-project',dataPath:path,submissionOptions:{mode:'controlled',serviceOrigin:'http://127.0.0.1:4318',authorization:()=>({kind:'controlled-reference',permissions:['read','send']})},runControlOptions:{clock:()=>new Date('2026-11-28T12:00:00Z')}});fs.writeFileSync(prefix+'.'+action+'.ready','ready');while(!fs.existsSync(prefix+'.go'))await wait(5);let result;try{if(action==='enable'){app.control.enable({explicit:true});result={action,enabled:true};}else result={action,saved:app.store.saveConfigState({...app.store.config(),time:'11:43'},Number(version))};}catch(e){result={action,code:e.code};}fs.writeFileSync(prefix+'.'+action+'.done',JSON.stringify(result));if(action==='enable')while(!fs.existsSync(prefix+'.release'))await wait(5);console.log(JSON.stringify(result));await app.close();`;
 const running=child(code,path,prefix,'enable',String(version)),saving=child(code,path,prefix,'save',String(version));
 const until=async paths=>{const deadline=Date.now()+10000;while(!paths.every(p=>existsSync(p))){if(Date.now()>deadline)throw Error('隔离竞争进程未完成');await delay(10);}};
 try{await until([prefix+'.enable.ready',prefix+'.save.ready']);writeFileSync(prefix+'.go','go');await until([prefix+'.enable.done',prefix+'.save.done']);
  const opened=new Store(path,{projectId:'race-project'}),run=JSON.parse(opened.db.prepare('SELECT body FROM business_control').get().body),save=JSON.parse(readFileSync(prefix+'.save.done'));
  assert.equal(run.status,'ready');assert.equal(run.config,JSON.stringify(opened.config()));assert.equal(opened.configVersion(),save.saved?version+1:version);if(!save.saved)assert.equal(save.code,'CONFIG_RUNNING');
  record(t,{before,saveOutcome:save,after:facts(opened)});opened.stop();opened.close();
 }finally{writeFileSync(prefix+'.release','release');await Promise.all([running,saving]);}
});


test('发现与编辑部公共合同在POST、旧GET和统一快照三路一致，保留完整依据并排除执行秘密',async t=>{
 const x=await fixture(t,{controlled:true});x.app.store.saveConfig({...x.state.config,confirmed:true,runCalls:100,dailyCalls:100,searchRequests:100});x.app.control.enable({explicit:true});
 const created=await x.post('/api/discovery/create',{market:'DE'}).then(r=>r.json()),discovered=await x.post('/api/discovery/step',{runId:created.run.id}).then(r=>r.json());
 const oldDiscovery=await x.get('/api/discovery').then(r=>r.json()),channel=await x.get('/api/channel-state').then(r=>r.json());assert.deepEqual(discovered.run,oldDiscovery.runs[0]);assert.deepEqual(discovered.run,channel.discovery.runs[0]);
 let run=(await x.post('/api/editorial-ledger/create',{market:'DE'}).then(r=>r.json())).run;
 for(let n=0;n<15&&!run.searchComplete;n++)run=(await x.post('/api/editorial-ledger/step',{roundId:run.id}).then(r=>r.json())).run;
 assert.equal(run.searchComplete,true);const oldLedger=await x.get('/api/editorial-ledger').then(r=>r.json()),state=await x.get('/api/channel-state').then(r=>r.json());assert.deepEqual(run,oldLedger.runs[0]);assert.deepEqual(run,state.ledger.runs[0]);
 for(const item of [discovered.run,run]){assert.deepEqual(item.configSnapshot,x.app.store.config());assert.deepEqual(item.window.configSnapshot,x.app.store.config());}
 const editorial=run.editorials.find(e=>e.status==='ready');assert.ok(editorial.review.rationale);assert.ok(editorial.preferredReason);assert.ok(run.editorials.some(e=>e.independence?.rationale));
 const recordWithEvidence=discovered.run.records.find(r=>r.ownership&&r.requirements.length);assert.ok(recordWithEvidence);assert.ok(recordWithEvidence.ownership.rationale);assert.ok(recordWithEvidence.review.rationale);assert.ok(recordWithEvidence.evidence[0].excerpt);assert.ok(recordWithEvidence.sources[0].title);assert.ok(recordWithEvidence.requirements[0].text);assert.ok(recordWithEvidence.requirements[0].evidence[0].sourceId);
 const forbidden=new Set(['agent','model','packageDigest','contentDigest','owner','pid','token','execution','snapshot']);const inspect=value=>{if(!value||typeof value!=='object')return;for(const [key,child] of Object.entries(value)){assert.equal(forbidden.has(key),false,key);inspect(child);}};inspect(discovered.run);inspect(run);
 record(t,{discovery:{id:discovered.run.id,records:discovered.run.records.length,publicSource:recordWithEvidence.sources[0],requirement:recordWithEvidence.requirements[0]},ledger:{id:run.id,editorials:run.editorials.length,rounds:run.rounds.length,review:editorial.review},samePostGetAndChannel:true});
});


test('schema十原位保留并拒绝旧版九Store无版本写入，旧程序真实执行无法降级',async t=>{
 const path=temporary(t),store=new Store(path,{projectId:'schema-project'});store.saveConfig({...defaults(),confirmed:true});store.reserveCall('preserved',now());const before=facts(store);assert.equal(store.db.prepare('PRAGMA user_version').get().user_version,10);
 const sourceCommit='1735ba3fca455d34e4c1d6c1d1144bf2df04725f',legacyRoot=path+'.legacy/src',legacySourceFiles=[];mkdirSync(legacyRoot,{recursive:true});
 // Load the entire legacy Store dependency boundary from its exact schema-nine baseline.
 for(const file of ['store.mjs','materials.mjs','config.mjs']){const original=execFileSync('git',['show',sourceCommit+':src/'+file],{cwd:new URL('..',import.meta.url),encoding:'utf8'});writeFileSync(join(legacyRoot,file),original);legacySourceFiles.push({path:'src/'+file,sha256:createHash('sha256').update(original).digest('hex')});}
 const oldModule=join(legacyRoot,'store.mjs');
 const code=`import {Store} from ${JSON.stringify('file://'+oldModule)};try{const s=new Store(process.argv[1]);s.saveConfig({...s.config(),time:'01:01'});console.log(JSON.stringify({unexpectedWrite:true}));s.close();}catch(e){console.log(JSON.stringify({code:e.code}));}`;
 const result=await child(code,path);assert.equal(result.code,'SCHEMA_UNKNOWN');assert.deepEqual(facts(store),before);record(t,{schemaVersion:10,legacySource:{sourceCommit,files:legacySourceFiles},oldProgram:result,before,after:facts(store)});store.close();
});


test('四页全部模块按精确字节加载，严格CSP与静态越界拒绝保持',async t=>{
 const x=await fixture(t),files=['app.js','styles.css','favicon.svg','core/adapter.js','core/i18n.js','components/custom-select.js','components/modal.js','components/page-reload.js','components/ui.js','views/topbar.js','views/inbox-view.js','views/tasks-view.js','views/assets-view.js','views/settings-view.js'];
 const before=snapshot(x.app.store);
 for(const file of files){
  const response=await fetch(x.origin+'/'+file);assert.equal(response.status,200,file);
  assert.match(response.headers.get('content-security-policy'),/default-src 'self'; script-src 'self'; style-src 'self'/);
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  assert.match(response.headers.get('content-type'),file.endsWith('.css')?/text\/css/:file.endsWith('.svg')?/image\/svg\+xml/:/text\/javascript/);
  assert.equal(await response.text(),readFileSync(new URL('../public/'+file,import.meta.url),'utf8'),file);
 }
 for(const path of ['/style.css','/core/mock-data.js','/core/missing.js','/src/server.mjs','/core/%2e%2e/%2e%2e/src/server.mjs','/views/%2f..%2fcore/adapter.js','/views/inbox-view.js/extra']){
  assert.equal(await new Promise((resolve,reject)=>{const req=httpRequest(x.origin,{path,headers:{host:new URL(x.origin).host}},res=>{res.resume();resolve(res.statusCode)});req.on('error',reject);req.end()}),404,path);
 }
 assert.equal(snapshot(x.app.store),before);
 record(t,{files,rejectedPaths:7,businessUnchanged:true,formalEnabled:x.app.channelState().formalEnabled});
});
