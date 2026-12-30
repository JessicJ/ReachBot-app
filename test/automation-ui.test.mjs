import test from 'node:test';
import assert from 'node:assert/strict';
import {renderAutomationSettings,renderSettingsView,resetSettingsDraft} from '../public/views/settings-view.js';
import {adapterErrorText} from '../public/core/adapter.js';
import {renderTasksView,openOutreachReview} from '../public/views/tasks-view.js';
import {renderInboxView} from '../public/views/inbox-view.js';
import {setLang} from '../public/core/i18n.js';

class Element{
 constructor(tag='div'){
  this.tagName=tag;this.children=[];this.attributes={};this.dataset={};
  this.value='';this.checked=false;this.disabled=false;this.hidden=false;this.open=false;
  this.className='';this.id='';this.type='';this.isConnected=true;
  this.listeners={};
  this.classList={add:c=>{this.className=(this.className+' '+c).trim()},remove:c=>{this.className=this.className.split(/\s+/).filter(x=>x!==c).join(' ')},toggle:(c,on)=>{if(on)this.classList.add(c);else this.classList.remove(c)}};
 }
 append(...nodes){
  for(const n of nodes){
   if(n===undefined||n===null)continue;
   if(typeof n==='string'){const text=new Element('span');text.textContent=n;text.parentNode=this;this.children.push(text)}
   else {n.parentNode=this;this.children.push(n)}
  }
 }
 remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(c=>c!==this);this.parentNode=null}
 dispatchEvent(event){for(const fn of this.listeners[event.type]??[])fn(event);if(event.type==='change')this.onchange?.(event);if(event.type==='input')this.oninput?.(event)}
 replaceChildren(...nodes){this.children=[];this._text='';this.append(...nodes)}
 set textContent(value){this._text=String(value);this.children=[]}
 get textContent(){return (this._text??'')+this.children.map(n=>n.textContent).join(' ')}
 setAttribute(k,v){this.attributes[k]=String(v)}
 getAttribute(k){return this.attributes[k]}
 removeAttribute(k){delete this.attributes[k]}
 addEventListener(type,fn){(this.listeners[type]??=[]).push(fn)}
 closest(){return null}
 focus(){}
 reportValidity(){return true}
}

const walk=n=>[n,...(n?.children??[]).flatMap(walk)];

function baseAutomation(overrides={}){
 return {
  version:1,
  activation:0,
  enabled:false,
  pausedReason:null,
  pausedAt:null,
  account:null,
  scheduleError:null,
  activeStageCount:5,
  totalStages:5,
  minEditorialScore:75,
  prerequisites:{profileApproved:true,websitePendingReview:false,gmailConnected:true,gmailAccount:'owner@example.org',hasWebsiteUrl:true},
  stages:{
   discovery:{enabled:true,time:'10:00'},
   drafting:{enabled:true,maxPerRun:5},
   sending:{enabled:true,dailyLimit:3,sendTime:'10:00'},
   replies:{enabled:true},
   website:{enabled:true,time:'09:00'}
  },
  ...overrides
 };
}

function domFixture(project){
 const previous=globalThis.document;
 const nodes=new Map();
 const node=id=>{if(!nodes.has(id)){const el=new Element();el.id=id;nodes.set(id,el)}return nodes.get(id)};
 globalThis.document={
  createElement:tag=>new Element(tag),
  createTextNode:text=>{const n=new Element('span');n.textContent=text;return n},
  getElementById:node,
  querySelector:()=>node('query-fallback'),
  querySelectorAll:()=>[],
  activeElement:null
 };
 const calls=[];
 let navigated='';
 const adapter={
  state:{currentProjectId:'p1',projectEpoch:1,currentView:'settings',channelFilter:'all',inboxFilter:'needs_assets',selectedMessageId:null,trusted:true,saving:false,loading:false,conflicted:false},
  currentProject:()=>project,
  canWrite:()=>true,
  text:x=>x,
  errorText:e=>e?.message??String(e),
  updateAutomation:async body=>{calls.push(['automation',body]);return {automation:project.automation}},
  mailAction:async(action,body)=>{calls.push(['mail',action,body]);if(action==='enable'){project.mail.enabled=true;project.mail.sender='owner@example.org'}},
  liveAction:async(action,body)=>{calls.push(['live',action,body])},
  gmailAction:async(action)=>{calls.push(['gmail',action])},
  setLanguage(){},
  isBusy:()=>false
 };
 const ctx={
  adapter,
  onNavigate:v=>{navigated=v},
  reviewProfile:()=>{navigated='review-profile'},
  openMailThread:id=>{navigated='thread:'+id},
  onRenderAll(){
   renderAutomationSettings(ctx,project);
  }
 };
 return {
  nodes,node,calls,adapter,ctx,project,
  get navigated(){return navigated},
  find:(id,fn)=>walk(node(id)).find(fn),
  all:(id,fn)=>walk(node(id)).filter(fn),
  close(){resetSettingsDraft();globalThis.document=previous;setLang('zh-CN')}
 };
}

