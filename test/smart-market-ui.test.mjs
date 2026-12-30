import test from 'node:test';
import assert from 'node:assert/strict';
import {renderTasksView,renderMarketProgress,workbenchTaskText,hasLiveInputDraft} from '../public/views/tasks-view.js';
import {setLang} from '../public/core/i18n.js';
class Element{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.attributes={};this.value='';this.dataset={};this.className='';this.isConnected=true;this.hidden=false;}
 append(...nodes){for(const n of nodes){if(typeof n==='string'){const text=new Element('span');text.textContent=n;this.children.push(text)}else this.children.push(n)}}
 replaceChildren(...nodes){this.children=[];this._text='';this.append(...nodes)}
 set textContent(value){this._text=String(value);this.children=[]}get textContent(){return (this._text??'')+this.children.map(n=>n.textContent).join(' ')}
 setAttribute(k,v){this.attributes[k]=String(v)}getAttribute(k){return this.attributes[k]}
 focus(){} reportValidity(){return true}
}
const walk=n=>[n,...n.children.flatMap(walk)];
function fixture(){
 const previous=globalThis.document,nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)};
 globalThis.document={createElement:tag=>new Element(tag),createTextNode:text=>{const n=new Element('span');n.textContent=text;return n},getElementById:node};
 const project={productId:'test-smart',name:'Example',tasks:[],live:{version:3,catalog:[{code:'JP',language:'ja',region:'Asia'},{code:'DE',language:'de',region:'Europe'},{code:'AQ',language:null,region:'Antarctica'}],candidates:[],schedule:{enabled:false}}};
 const calls=[],adapter={state:{currentProjectId:'smart',projectEpoch:Math.random(),currentView:'tasks',trusted:true},currentProject:()=>project,canWrite:()=>true,text:x=>x,errorText:e=>e.message,liveAction:async(...args)=>{calls.push(args)}};
 const ctx={adapter,onNavigate(){},onRenderAll(){renderTasksView(ctx)}};ctx.onRenderAll();
 const root=()=>node('tasks-list');return {project,calls,adapter,ctx,root,find:fn=>walk(root()).find(fn),all:fn=>walk(root()).filter(fn),close(){globalThis.document=previous;setLang('zh-CN')}};
}
test('default Auto sends strategy without keywords and progress does not rebuild edited input',async()=>{
 const x=fixture();try{
  const form=x.find(n=>n.tagName==='form'),brief=x.find(n=>n.maxLength===500);
  assert.match(brief.placeholder,/填写希望/);assert.equal(brief.value,'');
  brief.value='Developer publications';brief.oninput();
  assert.equal(hasLiveInputDraft(x.adapter),true);
  x.adapter.liveAction=async(action,payload,progress)=>{x.calls.push([action,payload]);progress({status:'running',items:[{market:'JP',status:'running',query:'開発者向け',reason:'Audience match'}]});assert.equal(x.find(n=>n.maxLength===500),brief)};
  await form.onsubmit({preventDefault(){}});await Promise.resolve();
  assert.deepEqual(x.calls[0],['search',{quality:{preference:'auto',types:[]},mode:'auto',markets:[],exclude:[],brief:'Developer publications',expectedVersion:3}]);
  assert.equal(hasLiveInputDraft(x.adapter),false);
 }finally{x.close()}
});
test('legacy saved groups have no controls in any market mode',()=>{
 const x=fixture();try{
  x.project.live.groups=[{name:'Launch',markets:['JP']}];x.ctx.onRenderAll();
  for(const label of ['AI 自动匹配','仅指定国家','指定国家 + AI 拓展']){
   x.find(n=>n.textContent===label).onclick();
   assert.equal(x.find(n=>n.getAttribute('aria-label')==='国家组合'||n.placeholder==='组合名称'||n.textContent==='保存组合'),undefined);
   assert.doesNotMatch(x.root().textContent,/使用已保存组合|Launch/);
  }
 }finally{x.close()}
});
test('manual selection excludes unsupported countries, enforces exclusions and keeps the market picker usable',async()=>{
 const x=fixture();try{
  x.find(n=>n.textContent==='仅指定国家').onclick();
  const include=x.find(n=>n.getAttribute('aria-label')==='选择 日本');include.onchange();
  const exclude=x.find(n=>n.getAttribute('aria-label')==='排除 日本');exclude.onchange();
  assert.equal(include.checked,false);assert.equal(exclude.checked,true);
  include.onchange();assert.equal(exclude.checked,false);
  assert.equal(x.find(n=>n.getAttribute('aria-label')==='选择 南极洲').disabled,true);
 }finally{x.close()}
});
test('legacy daily task pauses without converting its old query to an AI strategy',async()=>{
 const x=fixture();try{
  x.project.live.schedule={enabled:true,query:'old query',market:'JP',time:'08:00'};x.ctx.onRenderAll();
  await x.find(n=>n.textContent==='暂停每日发现').onclick();await Promise.resolve();
  assert.deepEqual(x.calls[0].slice(0,2),['pause',{expectedVersion:3}]);
  assert.equal(x.project.live.schedule.query,'old query');
  assert.doesNotMatch(x.root().textContent,/old query/);
  assert.match(x.root().textContent,/沿用原时区/);
 }finally{x.close()}
});
test('four languages show explicit source, market progress, reasons and failures',()=>{
 const x=fixture();try{
  const headings=new Set();for(const lang of ['zh-CN','en','ja','de']){setLang(lang);x.ctx.onRenderAll();assert.doesNotMatch(x.root().textContent,/MAH_PENDING/);assert.doesNotMatch(x.root().textContent,/根据产品公开资料寻找/);const container=new Element();renderMarketProgress(container,{status:'partial',basis:'website',error:'NO_NEW_QUERY',added:2,items:[{market:'JP',query:'Original Japanese query',reason:'Original reason',status:'empty',added:0}]});assert.match(container.textContent,/Original Japanese query/);assert.match(container.textContent,/Original reason/);headings.add(container.children[0].textContent)}assert.equal(headings.size,4);
 }finally{x.close()}
});

