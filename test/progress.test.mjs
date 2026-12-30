import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {aggregateProgress} from '../src/progress.mjs';
import {generateCatalog} from '../scripts/generate-catalog.mjs';
import {validateRuntimeEvidence} from '../src/runtime-progress.mjs';
const design=readFileSync(new URL('../../../docs/architecture/domore-editorial-submission.md',import.meta.url),'utf8');
const catalog=JSON.parse(readFileSync(new URL('../src/catalog.json',import.meta.url)));
const evidence=catalog.runtimeEvidence;

test('权威设计两次生成稳定且保留全部历史条目、标准依赖和八项用户事项',()=>{
 const first=generateCatalog(design),second=generateCatalog(design);assert.deepEqual(first,second);assert.deepEqual(first,catalog);
 const historical=catalog.items.filter(x=>x.id!=='R-01').map(({id,title,status,dependencies,standard,evidenceRequirement})=>({id,title,status,dependencies,standard,evidenceRequirement}));assert.equal(createHash('sha256').update(JSON.stringify(historical)).digest('hex'),'2d1adca274cd36040c95bebd94db424c451f19baf8825425157e06191ca3a869','原86项建设及8项用户事项的编号、状态、标准与依赖必须保持');
 const construction=catalog.items.filter(x=>/^\d\d-\d\d$/.test(x.id));assert.equal(construction.length,86);assert.ok(construction.every(x=>x.status==='已验证'));
 const rows=design.split('\n').filter(x=>/^\| (?:\d\d-\d\d|H-\d\d) \|/.test(x));assert.equal(rows.length,94);
 for(const row of rows){const columns=row.split('|').slice(1,-1).map(x=>x.trim()),item=catalog.items.find(x=>x.id===columns[0]),user=item.id.startsWith('H');assert.equal(item.standard,columns[user?3:4]);assert.deepEqual(item.dependencies,user?[]:columns[3]==='无'?[]:columns[3].split('、'));}
 const progress=aggregateProgress(catalog,[],evidence.identity);assert.equal(progress.verified,87);assert.equal(progress.total,95);assert.equal(progress.userItems.length,8);assert.equal(progress.next,'八项用户确认与授权');assert.equal(progress.runtime.currentVersionState,'unverified');
});

test('缺失、不完整或身份冲突的证据均不能计为运行完成',()=>{
 const cases=[null,...[
 x=>{x.canonicalReadback.evidenceState='missing'},x=>{x.canonicalReadback.deliveryVerified=false},x=>{x.canonicalReadback.published.sourceCommit='a'.repeat(40)},x=>{x.scenarios.pop()},x=>{x.checks.pop()},x=>{x.checks[0].identity.artifactSha256='a'.repeat(64)},x=>{x.agentAcceptance.rationale=''},x=>{x.canonicalReadback.context.decisionId='其他裁决'},x=>{x.scenarios[0].acceptanceIds=[]},x=>{x.statementSha256='无效摘要'},x=>{x.canonicalReadback.context.contractSha256='无效摘要'},x=>{x.canonicalReadback.context.stateSha256='无效摘要'},x=>{x.canonicalReadback.context.projectHead='短提交'},x=>{x.agentAcceptance.evidenceRefs=['无关依据']}
 ].map(mutate=>{const value=structuredClone(evidence);mutate(value);return value;})];
 for(const runtimeEvidence of cases){assert.equal(validateRuntimeEvidence(runtimeEvidence),false);const progress=aggregateProgress({...catalog,runtimeEvidence},[],evidence.identity);assert.equal(progress.verified,86);assert.equal(progress.next,'R-01');assert.equal(progress.items.find(x=>x.id==='R-01').status,'未开始');assert.equal(progress.userItems.length,8);}
});

test('本地清单声明即使匹配历史也不升级当前运行验收，历史不回退',()=>{
 for(const identity of [evidence.identity,null,{...evidence.identity,sourceCommit:'a'.repeat(40)},{...evidence.identity,artifactSha256:'a'.repeat(64)},{...evidence.identity,releaseRef:'local-dev:其他版本'},{...evidence.identity,productVersion:'0.9.1'}]){
 const progress=aggregateProgress(catalog,[],identity);assert.equal(progress.verified,87);assert.equal(progress.next,'八项用户确认与授权');assert.equal(progress.runtime.historicalVerified,true);assert.equal(progress.runtime.currentVersionState,identity?'unverified':'unknown');assert.equal(progress.runtime.identity.sourceCommit,evidence.identity.sourceCommit);
 }
});

// 四页替代旧建设面板后，历史目录仍由后端公开投影完整保留。
test('四页入口不再承载旧工程面板，完整历史目录保持独立数据合同',async()=>{
 const page=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const entry=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 for(const view of ['inbox','tasks','assets','settings'])assert.match(page,new RegExp('id="view-'+view+'"'));
 assert.match(entry,/createWorkbenchAdapter/);
 assert.doesNotMatch(page,/id="(?:overview|records|catalog|acceptance-results|capability-matrix)"/);
 const progress=aggregateProgress(catalog,[],evidence.identity);
 for(const prefix of ['01-','02-','03-','H-']){
  const item=progress.items.find(row=>row.id.startsWith(prefix));assert.ok(item,prefix);
  assert.ok(item.displayStandard??item.standard);assert.ok(Array.isArray(item.dependencies));
  assert.ok(item.dependencies.every(id=>progress.items.some(row=>row.id===id)));
 }
 assert.equal(progress.items.length,95);assert.equal(progress.userItems.length,8);
});

