import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/server.mjs';
import {createWorkbenchAdapter,adapterErrorText} from '../public/core/adapter.js';
import {setLang} from '../public/core/i18n.js';
const response=(value,ok=true)=>({ok,json:async()=>structuredClone(value)});
const snapshot=(extra={})=>({projectId:'capability',snapshotAt:'2026-12-03T10:00:00Z',csrf:'safe',configVersion:1,config:{timezone:'UTC',confirmed:true,time:'10:00',markets:['GB']},...extra});
const location={href:'http://127.0.0.1/?projectId=capability'};

test('只读能力区分默认环境、配置、启停、跨日和他实例，不核实授权',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'channel-capability-'));let authCalls=0,now=new Date('2026-12-03T10:00:00Z');
 const app=createApp({dataPath:join(dir,'state.sqlite'),projectId:'capability',runControlOptions:{mode:'controlled',serviceOrigin:'http://127.0.0.1:1234',authorization:()=>{authCalls++;return {kind:'controlled-reference',permissions:['read','send']};},clock:()=>now}});await app.listen();t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true});});
 const project=()=>app.channelState().runControl;
 let c=project().capabilities;assert.equal(c.state,'config_required');assert.equal(c.permission,'unverified');assert.equal(c.actions.enable.available,false);assert.equal(authCalls,0);
 app.store.saveConfig({...app.store.config(),confirmed:true,timezone:'UTC'},app.store.configVersion());c=project().capabilities;assert.equal(c.state,'stopped');assert.equal(c.actions.enable.available,true);assert.equal(authCalls,0);
 app.control.enable({explicit:true});c=project().capabilities;assert.equal(c.state,'ready');assert.equal(c.actions.enable.reason,'already_running');const trigger=app.schedule.port.trigger;delete app.schedule.port.trigger;assert.equal(project().capabilities.actions.tick.reason,'tick_unavailable');app.schedule.port.trigger=trigger;assert.equal(c.actions.bind.reason,'bind_unavailable');assert.equal(c.actions.bind.available,false);const count=authCalls;project();assert.equal(authCalls,count);
 now=new Date('2026-12-04T10:00:00Z');c=project().capabilities;assert.equal(c.state,'reopen_required');assert.equal(c.actions.reopen.available,true);assert.equal(project().reopenRequired,c.reopenRequired);
 app.control.enable({explicit:true});const r=app.control.read();r.owner.token='another-instance';app.control.save(r);c=project().capabilities;assert.equal(c.state,'other_instance');assert.equal(c.actions.enable.available,false);assert.equal(c.actions.stop.available,true);assert.equal(project().effectiveEnabled,true);assert.equal(project().executionOwned,false);
 app.control.stop();assert.equal(project().capabilities.state,'stopped');app.control.mode='formal';assert.equal(project().capabilities.environment,'unsupported');assert.equal(project().capabilities.actions.enable.available,false);assert.equal(project().capabilities.actions.stop.available,true);
 app.control.mode='controlled';app.control.authorization=undefined;assert.equal(project().capabilities.permission,'unverified');assert.equal(authCalls,count+1);
});

test('失败回读真实状态，暂时故障保留基线；回读失败禁写且不重放',async()=>{
 let state=snapshot(),posts=0,mode='auth';const adapter=createWorkbenchAdapter({location,fetch:async(_path,options={})=>{if(options.method==='POST'){posts++;if(mode==='auth'){state=snapshot({runControl:{controlledEnabled:false}});return response({code:'AUTH_REQUIRED',message:'/private/secret'},false);}return response({code:'TEMP_FAILURE',message:'sensitive provider error'},false);}if(mode==='readfail')throw Error('network');return response(state);}});
 await adapter.refresh();await assert.rejects(adapter.toggleTask('media',true),{code:'AUTH_REQUIRED'});assert.equal(adapter.state.raw.runControl.controlledEnabled,false);assert.equal(adapter.canWrite(),true);assert.equal(posts,1);
 const baseline=adapter.getConfigBaseline();mode='temporary';await assert.rejects(adapter.saveProjectSettings({timezone:'Europe/Berlin'}),{code:'TEMP_FAILURE'});assert.deepEqual(adapter.getConfigBaseline(),baseline);assert.equal(adapter.canWrite(),true);assert.equal(posts,2);
 mode='readfail';await assert.rejects(adapter.saveProjectSettings({timezone:'Europe/Berlin'}),{code:'TEMP_FAILURE',readbackFailed:true});assert.equal(adapter.canWrite(),false);assert.deepEqual(adapter.getConfigBaseline(),baseline);assert.equal(posts,3);
});