test('Automatic Promotion Settings panel renders MAH-style master toggle, collapsible 5-stage cards and localizes across 4 languages',async()=>{
 const project={productId:'prod-1',name:'ReachBot',automation:baseAutomation(),gmail:{connected:true},mail:{enabled:false,account:'owner@example.org'},config:{dailyDeliveries:3},metadata:{name:'ReachBot',siteUrl:'https://reachbot.example'}};
 const x=domFixture(project);
 try{
  const titles=new Set();
  for(const lang of ['zh-CN','en','ja','de']){
   setLang(lang);
   renderAutomationSettings(x.ctx,project);
   const host=x.node('automation-settings');
   titles.add(walk(host).find(n=>n.className==='auto-promo-title')?.textContent);
   assert.doesNotMatch(host.textContent,/undefined|MAH|AUTOMATION_/);
  }
  assert.equal(titles.size,4);

  setLang('zh-CN');
  renderAutomationSettings(x.ctx,project);
  const host=x.node('automation-settings');
  assert.match(host.textContent,/全自动推广/);
  assert.match(host.textContent,/当前为发信前人工审阅模式/);
  assert.match(host.textContent,/已选 5 \/ 5 项/);

  // Stage accordion starts collapsed and preserves open state across re-renders
  const details=walk(host).find(n=>n.className==='auto-promo-stages');
  assert.equal(details.open,false);
  details.open=true;
  details.ontoggle();
  const cards=x.all('automation-settings',n=>n.className==='auto-stage-card');
  assert.equal(cards.length,5);
  renderAutomationSettings(x.ctx,project);
  assert.equal(x.find('automation-settings',n=>n.className==='auto-promo-stages').open,true);

  // Turning master toggle ON when ready opens confirmation modal, then submits PATCH on confirm
  const master=x.find('automation-settings',n=>n.id==='auto-promo-toggle');
  master.checked=true;
  master.onchange();
  assert.equal(x.calls.length,0);
  const modalBody=x.node('modal-body');
  assert.match(modalBody.textContent,/电脑或服务重启后将持续生效/);
  const confirmBtn=walk(modalBody).find(n=>n.className==='btn-primary');
  await confirmBtn.onclick();
  assert.deepEqual(x.calls[0],['automation',{expectedVersion:1,enabled:true}]);

  // Updating a stage checkbox & numeric inputs sends targeted patches
  const sendingCheck=x.find('automation-settings',n=>n.dataset?.autoStage==='sending');
  sendingCheck.checked=false;
  await sendingCheck.onchange();
  assert.deepEqual(x.calls[1],['automation',{expectedVersion:1,stages:{sending:{enabled:false}}}]);

  const maxDrafts=x.find('automation-settings',n=>n.id==='auto-stage-drafting-max');
  maxDrafts.value='8';
  await maxDrafts.onchange();
  assert.deepEqual(x.calls[2],['automation',{expectedVersion:1,stages:{drafting:{maxPerRun:8}}}]);

  const dailyLimit=x.find('automation-settings',n=>n.id==='auto-stage-sending-limit');
  dailyLimit.value='10';
  await dailyLimit.onchange();
  assert.deepEqual(x.calls[3],['automation',{expectedVersion:1,stages:{sending:{dailyLimit:10}}}]);
 }finally{x.close()}
});