test('四页原生模块保持唯一业务适配入口与外部正文原语言边界',()=>{
 const paths=['views/topbar.js','views/inbox-view.js','views/tasks-view.js','views/assets-view.js','views/settings-view.js','components/custom-select.js','components/modal.js','components/next-step.js','components/ui.js'];
 for(const path of paths){
  const source=readFileSync(new URL('../public/'+path,import.meta.url),'utf8');
  assert.doesNotMatch(source,/\bfetch\s*\(|XMLHttpRequest|mock-data|createSeedProjects|innerHTML|insertAdjacentHTML|document\.write/,path);
 }
 const inbox=readFileSync(new URL('../public/views/inbox-view.js',import.meta.url),'utf8');
 assert.doesNotMatch(inbox,/(?:lt|t)\(msg\.(?:pitch|original)\)/);
});

import {createWorkbenchAdapter,matchingAssets} from '../public/core/adapter.js';
import {defaults} from '../src/config.mjs';

const response=(value,ok=true)=>({ok,json:async()=>structuredClone(value)});
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
function adapterFixture(){
 const location={href:'http://127.0.0.1:4317/?projectId=current-project#settings',hash:'#settings'};
 const values=new Map(),requests=[];let answer=()=>response(snapshot());
 const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 const adapter=createWorkbenchAdapter({location,storage,history:{replaceState(_a,_b,hash){location.hash=hash;}},fetch:async(path,options)=>{requests.push({path,options});return answer(path,options);}});
 return {adapter,location,values,requests,answer:fn=>answer=fn};
}
function snapshot({projectId='current-project',config=defaults(),configVersion=1,...rest}={}){return {projectId,config,configVersion,csrf:'test-csrf-not-a-credential',snapshotAt:'2026-12-03T00:00:00.000Z',runControl:{controlledEnabled:false,effectiveEnabled:false},schedule:{},writing:{drafts:[]},submission:{intents:[]},ledger:{runs:[]},replies:{threads:[]},...rest};}

test('适配层保存携带完整基线及版本和头部CSRF，POST和新回读完成前不报告成功',async()=>{
 const x=adapterFixture();await x.adapter.refresh();const original=x.adapter.getConfigBaseline(),post=deferred(),read=deferred();let complete=false;
 x.answer(path=>path==='/api/config'?post.promise:read.promise);
 const saving=x.adapter.saveProjectSettings({timezone:'Etc/UTC'}).then(()=>{complete=true;});
 assert.equal(x.adapter.state.saving,true);assert.equal(x.adapter.canWrite('/api/config'),false);assert.equal(x.adapter.canWrite('/api/library/upload'),true);
 await assert.rejects(x.adapter.saveProjectSettings({timezone:'UTC'}),{code:'ACTION_BUSY'});
 await assert.rejects(x.adapter.refresh(),{code:'ACTION_BUSY'});await assert.rejects(x.adapter.reloadBaseline(),{code:'ACTION_BUSY'});
 const request=x.requests.at(-1);assert.equal(request.path,'/api/config');assert.equal(request.options.credentials,'same-origin');
 const body=JSON.parse(request.options.body);assert.deepEqual(body,{config:{...original.config,timezone:'Etc/UTC'},expectedVersion:original.version});
 assert.equal(request.options.headers['x-csrf-token'],'test-csrf-not-a-credential');assert.equal(Object.hasOwn(body,'csrf'),false);
 post.resolve(response({config:body.config,configVersion:2}));await new Promise(resolve=>setImmediate(resolve));
 assert.equal(complete,false);assert.equal(x.requests.at(-1).path,'/api/channel-state');assert.equal(x.adapter.state.saving,true);
 read.resolve(response(snapshot({config:body.config,configVersion:2})));await saving;
 assert.equal(complete,true);assert.equal(x.adapter.state.saving,false);assert.deepEqual(x.adapter.getConfigBaseline(),{config:body.config,version:2});
});

test('适配层网络失败和写后回读失败不升级基线，输入所有权留在调用方',async()=>{
 const x=adapterFixture();await x.adapter.refresh();const baseline=x.adapter.getConfigBaseline(),draft={timezone:'US/Eastern'};
 x.answer(()=>{throw Error('offline');});await assert.rejects(x.adapter.saveProjectSettings(draft),{code:'REQUEST_FAILED'});
 assert.deepEqual(draft,{timezone:'US/Eastern'});assert.deepEqual(x.adapter.getConfigBaseline(),baseline);assert.equal(x.adapter.state.saving,false);
 assert.equal(x.adapter.canWrite(),false);x.answer(()=>response(snapshot()));await x.adapter.reloadBaseline();
 x.answer(path=>path==='/api/config'?response({config:{...baseline.config,...draft},configVersion:2}):Promise.reject(Error('offline')));
 await assert.rejects(x.adapter.saveProjectSettings(draft),{code:'READBACK_FAILED'});assert.deepEqual(draft,{timezone:'US/Eastern'});
 assert.deepEqual(x.adapter.getConfigBaseline(),baseline);assert.equal(x.adapter.state.readFailed,true);assert.equal(x.adapter.canWrite(),false);assert.equal(x.adapter.state.saving,false);
});

test('适配层冲突保持保护，普通刷新不能解锁，显式重读更新版本且不修改调用方草稿',async()=>{
 const x=adapterFixture();await x.adapter.refresh();const draft={timezone:'US/Eastern'},next={...defaults(),timezone:'Asia/Tokyo'};
 x.answer(()=>response({code:'CONFIG_CONFLICT'},false));await assert.rejects(x.adapter.saveProjectSettings(draft),{code:'CONFIG_CONFLICT'});assert.equal(x.adapter.state.conflicted,true);
 x.answer(()=>response(snapshot({config:next,configVersion:7})));await x.adapter.refresh();assert.equal(x.adapter.state.conflicted,true);assert.equal(x.adapter.getConfigBaseline().version,1);
 await assert.rejects(x.adapter.saveProjectSettings(draft),{code:'CONFIG_CONFLICT'});
 await x.adapter.reloadBaseline();assert.equal(x.adapter.state.conflicted,false);assert.deepEqual(x.adapter.getConfigBaseline(),{config:next,version:7});assert.deepEqual(draft,{timezone:'US/Eastern'});
});

test('适配层失败保留同项目可信快照并禁写，项目改变清空数据且迟到读取不能串项目',async()=>{
 const x=adapterFixture();await x.adapter.refresh();const raw=x.adapter.state.raw;
 x.answer(()=>{throw Error('offline');});await assert.rejects(x.adapter.refresh());assert.equal(x.adapter.state.raw,raw);assert.equal(x.adapter.state.trusted,true);assert.equal(x.adapter.state.readFailed,true);assert.equal(x.adapter.canWrite(),false);
 const late=deferred();x.answer(()=>late.promise);const pending=x.adapter.refresh();
 x.location.href='http://127.0.0.1:4317/?projectId=other-project#inbox';x.adapter.currentProject();assert.equal(x.adapter.state.raw,null);assert.equal(x.adapter.getConfigBaseline(),null);assert.equal(x.adapter.state.trusted,false);
 late.resolve(response(snapshot()));await assert.rejects(pending,{code:'PROJECT_CHANGED'});assert.equal(x.adapter.state.raw,null);
 x.answer(()=>response(snapshot()));await assert.rejects(x.adapter.refresh(),{code:'PROJECT_MISMATCH'});assert.equal(x.adapter.state.raw,null);assert.equal(x.adapter.canWrite(),false);assert.equal(x.adapter.state.readFailed,true);assert.equal(x.adapter.state.error.code,'PROJECT_MISMATCH');assert.equal(x.adapter.getConfigBaseline(),null);
});

test('界面偏好按项目保存四语言与页签，业务状态和凭据不会进入浏览器存储',async()=>{
 const x=adapterFixture();await x.adapter.refresh();
 for(const lang of ['zh-CN','en','ja','de']){x.adapter.setLanguage(lang);x.adapter.setView('assets');const saved=JSON.parse([...x.values.values()].at(-1));assert.equal(saved.uiLanguage,lang);assert.equal(saved.currentView,'assets');}
 const bytes=[...x.values.values()].join('');assert.doesNotMatch(bytes,/test-csrf|configVersion|dailyCalls|current-project/);assert.equal(x.values.size,1);
 const restored=createWorkbenchAdapter({location:x.location,storage:{getItem:key=>x.values.get(key)},history:{}});restored.restoreUiState();assert.equal(restored.state.currentView,'assets');
 x.location.href='http://127.0.0.1:4317/?projectId=other-project';x.location.hash='';const isolated=createWorkbenchAdapter({location:x.location,storage:{getItem:key=>x.values.get(key)},history:{}});isolated.restoreUiState();assert.equal(isolated.state.currentView,'inbox');
});

test('未开放设置字段继续明确拒绝且无业务写请求、无伪造数据',async()=>{
 const x=adapterFixture();await x.adapter.refresh();const before=JSON.stringify(x.adapter.state.raw),count=x.requests.length;
 await assert.rejects(x.adapter.saveProjectSettings({domain:'new'}),{code:'PHASE2_UNAVAILABLE'});assert.equal(x.requests.length,count);assert.equal(JSON.stringify(x.adapter.state.raw),before);
 await assert.rejects(x.adapter.markManualSubmitted('missing-message'),{code:'ACTION_BINDING'});assert.equal(x.requests.length,count);
});

test('真实候选必须同时满足已知规格、用途、摘要、核验与数量，未知不能算匹配',()=>{
 const requirement={purpose:'cover',format:'png',width:1200,height:630,count:2};
 const asset={id:'a',purpose:'cover',format:'png',width:1200,height:630,fileDigest:'a'.repeat(64),verification:'已核实'};
 assert.deepEqual(matchingAssets(requirement,[asset]),[]);assert.equal(matchingAssets(requirement,[asset,{...asset,id:'b'}]).length,2);
 for(const field of ['purpose','format','width','height','fileDigest','verification'])assert.deepEqual(matchingAssets({...requirement,count:1},[{...asset,[field]:null}]),[],field);
 assert.deepEqual(matchingAssets({...requirement,width:null},[asset,asset]),[]);
});

test('恢复与处置使用真实标识，恢复回读后仍是未投递稿件，不能按名称猜测关联',async()=>{
 const x=adapterFixture(),draft={id:'draft-1',editorialName:'Example',status:'pending_materials',body:'Original English text',missingMaterials:[]};
 const state=snapshot({writing:{drafts:[draft]},ledger:{runs:[{id:'round-1',market:'DE',editorials:[{id:'editorial-1',name:'Example',status:'ready',entries:[]}]}]}});x.answer(()=>response(state));await x.adapter.refresh();
 const item=x.adapter.currentProject().messages.find(m=>m.draftId==='draft-1');await assert.rejects(x.adapter.skipMessage(item.id),{code:'ACTION_BINDING'});
 x.answer(path=>path==='/api/channel-state'?response(snapshot({writing:{drafts:[{...draft,status:'ready'}]}})):response({}));await x.adapter.markAssetsReady(item.id);
 assert.deepEqual(JSON.parse(x.requests.find(r=>r.path==='/api/local-writing/restore-materials').options.body),{draftId:'draft-1'});
 assert.equal(x.adapter.currentProject().messages.find(m=>m.draftId==='draft-1').category,'system');assert.equal(x.adapter.currentProject().messages.some(m=>m.category==='sent'),false);
 x.answer(()=>response(state));await x.adapter.refresh();const ledger=x.adapter.currentProject().messages.find(m=>m.editorialId==='editorial-1');await x.adapter.skipMessage(ledger.id);
 assert.deepEqual(JSON.parse(x.requests.find(r=>r.path==='/api/editorial-ledger/disposition').options.body),{roundId:'round-1',editorialId:'editorial-1',status:'temporary_skip'});
});

test('在途写入后项目变化拒绝旧结果并清除基线及选择，不向新项目误报成功',async()=>{
 const x=adapterFixture();await x.adapter.refresh();const post=deferred();x.answer(()=>post.promise);const saving=x.adapter.saveProjectSettings({timezone:'UTC'});
 x.location.href='http://127.0.0.1:4317/?projectId=other-project';x.adapter.currentProject();
 post.resolve(response({config:{...defaults(),timezone:'UTC'},configVersion:2}));await assert.rejects(saving,{code:'PROJECT_CHANGED'});
 assert.equal(x.adapter.state.raw,null);assert.equal(x.adapter.getConfigBaseline(),null);assert.equal(x.adapter.state.saving,false);assert.equal(x.adapter.state.selectedMessageId,null);assert.equal(x.adapter.canWrite(),false);
});

import {renderSettingsView,bindSettingsEvents,resetSettingsDraft,hasSettingsDraft} from '../public/views/settings-view.js';

function settingsDom(adapter){adapter.setView('settings');
 const prior=globalThis.document,nodes=new Map();let focused=null;
 class Element{
  constructor(id=''){this.id=id;this.value='';this.checked=false;this.disabled=false;this.hidden=false;this.textContent='';this.options=[];this.listeners={};this.attributes=new Map();}
  setAttribute(key,value){this.attributes.set(key,String(value));}getAttribute(key){return this.attributes.get(key)??null;}removeAttribute(key){this.attributes.delete(key);}
  append(item){this.options.push(item);}remove(index){this.options.splice(index,1);}focus(){focused=this;}
  addEventListener(type,handler){(this.listeners[type]??=[]).push(handler);}
  async emit(type,target=this){for(const handler of this.listeners[type]??[])await handler({target,preventDefault(){}});}
 }
 for(const id of ['pref-project-name','pref-domain','pref-site-url','pref-signature','pref-audience','pref-language','pref-timezone','pref-custom-timezone','pref-confirmed','save-bar','save-bar-text','btn-save-prefs','btn-discard-prefs','btn-connect-mail','prefs-form','settings-feedback','pref-mailbox-desc','toast'])nodes.set(id,new Element(id));
 globalThis.document={getElementById:id=>nodes.get(id),createElement:()=>new Element()};
 resetSettingsDraft();const ctx={adapter,onRenderAll:()=>renderSettingsView({adapter}),onLanguageChanged:()=>renderSettingsView({adapter})};bindSettingsEvents(ctx);renderSettingsView(ctx);
 return {nodes,focused:()=>focused,restore(){resetSettingsDraft();if(prior===undefined)delete globalThis.document;else globalThis.document=prior;},change:async(id,value)=>{const input=nodes.get(id);if(id==='pref-confirmed')input.checked=value;else input.value=value;await nodes.get('prefs-form').emit('input',input);},click:id=>nodes.get(id).emit('click')};
}

test('设置实际模块延迟保存锁定控件，失败保留草稿，纠正输入清理错误，放弃回到原基线',async()=>{
 const x=adapterFixture();await x.adapter.refresh();const ui=settingsDom(x.adapter);
 try{
  await ui.change('pref-custom-timezone','invalid-zone');assert.equal(hasSettingsDraft(x.adapter),true);x.adapter.setView('tasks');assert.equal(hasSettingsDraft(x.adapter),true);x.adapter.setView('settings');const pending=deferred();x.answer(()=>pending.promise);const saving=ui.click('btn-save-prefs');
  for(const id of ['pref-timezone','pref-custom-timezone','pref-confirmed','btn-save-prefs','btn-discard-prefs'])assert.equal(ui.nodes.get(id).disabled,true,id);
  pending.resolve(response({code:'CONFIG_INVALID',errors:{timezone:'invalid'}},false));await saving;
  assert.equal(ui.nodes.get('pref-custom-timezone').value,'invalid-zone');assert.equal(ui.nodes.get('settings-feedback').getAttribute('role'),'alert');assert.equal(ui.nodes.get('pref-custom-timezone').getAttribute('aria-invalid'),'true');assert.equal(ui.focused(),ui.nodes.get('pref-custom-timezone'));
  assert.equal(ui.nodes.get('btn-discard-prefs').disabled,false);assert.equal(x.adapter.getConfigBaseline().version,1);
  await ui.change('pref-custom-timezone','US/Eastern');assert.equal(ui.nodes.get('settings-feedback').textContent,'');assert.equal(ui.nodes.get('pref-custom-timezone').getAttribute('aria-invalid'),null);
  await ui.click('btn-discard-prefs');assert.equal(ui.nodes.get('pref-custom-timezone').value,defaults().timezone);assert.equal(ui.nodes.get('save-bar').hidden,true);
 }finally{ui.restore();}
});

test('设置实际模块冲突后保留输入并禁保存，重读失败不解锁，成功重读保留草稿再保存回读',async()=>{
 const x=adapterFixture();await x.adapter.refresh();const ui=settingsDom(x.adapter);
 try{
  await ui.change('pref-custom-timezone','US/Eastern');await ui.change('pref-confirmed',true);
  x.answer(()=>response({code:'CONFIG_CONFLICT'},false));await ui.click('btn-save-prefs');assert.equal(ui.nodes.get('btn-save-prefs').disabled,true);assert.equal(ui.nodes.get('pref-custom-timezone').value,'US/Eastern');
  x.answer(()=>{throw Error('offline');});await assert.rejects(x.adapter.reloadBaseline());renderSettingsView({adapter:x.adapter});assert.equal(x.adapter.state.conflicted,true);assert.equal(ui.nodes.get('pref-custom-timezone').value,'US/Eastern');assert.equal(ui.nodes.get('settings-feedback').getAttribute('role'),'alert');
  const next={...defaults(),timezone:'Asia/Tokyo'};x.answer(()=>response(snapshot({config:next,configVersion:7})));await x.adapter.reloadBaseline();renderSettingsView({adapter:x.adapter});assert.equal(x.adapter.state.conflicted,false);assert.equal(ui.nodes.get('pref-custom-timezone').value,'US/Eastern');assert.equal(ui.nodes.get('pref-confirmed').checked,true);assert.equal(ui.nodes.get('btn-save-prefs').disabled,false);
  const saved={...next,timezone:'US/Eastern',confirmed:true};x.answer(path=>path==='/api/config'?response({config:saved,configVersion:8}):response(snapshot({config:saved,configVersion:8})));await ui.click('btn-save-prefs');
  assert.equal(ui.nodes.get('save-bar').hidden,true);assert.equal(ui.nodes.get('pref-custom-timezone').value,'US/Eastern');assert.equal(x.adapter.getConfigBaseline().version,8);assert.equal(ui.nodes.get('settings-feedback').getAttribute('role'),'status');
 }finally{ui.restore();}
});

test('配置写后读到并发外部新版本保持冲突，不能把别人的配置宣称本次成功',async()=>{
 const x=adapterFixture();await x.adapter.refresh();const config={...defaults(),timezone:'UTC'},external={...defaults(),timezone:'Asia/Tokyo'};
 x.answer(path=>path==='/api/config'?response({config,configVersion:2}):response(snapshot({config:external,configVersion:3})));
 await assert.rejects(x.adapter.saveProjectSettings({timezone:'UTC'}),{code:'CONFIG_CONFLICT'});assert.equal(x.adapter.state.conflicted,true);assert.equal(x.adapter.state.saving,false);
});

test('适配层四语原生指南不透出后台中文且保存外部摘要与投稿正文',async()=>{
 const x=adapterFixture(),externalSummary='Bitte senden Sie zwei Bilder.',pitch='Subject: Original pitch\nThis text stays unchanged.';
 x.answer(()=>response(snapshot({runControl:{controlledEnabled:true,effectiveEnabled:false},writing:{drafts:[{id:'missing-images',editorialName:'Redaktion',status:'pending_materials',action:'后台中文缺图指南',title:'Original title',body:pitch,missingMaterials:[]},{id:'ready-draft',editorialName:'Editor',status:'ready',action:'后台中文稿件指南',body:pitch,missingMaterials:[]}]},submission:{intents:[{id:'existing-intent',editorialName:'Editor',status:'unknown',reason:'后台中文意图指南'}]},replies:{threads:[{intentId:'reply-thread',editorialName:'Redaktion',messages:[{kind:'editorial_reply',summary:externalSummary}]}]}})));
 await x.adapter.refresh();
 for(const language of ['zh-CN','en','ja','de']){
  x.adapter.setLanguage(language);const project=x.adapter.currentProject();assert.equal(project.settingsLocked,true);
  const missing=project.messages.find(m=>m.id==='draft:missing-images'),ready=project.messages.find(m=>m.id==='draft:ready-draft'),intent=project.messages.find(m=>m.id==='intent:existing-intent');
  assert.equal(missing.summary,missing.status+' · '+x.adapter.text('restore_note'));
  assert.equal(ready.summary,ready.status+' · '+x.adapter.text('draft_guide'));
  assert.equal(intent.summary,intent.status+' · '+x.adapter.text('intent_guide'));
  assert.doesNotMatch([missing.summary,ready.summary,intent.summary].join('\n'),/后台中文/);
  assert.equal(project.messages.find(m=>m.id==='reply:reply-thread:0').summary,externalSummary);
  assert.equal(missing.pitch,'Original title\n\n'+pitch);assert.equal(ready.pitch,pitch);
 }
 x.adapter.setLanguage('zh-CN');
});

test('消息投影保留ISO瞬时供视图唯一格式化，不重新解析非美式本地日期',async()=>{
 const x=adapterFixture(),received='2026-12-03T04:05:06.000Z',created='2026-11-28T15:16:17.000Z',updated='2026-12-04T18:19:20.000Z',disposed='2026-12-05T21:22:23.000Z';
 const prior=Date.prototype.toLocaleString;
 Date.prototype.toLocaleString=function(){return '03/12/2026, 04:05:06';};
 try{
  x.answer(()=>response(snapshot({replies:{threads:[{intentId:'thread',editorialName:'Editor',messages:[{kind:'editorial_reply',summary:'Original summary',receivedAt:received}]}]},writing:{drafts:[{id:'draft',editorialName:'Editor',status:'ready',body:'Original body'}]},submission:{intents:[{id:'created',editorialName:'Editor',status:'unknown',createdAt:created},{id:'updated',editorialName:'Editor',status:'unknown',createdAt:created,updatedAt:updated}]},ledger:{runs:[{id:'round',market:'DE',updatedAt:updated,editorials:[{id:'editorial',name:'Editor',status:'temporary_skip',disposition:{createdAt:disposed},entries:[]}]}]}})));
  await x.adapter.refresh();const byId=new Map(x.adapter.currentProject().messages.map(m=>[m.id,m]));
  assert.equal(byId.get('reply:thread:0').time,received);assert.equal(byId.get('intent:created').time,created);assert.equal(byId.get('intent:updated').time,updated);assert.equal(byId.get('ledger:round:editorial').time,disposed);assert.equal(byId.get('draft:draft').time,null);
 }finally{Date.prototype.toLocaleString=prior;}
});

import {renderAssetsView} from '../public/views/assets-view.js';
import {getLang,setLang} from '../public/core/i18n.js';

// 仅提供渲染边界所需 DOM 原语，直接执行交付的资产页模块。
test('资产实际模块完整展示能力，来源全文只在默认关闭的原生详情中按四语标注',()=>{
 const priorDocument=globalThis.document,priorLang=getLang(),nodes=new Map();
 class Element{
  constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.className='';this.attributes=new Map();this.open=false;this.hidden=false;this.disabled=false;this._text='';}
  set textContent(value){this._text=String(value);this.children=[];}get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
  set innerHTML(_value){assert.fail('来源文本不能通过HTML解释');}
  append(...items){for(const item of items){item.parentElement=this;this.children.push(item);}}
  replaceChildren(...items){this.children=[];this._text='';this.append(...items);}
  setAttribute(key,value){this.attributes.set(key,String(value));}getAttribute(key){return this.attributes.get(key)??null;}
 }
 for(const id of ['library-profile-title', 'library-profile-summary', 'library-copy-actions', 'library-media-title', 'library-discovered-media', 'library-monitor', 'btn-version-history','sync-meta','btn-sync-site','assets-next-bar','asset-nudge','product-facts-grid','asset-gallery'])nodes.set(id,new Element());
 globalThis.document={getElementById:id=>nodes.get(id),createElement:tag=>new Element(tag),querySelectorAll:()=>[]};
 const source='官方页面完整原文：第一段。\nOriginal website text <img src="https://outside.test/pixel">。\n'+ '保留来源全文与换行，不截断或重写。'.repeat(80);
 const capabilities=['已核对能力一：完整保留事实与限定条件。','已核对能力二：<script>外部文本仅作为文字</script>。','已核对能力三：完整展示，不改写。'];
 const project={siteSynced:true,syncedAt:'',facts:{summary:source,capabilities:[...capabilities],scenarios:['场景原文'],languages:['English']},assets:[]};
 const adapter={state:{assetFilter:'all',trusted:true},canWrite:()=>true,currentProject:()=>project};
 const labels={'zh-CN':'官网来源原文',en:'Official website source text',ja:'公式サイトの出典原文',de:'Originaltext der offiziellen Website'};
 const all=root=>[root,...root.children.flatMap(all)];
 try{
  for(const [lang,label]of Object.entries(labels)){
   setLang(lang);renderAssetsView({adapter});const grid=nodes.get('product-facts-grid'),elements=all(grid);
   assert.equal(elements.some(element=>element.className==='fact-lead'),false);
   const capabilityList=grid.children[0].children.find(element=>element.tagName==='UL');assert.deepEqual(capabilityList.children.map(item=>item.textContent),capabilities);assert.ok(capabilityList.children.every(item=>item.tagName==='LI'));
   const details=elements.filter(element=>element.tagName==='DETAILS');assert.equal(details.length,1);assert.equal(details[0].open,false);assert.equal(details[0].getAttribute('open'),null);
   assert.equal(details[0].children[0].tagName,'SUMMARY');assert.equal(details[0].children[0].textContent,label);
   const original=details[0].children[1];assert.equal(original.tagName,'P');assert.equal(original.textContent,source);assert.equal(original.children.length,0);assert.equal(original.className,'preserve-lines');
   const containingSource=elements.filter(element=>element._text===source);assert.equal(containingSource.length,1);assert.equal(containingSource[0].parentElement,details[0]);
   assert.deepEqual(project.facts.capabilities,capabilities);assert.equal(project.facts.summary,source);
  }
  project.siteSynced=false;renderAssetsView({adapter});const unread=all(nodes.get('product-facts-grid'));assert.equal(unread.some(element=>element.tagName==='DETAILS'),false);assert.equal(unread.some(element=>element._text===source),false);assert.deepEqual(nodes.get('product-facts-grid').children[0].children.find(element=>element.tagName==='UL').children.map(item=>item.textContent),capabilities);
 }finally{setLang(priorLang);if(priorDocument===undefined)delete globalThis.document;else globalThis.document=priorDocument;}
});