test('strategy edits can be saved without triggering discovery or exposing duplicate schedule controls',async()=>{
 const x=fixture();try{
  x.project.live.schedule={enabled:true,mode:'auto',time:'09:00',timeMode:'market'};x.ctx.onRenderAll();
  assert.equal(x.find(n=>n.type==='time'),undefined);
  const saveBtn=()=>x.find(n=>n.id==='live-strategy-save');
  assert.equal(saveBtn().hidden,true);
  const brief=x.find(n=>n.maxLength===500);brief.value='Focus on technical podcasts';brief.oninput();
  assert.equal(hasLiveInputDraft(x.adapter),true);
  assert.equal(saveBtn().hidden,false);
  await saveBtn().onclick();await Promise.resolve();
  assert.equal(x.calls[0][0],'strategy');
  assert.equal(x.calls[0][1].brief,'Focus on technical podcasts');
  assert.equal(x.calls[0][1].mode,'auto');
 }finally{x.close()}
});

test('market failures disclose cause and retry attempts',()=>{
 const x=fixture();try{const container=new Element();renderMarketProgress(container,{status:'partial',items:[{market:'JP',status:'failed',error:'timeout',attempts:2}]});assert.match(container.textContent,/搜索超时/);assert.match(container.textContent,/已尝试 2/)}finally{x.close()}
});
test('candidate market filter and pagination reset for another product',()=>{
 const x=fixture();try{
  x.project.live.candidates=Array.from({length:45},(_,i)=>({id:String(i),name:'Publisher '+i,url:'https://example.org',sourceUrl:'https://example.org/article',status:'pending',version:1,markets:[i<25?'JP':'DE']}));x.ctx.onRenderAll();
  const candidates=()=>x.all(n=>n.className==='live-candidate');assert.equal(candidates().length,8);assert.match(candidates()[0].children[0].textContent,/日本/);
  x.find(n=>n.className==='btn-secondary smart-load-more').onclick();assert.equal(candidates().length,16);
  const filter=x.find(n=>n.getAttribute('aria-label')==='筛选市场');filter.value='DE';filter.onchange();assert.equal(candidates().length,8);assert.match(candidates()[0].children[0].textContent,/德国/);
  x.project.productId='another';x.ctx.onRenderAll();assert.equal(x.find(n=>n.getAttribute('aria-label')==='筛选市场').value,'all');assert.equal(candidates().length,8);
 }finally{x.close()}
});
test('country controls suppress Enter search and keep saved strategy independent of unsaved edits',()=>{
 const x=fixture();try{
  x.project.live.schedule={enabled:true,mode:'manual',markets:['JP'],exclude:['DE'],brief:'Saved requirements',time:'08:30',timeMode:'market'};x.ctx.onRenderAll();
  assert.equal(x.find(n=>n.maxLength===500).value,'Saved requirements');
  const brief=x.find(n=>n.maxLength===500);brief.value='Unsaved requirements';brief.oninput();assert.equal(x.project.live.schedule.brief,'Saved requirements');
  let prevented=0;x.find(n=>n.type==='search').onkeydown({key:'Enter',preventDefault(){prevented++}});assert.equal(prevented,1);
  x.find(n=>n.textContent==='AI 自动匹配').onclick();assert.equal(x.find(n=>n.textContent==='加入地区').disabled,true);
 }finally{x.close()}
});

test('merged publications retain independently verifiable article links and queries per country',()=>{
 const x=fixture();try{
  x.project.live.candidates=[{id:'merged',version:1,name:'Publisher',url:'https://pub.example',market:'JP',markets:['JP','DE'],status:'pending',title:'日本記事',query:'調査',sourceUrl:'https://news.google.com/rss/articles/a',observations:[{market:'DE',title:'Artikel',query:'Softwaretest',sourceUrl:'https://news.google.com/rss/articles/b'}]}];
  x.ctx.onRenderAll();
  assert.match(x.root().textContent,/調査/);assert.match(x.root().textContent,/Softwaretest/);
  assert.equal(x.find(n=>n.textContent==='Artikel'&&n.tagName==='a').href,'https://news.google.com/rss/articles/b');
 }finally{x.close()}
});

test('channel quality preference and types are included in explicit search strategy',async()=>{
 const x=fixture();try{
  const preference=x.find(n=>n.getAttribute('data-ui-key')==='preference:free');preference.checked=true;preference.onchange();
  const type=x.find(n=>n.getAttribute('aria-label')==='技术社区');type.checked=true;type.onchange();
  await x.find(n=>n.tagName==='form').onsubmit({preventDefault(){}});await Promise.resolve();
  assert.deepEqual(x.calls[0][1].quality,{preference:'free',types:['community']});
 }finally{x.close()}
});
test('recommendations retain original candidates and show evidence without unsafe links',()=>{
 const x=fixture();try{
  const candidate=id=>({id,name:'Channel '+id,url:'https://example.org',sourceUrl:'https://example.org/article',status:'pending',version:1,market:'GLOBAL'});
  x.project.live.candidates=[candidate('a'),{...candidate('b'),quality:{type:'directory',score:72,points:{product:20,audience:22},reason:'Relevant public coverage',provider:'platform',kind:'listing',fee:'unknown',login:'unknown',text:'<script>untrusted evidence</script>',url:'javascript:alert(1)',entryUrl:'https://example.org/submit',feeQuote:'No public pricing statement',loginQuote:'Login conditions not stated',requirements:'A product description'}}];
  x.project.live.recommendations=['b'];x.ctx.onRenderAll();
  assert.equal(x.all(n=>n.className==='live-candidate').length,2);assert.match(x.root().textContent,/全球/);assert.match(x.root().textContent,/匹配 72/);
  const toggle=x.find(n=>n.tagName==='button'&&n.textContent==='推荐 · 1');toggle.onclick();
  assert.equal(x.all(n=>n.className==='live-candidate').length,1);assert.match(x.root().textContent,/Relevant public coverage/);assert.match(x.root().textContent,/<script>untrusted evidence<\/script>/);
  assert.equal(x.all(n=>n.tagName==='a').some(n=>n.href?.startsWith('javascript:')),false);
  assert.ok(x.find(n=>n.textContent==='保存跟进'));assert.match(x.root().textContent,/费用 未知/);
 }finally{x.close()}
});
test('screening progress is localized and displays verification and scoring counts',()=>{
 const x=fixture();try{const headers=new Set();for(const lang of ['zh-CN','en','ja','de']){setLang(lang);const container=new Element();renderMarketProgress(container,{status:'running',screen:{community:'completed',platforms:3,failed:1,checked:8,scored:5,status:'running'}});headers.add(container.textContent);for(const value of ['3','1','8','5'])assert.match(container.textContent,new RegExp(value));assert.doesNotMatch(container.textContent,/undefined/)}assert.equal(headers.size,4)}finally{x.close()}
});