test('绑定恢复核对快照；未知能力关闭，计划原因及四语安全错误稳定',async()=>{
 let state=snapshot(),result={status:'bound'};const adapter=createWorkbenchAdapter({location,fetch:async(_url,options={})=>response(options.method==='POST'?result:state)});
 await adapter.refresh();assert.equal(adapter.currentProject().capabilities.state,'unknown');await assert.rejects(adapter.bindSchedule(),{code:'ACTION_UNCONFIRMED'});
 state=snapshot({schedule:{binding:{status:'bound'}}});await adapter.bindSchedule();result={status:'ready'};state=snapshot({runControl:{capabilities:{state:'recovering'},effectiveEnabled:false}});await assert.rejects(adapter.recoverTask('media'),{code:'ACTION_UNCONFIRMED',key:'recovering'});
 state=snapshot({runControl:{capabilities:{state:'ready'},effectiveEnabled:true}});await adapter.recoverTask('media');
 for(const reason of ['not_due','already_processed','run_blocked','auth_required','config_required','reopen_required','recovering','other_instance']){result={triggered:false,reason};await assert.rejects(adapter.dryRunTask('media'),{code:'ACTION_UNCONFIRMED',key:reason});}
 for(const lang of ['zh-CN','en','ja','de']){setLang(lang);for(const code of ['CONFIG_REQUIRED','AUTH_REQUIRED','RUN_DAY_CHANGED','RUN_BUSY','BUDGET_EXHAUSTED','CONFIG_CONFLICT','FORMAL_DISABLED','UNTRUSTED']){const text=adapterErrorText({code,message:'/private/secret-token'});assert.ok(text.length>8);assert.ok(!text.includes('secret-token'));}assert.notEqual(adapterErrorText({code:'AUTH_REQUIRED'}),adapterErrorText({code:'UNTRUSTED'}));}setLang('zh-CN');
});

test('真实HTTP授权失效后adapter核对已关闭开关，显式恢复连接后可重试',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'channel-auth-'));let authorized=true;const app=createApp({dataPath:join(dir,'state.sqlite'),projectId:'capability',runControlOptions:{mode:'controlled',serviceOrigin:'http://127.0.0.1:1234',authorization:()=>({kind:'controlled-reference',permissions:authorized?['read','send']:[]})}});await app.listen();t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true});});app.store.saveConfig({...app.store.config(),confirmed:true},app.store.configVersion());
 const origin=`http://127.0.0.1:${app.server.address().port}`;const adapter=createWorkbenchAdapter({location:{href:origin+'/?projectId=capability'},fetch:(path,options={})=>fetch(origin+path,{...options,headers:{...options.headers,...(options.method==='POST'?{origin}:{})}})});
 await adapter.refresh();await adapter.toggleTask('media',true);assert.equal(adapter.currentProject().capabilities.state,'ready');authorized=false;
 await assert.rejects(adapter.bindSchedule(),{code:'AUTH_REQUIRED'});assert.equal(adapter.state.raw.runControl.controlledEnabled,false);assert.equal(adapter.currentProject().capabilities.state,'stopped');assert.equal(adapter.canWrite(),true);
 authorized=true;await adapter.toggleTask('media',true);assert.equal(adapter.currentProject().capabilities.state,'ready');assert.equal(adapter.state.raw.formalEnabled,false);
 authorized=false;await assert.rejects(adapter.dryRunTask('media'),{code:'ACTION_UNCONFIRMED',key:'auth_required'});assert.equal(adapter.state.raw.runControl.controlledEnabled,false);assert.equal(adapter.canWrite(),true);
});