test('身份拒绝统一清空项目，读取409必须保留身份错误',async()=>{
 const x=adapterFixture();await x.adapter.refresh();x.adapter.selectMessage('old');
 x.answer(()=>response({code:'PROJECT_MISMATCH'},false));
 await assert.rejects(x.adapter.refresh(),{code:'PROJECT_MISMATCH'});
 assert.equal(x.adapter.state.raw,null);assert.equal(x.adapter.getConfigBaseline(),null);
 assert.equal(x.adapter.state.lastSuccess,null);assert.equal(x.adapter.state.selectedMessageId,null);assert.equal(x.adapter.state.trusted,false);
});

function assertCleared(adapter){
 assert.equal(adapter.state.raw,null);assert.equal(adapter.getConfigBaseline(),null);assert.equal(adapter.state.lastSuccess,null);assert.equal(adapter.state.selectedMessageId,null);assert.equal(adapter.state.trusted,false);assert.equal(adapter.canWrite(),false);
 const project=adapter.currentProject();for(const key of ['messages','assets','tasks','materialHistory'])assert.deepEqual(project[key],[]);assert.equal(project.config,null);
}
test('四个消费路径都拒绝409及成功响应的错误项目身份，只有合法新读取恢复',async()=>{
 for(const mode of ['refresh','reload','post','readback'])for(const ok of [false,true]){
  const x=adapterFixture();await x.adapter.refresh();x.adapter.selectMessage('old');const epoch=x.adapter.state.projectEpoch;
  const bad=()=>response(ok?snapshot({projectId:'foreign'}):{code:'PROJECT_MISMATCH'},ok);
  x.answer(path=>mode==='readback'&&path==='/api/config'?response({config:{...defaults(),timezone:'UTC'},configVersion:2}):bad());
  const action=mode==='refresh'?()=>x.adapter.refresh():mode==='reload'?()=>x.adapter.reloadBaseline():()=>x.adapter.saveProjectSettings({timezone:'UTC'});
  await assert.rejects(action(),{code:'PROJECT_MISMATCH'});assertCleared(x.adapter);assert.ok(x.adapter.state.projectEpoch>epoch,mode);assert.equal(x.adapter.state.error.code,'PROJECT_MISMATCH');
  x.answer(()=>response(snapshot()));await x.adapter.reloadBaseline();assert.equal(x.adapter.canWrite(),true);
 }
});
test('旧读取成功或身份拒绝不能污染新读取，清除后的迟到读取不能恢复',async()=>{
 for(const oldResult of [()=>response(snapshot({configVersion:2})),()=>response({code:'PROJECT_MISMATCH'},false),()=>({ok:true,json:async()=>{throw Error('parse')}})]){
  const x=adapterFixture();await x.adapter.refresh();const late=deferred();x.answer(()=>late.promise);const old=x.adapter.refresh();const rejected=assert.rejects(old,{code:'READ_SUPERSEDED'});
  x.answer(()=>response(snapshot({configVersion:7})));await x.adapter.reloadBaseline();late.resolve(oldResult());await rejected;assert.equal(x.adapter.state.raw.configVersion,7);assert.equal(x.adapter.canWrite(),true);
 }
 const x=adapterFixture();await x.adapter.refresh();const late=deferred();x.answer(()=>late.promise);const old=x.adapter.refresh();const rejected=assert.rejects(old,{code:'PROJECT_CHANGED'});
 x.answer(()=>response({code:'PROJECT_MISMATCH'},false));await assert.rejects(x.adapter.reloadBaseline(),{code:'PROJECT_MISMATCH'});assertCleared(x.adapter);
 late.resolve(response(snapshot()));await rejected;assertCleared(x.adapter);
});
test('旧写成功和身份拒绝都不能清空或改写新项目',async()=>{
 for(const ok of [true,false]){
  const x=adapterFixture();await x.adapter.refresh();const late=deferred();x.answer(()=>late.promise);const old=x.adapter.saveProjectSettings({timezone:'UTC'});const rejected=assert.rejects(old,{code:'PROJECT_CHANGED'});
  x.location.href='http://127.0.0.1:4317/?projectId=new-project';x.adapter.currentProject();x.answer(()=>response(snapshot({projectId:'new-project',configVersion:8})));await x.adapter.refresh();
  late.resolve(response(ok?{projectId:'current-project',configVersion:2}:{code:'PROJECT_MISMATCH'},ok));await rejected;assert.equal(x.adapter.state.raw.projectId,'new-project');assert.equal(x.adapter.state.raw.configVersion,8);assert.equal(x.adapter.canWrite(),true);
 }
});
test('普通读取解析失败保留过期快照与基线但暂停写入',async()=>{
 const x=adapterFixture();await x.adapter.refresh();const raw=x.adapter.state.raw,baseline=x.adapter.getConfigBaseline();
 x.answer(()=>({ok:true,json:async()=>{throw Error('parse')}}));await assert.rejects(x.adapter.refresh(),{code:'READ_FAILED'});assert.equal(x.adapter.state.raw,raw);assert.deepEqual(x.adapter.getConfigBaseline(),baseline);assert.equal(x.adapter.state.trusted,true);assert.equal(x.adapter.canWrite(),false);
});
test('设置保存身份拒绝清掉草稿，迟到回调不覆盖新项目输入或反馈',async()=>{
  const x=adapterFixture();await x.adapter.refresh();const ui=settingsDom(x.adapter);
  try{
   await ui.change('pref-custom-timezone','old-draft');x.answer(()=>response({code:'PROJECT_MISMATCH'},false));await ui.click('btn-save-prefs');assertCleared(x.adapter);assert.equal(ui.nodes.get('pref-custom-timezone').value,'');assert.equal(ui.nodes.get('pref-timezone').options.some(option=>option.value==='old-draft'),false);assert.equal(ui.nodes.get('settings-feedback').textContent,'');assert.equal(ui.focused(),null);
   x.answer(()=>response(snapshot()));await x.adapter.reloadBaseline();renderSettingsView({adapter:x.adapter});assert.equal(ui.nodes.get('pref-custom-timezone').value,defaults().timezone);
   await ui.change('pref-custom-timezone','old-draft');const late=deferred();x.answer(()=>late.promise);const pending=ui.click('btn-save-prefs');
   x.location.href='http://127.0.0.1:4317/?projectId=new-project';x.adapter.currentProject();x.answer(()=>response(snapshot({projectId:'new-project',config:{...defaults(),timezone:'Asia/Tokyo'}})));await x.adapter.refresh();renderSettingsView({adapter:x.adapter});await ui.change('pref-custom-timezone','new-draft');
   late.resolve(response({code:'PROJECT_MISMATCH'},false));await pending;assert.equal(ui.nodes.get('pref-custom-timezone').value,'new-draft');assert.equal(ui.nodes.get('settings-feedback').textContent,'');assert.equal(ui.focused(),null);assert.equal(ui.nodes.get('toast').textContent,'');
  }finally{ui.restore();}
});