test('distribution page mounts outreach summary even without any candidates',()=>{
 const x=fixture();try{
  x.project.mail={threads:[],outreach:{drafts:[],jobs:[],outcomes:[],stats:{sent:0}}};
  x.ctx.onRenderAll();
  assert.ok(x.find(n=>n.className==='outreach-summary'));
  assert.match(x.root().textContent,/审阅邮件与发信（0）/);
  assert.doesNotMatch(x.root().textContent,/已接受 0/);
  assert.match(x.root().textContent,/自动为达标渠道写稿并完成独立审稿/);
  assert.ok(x.root().textContent.indexOf('审阅邮件与发信')<x.root().textContent.indexOf('候选渠道 · 0'));
 }finally{x.close()}
});

test('MAH pending results remain visible without exposing task references',()=>{
 const x=fixture();try{
  for(const lang of ['zh-CN','en','ja','de']){
   setLang(lang);
   x.project.live.aiTasks=[
    {id:'PRIVATE_TASK_ID',kind:'brief',status:'running',at:'2026-12-15T00:00:00Z'},
    {id:'PRIVATE_TASK_ID_2',kind:'score',status:'queued',at:'2026-12-15T01:00:00Z'},
    {kind:'outreach',status:'completed',at:'2026-12-15T02:00:00Z'}
   ];
   x.ctx.onRenderAll();
   assert.doesNotMatch(x.root().textContent,/PRIVATE_TASK_ID/);
   assert.doesNotMatch(x.root().textContent,/MAH_PENDING/);
   const container=new Element();
   renderMarketProgress(container,{status:'partial',error:'MAH_PENDING',screen:{status:'pending',community:'completed'}});
   assert.doesNotMatch(container.textContent,/MAH/);
   assert.doesNotMatch(container.textContent,/MAH_PENDING|pending/);
  }
  setLang('zh-CN');x.ctx.onRenderAll();
  assert.match(x.root().textContent,/渠道评分 · 排队中/);
  assert.match(x.root().textContent,/官网整理/);
 }finally{x.close()}
});

test('workbench progress describes all pending work and leaves ready results available',()=>{
 const live={marketStatus:'running',aiTasks:[{kind:'market',status:'queued',at:'2'},{kind:'market',status:'running',at:'1'},{kind:'outreach',status:'ready',candidateId:'one',at:'3'},{kind:'brief',status:'waiting',at:'4'}]};
 setLang('zh-CN');
 const text=workbenchTaskText(live);
 assert.match(text,/官网整理 · 等待回执/);assert.match(text,/投稿写稿 · 已完成，继续操作取回结果/);
 assert.match(text,/市场规划 · 排队中/);assert.doesNotMatch(text,/市场规划 · 执行中|渠道发现/);
 const x=fixture();try{
  x.project.live.aiTasks=[{kind:'score',status:'running'}];x.ctx.onRenderAll();
  const form=x.find(n=>n.tagName==='form');
  form.onsubmit({preventDefault(){}});assert.equal(x.calls.length,0);
  x.project.live.aiTasks=[{kind:'score',status:'ready'}];x.ctx.onRenderAll();
  assert.equal(x.find(n=>n.id==='live-discover-submit').disabled,false);
 }finally{x.close()}
});
test('workbench status covers collection before a task exists and actionable terminal website states',()=>{
 setLang('zh-CN');
 assert.equal(workbenchTaskText(undefined),'');
 assert.match(workbenchTaskText(undefined,{collecting:true}),/官网整理 · 采集中/);
 assert.match(workbenchTaskText(null,{briefStatus:'review'}),/产品与素材/);
 assert.match(workbenchTaskText({}, {briefStatus:'failed'}),/重试/);
 assert.equal(workbenchTaskText({},{}),'');
});


test('discovery respects its own pending request while unrelated work remains interactive',async()=>{
 const x=fixture();try{
  let blocked='/api/live/search';
  x.adapter.canWrite=(path)=>path!==blocked;
  x.adapter.state.saving=true;
  x.ctx.onRenderAll();
  assert.equal(x.find(n=>n.id==='live-discover-submit').disabled,true);
  const form=x.find(n=>n.tagName==='form');
  form.onsubmit({preventDefault(){}});assert.equal(x.calls.length,0);
  const brief=x.find(n=>n.maxLength===500);brief.value='Edited brief';brief.oninput();
  assert.equal(x.find(n=>n.id==='live-strategy-save').disabled,false);
  blocked='/api/library/upload';x.ctx.onRenderAll();
  assert.equal(x.find(n=>n.id==='live-discover-submit').disabled,false);
  await x.find(n=>n.tagName==='form').onsubmit({preventDefault(){}});
  assert.equal(x.calls.length,1);
 }finally{x.close()}
});

test('unchanged discovery controls and reverted edits do not block page updates',()=>{
 const x=fixture();try{
  const dirty=()=>hasLiveInputDraft(x.adapter);
  const click=label=>x.find(n=>n.textContent===label).onclick();
  click('AI 自动匹配');assert.equal(dirty(),false);
  click('指定国家 + AI 拓展');assert.equal(dirty(),true);
  click('AI 自动匹配');assert.equal(dirty(),false);
  const brief=x.find(n=>n.maxLength===500);
  brief.value=' ';brief.oninput();assert.equal(dirty(),true);
  brief.value='';brief.oninput();assert.equal(dirty(),false);
  click('仅指定国家');x.ctx.onRenderAll();assert.equal(dirty(),true);
  click('撤销未保存的设置');assert.equal(dirty(),false);
  assert.equal(x.find(n=>n.textContent==='AI 自动匹配').getAttribute('aria-pressed'),'true');
  assert.deepEqual(x.calls,[]);
 }finally{x.close()}
});