test('Automatic Promotion stage play buttons trigger manual execution for each of the 5 stages safely',async()=>{
 const project={
  productId:'prod-run',name:'ReachBot',
  automation:baseAutomation({enabled:false}),
  library:{site:{version:1},approved:{id:7,sourceVersion:1}},
  live:{version:3,strategy:{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]}},candidates:[{id:'c1',name:'Press One',version:1,status:'pending',market:'US'}]},
  gmail:{connected:true},
  mail:{
   enabled:false,sender:null,account:'owner@example.org',threads:[],
   outreach:{
    drafts:[{candidateId:'c1',kind:'email',version:2,to:'editor@press.example',subject:'Pitch',text:'Body',stale:false,review:{checked:true,issues:[],editorial:{score:88}}}],
    jobs:[],campaign:{preferences:{version:2,mode:'smart'}}
   }
  },
  metadata:{name:'ReachBot',siteUrl:'https://reachbot.example'}
 };
 const x=domFixture(project);
 x.adapter.syncLibrary=async()=>{x.calls.push(['library','sync'])};
 try{
  renderAutomationSettings(x.ctx,project);
  const runBtn=key=>x.find('automation-settings',n=>n.dataset?.autoRun===key);
  assert.equal(x.all('automation-settings',n=>Boolean(n.dataset?.autoRun)).length,5);

  // 1. Discovery play button triggers immediate search with saved strategy
  await runBtn('discovery').onclick();
  assert.deepEqual(x.calls[0],['live','search',{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]},expectedVersion:3}]);

  // 2. Drafting play button triggers batch prepare & editorial review
  await runBtn('drafting').onclick();
  assert.deepEqual(x.calls[1],['mail','campaign',{profileId:7,version:2}]);

  // 3. Sending play button NEVER silently sends; opens review & send modal with passing drafts pre-selected
  await runBtn('sending').onclick();
  assert.equal(x.calls.length,2);
  assert.match(x.node('modal-body').textContent,/Press One/);
  assert.equal(walk(x.node('modal-body')).filter(n=>n.type==='checkbox')[0].checked,true);

  // 4. Replies play button auto-enables connected Gmail if needed and polls replies
  await runBtn('replies').onclick();
  assert.deepEqual(x.calls[2],['mail','enable',undefined]);
  assert.deepEqual(x.calls[3],['mail','poll',undefined]);

  // 5. Website play button triggers immediate website sync
  await runBtn('website').onclick();
  assert.deepEqual(x.calls[4],['library','sync']);
 }finally{x.close()}
});