test('实际app刷新保持焦点及单请求，身份失效清空所有页面且不抢焦点',async()=>{
 const keys=['document','window','location','history','localStorage','fetch'],prior=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));const nodes=new Map(),windowListeners=new Map();
 class Element{
  constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.options=this.children;this.listeners={};this.attributes=new Map();this.dataset={};this.hidden=false;this.value='';this.checked=false;this.disabled=false;this._text='';this.classList={toggle(){},add(){},remove(){}};}
  set id(value){this._id=value;nodes.set(value,this);}get id(){return this._id;}
  set textContent(value){this._text=String(value);this.children.length=0;}get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
  append(...items){for(const item of items){item.parentElement=this;this.children.push(item);}}replaceChildren(...items){this.children.length=0;this._text='';this.append(...items);}remove(index){if(typeof index==='number')this.children.splice(index,1);else{const parent=this.parentElement;if(parent)parent.children.splice(parent.children.indexOf(this),1);}}before(){}focus(){doc.activeElement=this;}
  set disabled(value){this._disabled=Boolean(value);if(value&&globalThis.document?.activeElement===this)globalThis.document.activeElement=null;}get disabled(){return this._disabled;}
  setAttribute(k,v){this.attributes.set(k,String(v));}getAttribute(k){return this.attributes.get(k)??null;}removeAttribute(k){this.attributes.delete(k);}addEventListener(type,handler){(this.listeners[type]??=[]).push(handler);}querySelector(selector){return this.children.find(child=>child.tagName===selector.toUpperCase())??null;}querySelectorAll(){return [];}closest(){return null;}
  async emit(type,target=this){for(const handler of this.listeners[type]??[])await handler({target,preventDefault(){},stopPropagation(){}});}
 }
 const get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
 let reloadCount=0;const location={href:'http://127.0.0.1:4317/?projectId=current-project',hash:'#inbox',reload(){reloadCount++;}};
 const secret='OLD PROJECT BUSINESS';let fetchCount=0;let answer=()=>response(snapshot({replies:{threads:[{intentId:'thread',editorialName:secret,messages:[{kind:'editorial_reply',summary:secret}]}]},materials:{package:{pages:[{excerpt:secret}],capabilities:[{text:secret}],screenshots:[{id:'asset',purpose:secret}]}},config:{...defaults(),timezone:'OLD/TIMEZONE'}}));
 const doc={getElementById:get,createElement:tag=>new Element(tag),documentElement:{},querySelector:selector=>selector.startsWith('#')?get(selector.slice(1)):get(selector),querySelectorAll:()=>[],addEventListener(){}};
 const globals={document:doc,window:{location,addEventListener:(type,fn)=>windowListeners.set(type,fn)},location,history:{replaceState(){}},localStorage:{getItem:()=>null,setItem(){}},fetch:async()=>{fetchCount++;return answer();}};
 for(const [key,value]of Object.entries(globals))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 try{
  const success=answer;
  let attempts=0;
  answer=()=>{if(++attempts===1)throw Error('temporary offline');return success()};
  // The previous startup path attempted to render all tabs before its first GET.
  const lookup=doc.getElementById;
  doc.getElementById=id=>{if(id==='library-profile-title')throw Error('unavailable hidden panel');return lookup(id)};
  resetSettingsDraft();await import('../public/app.js?identity-dom-regression');await new Promise(resolve=>setImmediate(resolve));
  assert.equal(attempts,1);
  assert.equal(get('count-replies').textContent,'');
  assert.doesNotMatch(get('inbox-empty').textContent,/未知|Unknown/);
  assert.equal(get('refresh-state').hidden,false);
  await new Promise(resolve=>setTimeout(resolve,1100));
  assert.equal(attempts,2);doc.getElementById=lookup;
  answer=success;
  assert.match(get('message-detail').textContent,new RegExp(secret));
  assert.equal(get('reload-page').hidden,true);
  assert.equal(get('refresh-state').hidden,false);
  assert.equal(get('refresh-state').parentElement,get('.topbar-right'));
  assert.ok(get('refresh-state').getAttribute('aria-label'));
  assert.match(get('reload-page').textContent,/^(重新载入页面|Reload page|ページを再読み込み|Seite neu laden)$/);
  await get('reload-page').emit('click');assert.equal(reloadCount,1);
  const initialAnswer=answer,refresh=get('refresh-state');
  for(const outcome of ['success','failed']){
   const delayed=deferred();answer=()=>delayed.promise;const before=fetchCount;refresh.focus();const pending=refresh.emit('click');
   assert.equal(refresh.getAttribute('aria-disabled'),'true');assert.equal(refresh.disabled,false);assert.equal(doc.activeElement,refresh);
   await refresh.emit('click');await refresh.emit('click');assert.equal(fetchCount,before+1);
   if(outcome==='failed')delayed.reject(Error('offline'));else delayed.resolve(initialAnswer());await pending;
   assert.equal(doc.activeElement,refresh);assert.equal(refresh.getAttribute('aria-disabled'),'false');
   assert.equal(refresh.hidden,false);
   assert.equal(get('reload-page').hidden,outcome!=='failed');
   answer=initialAnswer;await refresh.emit('click');
  }
  const delayed=deferred();answer=()=>delayed.promise;refresh.focus();const pending=refresh.emit('click');location.hash='#tasks';windowListeners.get('hashchange')();const destination=doc.activeElement;assert.notEqual(destination,refresh);delayed.resolve(initialAnswer());await pending;assert.equal(doc.activeElement,destination);answer=initialAnswer;
  location.hash='#inbox';windowListeners.get('hashchange')();

  for(const view of ['tasks','assets','settings']){location.hash='#'+view;windowListeners.get('hashchange')();}
  assert.ok(get('tasks-list').children.length);assert.match(get('product-facts-grid').textContent,new RegExp(secret));assert.match(get('asset-gallery').textContent,new RegExp(secret));
  const input=get('pref-custom-timezone');input.id='pref-custom-timezone';input.value='OLD/DRAFT';await get('prefs-form').emit('input',input);
  await refresh.emit('click');assert.equal(input.value,'OLD/DRAFT');
  location.hash='#tasks';windowListeners.get('hashchange')();
  get('reload-page').focus();await get('reload-page').emit('click');
  assert.equal(reloadCount,1);assert.equal(get('modal-backdrop').hidden,false);assert.equal(get('read-status').inert,true);
  get('modal-body').children[1].onclick();assert.equal(reloadCount,1);assert.equal(get('pref-custom-timezone').value,'OLD/DRAFT');
  const blocked=()=>{
   let prevented=false;
   windowListeners.get('beforeunload')({preventDefault(){prevented=true}});
   return prevented;
  };
  assert.equal(blocked(),true);
  location.reload=()=>{reloadCount++;assert.equal(blocked(),false)};
  await get('reload-page').emit('click');get('modal-body').children[2].onclick();assert.equal(reloadCount,2);
  assert.equal(blocked(),true);
  assert.equal(get('pref-custom-timezone').value,'OLD/DRAFT');
  const {openModal,closeModal,showToast}=await import('../public/components/modal.js');
  const {enhanceSelect}=await import('../public/components/custom-select.js');
  openModal(secret,body=>{const text=new Element();text.textContent=secret;body.append(text);});closeModal();
  assert.equal(get('modal-title').textContent,'');assert.equal(get('modal-body').textContent,'');
  // 隐藏弹层也必须清理，不能依赖可见状态决定是否含有项目内容。
  get('modal-title').textContent=secret;get('modal-body').textContent=secret;
  const pendingRead=deferred();answer=()=>pendingRead.promise;const reloading=refresh.emit('click');
  const wrap=new Element(),timezone=get('pref-timezone');timezone.id='pref-timezone';timezone.closest=()=>wrap;wrap.append(timezone);enhanceSelect(timezone);await timezone._cselectTrigger.emit('click');
  assert.ok(wrap.children.some(child=>child.className==='cselect-menu'));assert.match(wrap.textContent,/OLD\/DRAFT/);showToast(secret);
  pendingRead.resolve(response({code:'PROJECT_MISMATCH'},false));await reloading;
  assert.equal(get('modal-title').textContent,'');assert.equal(get('modal-body').textContent,'');assert.equal(get('modal-backdrop').hidden,true);assert.equal(get('main').inert,false);assert.equal(get('.topbar').inert,false);assert.equal(get('toast').hidden,true);assert.equal(get('toast').textContent,'');assert.equal(wrap.children.some(child=>child.className==='cselect-menu'),false);assert.equal(timezone._cselectTrigger.getAttribute('aria-expanded'),'false');
  assert.equal(get('message-list').textContent,'');assert.equal(get('message-detail').textContent,'');assert.equal(get('tasks-list').children.some(child=>child.className?.startsWith('task-card')),false);assert.doesNotMatch(get('product-facts-grid').textContent,new RegExp(secret));assert.doesNotMatch(get('asset-gallery').textContent,new RegExp(secret));assert.equal(get('pref-custom-timezone').value,'');assert.equal(get('pref-timezone').options.some(option=>option.value==='OLD/DRAFT'),false);for(const id of ['btn-tasks-sync','btn-sync-site','btn-save-prefs'])assert.equal(get(id).disabled,true,id);assert.equal(get('read-status').getAttribute('role'),'alert');assert.match(get('read-message').textContent,/项目|project|Projekt|プロジェクト/i);assert.equal(get('save-bar').hidden,true);
 }finally{resetSettingsDraft();for(const [key,descriptor]of prior){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
});

