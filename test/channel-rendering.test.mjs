import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mapDailySnapshot} from '../public/core/adapter.js';
import {renderInboxView,bindInboxEvents} from '../public/views/inbox-view.js';
import {renderTasksView} from '../public/views/tasks-view.js';
import {renderTopbar} from '../public/views/topbar.js';
import {renderAssetsView} from '../public/views/assets-view.js';
import {closeModal} from '../public/components/modal.js';
import {I18N,setLang} from '../public/core/i18n.js';

function dom(){
 const prior=globalThis.document;
 const all=root=>[root,...root.children.flatMap(all)];
 const match=(element,selector)=>selector.split(',').some(part=>{part=part.trim();if(part==='[id]')return Boolean(element.id);if(part==='[data-ui-key]')return element.attributes.has('data-ui-key');if(part==='details[data-ui-key]')return element.tagName==='DETAILS'&&element.attributes.has('data-ui-key');if(part.startsWith('.'))return element.className.split(' ').includes(part.slice(1));return element.tagName===part.toUpperCase();});
 class Element{
  constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.attributes=new Map();this.dataset={};this.className='';this._text='';this.hidden=false;this.disabled=false;this.open=false;this.listeners={};}
  set textContent(value){this._text=String(value);this.children=[];}get textContent(){return this._text+this.children.map(x=>x.textContent).join('');}
  append(...items){for(const item of items){item.parentElement=this;this.children.push(item);}}
  replaceChildren(...items){if(this.contains(doc.activeElement))doc.activeElement=doc.body;this.children=[];this._text='';this.append(...items);}
  setAttribute(key,value){this.attributes.set(key,String(value));}getAttribute(key){return this.attributes.get(key)??null;}
  querySelectorAll(selector){return all(this).slice(1).filter(element=>match(element,selector));}
  contains(element){return element===this||this.children.some(child=>child.contains(element));}
  get isConnected(){return doc.body.contains(this);}
  closest(selector){if(selector==='[hidden]')return this.hidden?this:this.parentElement?.closest(selector)??null;return null;}
  getClientRects(){let element=this;while(element){if(element.hidden)return [];if(element.parentElement?.tagName==='DETAILS'&&!element.parentElement.open&&element.tagName!=='SUMMARY')return [];element=element.parentElement;}return [{}];}
  focus(){doc.activeElement=this;}addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}click(){this.focus();return this.onclick?.({target:this});}
 }
 const doc={body:new Element('body'),activeElement:null,createElement:tag=>new Element(tag),getElementById:id=>all(doc.body).find(element=>element.id===id),querySelector:selector=>doc.getElementById(selector==='main'?'main':selector==='.topbar'?'topbar':selector.slice(1)),querySelectorAll:selector=>selector==='.inbox-toolbar .filter-tab'?all(doc.body).filter(element=>element.className==='filter-tab'):[]};doc.activeElement=doc.body;
 const add=(id,parent=doc.body,tag='div')=>{const item=new Element(tag);item.id=id;parent.append(item);return item;};
 for(const id of ['main','topbar','modal-title','modal-body','modal-backdrop','modal-close','project-avatar','project-name','project-menu','nav-inbox-count','project-trigger'])add(id);doc.getElementById('modal-backdrop').hidden=true;
 for(const view of ['inbox','tasks','assets'])add('view-'+view);
 const inbox=doc.getElementById('view-inbox');for(const id of ['inbox-toolbar','inbox-split','inbox-empty','inbox-channel-filter','count-replies','count-needs-assets','count-sent','count-system','message-list','message-detail'])add(id,inbox,id==='inbox-channel-filter'?'select':'div');
 for(const filter of ['replies','needs_assets','sent','system']){const button=add('filter-'+filter,inbox,'button');button.className='filter-tab';button.dataset.filter=filter;}
 for(const id of ['tasks-prereq-bar','tasks-prereq-text','btn-tasks-sync','tasks-list','tasks-available-list','tasks-available-section'])add(id,doc.getElementById('view-tasks'));
 for(const id of ['sync-meta','btn-sync-site','assets-next-bar','asset-nudge','product-facts-grid','asset-gallery'])add(id,doc.getElementById('view-assets'));
 globalThis.document=doc;return {doc,all,restore(){if(prior===undefined)delete globalThis.document;else globalThis.document=prior;}};
}
const snapshot=(date='2026-11-28')=>({date,generatedAt:'2026-11-28T12:00:00Z',deliverySummary:{sent:1,unknown:2,pending:3,historical:4},deliveries:[{editorialName:'Example Redaktion',topicName:'Original topic',kind:'initial',status:'sent',receipt:{},language:'de'}],replies:{editorialReplyCount:null,counts:{editorialReply:0,automaticAck:1,bounce:2,userReply:3,uncertain:4},threads:[{complete:false}],messages:[{editorialName:'Example Redaktion',kind:'automatic_ack',summary:'Gespeicherte Zusammenfassung',action:'Original action'}]},todos:[{editorialName:'Example Redaktion',action:'补充图片'}],markets:[{market:'DE',state:'searching',added:5,submitted:1,skipped:[{editorialName:'Example Skip',reason:'保存的理由'}]}],exceptions:[{editorialName:'Example Redaktion',reason:'保存的异常'}],usage:{deliveryUsed:6,deliveryLimit:10,dailyUsed:12,dailyLimit:20},provenance:{secret:'不应映射'},id:'private-id'});
function fixture(){const report=mapDailySnapshot(snapshot()),project={siteSynced:true,tasks:[],today:report,budget:{run:{used:3,limit:5,remaining:2}},reports:{history:[{id:'old',date:report.date,status:'generated',report},{id:'failed',date:'2026-11-27',status:'failed',report:null}]},history:{entries:[{id:'history',title:'保存的交付历史',summary:'完整历史摘要',records:[{summary:'失败与纠正记录'}]}]},messages:[{id:'a',category:'replies',channel:'media',media:'Example A',summary:'保存的摘要A',status:'已保存',originalUrl:'https://example.test/message'},{id:'b',category:'replies',channel:'media',media:'Example B',summary:'Saved summary B',status:'已保存',pitch:'Original English pitch'}],facts:{summary:'Official original source',capabilities:[],scenarios:[],languages:[]},assets:[]};const adapter={state:{currentProjectId:'p',projectEpoch:0,currentView:'inbox',channelFilter:'all',inboxFilter:'replies',assetFilter:'all',trusted:true},currentProject:()=>project,canWrite:()=>true,text:key=>key,selectMessage(id){this.state.selectedMessageId=id;},setInboxFilter(value){this.state.inboxFilter=value;},setChannelFilter(value){this.state.channelFilter=value;}};const ctx={adapter,onNavigate(){},onRenderAll:()=>renderInboxView(ctx)};return {project,adapter,ctx};}