test('暂时错误和绑定待核实提供四语恢复步骤，未知错误保持安全回退',()=>{
 try{for(const lang of ['zh-CN','en','ja','de']){setLang(lang);const temporary=adapterErrorText({code:'INTERNAL_ERROR'}),request=adapterErrorText({code:'REQUEST_FAILED'}),binding=adapterErrorText({code:'SCHEDULE_BIND_FAILED'}),unknown=adapterErrorText({code:'UNKNOWN',message:'private-path-secret'});assert.equal(temporary,request);assert.notEqual(temporary,unknown);assert.notEqual(binding,temporary);const words={ 'zh-CN':['刷新','日程'],en:['Refresh','schedule'],ja:['更新','予定'],de:['aktualisieren','Zeitplan']}[lang];assert.ok(temporary.includes(words[0]));assert.ok(binding.includes(words[0]));assert.ok(binding.includes(words[1]));assert.doesNotMatch(binding,/binding key|登録キー|Bindungsschlüssel|绑定标识/);assert.ok(!unknown.includes('private-path-secret'));}}
 finally{setLang('zh-CN');}
});

import {ControlledSchedule} from '../src/schedule.mjs';
import {adapterText} from '../public/core/adapter.js';
import {renderTasksView} from '../public/views/tasks-view.js';

test('计划凭据失败仅投影安全原因，未知异常不回传；运行原因不复用稿件ready',async()=>{
 const cases={AUTH_REQUIRED:'auth_required',CONFIG_REQUIRED:'config_required',RUN_CONFIG_CHANGED:'reopen_required',RUN_DAY_CHANGED:'reopen_required',RUN_RECOVERY_REQUIRED:'recovering',RUN_BUSY:'other_instance',PRIVATE_ERROR:'run_blocked',toString:'run_blocked',__proto__:'run_blocked'};
 for(const [code,reason]of Object.entries(cases)){const schedule=new ControlledSchedule({store:{controlledEnabled:()=>true},control:{credential(){throw {code,message:'/private/secret'};}}});assert.deepEqual(await schedule.tick(),{triggered:false,reason});}
 const adapter=createWorkbenchAdapter({location,fetch:async(_url,options={})=>response(options.method==='POST'?{triggered:false,reason:'/private/secret'}:snapshot())});await adapter.refresh();await assert.rejects(adapter.dryRunTask('media'),{code:'ACTION_UNCONFIRMED',key:'schedule_request_unconfirmed'});
 try{for(const lang of ['zh-CN','en','ja','de']){setLang(lang);assert.notEqual(adapterText('already_running'),adapterText('ready'));assert.notEqual(adapterText('tick_unavailable'),adapterText('ready'));assert.ok(adapterText('already_running').length>8);}}finally{setLang('zh-CN');}
});

test('任务进度重绘恢复新按钮焦点；正常计划检查使用status',async()=>{
 const prior=globalThis.document,nodes=[];let focused=null;
 class Element{constructor(){this.children=[];this.attributes=new Map();nodes.push(this);}append(...items){this.children.push(...items);}replaceChildren(...items){this.children=[...items];}setAttribute(k,v){this.attributes.set(k,String(v));}getAttribute(k){return this.attributes.get(k);}focus(){focused=this;}}
 const roots=['tasks-prereq-bar','tasks-prereq-text','btn-tasks-sync','tasks-list','tasks-available-list','tasks-available-section'].map(id=>{const node=new Element();node.id=id;return node;});
 globalThis.document={createElement:()=>new Element(),getElementById:id=>nodes.findLast(node=>node.id===id)};
 try{
  const raw=snapshot({runControl:{capabilities:{state:'ready',configConfirmed:true,actions:{tick:{available:true,reason:'permission_unverified'}}},effectiveEnabled:true}});const adapter=createWorkbenchAdapter({location,fetch:async(_url,options={})=>response(options.method==='POST'?{triggered:false,reason:'not_due'}:raw)});await adapter.refresh();adapter.setView('tasks');const ctx={adapter,onNavigate(){},onRenderAll:()=>renderTasksView(ctx)};renderTasksView(ctx);
  const old=document.getElementById('task-progress-media');old.onclick();const current=document.getElementById('task-progress-media');assert.notEqual(current,old);assert.equal(focused,current);assert.equal(current.getAttribute('aria-expanded'),'true');
  await document.getElementById('task-tick').onclick();assert.equal(document.getElementById('tasks-feedback').getAttribute('role'),'status');
  adapter.setView('settings');const focusBefore=focused;current.onclick();assert.equal(focused,focusBefore);
 }finally{if(prior===undefined)delete globalThis.document;else globalThis.document=prior;}
});