test('changing country order does not count as an edit and a later draft survives search',async()=>{
 const x=fixture();try{
  x.project.live.strategy={mode:'manual',markets:['JP','DE'],exclude:[],brief:'Initial'};x.ctx.onRenderAll();
  const toggle=x.find(n=>n.getAttribute('aria-label')==='选择 日本');
  toggle.onchange();assert.equal(hasLiveInputDraft(x.adapter),true);
  toggle.onchange();assert.equal(hasLiveInputDraft(x.adapter),false);
  const gate=Promise.withResolvers();x.adapter.liveAction=()=>gate.promise;
  const brief=x.find(n=>n.maxLength===500);
  brief.value='Submitted';brief.oninput();
  x.find(n=>n.tagName==='form').onsubmit({preventDefault(){}});
  brief.value='Initial';brief.oninput();
  gate.resolve();await gate.promise;await Promise.resolve();
  assert.equal(hasLiveInputDraft(x.adapter),true);
  const latest=x.find(n=>n.maxLength===500);assert.equal(latest.value,'Initial');
  latest.value='Submitted';latest.oninput();assert.equal(hasLiveInputDraft(x.adapter),false);
 }finally{x.close()}
});

test('candidate next action follows delivery and profile state while secondary editing stays available',()=>{
 const x=fixture();try{
  const {project,ctx}=x;
  project.live.candidates=[{id:'lead',version:1,name:'Publisher',url:'https://pub.example',market:'JP',status:'pending'}];
  project.mail={enabled:false,threads:[],outreach:{drafts:[],jobs:[],stats:{}}};
  const primary=()=>x.find(n=>n.className==='btn-primary candidate-primary');
  let route='';
  ctx.reviewProfile=()=>{route='review'};ctx.openMailThread=id=>{route=id};
  ctx.onRenderAll();assert.equal(primary().textContent,'核对产品档案');primary().onclick();assert.equal(route,'review');
  assert.ok(x.find(n=>n.className==='candidate-more'));
  project.library={site:{version:2},approved:{sourceVersion:2}};
  ctx.onRenderAll();assert.equal(primary().textContent,'准备稿件');
  project.live.aiTasks=[{kind:'outreach',candidateId:'lead',status:'queued'}];
  ctx.onRenderAll();assert.equal(primary().disabled,true);assert.equal(primary().textContent,'正在处理，请稍候');
  project.live.aiTasks=[];project.mail.outreach.drafts=[{candidateId:'lead',version:1,text:'Draft'}];
  ctx.onRenderAll();assert.equal(primary().textContent,'审核稿件');
  project.mail.outreach.jobs=[{candidateId:'lead',status:'queued'}];ctx.onRenderAll();assert.equal(primary().disabled,true);
  project.mail.outreach.jobs=[];project.mail.threads=[{candidateId:'lead',status:'unknown'}];
  ctx.onRenderAll();assert.equal(primary().textContent,'核实投递结果');primary().onclick();assert.equal(route,'lead');
  assert.doesNotMatch(x.root().textContent,/每日自动发现只更新候选渠道，不会发送邮件/);
  assert.match(x.root().textContent,/每封或每批稿件须审核并授权/);
 }finally{x.close()}
});

test('merged-market email draft exposes target and language override in the prepare request',async()=>{
 const x=fixture();try{
  x.project.live.candidates=[{id:'targeted',version:1,name:'Publisher',url:'https://pub.example',market:'JP',markets:['JP','FR'],status:'pending'}];
  x.project.live.catalog.push({code:'FR',region:'Europe',language:'fr'});
  x.project.library={site:{version:1},approved:{id:'approved',sourceVersion:1,content:{copies:[{language:'en',short:'Reviewed English'}]}}};
  x.project.mail={threads:[],outreach:{drafts:[],jobs:[]}};
  x.adapter.mailAction=async(...args)=>x.calls.push(args);
  x.ctx.onRenderAll();
  const fields=x.all(n=>n.className==='modal-field');
  const selectFor=label=>walk(fields.find(n=>n.children[0]?.textContent===label)).find(n=>n.tagName==='select');
  const market=selectFor('目标市场'),language=selectFor('稿件语言');
  market.value='FR';market.onchange();language.value='fr-CA';language.onchange();
  assert.match(x.find(n=>n.className==='draft-language-note').textContent,/fr-CA/);
  x.ctx.onRenderAll();
  assert.match(x.find(n=>n.className==='draft-language-note').textContent,/fr-CA/);
  const card=x.find(n=>n.className==='live-candidate');
  assert.ok(walk(card).some(n=>n.className==='candidate-submission-note'));
  assert.ok(walk(walk(card).find(n=>n.className==='candidate-more')).some(n=>n.className==='candidate-target-controls'));
  await x.find(n=>n.dataset?.outreachPrepare==='targeted').onclick();
  assert.deepEqual(x.calls[0],['prepare',{candidateId:'targeted',expectedVersion:1,draftVersion:0,language:'fr-CA',market:'FR'}]);
  assert.match(x.root().textContent,/暂无此稿件语言的已确认文案/);
 }finally{x.close()}
});


test('automation status strip summarizes active schedule cleanly and navigates to Settings',async()=>{
 const x=fixture();try{
  let navigated='';x.ctx.onNavigate=view=>{navigated=view};
  x.project.automation={enabled:true,pausedReason:null,activeStageCount:5,totalStages:5,stages:{discovery:{enabled:true,time:'10:00'},drafting:{enabled:true,maxPerRun:5},sending:{enabled:true,dailyLimit:3,sendTime:'10:00'},replies:{enabled:true},website:{enabled:true,time:'09:00'}}};
  x.project.live.schedule={enabled:true,mode:'auto',time:'10:00',timeMode:'market'};
  x.project.live.marketPlan={status:'ready',items:[{market:'DE',zone:'Europe/Berlin',nextAt:'2026-12-17T09:00:00Z'}]};
  for(const lang of ['zh-CN','en','ja','de']){
   setLang(lang);x.ctx.onRenderAll();
   const strip=x.find(n=>n.className?.includes('auto-status-strip'));
   assert.ok(strip);
   assert.doesNotMatch(strip.textContent,/Europe\/Berlin|2026/);
  }
  setLang('zh-CN');x.ctx.onRenderAll();
  const strip=x.find(n=>n.className?.includes('auto-status-strip'));
  assert.match(strip.textContent,/全自动推广运行中/);
  walk(strip).find(n=>n.tagName==='button').onclick();
  assert.equal(navigated,'settings');
 }finally{x.close()}
});