test('日报映射保留真实零值与未知回复、明细与额度，排除内部血缘',()=>{const source=snapshot(),mapped=mapDailySnapshot(source);assert.equal(mapped.replies.editorialReplyCount,null);assert.equal(mapped.replies.counts.editorialReply,0);assert.equal(mapped.replies.complete,false);assert.deepEqual(mapped.allowance.deliveries,{used:6,limit:10,remaining:4});assert.equal(mapped.todos[0].action,'补充图片');assert.equal(mapped.markets[0].added,5);assert.equal(JSON.stringify(mapped).includes('private-id'),false);assert.equal(JSON.stringify(mapped).includes('provenance'),false);source.usage.deliveryUsed=15;assert.equal(mapDailySnapshot(source).allowance.deliveries.remaining,0);assert.equal(mapDailySnapshot(null),null);});

test('四语实际视图函数呈现日报明细、历史失败和当前额度，保持来源正文',()=>{const ui=dom(),x=fixture();try{for(const lang of ['zh-CN','en','ja','de']){setLang(lang);x.adapter.state.inboxFilter='system';renderInboxView(x.ctx);const inbox=ui.doc.getElementById('view-inbox').textContent;for(const text of ['Example Redaktion','Original topic','Gespeicherte Zusammenfassung','补充图片','保存的异常','失败与纠正记录',I18N[lang].report_failed])assert.ok(inbox.includes(text),text);assert.ok(inbox.includes(I18N[lang].unknown));assert.ok(inbox.includes('6 /'));x.adapter.state.currentView='tasks';renderTasksView(x.ctx);const tasks=ui.doc.getElementById('tasks-list').textContent;assert.ok(tasks.includes(I18N[lang].report_today));assert.ok(tasks.includes(I18N[lang].report_run_allowance));assert.ok(tasks.includes('3 /'));x.adapter.state.currentView='inbox';} }finally{setLang('zh-CN');ui.restore();}});