test('计划执行未知、入口失效与配置变化四语原因各自准确',()=>{
 const configWords={'zh-CN':'配置',en:'configuration',ja:'設定',de:'Konfiguration'};
 try{for(const lang of ['zh-CN','en','ja','de']){setLang(lang);assert.equal(adapterErrorText({code:'SCHEDULE_TRIGGER_UNAVAILABLE'}),adapterText('tick_unavailable'));assert.notEqual(adapterText('schedule_request_unconfirmed'),adapterText('schedule_unknown'));assert.ok(adapterErrorText({code:'RUN_CONFIG_CHANGED'}).includes(configWords[lang]));assert.equal(adapterErrorText({code:'RUN_CONFIG_CHANGED'}),adapterErrorText({code:'RUN_DAY_CHANGED'}));}}finally{setLang('zh-CN');}
});

import {loadAcceptanceModules,startAcceptanceService} from '../scripts/controlled-acceptance.mjs';
async function executionFixture(t){
 const dir=mkdtempSync(join(tmpdir(),'channel-execution-'));const service=await startAcceptanceService(await loadAcceptanceModules());let now=new Date('2026-12-03T12:00:00Z');
 const app=createApp({dataPath:join(dir,'state.sqlite'),projectId:'capability',submissionOptions:{mode:'controlled',serviceOrigin:service.origin,authorization:()=>({kind:'controlled-reference',permissions:['read','send']}),clock:()=>now},runControlOptions:{clock:()=>now}});await app.listen();t.after(async()=>{await app.close();await service.close();rmSync(dir,{recursive:true,force:true});});
 app.store.saveConfig({...app.store.config(),confirmed:true,time:'12:00',timezone:'UTC'},app.store.configVersion());app.control.enable({explicit:true});
 const origin=`http://127.0.0.1:${app.server.address().port}`;let tickPosts=0,intercept=null;
 const actual=(path,options={})=>fetch(origin+path,{...options,headers:{...options.headers,...(options.method==='POST'?{origin}:{})}});
 const adapter=createWorkbenchAdapter({location:{href:origin+'/?projectId=capability'},fetch:async(path,options={})=>{if(options.method==='POST'&&path==='/api/schedule/tick')tickPosts++;return intercept?intercept(path,options,actual):actual(path,options);}});
 await adapter.refresh();return {app,adapter,actual,setIntercept:value=>{intercept=value;},setNow:value=>{now=new Date(value);},posts:()=>tickPosts,counts:()=>({triggers:app.store.db.prepare('SELECT count(*) n FROM triggers').get().n,reports:app.store.db.prepare('SELECT count(*) n FROM daily_report_attempts').get().n})};
}
const proxyFailure=()=>new Response(JSON.stringify({code:'INTERNAL_ERROR'}),{status:503,headers:{'content-type':'application/json'}});
const tickOptions=adapter=>({method:'POST',headers:{'content-type':'application/json','x-csrf-token':adapter.state.raw.csrf},body:'{}'});
function noReplayMessage(reason){assert.doesNotMatch(reason.message,/重试原操作|retrying the original|元の操作を再試行|ursprüngliche Aktion wiederholen/);assert.match(reason.message,/核对|check|確認|prüfen/i);assert.match(reason.message,/不要重复|do not repeat|繰り返さない|nicht wiederholen/);}

