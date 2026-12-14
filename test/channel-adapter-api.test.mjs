import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {createApp} from '../src/server.mjs';
import {loadAcceptanceModules,startAcceptanceService} from '../scripts/controlled-acceptance.mjs';
import {createWorkbenchAdapter} from '../public/core/adapter.js';

const clock=()=>new Date('2026-11-28T12:00:00Z');
const tableBytes=store=>JSON.stringify(store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,store.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()]));
function adapterFor(origin){const location={href:origin+'/?projectId=adapter-api',hash:'#inbox'};return createWorkbenchAdapter({location,storage:{getItem:()=>null,setItem(){}},history:{replaceState(){}},fetch:(path,options={})=>fetch(origin+path,{...options,headers:{...options.headers,...(options.method==='POST'?{origin}:{})}})});}
function evidence(t,value){if(process.env.DOMORE_CHANNEL_EVIDENCE_PATH)appendFileSync(process.env.DOMORE_CHANNEL_EVIDENCE_PATH,JSON.stringify({test:t.name,...value})+'\n');}

test('唯一适配层实际接通一期接口，受控恢复不冒充投递，重启保留隐藏配置',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'domore-adapter-api-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const service=await startAcceptanceService(await loadAcceptanceModules(),{scenario:'empty'});t.after(()=>service.close());
 const dataPath=join(dir,'state.sqlite');
 let app=createApp({dataPath,projectId:'adapter-api',submissionOptions:{mode:'controlled',serviceOrigin:service.origin,authorization:()=>({kind:'controlled-reference',permissions:['read','send']}),clock},runControlOptions:{clock},scheduleOptions:{clock,port:{bind:async()=>{}}}});
 t.after(async()=>{if(app)await app.close();});
 app.store.saveConfig({...app.store.config(),time:'12:00',timezone:'UTC',runCalls:200,dailyCalls:200,searchRequests:100,confirmed:true},app.store.configVersion());
 await app.listen();const origin=`http://127.0.0.1:${app.server.address().port}`,adapter=adapterFor(origin);
 await adapter.refresh();const initial=adapter.getConfigBaseline();assert.equal(adapter.state.trusted,true);
 await adapter.syncWebsite();assert.equal(adapter.currentProject().siteSynced,true);assert.equal(adapter.currentProject().materialHistory.length,1);
 await adapter.saveProjectSettings({timezone:'Etc/UTC',confirmed:true});assert.equal(app.store.config().timezone,'Etc/UTC');
 for(const key of ['runCalls','dailyCalls','searchRequests','searchSeconds','dailyDeliveries','markets','time','reportLocation'])assert.deepEqual(app.store.config()[key],initial.config[key],key);
 await adapter.toggleTask('media',true);assert.equal(adapter.currentProject().tasks[0].enabled,true);
 await adapter.bindSchedule();assert.equal(adapter.state.raw.schedule.binding.status,'bound');
 await adapter.dryRunTask('media');assert.equal(adapter.state.raw.schedule.execution.status,'completed');
 await assert.rejects(adapter.dryRunTask('media'),{code:'ACTION_UNCONFIRMED'});
 const original=await app.writing.demo({variant:'images'});assert.equal(original.checks.at(-1).status,'pending_materials');
 await adapter.refresh();const pending=adapter.currentProject().messages.find(m=>m.draftId===original.id);assert.ok(pending);assert.equal(pending.category,'needs_assets');
 assert.equal(pending.requirements.some(r=>r.hasLibraryCandidates),false);
 await adapter.markAssetsReady(pending.id);assert.equal(adapter.state.raw.submission.intents.length,0);
 assert.ok(adapter.state.raw.writing.drafts.some(d=>d.id!==original.id&&d.status==='ready'));
 const ledgerItem=adapter.currentProject().messages.find(m=>m.dispositionAvailable);assert.ok(ledgerItem);
 await adapter.skipMessage(ledgerItem.id);const stored=app.ledger.list().find(r=>r.id===ledgerItem.roundId).editorials.find(e=>e.id===ledgerItem.editorialId);assert.equal(stored.status,'temporary_skip');
 const config=app.store.config(),version=app.store.configVersion();await adapter.toggleTask('media',false);assert.equal(app.store.controlledEnabled(),false);
 const reportBefore=JSON.stringify(adapter.state.raw.reports.history),outboundBefore=service.arrivals.length,before=tableBytes(app.store);
 for(const view of ['inbox','tasks','assets','settings']){adapter.setView(view);await adapter.refresh();}
 assert.equal(tableBytes(app.store),before);assert.equal(service.arrivals.length,outboundBefore);assert.equal(JSON.stringify(adapter.state.raw.reports.history),reportBefore);assert.equal(adapter.state.raw.formalEnabled,false);
 await app.close();app=null;
 app=createApp({dataPath,projectId:'adapter-api',runControlOptions:{clock}});await app.listen();const restarted=adapterFor(`http://127.0.0.1:${app.server.address().port}`);await restarted.refresh();
 assert.deepEqual(restarted.state.raw.config,config);assert.equal(restarted.state.raw.configVersion,version);assert.equal(restarted.state.raw.formalEnabled,false);assert.equal(restarted.state.raw.runControl.controlledEnabled,false);assert.equal(tableBytes(app.store),before);
 evidence(t,{interfaces:['GET /api/channel-state','POST /api/materials/import','POST /api/config','POST /api/run-control/enable','POST /api/run-control/stop','POST /api/schedule/bind','POST /api/schedule/tick','POST /api/local-writing/restore-materials','POST /api/editorial-ledger/disposition'],restoredDraftNotSubmitted:true,readOnlyBeforeSha256:createHash('sha256').update(before).digest('hex'),readOnlyAfterSha256:createHash('sha256').update(tableBytes(app.store)).digest('hex'),outboundBefore,outboundAfter:service.arrivals.length,configVersion:version,restartReadback:true,formalEnabled:false});
});