test('global form prepares only on request and keeps review and explicit submission available',async()=>{
 const x=fixture();try{
  x.project.live.candidates=[{id:'form-flow',version:1,name:'Directory',url:'https://directory.example/',market:'GLOBAL',status:'pending',quality:{kind:'form',entryUrl:'https://directory.example/submit'}}];
  x.project.library={site:{version:1},approved:{id:'approved',sourceVersion:1,content:{}}};
  x.project.mail={threads:[],outreach:{drafts:[],jobs:[]}};
  x.adapter.mailAction=async(...args)=>x.calls.push(args);
  x.ctx.onRenderAll();
  const row=x.find(n=>n.className==='live-candidate');row.open=true;row.ontoggle();await Promise.resolve();row.ontoggle();
  assert.deepEqual(x.calls,[]);await x.find(n=>n.dataset?.outreachPrepare==='form-flow').onclick();
  assert.equal(x.calls.length,1);assert.equal(x.calls[0][0],'prepare');assert.equal(x.calls[0][1].language,'auto');
  assert.match(x.find(n=>n.className==='candidate-submission-note').textContent,/在线表单投稿/);
  assert.match(x.find(n=>n.className==='draft-language-note').textContent,/en/);
  assert.equal(x.find(n=>n.maxLength===1500&&n.tagName==='textarea').value,'');
  x.project.mail.outreach.drafts=[{candidateId:'form-flow',kind:'form',version:1,subject:'Example product',text:'A complete product introduction',language:'en',review:{checked:false,issues:['请确认价格']}}];
  x.ctx.onRenderAll();
  assert.ok(x.find(n=>n.textContent==='复制投稿内容'));
  assert.ok(x.find(n=>n.textContent==='前往投稿网站 ↗'));
  assert.equal(x.find(n=>n.textContent==='设置 Gmail 发信'),undefined);
  assert.equal(x.calls.length,1);
  assert.match(x.root().textContent,/请确认价格/);
  assert.doesNotMatch(x.root().textContent,/缺少收件人/);
  await x.find(n=>n.textContent==='独立审稿').onclick();
  assert.deepEqual(x.calls[1],['recheck-draft',{candidateId:'form-flow',draftVersion:1}]);
  x.project.mail.outreach.drafts[0].review={checked:true,issues:[]};
  x.ctx.onRenderAll();
  assert.match(x.root().textContent,/尚未独立评分/);
  x.find(n=>n.textContent==='标记已提交').onclick();await Promise.resolve();
  assert.equal(x.calls[2][0],'save');assert.equal(x.calls[2][1].status,'submitted');
 }finally{x.close()}
});
test('opening a channel respects pending and failed batch attempts, existing work and completed states',async()=>{
 const x=fixture();try{
  const c={id:'quiet',name:'Directory',market:'GLOBAL',url:'https://directory.example/',version:1,quality:{kind:'form',entryUrl:'https://directory.example/submit'}};
  x.project.live.candidates=[c];
  x.project.library={site:{version:1},approved:{id:'approved',sourceVersion:1,content:{}}};
  const outreach={drafts:[],jobs:[]};x.project.mail={threads:[],outreach};
  x.adapter.mailAction=async(...args)=>x.calls.push(args);
  for(const state of ['pending','failed','manual','stale','skipped','submitted']){
   c.status=['skipped','submitted'].includes(state)?state:'pending';
   c.draft=state==='manual'?'Saved by user':'';
   outreach.drafts=state==='stale'?[{candidateId:c.id,kind:'form',stale:true,version:1}]:[];
   outreach.campaign=['pending','failed'].includes(state)?{batch:{items:[{candidateId:c.id,status:state,error:'请重试'}]},preferences:{version:1,mode:'smart'}}:undefined;
   x.ctx.onRenderAll();
   const row=x.find(n=>n.className==='live-candidate');row.open=true;row.ontoggle();await Promise.resolve();
   assert.equal(x.calls.length,0,state);
  }
 }finally{x.close()}
});

test('independent editorial review displays reasons and suggestions and reviews the saved version',async()=>{
 const x=fixture();try{
  x.project.live.candidates=[{id:'editor',version:2,name:'Press',market:'GLOBAL',status:'pending',quality:{kind:'email',email:'editor@example.org'}}];
  const dimensions=Object.fromEntries(['headline','fit','value','specificity','tone'].map(k=>[k,{score:14,reason:'Reason '+k,suggestion:'Suggestion '+k}]));
  const draft={candidateId:'editor',kind:'email',to:'editor@example.org',version:3,subject:'Headline',text:'Body',review:{checked:true,issues:[],editorial:{score:70,dimensions}}};
  x.project.mail={threads:[],outreach:{drafts:[draft],jobs:[]}};
  x.adapter.mailAction=async(...args)=>x.calls.push(args);x.ctx.onRenderAll();
  assert.match(x.root().textContent,/70 \/ 100/);assert.match(x.root().textContent,/Reason headline/);assert.match(x.root().textContent,/Suggestion tone/);
  await x.find(n=>n.textContent==='独立审稿').onclick();
  assert.deepEqual(x.calls[0],['recheck-draft',{candidateId:'editor',draftVersion:3}]);
  draft.review.checked=false;x.ctx.onRenderAll();assert.doesNotMatch(x.root().textContent,/70 \/ 100/);
  x.project.mail.outreach.jobs=[{candidateId:'editor',status:'queued'}];x.ctx.onRenderAll();assert.equal(x.find(n=>n.textContent==='独立审稿'),undefined);
 }finally{x.close()}
});

test('draft review modal omits preset clutter and quota labels while protecting unsaved copy',async()=>{
 const x=fixture();try{
  document.querySelector=()=>new Element();
  const candidate={id:'headline',version:2,name:'Press',market:'GLOBAL',status:'pending',quality:{kind:'email',email:'editor@example.org'}};
  x.project.live.candidates=[candidate];
  const draft={candidateId:'headline',kind:'email',to:'editor@example.org',version:3,subject:'Original headline',text:'Original body',language:'en',market:'GLOBAL',review:{checked:true,issues:[]}};
  x.project.mail={threads:[],outreach:{drafts:[draft],jobs:[]}};
  x.adapter.mailAction=async(...args)=>x.calls.push(args);x.ctx.onRenderAll();
  x.find(n=>n.textContent==='审核稿件').onclick();
  const body=document.getElementById('modal-body');
  assert.doesNotMatch(body.textContent,/额度/);
  for(const extra of ['按建议优化','只改标题','更换角度'])assert.equal(walk(body).find(n=>n.textContent===extra),undefined);
  const feedbackBox=walk(body).filter(n=>n.tagName==='textarea').at(-1);
  feedbackBox.value='只改标题，正文保持不变。';
  await walk(body).find(n=>n.textContent==='按意见改写').onclick();
  assert.deepEqual(x.calls[0],['prepare',{candidateId:'headline',expectedVersion:2,draftVersion:3,language:'en',market:'GLOBAL',revisionRequest:'只改标题，正文保持不变。'}]);
  x.find(n=>n.textContent==='审核稿件').onclick();
  const input=walk(body).find(n=>n.maxLength===200);input.value='Manual headline';input.oninput();
  assert.equal(walk(body).find(n=>n.textContent==='按意见改写').disabled,true);
  x.ctx.onRenderAll();assert.equal(x.find(n=>n.textContent==='独立审稿').disabled,true);
 }finally{x.close()}
});