test('真实tick500回读unknown只核实；明确already_processed不被历史unknown覆盖',async t=>{
 const x=await executionFixture(t);x.app.dailyReport.hooks.afterPending=()=>{throw Error('isolated report failure');};
 x.setIntercept(async(path,options,actual)=>{const result=await actual(path,options);if(options.method==='POST'&&x.posts()===1)assert.equal(result.status,500);return result;});
 const reason=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(reason.code,'REPORT_GENERATION_FAILED');assert.equal(reason.key,'schedule_execution_recorded');assert.equal(reason.executionStatus,'unknown');assert.equal(reason.executionRelation,'observed');noReplayMessage(reason);
 assert.equal(x.adapter.state.raw.schedule.execution.status,'unknown');assert.equal(x.posts(),1);assert.deepEqual(x.counts(),{triggers:1,reports:1});
 await assert.rejects(x.adapter.dryRunTask('media'),{code:'ACTION_UNCONFIRMED',key:'already_processed'});assert.equal(x.posts(),2);assert.deepEqual(x.counts(),{triggers:1,reports:1});
 for(const lang of ['zh-CN','en','ja','de']){setLang(lang);noReplayMessage({message:x.adapter.errorText(reason)});}setLang('zh-CN');
});

test('真实POST响应丢失及JSON解析失败按unknown/completed回读，不自动再次POST',async t=>{
 for(const [status,loss]of [['unknown','network'],['completed','network'],['unknown','parse']]){
  await t.test(status+' '+loss,async sub=>{const x=await executionFixture(sub);if(status==='unknown')x.app.dailyReport.hooks.afterPending=()=>{throw Error('isolated report failure');};
   x.setIntercept(async(path,options,actual)=>{const response=await actual(path,options);if(options.method==='POST'){await response.arrayBuffer();if(loss==='network')throw Error('response lost');return {ok:response.ok,json:async()=>{throw Error('parse failed');}};}return response;});
   const reason=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(reason.code,'REQUEST_FAILED');assert.equal(reason.key,status==='completed'?'schedule_execution_completed':'schedule_execution_recorded');noReplayMessage(reason);assert.equal(x.adapter.state.raw.schedule.execution.status,status);assert.equal(x.posts(),1);assert.deepEqual(x.counts(),{triggers:1,reports:1});assert.equal(x.adapter.canWrite(),true);
  });
 }
});

test('未转发503可显式重试；网络结果丢失即使暂未见记录也先核实',async t=>{
 for(const loss of ['503','network'])await t.test(loss,async sub=>{const x=await executionFixture(sub);x.setIntercept((path,options,actual)=>{if(options.method==='POST'){if(loss==='network')throw Error('not forwarded');return proxyFailure();}return actual(path,options);});
  const reason=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(reason.key,loss==='503'?'temporary_failure':'schedule_request_unconfirmed');if(loss==='network')noReplayMessage(reason);assert.equal(x.posts(),1);assert.deepEqual(x.counts(),{triggers:0,reports:0});assert.equal(x.adapter.canWrite(),true);
  if(loss==='503'){x.setIntercept(null);await x.adapter.dryRunTask('media');assert.equal(x.posts(),2);assert.deepEqual(x.counts(),{triggers:1,reports:1});}
 });
});

test('写后回读失败不消费旧raw判断可重试；真实unknown与completed均保持结果未确认',async t=>{
 for(const status of ['unknown','completed'])await t.test(status,async sub=>{const x=await executionFixture(sub);if(status==='unknown')x.app.dailyReport.hooks.afterPending=()=>{throw Error('isolated report failure');};const before=x.adapter.state.raw;let posted=false;
  x.setIntercept(async(path,options,actual)=>{if(options.method==='POST'){const response=await actual(path,options);posted=true;return response;}if(posted)throw Error('readback unavailable');return actual(path,options);});
  const reason=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(reason.key,'schedule_request_unconfirmed');noReplayMessage(reason);assert.equal(reason.readbackFailed,true);assert.equal(x.adapter.state.raw,before);assert.equal(x.adapter.state.readFailed,true);assert.equal(x.adapter.canWrite(),false);assert.equal(x.app.schedule.view().execution.status,status);assert.equal(x.posts(),1);assert.deepEqual(x.counts(),{triggers:1,reports:1});
 });
});