test('Automatic Promotion Settings shows prerequisite checklist modal when missing profile or Gmail, and pause banner with recovery CTA',async()=>{
 const project={
  productId:'prod-2',name:'ReachBot',
  automation:baseAutomation({prerequisites:{profileApproved:false,websitePendingReview:false,gmailConnected:false,gmailAccount:null,hasWebsiteUrl:true}}),
  gmail:{connected:false},mail:{enabled:false}
 };
 const x=domFixture(project);
 try{
  renderAutomationSettings(x.ctx,project);
  const master=x.find('automation-settings',n=>n.id==='auto-promo-toggle');
  master.checked=true;
  master.onchange();
  assert.equal(x.calls.length,0);
  const modalBody=x.node('modal-body');
  assert.match(modalBody.textContent,/确认最新官网档案/);
  assert.match(modalBody.textContent,/连接当前产品的 Gmail/);
  walk(modalBody).find(n=>n.textContent==='去确认档案').onclick();
  assert.equal(x.navigated,'review-profile');

  // Paused state for website_updated shows alert, paused stage meta, and goes to review profile
  project.automation=baseAutomation({enabled:true,pausedReason:'website_updated'});
  renderAutomationSettings(x.ctx,project);
  const banner=x.find('automation-settings',n=>n.className==='auto-promo-alert');
  assert.ok(banner);
  assert.match(banner.textContent,/官网内容已更新/);
  assert.match(x.find('automation-settings',n=>n.className==='auto-promo-stages-meta').textContent,/已暂停/);
  walk(banner).find(n=>n.tagName==='button').onclick();
  assert.equal(x.navigated,'review-profile');

  // Legacy gmail_disconnected state renders master switch OFF and directly triggers /api/gmail/connect
  project.gmail={configured:true,connected:false,authorizing:false};
  project.automation=baseAutomation({enabled:true,pausedReason:'gmail_disconnected',prerequisites:{profileApproved:true,websitePendingReview:false,gmailConnected:false,gmailAccount:null,hasWebsiteUrl:true}});
  renderAutomationSettings(x.ctx,project);
  assert.equal(x.find('automation-settings',n=>n.id==='auto-promo-toggle').checked,false);
  const reconnectBanner=x.find('automation-settings',n=>n.className==='auto-promo-alert');
  const reconnectBtn=walk(reconnectBanner).find(n=>n.tagName==='button');
  assert.equal(reconnectBtn.textContent,'去连接 Gmail');
  reconnectBtn.onclick();
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(x.calls[0],['gmail','connect']);

  // Paused state for gmail_disconnected when Gmail is ALREADY connected offers Resume instead of Connect
  project.gmail={configured:true,connected:true,authorizing:false};
  project.automation=baseAutomation({enabled:true,pausedReason:'gmail_disconnected',prerequisites:{profileApproved:true,websitePendingReview:false,gmailConnected:true,gmailAccount:'owner@example.org',hasWebsiteUrl:true}});
  renderAutomationSettings(x.ctx,project);
  const alreadyConnectedBanner=x.find('automation-settings',n=>n.className==='auto-promo-alert');
  assert.match(alreadyConnectedBanner.textContent,/Gmail 已重新连接/);
  const resumeAfterReconnectBtn=walk(alreadyConnectedBanner).find(n=>n.tagName==='button');
  assert.equal(resumeAfterReconnectBtn.textContent,'恢复运行');
  await resumeAfterReconnectBtn.onclick();
  assert.deepEqual(x.calls[1],['automation',{expectedVersion:1,enabled:true,resume:true}]);

  // Prerequisite modal's Connect Gmail button directly triggers /api/gmail/connect when configured
  project.gmail={configured:true,connected:false,authorizing:false};
  project.automation=baseAutomation({enabled:false,prerequisites:{profileApproved:true,websitePendingReview:false,gmailConnected:false,gmailAccount:null,hasWebsiteUrl:true}});
  renderAutomationSettings(x.ctx,project);
  const master2=x.find('automation-settings',n=>n.id==='auto-promo-toggle');
  master2.checked=true;
  master2.onchange();
  walk(x.node('modal-body')).find(n=>n.textContent==='去连接 Gmail').onclick();
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(x.calls[2],['gmail','connect']);

  // Paused state for keychain_blocked offers direct resume button
  project.gmail={configured:true,connected:true,authorizing:false};
  project.automation=baseAutomation({enabled:true,pausedReason:'keychain_blocked'});
  renderAutomationSettings(x.ctx,project);
  const resumeBtn=walk(x.find('automation-settings',n=>n.className==='auto-promo-alert')).find(n=>n.tagName==='button');
  await resumeBtn.onclick();
  assert.deepEqual(x.calls[3],['automation',{expectedVersion:1,enabled:true,resume:true}]);

  // Schedule sync warning stays hidden when automation is OFF, and appears only when enabled
  project.automation=baseAutomation({enabled:false,scheduleError:'MAH_SCHEDULE_UNAVAILABLE'});
  renderAutomationSettings(x.ctx,project);
  assert.equal(x.find('automation-settings',n=>n.className==='auto-promo-alert'),undefined);
  project.automation=baseAutomation({enabled:true,scheduleError:'MAH_SCHEDULE_UNAVAILABLE'});
  renderAutomationSettings(x.ctx,project);
  assert.match(x.find('automation-settings',n=>n.className==='auto-promo-alert').textContent,/重新同步日程/);
 }finally{x.close()}
});