test('真实HTTP绑定失效409在刷新、重读、写响应和写后回读均清空旧项目',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'domore-identity-api-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const mode of ['refresh','reload','post','readback']){
  const app=createApp({dataPath:join(dir,mode+'.sqlite'),projectId:'adapter-api'});await app.listen();
  try{
   const origin=`http://127.0.0.1:${app.server.address().port}`;let breakReadback=false;const statuses=[];
   const adapter=createWorkbenchAdapter({location:{href:origin+'/?projectId=adapter-api'},storage:{getItem:()=>null,setItem(){}},history:{},fetch:async(path,options={})=>{
    const response=await fetch(origin+path,{...options,headers:{...options.headers,...(options.method==='POST'?{origin}:{})}});statuses.push([path,response.status]);
    if(breakReadback&&options.method==='POST'&&response.ok){app.store.db.prepare('UPDATE project_binding SET project_id=? WHERE id=1').run('foreign-project');breakReadback=false;}
    return response;
   }});
   await adapter.refresh();adapter.selectMessage('old');const epoch=adapter.state.projectEpoch;
   if(mode==='readback')breakReadback=true;else app.store.db.prepare('UPDATE project_binding SET project_id=? WHERE id=1').run('foreign-project');
   await assert.rejects(mode==='refresh'?adapter.refresh():mode==='reload'?adapter.reloadBaseline():adapter.saveProjectSettings({timezone:'UTC'}),{code:'PROJECT_MISMATCH'});
   assert.ok(statuses.some(([,status])=>status===409));assert.equal(adapter.state.raw,null);assert.equal(adapter.getConfigBaseline(),null);assert.equal(adapter.state.lastSuccess,null);assert.equal(adapter.state.selectedMessageId,null);assert.equal(adapter.state.trusted,false);assert.equal(adapter.canWrite(),false);assert.ok(adapter.state.projectEpoch>epoch);assert.equal(adapter.state.error.code,'PROJECT_MISMATCH');
   app.store.db.prepare('UPDATE project_binding SET project_id=? WHERE id=1').run('adapter-api');await adapter.reloadBaseline();assert.equal(adapter.canWrite(),true);
   evidence(t,{mode,http409:true,cleared:true,recoveredByVerifiedRead:true});
  }finally{await app.close();}
 }
});

test('真实HTTP日报逐份映射与当前计数额度均来自同库，旧快照和未知回复语义保持',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'domore-report-adapter-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const service=await startAcceptanceService(await loadAcceptanceModules(),{scenario:'empty'});t.after(()=>service.close());
 const app=createApp({dataPath:join(dir,'state.sqlite'),projectId:'adapter-api',submissionOptions:{mode:'controlled',serviceOrigin:service.origin,authorization:()=>({kind:'controlled-reference',permissions:['read','send']}),clock},runControlOptions:{clock}});t.after(()=>app.close());
 app.store.saveConfig({...app.store.config(),timezone:'UTC',confirmed:true});app.control.enable({explicit:true});await app.control.recover();
 const first=app.dailyReport.generate({date:'2026-11-26'}),draft=await app.writing.demoMail('en');await app.submission.submit({draftId:draft.id});
 const second=app.dailyReport.generate({date:'2026-11-28'});app.store.reserveCall('after-snapshot',clock());
 app.dailyReport.hooks.afterPending=()=>{throw Error('受控生成失败');};assert.throws(()=>app.dailyReport.generate({date:'2026-11-27'}),{code:'REPORT_GENERATION_FAILED'});delete app.dailyReport.hooks.afterPending;
 await app.listen();const origin=`http://127.0.0.1:${app.server.address().port}`,adapter=adapterFor(origin),before=tableBytes(app.store),outboundBefore=service.arrivals.length;
 await adapter.refresh();const project=adapter.currentProject(),raw=app.channelState();
 for(const report of [first,second]){
  const mapped=project.reports.history.find(item=>item.id===report.id).report;
  assert.equal(mapped.date,report.date);assert.deepEqual(mapped.deliverySummary,report.deliverySummary);assert.equal(mapped.deliveries.length,report.deliveries.length);
  assert.deepEqual(mapped.replies.counts,report.replies.counts);assert.equal(mapped.replies.editorialReplyCount,report.replies.editorialReplyCount);assert.equal(mapped.provenance,undefined);
  assert.deepEqual(mapped.allowance.deliveries,{used:report.usage.deliveryUsed,limit:report.usage.deliveryLimit,remaining:Math.max(0,report.usage.deliveryLimit-report.usage.deliveryUsed)});
 }
 assert.equal(project.reports.history.find(item=>item.status==='failed').report,null);assert.equal(project.today.replies.editorialReplyCount,null);
 assert.equal(project.today.allowance.dailyCalls.used,raw.today.usage.dailyUsed);assert.equal(project.today.allowance.dailyCalls.used,second.usage.dailyUsed+1);
 assert.deepEqual(project.budget.daily,{used:raw.runControl.budget.dailyUsed,limit:raw.runControl.budget.dailyLimit,remaining:Math.max(0,raw.runControl.budget.dailyLimit-raw.runControl.budget.dailyUsed)});
 assert.equal(project.today.deliverySummary.sent,1);assert.equal(tableBytes(app.store),before);assert.equal(service.arrivals.length,outboundBefore);assert.equal(raw.formalEnabled,false);
 evidence(t,{historyCount:project.reports.history.length,distinctSavedReports:true,unknownReplyCountPreserved:true,currentUsageMatchesSqlite:true,businessUnchanged:true,outboundBefore,outboundAfter:service.arrivals.length,formalEnabled:false});
});