test('前一天unknown不冒充本次，已知not_due优先；执行代次变化后请求未确认',async t=>{
 const x=await executionFixture(t);x.app.dailyReport.hooks.afterPending=()=>{throw Error('isolated report failure');};await assert.rejects(x.app.schedule.tick());const historical=x.app.schedule.view().execution;
 x.setNow('2026-12-04T12:00:00Z');x.app.control.enable({explicit:true});await x.adapter.refresh();assert.notEqual(x.adapter.state.raw.runControl.run.generation,historical.generation);
 x.setIntercept((path,options,actual)=>options.method==='POST'?proxyFailure():actual(path,options));await assert.rejects(x.adapter.dryRunTask('media'),{key:'temporary_failure'});assert.deepEqual(x.counts(),{triggers:1,reports:1});
 x.setIntercept(null);x.setNow('2026-12-04T12:01:00Z');await x.adapter.refresh();await assert.rejects(x.adapter.dryRunTask('media'),{key:'not_due'});assert.deepEqual(x.counts(),{triggers:1,reports:1});
 x.setIntercept((path,options,actual)=>{if(options.method==='POST'){x.app.control.stop();x.app.control.enable({explicit:true});return proxyFailure();}return actual(path,options);});const reason=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(reason.key,'schedule_request_unconfirmed');noReplayMessage(reason);assert.deepEqual(x.counts(),{triggers:1,reports:1});
});

test('真实并发started及请求前已有started均指引核实保存记录，不声称本次创建',async t=>{
 const x=await executionFixture(t);await x.app.writing.demoMail('en');let release,reached;const gate=new Promise(resolve=>{release=resolve;}),entered=new Promise(resolve=>{reached=resolve;});x.app.submission.hooks.afterIntent=()=>{reached();return gate;};let running;
 x.setIntercept(async(path,options,actual)=>{if(options.method==='POST'){running=x.actual('/api/schedule/tick',tickOptions(x.adapter));await entered;return proxyFailure();}return actual(path,options);});
 try{
  const observed=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(observed.key,'schedule_execution_recorded');assert.equal(observed.executionStatus,'started');assert.equal(observed.executionRelation,'observed');noReplayMessage(observed);assert.deepEqual(x.counts(),{triggers:1,reports:0});assert.equal(x.posts(),1);
  x.setIntercept((path,options,actual)=>options.method==='POST'?proxyFailure():actual(path,options));const existing=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(existing.key,'schedule_execution_recorded');assert.equal(existing.executionRelation,'existing');noReplayMessage(existing);assert.deepEqual(x.counts(),{triggers:1,reports:0});assert.equal(x.posts(),2);
 }finally{release();if(running)await running;}
 assert.deepEqual(x.counts(),{triggers:1,reports:1});
});

test('真实tick500在任务页持久反馈核实记录，切换四语不恢复重试指引',async t=>{
 const x=await executionFixture(t);x.app.dailyReport.hooks.afterPending=()=>{throw Error('isolated report failure');};const prior=globalThis.document,nodes=[];
 class Element{constructor(){this.children=[];this.attributes=new Map();nodes.push(this);}append(...items){this.children.push(...items);}replaceChildren(...items){this.children=[...items];}setAttribute(k,v){this.attributes.set(k,String(v));}getAttribute(k){return this.attributes.get(k);}focus(){}}
 for(const id of ['tasks-prereq-bar','tasks-prereq-text','btn-tasks-sync','tasks-list','tasks-available-list','tasks-available-section']){const node=new Element();node.id=id;}
 globalThis.document={createElement:()=>new Element(),getElementById:id=>nodes.findLast(node=>node.id===id)};
 try{x.adapter.setView('tasks');const ctx={adapter:x.adapter,onNavigate(){},onRenderAll:()=>renderTasksView(ctx)};renderTasksView(ctx);await document.getElementById('task-tick').onclick();for(const lang of ['zh-CN','en','ja','de']){x.adapter.setLanguage(lang);renderTasksView(ctx);const feedback=document.getElementById('tasks-feedback');assert.equal(feedback.getAttribute('role'),'alert');noReplayMessage({message:feedback.textContent});}assert.equal(x.posts(),1);assert.deepEqual(x.counts(),{triggers:1,reports:1});}
 finally{setLang('zh-CN');if(prior===undefined)delete globalThis.document;else globalThis.document=prior;}
});