test('Tasks view shows compact automation status strip and clean pipeline status pills for every candidate stage',()=>{
 const project={
  productId:'prod-3',name:'ReachBot',tasks:[],
  automation:baseAutomation({enabled:true}),
  library:{site:{version:1},approved:{id:1,sourceVersion:1}},
  live:{
   version:2,catalog:[{code:'US',language:'en',region:'Americas'}],schedule:{enabled:true,time:'10:00',timeMode:'market'},
   candidates:[
    {id:'c-drafting',name:'Drafting Press',market:'US',status:'pending',version:1,quality:{email:'editor@d.example'}},
    {id:'c-reviewing',name:'Reviewing Press',market:'US',status:'pending',version:1,quality:{email:'editor@r.example'}},
    {id:'c-rewriting',name:'Rewriting Press',market:'US',status:'pending',version:1,quality:{email:'editor@w.example'}},
    {id:'c-autopilot',name:'Autopilot Press',market:'US',status:'pending',version:1,quality:{email:'editor@a.example'}},
    {id:'c-ready',name:'Ready Press',market:'US',status:'pending',version:1,quality:{email:'editor@ok.example'}},
    {id:'c-low',name:'Low Score Press',market:'US',status:'pending',version:1,quality:{email:'editor@low.example'}},
    {id:'c-form',name:'Directory Form',market:'US',status:'pending',version:1,quality:{kind:'form',entryUrl:'https://dir.example/submit'}},
    {id:'c-sent',name:'Sent Press',market:'US',status:'pending',version:1}
   ]
  },
  gmail:{connected:true},
  mail:{
   enabled:true,sender:'owner@example.org',
   threads:[{candidateId:'c-sent',status:'sent'}],
   outreach:{
    drafts:[
     {candidateId:'c-autopilot',kind:'email',to:'editor@a.example',version:1,subject:'S',text:'T',review:{checked:true,issues:[],editorial:{score:88}}},
     {candidateId:'c-ready',kind:'email',to:'editor@ok.example',version:1,subject:'S',text:'T',review:{checked:true,issues:[],editorial:{score:85}}},
     {candidateId:'c-low',kind:'email',to:'editor@low.example',version:1,subject:'S',text:'T',review:{checked:true,issues:[],editorial:{score:62}}},
     {candidateId:'c-form',kind:'form',version:1,subject:'S',text:'T',review:{checked:true,issues:[],editorial:{score:81}}}
    ],
    jobs:[{id:'j1',candidateId:'c-autopilot',status:'queued',mode:'autopilot'}],
    campaign:{
     preferences:{version:1,mode:'smart'},
     pipeline:{
      'c-drafting':{stage:'draft',status:'pending'},
      'c-reviewing':{stage:'review',status:'pending'},
      'c-rewriting':{stage:'rewrite',status:'pending'}
     }
    },
    stats:{sent:1}
   }
  }
 };
 const x=domFixture(project);
 try{
  x.ctx.onRenderAll=()=>{renderTasksView(x.ctx)};
  renderTasksView(x.ctx);
  const strip=x.find('tasks-list',n=>n.className?.includes('auto-status-strip'));
  assert.ok(strip);
  assert.match(strip.textContent,/全自动推广运行中/);
  const pill=id=>x.find('tasks-list',n=>n.getAttribute('data-ui-key')==='lead-action:'+id)?.textContent;
  assert.equal(pill('c-drafting'),'备稿中');
  assert.equal(pill('c-reviewing'),'审稿中');
  assert.equal(pill('c-rewriting'),'自动优化中');
  assert.equal(pill('c-autopilot'),'待自动发送');
  assert.equal(pill('c-ready'),'待审阅 · 85分');
  assert.equal(pill('c-low'),'需核对 · 62分');
  assert.equal(pill('c-form'),'表单就绪');
  assert.equal(pill('c-sent'),'已发送');
  // Smart default sort puts needs-review & ready/autopilot drafts ahead of forms and sent items
  const ordered=x.all('tasks-list',n=>n.className==='live-candidate').map(n=>n.getAttribute('data-ui-key'));
  assert.ok(ordered.indexOf('live:c-low')<ordered.indexOf('live:c-form'));
  assert.ok(ordered.indexOf('live:c-ready')<ordered.indexOf('live:c-form'));
  assert.ok(ordered.indexOf('live:c-form')<ordered.indexOf('live:c-sent'));
  // Clicking the ready-draft status pill opens the email review modal directly
  const readyPill=x.find('tasks-list',n=>n.getAttribute('data-ui-key')==='lead-action:c-ready');
  assert.equal(readyPill.tagName,'button');
  readyPill.onclick();
  assert.match(x.node('modal-body').textContent,/独立审稿 85 \/ 100/);
  assert.ok(walk(x.node('modal-body')).find(n=>n.textContent==='审阅无误，去发送'));
 }finally{x.close()}
});