test('compact task list keeps filters discoverable, shows all saved drafts and leaves work untouched',()=>{
 const x=fixture();try{
  x.project.live.candidates=Array.from({length:12},(_,i)=>({id:'lead'+i,name:'Press '+i,market:i===0?'JP':'DE',status:'pending',version:1,quality:{type:'tech',score:82,reason:'Covers tools'}}));
  const drafts=[0,7,8].map(i=>({candidateId:'lead'+i,subject:'Title',text:'Body',version:1,review:{checked:false,issues:[]}}));
  x.project.mail={threads:[],outreach:{drafts,jobs:[],stats:{}}};
  x.ctx.onRenderAll();
  const byClass=name=>x.find(n=>n.className===name);
  const rows=()=>x.all(n=>n.className==='live-candidate');
  assert.equal(rows().length,8);assert.equal(byClass('smart-settings').hidden,true);
  assert.match(rows()[0].children[0].textContent,/82/);assert.doesNotMatch(rows()[0].children[0].textContent,/Covers tools/);
  assert.match(rows()[0].textContent,/匹配 82/);assert.match(byClass('lead-overview').textContent,/Covers tools/);
  assert.equal(byClass('lead-filter-options').hidden,true);
  const toggle=()=>byClass('btn-text lead-filter-toggle');
  toggle().onclick();assert.equal(toggle().getAttribute('aria-expanded'),'true');
  const select=x.find(n=>n.getAttribute('aria-label')==='筛选市场');
  select.value='JP';select.onchange();assert.equal(rows().length,1);assert.equal(byClass('lead-filter-options').hidden,false);
  toggle().onclick();assert.match(toggle().textContent,/1/);toggle().onclick();
  x.find(n=>n.textContent==='清除筛选').onclick();assert.equal(rows().length,8);
  x.find(n=>n.textContent==='已有稿件 · 3').onclick();
  assert.deepEqual(rows().map(n=>n.getAttribute('data-ui-key')),['live:lead0','live:lead7','live:lead8']);
  const checkDelivery=()=>{
   const panel=byClass('outreach-summary');
   assert.equal(byClass('delivery-fold'),undefined);
   assert.ok(x.root().children.includes(panel));
   assert.equal(walk(panel).filter(n=>n.tagName==='h2'&&n.textContent==='邮件稿件与投递').length,1);
   assert.ok(walk(panel).some(n=>n.tagName==='button'&&n.textContent.startsWith('审阅邮件与发信')));
  };
  checkDelivery();
  x.project.mail.outreach.jobs=[{candidateId:'lead0',status:'unknown'}];
  x.ctx.onRenderAll();checkDelivery();
  assert.match(byClass('outreach-summary').textContent,/结果待核实/);assert.deepEqual(x.calls,[]);
 }finally{x.close()}
});

test('past discovery issues stay visible as a compact disclosure and running work shows progress',()=>{
 const x=fixture();try{
  x.project.live.lastRun={status:'partial',added:2,items:[]};x.ctx.onRenderAll();
  const progress=()=>x.find(n=>n.id==='live-market-progress');
  const alert=x.find(n=>n.getAttribute('aria-controls')==='live-market-progress');
  assert.match(alert.textContent,/运行记录/);assert.equal(progress().hidden,true);
  assert.ok(walk(x.find(n=>n.className==='smart-discovery-head')).includes(alert));
  alert.onclick();assert.equal(progress().hidden,false);alert.onclick();
  x.project.live.lastRun={status:'running',items:[]};x.ctx.onRenderAll();
  assert.equal(progress().hidden,false);assert.deepEqual(x.calls,[]);
 }finally{x.close()}
});

test('compact channel strategy collapses to a one-line summary and expands cleanly on demand',async()=>{
 const x=fixture();try{
  x.project.library={site:{version:1},approved:{sourceVersion:1}};
  x.project.live.schedule={enabled:true,time:'10:00',timeMode:'market',mode:'manual',markets:['DE'],quality:{preference:'auto',types:[]}};
  x.project.live.automation={status:'active',nextAt:'2026-12-17T09:00:00Z'};
  x.project.mail={outreach:{campaign:{preferences:{version:1},prepareEmails:false},drafts:[],jobs:[]}};
  x.ctx.onRenderAll();
  const cls=name=>x.find(n=>n.className===name);
  const visible=n=>n.hidden?[]:[n,...(n.tagName==='details'&&!n.open?n.children.slice(0,1):n.children).flatMap(visible)];
  const labels=()=>visible(x.root()).map(n=>n._text).filter(Boolean).join(' ');
  assert.equal(cls('smart-settings').hidden,true);
  assert.match(cls('smart-strategy-summary').textContent,/德国/);
  assert.equal(cls('smart-schedule-bar'),undefined);
  assert.equal(cls('campaign-auto-prepare'),undefined);
  // Expand strategy panel on demand
  x.find(n=>n.getAttribute('data-ui-key')==='smart-strategy-toggle').onclick();
  assert.equal(cls('smart-settings').hidden,false);
  assert.equal(cls('smart-picker-toggle').textContent,'＋ 添加市场');
  assert.equal(labels().match(/德国/g)?.length,1);
  assert.doesNotMatch(labels(),/已保存计划|Google News|MAH 已管理|依据已确认档案/);
  assert.equal(cls('smart-market-picker').hidden,true);
  assert.equal(cls('smart-quality-options').hidden,false);
  assert.match(labels(),/筛选与要求/);assert.match(labels(),/补充推广要求/);
  assert.ok(visible(x.root()).includes(cls('smart-quality-types')));
  const brief=x.find(n=>n.maxLength===500);brief.value='Technical media';brief.oninput();
  const preference=x.find(n=>n.getAttribute('data-ui-key')==='preference:free');
  preference.checked=true;preference.onchange();
  const type=cls('smart-type-chip').children[0];type.checked=true;type.onchange();
  x.ctx.onRenderAll();
  assert.equal(cls('smart-settings').hidden,false);
  assert.ok(visible(x.root()).includes(cls('smart-quality-options')));
  assert.equal(cls('smart-type-chip').children[0].checked,true);
  assert.equal(x.find(n=>n.getAttribute('data-ui-key')==='preference:free').checked,true);
  assert.equal(x.find(n=>n.maxLength===500).value,'Technical media');
  assert.ok(visible(x.root()).some(n=>n.id==='live-strategy-save'));
  cls('smart-picker-toggle').onclick();cls('smart-picker-toggle').onclick();assert.equal(brief.value,'Technical media');
  assert.deepEqual(x.calls,[]);
  await x.find(n=>n.id==='live-strategy-save').onclick();await Promise.resolve();
  assert.equal(x.calls[0][0],'strategy');
  assert.deepEqual(x.calls[0][1].markets,['DE']);
  assert.equal(x.calls[0][1].brief,'Technical media');
 }finally{x.close()}
});