test('网络丢失时尚无记录也不能建议重试，迟到的原请求仍只执行一次',async t=>{
 const x=await executionFixture(t);let delayed;
 x.setIntercept((path,options,actual)=>{if(options.method==='POST'){delayed=()=>actual(path,options);throw Error('delivery not yet confirmed');}return actual(path,options);});
 const reason=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(reason.key,'schedule_request_unconfirmed');noReplayMessage(reason);assert.deepEqual(x.counts(),{triggers:0,reports:0});assert.equal(x.posts(),1);
 const result=await delayed();assert.equal(result.status,200);assert.equal((await result.json()).triggered,true);assert.deepEqual(x.counts(),{triggers:1,reports:1});assert.equal(x.posts(),1);
});

test('未知200结果也按实际回读归因；不同指纹记录不能冒充本次',async t=>{
 const x=await executionFixture(t);
 x.setIntercept(async(path,options,actual)=>{if(options.method==='POST'){const result=await actual(path,options);await result.arrayBuffer();return new Response(JSON.stringify({triggered:false,reason:'UNTRUSTED_REASON'}),{status:200,headers:{'content-type':'application/json'}});}return actual(path,options);});
 const completed=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(completed.key,'schedule_execution_completed');noReplayMessage(completed);assert.deepEqual(x.counts(),{triggers:1,reports:1});
 for(const field of ['day','key','generation']){
  const run=x.app.control.read(),original=structuredClone(run.scheduledRun);run.scheduledRun={...original,status:'unknown',[field]:field==='generation'?original.generation+20:'different'};x.app.control.save(run);await x.adapter.refresh();
  x.setIntercept((path,options,actual)=>options.method==='POST'?proxyFailure():actual(path,options));const failure=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(failure.key,'temporary_failure',field);assert.equal(failure.executionStatus,undefined);
  run.scheduledRun=original;x.app.control.save(run);
 }
});

test('请求前后同一unknown属于已有记录，owner变化保持请求未确认',async t=>{
 const x=await executionFixture(t);x.app.dailyReport.hooks.afterPending=()=>{throw Error('isolated report failure');};await assert.rejects(x.app.schedule.tick());await x.adapter.refresh();
 x.setIntercept((path,options,actual)=>options.method==='POST'?proxyFailure():actual(path,options));const existing=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(existing.executionRelation,'existing');assert.equal(existing.key,'schedule_execution_recorded');noReplayMessage(existing);
 x.setIntercept((path,options,actual)=>{if(options.method==='POST'){const run=x.app.control.read();run.owner.token='another-owner';x.app.control.save(run);return proxyFailure();}return actual(path,options);});const changed=await x.adapter.dryRunTask('media').catch(error=>error);assert.equal(changed.key,'schedule_request_unconfirmed');noReplayMessage(changed);
});

test('当日已领取四语要求刷新核对且不重放，不暗示执行已完成',()=>{
 const terms={'zh-CN':['刷新','核对','不会重复','未知'],en:['Refresh','check','not repeat','unknown'],ja:['更新','確認','繰り返し','不明'],de:['Aktualisieren','prüfen','keine erneute','unbekannter']};
 try{for(const [lang,words]of Object.entries(terms)){setLang(lang);const text=adapterText('already_processed');for(const word of words)assert.ok(text.includes(word),lang+': '+word);assert.doesNotMatch(text,/已完成|completed|完了|abgeschlossen/i);}}
 finally{setLang('zh-CN');}
});