test('frictionless manual review auto-enables connected Gmail on submit without forcing a separate Settings trip',async()=>{
 const project={
  productId:'prod-4',name:'ReachBot',
  gmail:{connected:true},
  mail:{
   enabled:false,sender:null,account:'owner@example.org',threads:[],
   outreach:{
    drafts:[{candidateId:'c0',version:2,to:'editor@example.org',subject:'Subject',text:'Body',stale:false,review:{checked:true,issues:[]}}],
    jobs:[],stats:{sent:0}
   }
  },
  live:{candidates:[{id:'c0',name:'Press Zero',version:1}]}
 };
 const x=domFixture(project);
 try{
  openOutreachReview(x.ctx);
  const modal=x.node('modal-body');
  const form=walk(modal).find(n=>n.tagName==='form');
  const boxes=walk(modal).filter(n=>n.type==='checkbox');
  boxes[0].checked=true;
  boxes.at(-1).checked=true;
  await form.onsubmit({preventDefault(){}});
  assert.equal(x.calls.length,2);
  assert.deepEqual(x.calls[0],['mail','enable',undefined]);
  assert.equal(x.calls[1][0],'mail');
  assert.equal(x.calls[1][1],'authorize');
  assert.equal(x.calls[1][2].expectedSender,'owner@example.org');
 }finally{x.close()}
});

test('Inbox 待我处理 renders actionable website update, ready form draft, and reviewed exception items cleanly',()=>{
 const project={
  productId:'prod-5',name:'ReachBot',
  live:{
   candidates:[
    {id:'f1',name:'Directory X',market:'US',status:'pending',version:2,quality:{kind:'form',entryUrl:'https://dir.example/submit'}},
    {id:'e1',name:'Press Y',market:'US',status:'pending',version:1,quality:{email:'editor@pressy.example'}}
   ]
  },
  mail:{
   threads:[],
   outreach:{
    drafts:[
     {candidateId:'f1',kind:'form',version:1,subject:'ReachBot',text:'Intro body',review:{checked:true,issues:[],editorial:{score:82}}},
     {candidateId:'e1',kind:'email',to:'editor@pressy.example',version:1,subject:'Pitch Y',text:'Body Y',review:{checked:true,issues:[],editorial:{score:62}}}
    ]
   }
  },
  messages:[
   {id:'action:website',category:'needs_assets',channel:'email',outreachKind:'website_update',media:'官网产品档案待确认',status:'待确认',summary:'官网内容已更新，待确认新版产品档案后自动继续推广。',unread:true},
   {id:'action:form:f1',category:'needs_assets',channel:'email',outreachKind:'form',outreachCandidateId:'f1',media:'Directory X',country:'US',status:'表单就绪',summary:'表单投稿内容已生成，请复制后前往提交。',unread:true},
   {id:'action:exc:e1',category:'needs_assets',channel:'email',outreachKind:'exception',outreachCandidateId:'e1',media:'Press Y',country:'US',status:'需核对 · 62分',summary:'独立审稿建议人工核对后决定是否发送。',unread:true}
  ]
 };
 const x=domFixture(project);
 try{
  x.adapter.state.currentView='inbox';
  x.adapter.state.inboxFilter='needs_assets';
  x.adapter.state.selectedMessageId='action:website';
  renderInboxView(x.ctx);
  const detail=x.node('message-detail');
  assert.match(detail.textContent,/官网内容已更新/);
  assert.ok(walk(detail).find(n=>n.textContent==='前往确认产品档案'));

  x.adapter.state.selectedMessageId='action:form:f1';
  renderInboxView(x.ctx);
  assert.ok(walk(detail).find(n=>n.textContent==='复制投稿内容'));
  assert.ok(walk(detail).find(n=>n.textContent==='前往投稿网站 ↗'));
  assert.ok(walk(detail).find(n=>n.textContent==='标记已提交'));

  x.adapter.state.selectedMessageId='action:exc:e1';
  renderInboxView(x.ctx);
  const reviewBtn=walk(detail).find(n=>n.textContent==='审阅与修改邮件');
  assert.ok(reviewBtn);
  assert.ok(walk(detail).find(n=>n.textContent==='前往分发任务'));
  assert.ok(walk(detail).find(n=>n.textContent==='跳过此渠道'));
  reviewBtn.onclick();
  assert.match(x.node('modal-body').textContent,/独立审稿 62 \/ 100/);
 }finally{x.close()}
});