test('candidate detail names the channel, closes with Escape and never prepares on browsing',async()=>{
 const x=fixture();try{
  x.project.live.candidates=[{id:'drawer',version:1,name:'Specific Press',market:'GLOBAL',status:'pending',quality:{kind:'form',entryUrl:'https://press.example/form'}}];
  x.project.library={site:{version:1},approved:{id:1,sourceVersion:1,content:{}}};x.project.mail={threads:[],outreach:{drafts:[],jobs:[]}};
  x.adapter.mailAction=async(...args)=>x.calls.push(args);x.ctx.onRenderAll();
  const row=x.find(n=>n.className==='live-candidate'),drawer=x.find(n=>n.className==='candidate-drawer');
  assert.equal(drawer.getAttribute('role'),'region');assert.equal(drawer.getAttribute('aria-label'),'Specific Press');
  const summary=row.children[0];let restored=false;summary.focus=()=>{restored=true};
  document.getElementById('modal-backdrop').hidden=true;
  row.open=true;row.ontoggle();await Promise.resolve();assert.equal(x.calls.length,0);
  let prevented=false;row.onkeydown({key:'Escape',preventDefault(){prevented=true}});assert.equal(row.open,false);assert.equal(restored,true);assert.equal(prevented,true);
  row.open=true;row.ontoggle();await Promise.resolve();assert.equal(x.calls.length,0);
  walk(drawer).find(n=>n.className.includes('candidate-drawer-close')).onclick();assert.equal(row.open,false);
  assert.doesNotMatch(x.root().textContent,/根据产品公开资料寻找|依据已确认档案/);
 }finally{x.close()}
});

test('channel search reaches beyond pagination, sorting puts missing scores last and browsing never writes',async()=>{
 const x=fixture();try{
  x.project.live.candidates=Array.from({length:12},(_,i)=>({id:'search'+i,name:i===11?'Hidden publication':'Publication '+i,market:'DE',status:'pending',version:1,quality:{kind:'form',entryUrl:'https://publisher.example/submit',...(i<11?{score:i+70}:{})}}));
  x.project.library={site:{version:1},approved:{id:'approved',sourceVersion:1,content:{}}};
  x.project.mail={threads:[],outreach:{drafts:[],jobs:[]}};
  x.adapter.mailAction=async(...args)=>x.calls.push(args);x.ctx.onRenderAll();
  const rows=()=>x.all(n=>n.className==='live-candidate');
  const search=()=>x.find(n=>n.className==='lead-search');
  assert.equal(rows().length,8);
  search().value='Hidden publication';search().oninput();
  assert.deepEqual(rows().map(n=>n.getAttribute('data-ui-key')),['live:search11']);
  rows()[0].open=true;rows()[0].ontoggle();await Promise.resolve();x.ctx.onRenderAll();
  assert.deepEqual(x.calls,[]);
  search().value='';search().oninput();
  x.find(n=>n.getAttribute('data-ui-key')==='lead-sort:score').onclick();
  assert.equal(rows()[0].getAttribute('data-ui-key'),'live:search10');
  x.find(n=>n.className==='btn-secondary smart-load-more').onclick();
  assert.equal(rows().at(-1).getAttribute('data-ui-key'),'live:search11');
  for(const row of rows().slice(0,2)){row.open=true;row.ontoggle();await Promise.resolve()}
  x.ctx.onRenderAll();assert.deepEqual(x.calls,[]);
  const statusPill=x.find(n=>n.getAttribute('data-ui-key')==='lead-action:search10');
  assert.equal(statusPill.textContent,'待核对');
  const prepare=x.find(n=>n.dataset?.outreachPrepare==='search10');
  assert.equal(prepare.textContent,'准备稿件');
  assert.doesNotMatch(prepare.textContent,/额度/);
  await Promise.all([prepare.onclick(),prepare.onclick()]);
  assert.equal(x.calls.length,1);assert.equal(x.calls[0][0],'prepare');
  x.project.productId='another-product';x.ctx.onRenderAll();
  assert.equal(search().value,'');assert.equal(rows()[0].getAttribute('data-ui-key'),'live:search10');
 }finally{x.close()}
});

test('channel views are exclusive and selecting All restores the complete list',()=>{
 const x=fixture();try{
  x.project.live.candidates=[{id:'recommended',name:'Recommended',market:'DE',status:'pending',version:1},{id:'draft',name:'Draft',market:'DE',status:'pending',version:1},{id:'sent',name:'Sent',market:'DE',status:'submitted',version:1}];
  x.project.live.recommendations=['recommended'];
  x.project.mail={threads:[],outreach:{drafts:[{candidateId:'draft',version:1,subject:'Title',text:'Body'}],jobs:[]}};
  x.ctx.onRenderAll();
  const ids=()=>x.all(n=>n.className==='live-candidate').map(n=>n.getAttribute('data-ui-key'));
  x.find(n=>n.textContent==='推荐 · 1').onclick();assert.deepEqual(ids(),['live:recommended']);
  x.find(n=>n.textContent==='已有稿件 · 1').onclick();assert.deepEqual(ids(),['live:draft']);
  x.find(n=>n.textContent.startsWith('已投稿')&&n.tagName==='button').onclick();assert.deepEqual(ids(),['live:sent']);
  x.find(n=>n.textContent.startsWith('全部')&&n.tagName==='button'&&n.getAttribute('aria-pressed')!==undefined).onclick();assert.equal(ids().length,3);
  assert.deepEqual(x.calls,[]);
 }finally{x.close()}
});