test('同项目身份失效并恢复新epoch后，旧读取身份拒绝不能再次清空',async()=>{
 const x=adapterFixture();await x.adapter.refresh();const late=deferred();x.answer(()=>late.promise);const pending=x.adapter.refresh();const rejected=assert.rejects(pending,{code:'PROJECT_CHANGED'});
 x.answer(()=>response({code:'PROJECT_MISMATCH'},false));await assert.rejects(x.adapter.reloadBaseline(),{code:'PROJECT_MISMATCH'});x.answer(()=>response(snapshot({configVersion:9})));await x.adapter.reloadBaseline();
 late.resolve(response({code:'PROJECT_MISMATCH'},false));await rejected;assert.equal(x.adapter.state.raw.configVersion,9);assert.equal(x.adapter.state.error,null);assert.equal(x.adapter.canWrite(),true);
});
test('回到同项目的新epoch后，旧写成功、冲突和断网均不能释放新写锁或改新状态',async()=>{
 for(const outcome of ['success','conflict','offline']){
  const x=adapterFixture();await x.adapter.refresh();const oldPost=deferred();x.answer(()=>oldPost.promise);const old=x.adapter.saveProjectSettings({timezone:'UTC'});const rejected=assert.rejects(old,{code:'PROJECT_CHANGED'});
  x.location.href='http://127.0.0.1:4317/?projectId=other';x.adapter.currentProject();x.location.href='http://127.0.0.1:4317/?projectId=current-project';x.answer(()=>response(snapshot({configVersion:9})));await x.adapter.refresh();
  const newPost=deferred();x.answer(()=>newPost.promise);const current=x.adapter.saveProjectSettings({timezone:'Asia/Tokyo'});
  if(outcome==='offline')oldPost.reject(Error('offline'));else oldPost.resolve(response(outcome==='success'?{config:{...defaults(),timezone:'UTC'},configVersion:2}:{code:'CONFIG_CONFLICT'},outcome==='success'));
  await rejected;assert.equal(x.adapter.state.saving,true,outcome);assert.equal(x.adapter.state.conflicted,false);assert.equal(x.adapter.state.readFailed,false);assert.equal(x.adapter.state.error,null);assert.equal(x.adapter.getConfigBaseline().version,9);
  const config={...defaults(),timezone:'Asia/Tokyo'};x.answer(()=>response(snapshot({config,configVersion:10})));newPost.resolve(response({config,configVersion:10}));await current;assert.equal(x.adapter.state.saving,false);assert.equal(x.adapter.getConfigBaseline().version,10);
 }
});