test('custom time picker opens clean popover, supports cancel without saving and commits once on confirm',async()=>{
 const project={productId:'prod-time',name:'ReachBot',automation:baseAutomation(),gmail:{connected:true},mail:{enabled:false}};
 const x=domFixture(project);
 try{
  renderAutomationSettings(x.ctx,project);
  const triggers=x.all('automation-settings',n=>n.className==='ctime-trigger');
  assert.equal(triggers.length,3);
  assert.equal(triggers[0].textContent.trim(),'10:00');
  // Open first time picker (daily discovery), pick 14:30 then Cancel -> must not save
  triggers[0].listeners.click[0]({stopPropagation(){}});
  let menu=x.find('automation-settings',n=>n.className==='ctime-menu');
  assert.ok(menu);
  const cols=walk(menu).filter(n=>n.className==='ctime-col');
  assert.equal(cols.length,2);
  walk(cols[0]).find(n=>n.textContent==='14').listeners.click[0]({stopPropagation(){}});
  walk(cols[1]).find(n=>n.textContent==='30').listeners.click[0]({stopPropagation(){}});
  assert.equal(triggers[0].textContent.trim(),'14:30');
  assert.equal(x.calls.length,0);
  walk(menu).find(n=>n.className==='ctime-cancel').listeners.click[0]({stopPropagation(){}});
  assert.equal(x.find('automation-settings',n=>n.className==='ctime-menu'),undefined);
  assert.equal(triggers[0].textContent.trim(),'10:00');
  assert.equal(x.calls.length,0);

  // Open again, pick 15:45 and click Done -> commits single updateAutomation patch
  triggers[0].listeners.click[0]({stopPropagation(){}});
  menu=x.find('automation-settings',n=>n.className==='ctime-menu');
  const [hCol,mCol]=walk(menu).filter(n=>n.className==='ctime-col');
  walk(hCol).find(n=>n.textContent==='15').listeners.click[0]({stopPropagation(){}});
  walk(mCol).find(n=>n.textContent==='45').listeners.click[0]({stopPropagation(){}});
  walk(menu).find(n=>n.className==='ctime-apply').listeners.click[0]({stopPropagation(){}});
  await new Promise(r=>setImmediate(r));
  assert.equal(x.calls.length,1);
  assert.deepEqual(x.calls[0],['automation',{expectedVersion:1,stages:{discovery:{time:'15:45'}}}]);
 }finally{x.close()}
});

test('Settings mailbox section offers Switch account confirmation modal when Gmail is connected and triggers /api/gmail/connect on confirm',async()=>{
 const project={
  productId:'prod-switch',name:'ReachBot',
  automation:baseAutomation({enabled:true}),
  gmail:{configured:true,connected:true,authorizing:false},
  mail:{enabled:true,sender:'owner@example.org',account:'owner@example.org'},
  config:{dailyDeliveries:3,confirmed:true},
  metadata:{name:'ReachBot',siteUrl:'https://reachbot.example',version:1}
 };
 const x=domFixture(project);
 x.node('pref-timezone').options=[];
 try{
  renderSettingsView(x.ctx);
  const switchBtn=x.find('gmail-controls',n=>n.tagName==='button'&&n.textContent==='更换邮箱');
  assert.ok(switchBtn);
  assert.equal(x.node('btn-connect-mail').textContent,'断开连接');
  switchBtn.onclick();
  assert.equal(x.calls.length,0);
  const modalBody=x.node('modal-body');
  assert.match(modalBody.textContent,/owner@example\.org/);
  assert.match(modalBody.textContent,/关闭「全自动推广」/);
  assert.match(modalBody.textContent,/保留原账号归属/);
  const confirmBtn=walk(modalBody).find(n=>n.textContent==='去选择新邮箱');
  assert.ok(confirmBtn);
  await confirmBtn.onclick();
  assert.deepEqual(x.calls[0],['gmail','connect']);
 }finally{x.close()}
});

test('adapterErrorText distinguishes DRAFT_SOURCE_REQUIRED and state conflicts from settings baseline conflicts across 4 languages',()=>{
 try{
  for(const lang of ['zh-CN','en','ja','de']){
   setLang(lang);
   const noSource=adapterErrorText({code:'DRAFT_SOURCE_REQUIRED'});
   const stateConflict=adapterErrorText({code:'AUTOMATION_CONFLICT'});
   const configConflict=adapterErrorText({code:'CONFIG_CONFLICT'});
   assert.notEqual(noSource,configConflict);
   assert.notEqual(stateConflict,configConflict);
   assert.doesNotMatch(noSource,/undefined/);
   assert.doesNotMatch(stateConflict,/undefined/);
  }
  setLang('zh-CN');
  assert.match(adapterErrorText({code:'DRAFT_SOURCE_REQUIRED'}),/没有可写稿的新渠道/);
  assert.match(adapterErrorText({code:'AUTOMATION_CONFLICT'}),/刷新后重试/);
 }finally{setLang('zh-CN')}
});