test('选择、重绘、历史与来源展开保持语义焦点；旧视图和身份回调失效',()=>{const ui=dom(),x=fixture();try{renderInboxView(x.ctx);const list=()=>ui.doc.getElementById('message-list').querySelectorAll('button');const old=list()[1];old.click();assert.notEqual(list()[1],old);assert.equal(ui.doc.activeElement,list()[1]);assert.equal(x.adapter.state.selectedMessageId,'b');renderInboxView(x.ctx);assert.equal(ui.doc.activeElement,list()[1]);x.adapter.state.currentView='tasks';old.onclick();assert.equal(x.adapter.state.selectedMessageId,'b');assert.equal(ui.doc.activeElement,list()[1]);x.adapter.state.currentView='inbox';x.adapter.state.projectEpoch++;x.adapter.state.selectedMessageId=null;old.onclick();assert.equal(x.adapter.state.selectedMessageId,null);renderInboxView(x.ctx);const current=list()[0];current.click();assert.equal(ui.doc.activeElement,list()[0]);x.adapter.state.inboxFilter='system';renderInboxView(x.ctx);const archive=ui.doc.getElementById('inbox-empty').querySelectorAll('details')[0];archive.open=true;const report=archive.children.find(item=>item.getAttribute?.('data-ui-key')==='report:old');report.open=true;report.children[0].focus();renderInboxView(x.ctx);const rebuilt=ui.doc.getElementById('inbox-empty').querySelectorAll('details');assert.equal(rebuilt[0].open,true);assert.equal(rebuilt.find(item=>item.getAttribute('data-ui-key')==='report:old').open,true);assert.equal(ui.doc.activeElement.getAttribute('data-ui-key'),'report:old:toggle');x.adapter.state.currentView='assets';renderAssetsView(x.ctx);let source=ui.doc.getElementById('product-facts-grid').querySelectorAll('details')[0];source.open=true;source.children[0].focus();renderAssetsView(x.ctx);source=ui.doc.getElementById('product-facts-grid').querySelectorAll('details')[0];assert.equal(source.open,true);assert.equal(ui.doc.activeElement,source.children[0]);}finally{ui.restore();}});


test('实际新增渠道按钮弹窗关闭在同身份重绘后返回原渠道，切页与身份变化不误聚焦',()=>{
 const ui=dom(),x=fixture();
 try{
  x.adapter.state.currentView='tasks';renderTasksView(x.ctx);
  const button=()=>ui.doc.getElementById('tasks-available-list').querySelectorAll('button').find(item=>item.getAttribute('data-ui-key')==='task:add:directories');
  const old=button();old.click();assert.equal(ui.doc.getElementById('modal-backdrop').hidden,false);renderTasksView(x.ctx);assert.notEqual(button(),old);closeModal();assert.equal(ui.doc.activeElement,button());
  button().click();x.adapter.state.currentView='inbox';closeModal();assert.notEqual(ui.doc.activeElement,button());
  x.adapter.state.currentView='tasks';button().click();x.adapter.state.projectEpoch++;closeModal();assert.notEqual(ui.doc.activeElement,button());
 }finally{ui.restore();}
});

test('收件空列表前往任务按钮在同视图重绘后保持焦点',()=>{
 const ui=dom(),x=fixture();try{x.adapter.state.inboxFilter='system';renderInboxView(x.ctx);const button=()=>ui.doc.getElementById('inbox-empty').querySelectorAll('button').find(item=>item.getAttribute('data-ui-key')==='inbox:empty:tasks');const old=button();old.focus();renderInboxView(x.ctx);assert.notEqual(button(),old);assert.equal(ui.doc.activeElement,button());}finally{ui.restore();}
});


test('新建项目菜单弹窗重绘后返回可见项目触发器',()=>{
 const ui=dom(),x=fixture();try{x.adapter.state.currentView='tasks';renderTasksView(x.ctx);renderTopbar(x.ctx);const menu=ui.doc.getElementById('project-menu');menu.hidden=false;menu.children.at(-1).click();assert.equal(menu.hidden,true);assert.equal(ui.doc.getElementById('modal-backdrop').hidden,false);renderTopbar(x.ctx);closeModal();assert.equal(ui.doc.activeElement,ui.doc.getElementById('project-trigger'));}finally{ui.restore();}
});

test('动态空态和任务产出入口请求目的页标题焦点',()=>{
 const ui=dom(),x=fixture(),navigations=[];x.ctx.onNavigate=(...args)=>navigations.push(args);
 try{x.adapter.state.inboxFilter='system';renderInboxView(x.ctx);ui.doc.getElementById('inbox-empty').querySelectorAll('button').find(item=>item.getAttribute('data-ui-key')==='inbox:empty:tasks').click();assert.deepEqual(navigations.pop(),['tasks',{focus:true}]);x.adapter.state.currentView='tasks';x.project.tasks=[{id:'media',channel:'media',capabilities:{state:'stopped',actions:{}},markets:[],marketProgress:[]}];renderTasksView(x.ctx);ui.doc.getElementById('tasks-list').querySelectorAll('button').find(item=>item.getAttribute('data-ui-key')==='task:media:output').click();assert.deepEqual(navigations.pop(),['inbox',{focus:true}]);}finally{ui.restore();}
});