test('POST与写后回读解析失败保留同项目输入基线及快照并禁写',async()=>{
 for(const mode of ['post','readback']){
  const x=adapterFixture();await x.adapter.refresh();const raw=x.adapter.state.raw,baseline=x.adapter.getConfigBaseline(),draft={timezone:'UTC'};
  x.answer(path=>mode==='readback'&&path==='/api/config'?response({config:{...defaults(),timezone:'UTC'},configVersion:2}):{ok:true,json:async()=>{throw Error('parse')}});
  await assert.rejects(x.adapter.saveProjectSettings(draft),{code:mode==='post'?'REQUEST_FAILED':'READBACK_FAILED'});assert.equal(x.adapter.state.raw,raw);assert.deepEqual(x.adapter.getConfigBaseline(),baseline);assert.deepEqual(draft,{timezone:'UTC'});assert.equal(x.adapter.state.trusted,true);assert.equal(x.adapter.state.readFailed,true);assert.equal(x.adapter.canWrite(),false);
 }
});

test('设置摘要仅列真实改动，草稿确认不会冒充已保存确认',async()=>{
 const x=adapterFixture();x.adapter.setLanguage('zh-CN');x.answer(()=>response(snapshot({runControl:{capabilities:{environment:'unsupported',state:'config_required',configConfirmed:false}}})));await x.adapter.refresh();const ui=settingsDom(x.adapter);
 try{
  await ui.change('pref-confirmed',true);const text=ui.nodes.get('save-bar-text').textContent;
  assert.doesNotMatch(text,/时区/);assert.match(text,/否 → 是/);assert.equal(ui.nodes.get('save-bar').hidden,false);assert.equal(ui.nodes.get('pref-mailbox-desc').textContent,'');
  await ui.change('pref-custom-timezone','Europe/Berlin');assert.match(ui.nodes.get('save-bar-text').textContent,/Europe\/Berlin/);assert.match(ui.nodes.get('save-bar-text').textContent,/否 → 是/);
  await ui.change('pref-confirmed',false);assert.doesNotMatch(ui.nodes.get('save-bar-text').textContent,/否 → 是/);
 }finally{ui.restore();}
});