test('all selected markets remain visible across modes and removals never trigger discovery',()=>{
 const x=fixture();try{
  x.project.live.strategy={mode:'manual',markets:['DE','JP','US','FR'],exclude:['CA']};
  x.ctx.onRenderAll();
  const chips=()=>x.find(n=>n.className==='smart-selected-chips');
  const picker=()=>x.find(n=>n.className==='smart-market-picker');
  const click=label=>x.find(n=>n.tagName==='button'&&n.textContent===label).onclick();
  assert.equal(chips().children.length,4);assert.doesNotMatch(chips().textContent,/\+2/);
  for(const country of ['德国','日本','美国','法国'])assert.ok(chips().textContent.includes(country));
  assert.equal(picker().hidden,true);
  const hybrid=x.find(n=>n.textContent==='指定国家 + AI 拓展');
  hybrid.click=()=>hybrid.onclick();
  x.find(n=>n.textContent==='仅指定国家').onkeydown({key:'ArrowRight',preventDefault(){}});
  assert.equal(hybrid.getAttribute('aria-pressed'),'true');assert.equal(chips().children.length,5);
  assert.match(chips().textContent,/排除 加拿大/);
  click('AI 自动匹配');assert.equal(chips().children.length,1);
  click('＋ 排除市场');assert.equal(picker().hidden,false);
  picker().onkeydown({key:'Escape',preventDefault(){}});assert.equal(picker().hidden,true);
  click('仅指定国家');x.find(n=>n.getAttribute('aria-label')==='移除 日本').onclick();
  x.ctx.onRenderAll();assert.equal(chips().children.length,3);assert.doesNotMatch(chips().textContent,/日本/);
  click('＋ 添加市场');x.find(n=>n.getAttribute('aria-label')==='选择 日本').onchange();
  click('完成');assert.equal(chips().children.length,4);assert.equal(picker().hidden,true);
  assert.deepEqual(x.calls,[]);
 }finally{x.close()}
});

test('all eight preference combinations are stable across redraws and explicit searches',async()=>{
 const keys=['free','high','direct'];
 for(let mask=0;mask<8;mask++){
  const x=fixture();try{
   const picked=keys.filter((key,index)=>mask&(1<<index));
   const box=key=>x.find(n=>n.getAttribute('data-ui-key')==='preference:'+key);
   for(const key of [...picked].reverse()){box(key).checked=true;box(key).onchange()}
   x.ctx.onRenderAll();
   assert.deepEqual(keys.filter(k=>box(k).checked),picked);
   assert.equal(hasLiveInputDraft(x.adapter),!!mask);
   assert.deepEqual(x.calls,[]);
   await x.find(n=>n.tagName==='form').onsubmit({preventDefault(){}});
   const expected=picked.length>1?{preferences:picked}:{preference:picked[0]??'auto'};
   assert.deepEqual(x.calls[0][1].quality,{...expected,types:[]});
  }finally{x.close()}
 }
});

test('legacy preference restores, combines, resets and appears in the saved schedule',async()=>{
 const x=fixture();try{
  const box=key=>x.find(n=>n.getAttribute('data-ui-key')==='preference:'+key);
  const toggle=key=>{const b=box(key);b.checked=!b.checked;b.onchange()};
  const schedule=x.project.live.schedule={enabled:true,time:'10:00',timeMode:'market',mode:'manual',markets:['DE'],quality:{preference:'high',types:['tech']}};
  x.ctx.onRenderAll();assert.ok(box('high').checked);assert.equal(box('direct').checked,false);
  toggle('direct');toggle('direct');assert.equal(hasLiveInputDraft(x.adapter),false);
  toggle('free');x.find(n=>n.textContent==='撤销未保存的设置').onclick();
  assert.equal(box('free').checked,false);assert.ok(box('high').checked);
  toggle('direct');toggle('free');assert.deepEqual(x.calls,[]);
  await x.find(n=>n.id==='live-strategy-save').onclick();
  const quality={preferences:['free','high','direct'],types:['tech']};
  assert.equal(x.calls[0][0],'strategy');
  assert.deepEqual(x.calls[0][1].quality,quality);
  schedule.quality=quality;x.adapter.state.projectEpoch++;x.ctx.onRenderAll();
  for(const key of quality.preferences)assert.ok(box(key).checked);
  x.project.productId='second';x.project.live.schedule={enabled:false};x.ctx.onRenderAll();
  for(const key of quality.preferences)assert.equal(box(key).checked,false);
 }finally{x.close()}
});

test('candidate list defaults to current discovery run and switches automatically on each new run while keeping All history available',()=>{
 const x=fixture();try{
  x.project.live.lastRun={id:'run-1',status:'completed',mode:'manual',markets:['DE'],items:[]};
  x.project.live.candidates=[
   {id:'old-de',name:'Old DE Press',market:'DE',status:'pending',version:1},
   {id:'new-fi',name:'New FI Press',market:'FI',status:'pending',version:1}
  ];
  x.project.live.lastRunCandidateIds=['old-de'];
  x.ctx.onRenderAll();
  const ids=()=>x.all(n=>n.className==='live-candidate').map(n=>n.getAttribute('data-ui-key'));
  // Defaults to 本轮 (Latest) -> only run-1 channels
  assert.deepEqual(ids(),['live:old-de']);
  // User can switch to 全部历史 to view all historical channels
  x.find(n=>n.textContent==='全部历史'&&n.tagName==='button').onclick();
  assert.equal(ids().length,2);
  // When run-2 starts/finishes (lastRun.id changes), automatically resets to 本轮 showing only run-2 channels
  x.project.live.lastRun={id:'run-2',status:'completed',mode:'manual',markets:['FI'],items:[]};
  x.project.live.lastRunCandidateIds=['new-fi'];
  x.ctx.onRenderAll();
  assert.deepEqual(ids(),['live:new-fi']);
  // While a brand-new run-3 is running with 0 hits so far, old run-2 channels disappear immediately
  x.project.live.lastRun={id:'run-3',status:'running',mode:'manual',markets:['JP'],items:[]};
  x.project.live.lastRunCandidateIds=[];
  x.ctx.onRenderAll();
  assert.deepEqual(ids(),[]);
  assert.match(x.root().textContent,/本轮正在发现渠道/);
 }finally{x.close()}
});