test('产品请求绑定目标，错误产品回读清空可信数据且禁止写入',async()=>{
 const x=adapterFixture();x.location.href='http://127.0.0.1:4317/?projectId=current-project&productId=second';
 x.answer(()=>response(snapshot({productId:'second'})));await x.adapter.refresh();
 assert.equal(x.requests.at(-1).options.headers['x-product-id'],'second');
 x.answer(()=>response(snapshot({productId:'default'})));await assert.rejects(x.adapter.refresh(),{code:'PROJECT_MISMATCH'});
 assert.equal(x.adapter.state.raw,null);assert.equal(x.adapter.canWrite(),false);
});

const settingsProduct=()=>({id:'default',name:'Initial product',domain:'Tools',siteUrl:'https://example.com',audience:'Teams',signature:'Product team',version:3});
test('设置五项产品资料直接保存产品版本，不误写运行配置',async()=>{
 const x=adapterFixture();let product=settingsProduct();
 x.answer(path=>response(snapshot({productId:'default',products:[product]})));await x.adapter.refresh();const ui=settingsDom(x.adapter);
 try{
  const patch={name:'New product',domain:'Productivity',siteUrl:'https://example.org',audience:'Design teams',signature:'New team'};
  for(const [id,key]of [['pref-project-name','name'],['pref-domain','domain'],['pref-site-url','siteUrl'],['pref-audience','audience'],['pref-signature','signature']]){assert.equal(ui.nodes.get(id).disabled,false);await ui.change(id,patch[key]);}
  assert.equal(hasSettingsDraft(x.adapter),true);
  x.answer((path,options)=>{if(path==='/api/products/update'){assert.deepEqual(JSON.parse(options.body),{...patch,expectedVersion:3});product={...product,...patch,version:4};return response({product})}return response(snapshot({productId:'default',products:[product]}))});
  await ui.click('btn-save-prefs');
  assert.equal(x.requests.filter(r=>r.path==='/api/products/update').length,1);assert.equal(x.requests.filter(r=>r.path==='/api/config').length,0);assert.equal(ui.nodes.get('save-bar').hidden,true);assert.equal(hasSettingsDraft(x.adapter),false);
 }finally{ui.restore();}
});

test('设置产品版本冲突保留五项草稿与反馈',async()=>{
 const x=adapterFixture();const product=settingsProduct();
 x.answer(()=>response(snapshot({productId:'default',products:[product]})));await x.adapter.refresh();const ui=settingsDom(x.adapter);
 try{
  await ui.change('pref-project-name','Unsaved name');await ui.change('pref-audience','Unsaved audience');
  x.answer(path=>path==='/api/products/update'?response({code:'PRODUCT_CONFLICT'},false):response(snapshot({productId:'default',products:[{...product,version:4}]})));
  await ui.click('btn-save-prefs');
  assert.equal(ui.nodes.get('pref-project-name').value,'Unsaved name');assert.equal(ui.nodes.get('pref-audience').value,'Unsaved audience');assert.equal(ui.nodes.get('settings-feedback').getAttribute('role'),'alert');assert.equal(hasSettingsDraft(x.adapter),true);assert.equal(x.requests.filter(r=>r.path==='/api/config').length,0);
 }finally{ui.restore();}
});

test('同时修改产品与运行设置时，先保存产品再保存完整运行配置',async()=>{
 const x=adapterFixture();let product=settingsProduct(),config=defaults(),configVersion=1;
 x.answer(()=>response(snapshot({productId:'default',products:[product],config,configVersion})));await x.adapter.refresh();const ui=settingsDom(x.adapter);
 try{
  await ui.change('pref-project-name','Updated name');await ui.change('pref-custom-timezone','Asia/Tokyo');await ui.change('pref-confirmed',true);
  x.answer((path,options)=>{
   if(path==='/api/products/update'){const body=JSON.parse(options.body);assert.equal(body.expectedVersion,3);product={...product,...body,version:4};delete product.expectedVersion;return response({product})}
   if(path==='/api/config'){const body=JSON.parse(options.body);assert.equal(body.expectedVersion,1);assert.equal(body.config.timezone,'Asia/Tokyo');assert.equal(body.config.confirmed,true);assert.equal(body.config.dailyCalls,defaults().dailyCalls);config=body.config;configVersion=2;return response({config,configVersion})}
   return response(snapshot({productId:'default',products:[product],config,configVersion}));
  });
  await ui.click('btn-save-prefs');
  assert.deepEqual(x.requests.filter(r=>r.options?.method==='POST').map(r=>r.path),['/api/products/update','/api/config']);assert.equal(ui.nodes.get('save-bar').hidden,true);assert.equal(hasSettingsDraft(x.adapter),false);
 }finally{ui.restore();}
});

test('产品保存期间冻结同一设置表单，独立的素材上传可继续',async()=>{
 const x=adapterFixture(),post=deferred();let product=settingsProduct();
 x.answer(path=>path==='/api/products/update'?post.promise:response(snapshot({productId:'default',products:[product]})));
 await x.adapter.refresh();const ui=settingsDom(x.adapter);
 try{
  await ui.change('pref-project-name','New name');
  const save=ui.click('btn-save-prefs');
  for(const id of ['pref-project-name','pref-timezone','pref-custom-timezone','pref-confirmed','btn-save-prefs','btn-discard-prefs'])assert.equal(ui.nodes.get(id).disabled,true,id);
  assert.equal(x.adapter.canWrite('/api/library/upload'),true);
  await ui.click('btn-discard-prefs');
  assert.equal(hasSettingsDraft(x.adapter),true);
  product={...product,name:'New name',version:4};
  post.resolve(response({product}));await save;
  assert.equal(x.requests.filter(r=>r.path==='/api/config').length,0);
  assert.equal(ui.nodes.get('pref-project-name').value,'New name');
  assert.equal(ui.nodes.get('pref-timezone').disabled,false);
 }finally{ui.restore()}
});

test('settings with no time-zone widgets preserve the ledger zone and language changes never save configuration',async()=>{
 const x=adapterFixture();let config={...defaults(),timezone:'America/New_York'},version=1;
 x.answer(()=>response(snapshot({config,configVersion:version})));await x.adapter.refresh();
 const ui=settingsDom(x.adapter);
 try{
  ui.nodes.delete('pref-timezone');ui.nodes.delete('pref-custom-timezone');
  renderSettingsView({adapter:x.adapter});
  const language=ui.nodes.get('pref-language');language.value='fr';await language.emit('change');
  assert.equal(getLang(),'fr');assert.equal(hasSettingsDraft(x.adapter),false);
  assert.equal(x.requests.some(r=>r.options?.method==='POST'),false);
  await ui.change('pref-confirmed',true);
  x.answer((path,options)=>{
   if(path==='/api/config'){config=JSON.parse(options.body).config;version++;return response({config,configVersion:version})}
   return response(snapshot({config,configVersion:version}));
  });
  await ui.click('btn-save-prefs');
  assert.equal(config.timezone,'America/New_York');assert.equal(config.confirmed,true);
 }finally{setLang('zh-CN');ui.restore()}
});

test('initial request and body timeouts release loading and discard late responses',async()=>{
 for(const phase of ['request','body']){
  const late=deferred();let signal,attempts=0;
  const adapter=createWorkbenchAdapter({location:{href:'http://localhost/?projectId=current-project'},storage:null,readTimeoutMs:20,
   fetch:(_path,options)=>{
    if(++attempts>1)return response(snapshot({configVersion:3}));
    signal=options.signal;
    return phase==='request'?late.promise:{ok:true,json:()=>late.promise};
   }});
  await assert.rejects(adapter.refresh(),{code:'READ_TIMEOUT'});
  assert.ok(signal.aborted);assert.equal(adapter.state.loading,false);assert.equal(adapter.state.trusted,false);
  await adapter.refresh();assert.equal(adapter.state.raw.configVersion,3);
  late.resolve(phase==='request'?response(snapshot()):snapshot());
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(adapter.state.raw.configVersion,3);assert.equal(adapter.state.readFailed,false);
 }
});

test('a timed out readback preserves the saved baseline and never repeats the write',async()=>{
 let posts=0,reads=0;
 const adapter=createWorkbenchAdapter({location:{href:'http://localhost/?projectId=current-project'},storage:null,readTimeoutMs:20,
  fetch:async(_path,options)=>{
   if(options.method==='POST'){posts++;return response({config:{...defaults(),timezone:'UTC'},configVersion:2})}
   if(++reads===1)return response(snapshot());
   return new Promise(()=>{});
  }});
 await adapter.refresh();
 const raw=adapter.state.raw,baseline=adapter.getConfigBaseline();
 await assert.rejects(adapter.saveProjectSettings({timezone:'UTC'}),{code:'READBACK_FAILED'});
 assert.equal(posts,1);assert.equal(reads,2);
 assert.equal(adapter.state.raw,raw);assert.deepEqual(adapter.getConfigBaseline(),baseline);
 assert.equal(adapter.state.readFailed,true);assert.equal(adapter.state.saving,false);assert.equal(adapter.canWrite(),false);
});

test('runtime allowance keeps four edits on invalid save and saves against the current configuration version',async()=>{
 const x=adapterFixture();let config={...defaults(),timezone:'Asia/Shanghai'},version=1;
 x.answer(()=>response(snapshot({config,configVersion:version})));await x.adapter.refresh();
 const ui=settingsDom(x.adapter);
 try{
  const Element=ui.nodes.get('pref-confirmed').constructor;
  for(const key of ['dailyCalls','runCalls','searchRequests','searchSeconds'])ui.nodes.set('pref-'+key,new Element('pref-'+key));
  await ui.change('pref-dailyCalls','200');await ui.change('pref-runCalls','50');await ui.change('pref-searchRequests','12');await ui.change('pref-searchSeconds','0');
  assert.equal(hasSettingsDraft(x.adapter),true);
  await ui.click('btn-save-prefs');
  assert.equal(x.requests.filter(r=>r.options?.method==='POST').length,0);
  assert.match(ui.nodes.get('settings-feedback').textContent,/86400/);
  await ui.change('pref-searchSeconds','900');
  x.answer((path,options)=>{
   if(path==='/api/config'){const body=JSON.parse(options.body);assert.equal(body.expectedVersion,1);config=body.config;version++;return response({config,configVersion:version})}
   return response(snapshot({config,configVersion:version}));
  });
  await ui.click('btn-save-prefs');
  assert.deepEqual([config.dailyCalls,config.runCalls,config.searchRequests,config.searchSeconds],[200,50,12,900]);
  assert.equal(config.timezone,'Asia/Shanghai');
  assert.equal(hasSettingsDraft(x.adapter),false);
 }finally{ui.restore()}
});
