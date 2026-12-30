import test from 'node:test';
import assert from 'node:assert/strict';
import {renderAssetsView,hasLibraryDraft,discardLibraryDraft,libraryChanges,formatAssetSize} from '../public/views/assets-view.js';
import {renderMonitorControl} from '../public/views/settings-view.js';
import {setLang,getLang,I18N} from '../public/core/i18n.js';

class Element{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.attributes={};this.value='';this.isConnected=true;this.classList={add(){},remove(){}};this.dataset={}}
 append(...nodes){this.children.push(...nodes);for(const node of nodes)node.parent=this}
 replaceChildren(...nodes){this.children=[];this.append(...nodes)}
 setAttribute(key,value){this.attributes[key]=value}
 getAttribute(key){return this.attributes[key]}
 focus(){}
 addEventListener(){}
 get textContent(){return this._text??this.children.map(node=>node.textContent).join(' ')}
 set textContent(value){this._text=String(value)}
}
function walk(node){return [node,...node.children.flatMap(walk)]}
function fixture(){
 const nodes=new Map(),node=id=>{if(!nodes.has(id)){const value=new Element();value.id=id;nodes.set(id,value)}return nodes.get(id)};
 const previous=globalThis.document;
 globalThis.document={createElement:tag=>new Element(tag),getElementById:node,querySelector:node,querySelectorAll:()=>[],activeElement:null};
 const content={positioning:'Original positioning',features:'Feature',difference:'Difference',audience:'Audience',scenarios:'Scenario',evidence:'Public evidence',keywords:'search',copies:[{language:'en',tagline:'Tagline',short:'Short',long:'Long'}]};
 const project={productId:'product-one',metadata:{name:'Fixture',siteUrl:'https://example.com',version:3},library:{revision:7,site:{version:2,title:'Fixture site',url:'https://example.com',text:'Public evidence',at:'2026-01-01T00:00:00Z'},draft:{id:'draft',sourceVersion:2,at:'2026-01-01T00:00:00Z',model:'Codex',content},monitor:{enabled:false},history:[],assets:[]},assets:[],facts:{}};
 const calls=[],adapter={state:{currentProjectId:'workspace',projectEpoch:1,currentView:'assets',assetFilter:'all',trusted:true},currentProject:()=>project,canWrite:()=>true,errorText:()=> 'Please retry',saveLibrary:async(...args)=>{calls.push(args);throw Error('offline')}};
 const ctx={adapter,onRenderAll(){renderAssetsView(ctx)},runAction(){},onNavigate(){}};
 return {nodes,node,project,adapter,ctx,calls,close(){globalThis.document=previous;setLang('zh-CN')}};
}

test('source history comparison returns changed content and preserves untrusted strings as text',()=>{
 assert.deepEqual(libraryChanges({title:'Before',text:'<script>old</script>',url:'https://example.com'},{title:'After',text:'New',url:'https://example.com'}),[{key:'title',before:'Before',after:'After'},{key:'text',before:'<script>old</script>',after:'New'}]);
 assert.deepEqual(libraryChanges({text:'same'},{text:'same'}),[]);
});


test('manual edits survive render and failed save with the original revision baseline',async()=>{
 const x=fixture();try{
  renderAssetsView(x.ctx);x.node('library-copy-actions').children[0].onclick();
  const form=x.node('modal-body').children[0],textarea=walk(form).find(n=>n.id==='library-edit-positioning');textarea.value='My manual positioning';textarea.oninput();assert.equal(hasLibraryDraft(x.adapter),true);
  renderAssetsView(x.ctx);assert.equal(x.node('btn-sync-site').disabled,true);
  const save=walk(form).find(n=>n.tagName==='button'&&n.textContent==='保存待审稿');await save.onclick();
  assert.equal(x.calls[0][0].positioning,'My manual positioning');assert.equal(x.calls[0][1],false);assert.deepEqual(x.calls[0][2],{revision:7,sourceVersion:2,expectedVersion:3});assert.equal(hasLibraryDraft(x.adapter),true);
  x.project.library.revision=9;x.project.library.site.version=4;x.project.metadata.version=5;renderAssetsView(x.ctx);
  x.node('library-copy-actions').children[0].onclick();assert.equal(walk(x.node('modal-body')).find(n=>n.id==='library-edit-positioning').value,'My manual positioning');
  const staleSave=walk(x.node('modal-body')).find(n=>n.tagName==='button'&&n.textContent==='保存待审稿');assert.equal(staleSave.disabled,true);await staleSave.onclick();assert.equal(x.calls.length,1);
  x.adapter.state.projectEpoch++;assert.equal(hasLibraryDraft(x.adapter),false);discardLibraryDraft(x.adapter);
 }finally{x.close()}
});


test('editing requires an AI draft or approved details for the current source',()=>{
 const x=fixture();try{
  x.project.library.draft=null;renderAssetsView(x.ctx);assert.equal(x.node('library-copy-actions').children[0].disabled,true);
  x.project.library.approved={sourceVersion:2,content:{copies:[]}};renderAssetsView(x.ctx);assert.equal(x.node('library-copy-actions').children[0].disabled,false);
  x.project.library.site.version=3;renderAssetsView(x.ctx);assert.equal(x.node('library-copy-actions').children[0].disabled,true);assert.match(x.node('library-copy-actions').textContent,/原确认版仍可用于分发/);
 }finally{x.close()}
});


test('asset sizes keep small images readable in B, KB and MB',()=>{
 assert.equal(formatAssetSize(67),'67 B');assert.equal(formatAssetSize(0),'0 B');assert.equal(formatAssetSize(1024),'1 KB');assert.equal(formatAssetSize(1048576),'1 MB');assert.equal(formatAssetSize(null),'—');
});

test('gallery renders imported assets directly without manual discovery list and filters icons for one-click sync',async()=>{
 const x=fixture();try{
  const importedIds=[];x.adapter.importMedia=async id=>{importedIds.push(id)};
  x.ctx.runAction=async fn=>fn();
  x.project.library.media=[
   {id:'fav',name:'favicon-32x32.png',url:'https://example.com/favicon-32x32.png',type:'image'},
   {id:'badge',name:'google-play.png',url:'https://example.com/google-play.png',type:'image'},
   {id:'offsite',name:'other.png',url:'https://cdn.other.org/other.png',type:'image'},
   {id:'shot',name:'shot-1.png',url:'https://example.com/shot-1.png',type:'image'}
  ];
  x.project.library.assets=[];renderAssetsView(x.ctx);
  assert.equal(x.node('library-discovered-media').children.length,0);
  assert.match(x.node('asset-gallery').textContent,/1 项/);
  const syncBtn=walk(x.node('asset-gallery')).find(n=>n.tagName==='button');
  await syncBtn.onclick();assert.deepEqual(importedIds,['shot']);
  x.project.library.assets=[{id:'saved',name:'shot-1.png',sourceUrl:'https://example.com/shot-1.png',type:'image/png',size:67}];renderAssetsView(x.ctx);
  assert.equal(x.node('library-discovered-media').children.length,0);
  assert.match(x.node('asset-gallery').textContent,/shot-1\.png/);
  assert.match(x.node('asset-gallery').textContent,/PNG · 67 B/);
 }finally{x.close()}
});

function syncFixture(){
 const x=fixture(),{ctx,adapter,project,calls,node}=x;
 ctx.runAction=async action=>{
  try{const pending=action();ctx.onRenderAll();return await pending}
  finally{ctx.onRenderAll()}
 };
 adapter.collectWebsite=async()=>{calls.push('capture');return {version:project.library.site.version}};
 adapter.generateLibrary=async lang=>{calls.push(lang)};
 adapter.syncLibrary=async lang=>{calls.push('sync');calls.push(lang)};
 ctx.onRenderAll();
 return {...x,button:node('btn-sync-site')};
}


test('one localized action syncs once and server progress prevents duplicate work after navigation',async()=>{
 const x=syncFixture();try{
  let release;
  x.adapter.syncLibrary=lang=>{x.calls.push(lang);return new Promise(resolve=>{release=resolve})};
  const done=x.button.onclick();assert.equal(x.button.disabled,true);x.button.onclick();
  release();await done;assert.deepEqual(x.calls,['zh-CN']);
  for(const status of ['collecting','submitting','queued','running','waiting']){
   x.project.library.briefStatus=status;x.project.library.generating=true;
   x.adapter.state.currentView='inbox';x.adapter.state.currentView='assets';x.ctx.onRenderAll();
   assert.equal(x.button.disabled,true);x.button.onclick();assert.deepEqual(x.calls,['zh-CN']);
   assert.doesNotMatch(x.node('sync-meta').textContent,/MAH/);
   assert.match(x.node('sync-meta').textContent,/正在处理官网资料/);
  }
  x.project.library.generating=false;x.project.library.briefStatus='review';x.ctx.onRenderAll();assert.equal(x.button.disabled,false);assert.match(x.node('sync-meta').textContent,/旧结果未应用/);
 }finally{x.close()}
});


test('failed state captures again while a locally captured source can retry generation',async()=>{
 const x=syncFixture();try{
  x.project.library.briefStatus='failed';x.ctx.onRenderAll();
  await x.button.onclick();assert.deepEqual(x.calls,['sync','zh-CN']);
  x.project.library.briefStatus=null;
  x.adapter.syncLibrary=async()=>{throw Object.assign(Error('capture failed'),{code:'BRIEF_UNAVAILABLE'})};
  await assert.rejects(x.button.onclick(),/capture failed/);assert.equal(x.button.textContent,'采集并整理');
  x.adapter.syncLibrary=async()=>{x.project.library.site.version++;throw Object.assign(Error('generation failed'),{code:'BRIEF_UNAVAILABLE'})};
  await assert.rejects(x.button.onclick(),/generation failed/);assert.equal(x.button.textContent,'重试 AI 整理');
  await x.button.onclick();assert.deepEqual(x.calls,['sync','zh-CN','zh-CN']);
 }finally{x.close()}
});
test('server stage overrides the original window capture label',async()=>{
 const x=syncFixture();try{
  let release;x.adapter.syncLibrary=()=>new Promise(resolve=>{release=resolve});
  const pending=x.button.onclick();
  for(const [stage,label]of [['queued','等待整理…'],['waiting','等待整理结果…'],['running','正在整理官网资料…']]){
   x.project.library.briefStatus=stage;x.project.library.generating=true;x.ctx.onRenderAll();
   assert.equal(x.button.textContent,label);assert.equal(x.button.disabled,true);
  }
  release();await pending;
 }finally{x.close()}
});

test('website generation locks only product facts while uploads stay available',()=>{
 const x=fixture();try{
  x.adapter.state.saving=true;x.project.library.generating=true;
  const paths=[];
  x.adapter.canWrite=path=>{paths.push(path);return !['/api/products/update','/api/library/review','/api/library/sync'].includes(path)};
  x.ctx.onRenderAll();
  assert.equal(x.node('btn-open-upload').disabled,false);
  assert.equal(x.node('btn-sync-site').disabled,true);
  assert.equal(x.node('btn-edit-profile').disabled,true);
  assert.equal(x.node('library-copy-actions').children[0].disabled,true);
  assert.ok(paths.includes('/api/library/upload'));
  x.project.library.generating=false;
  x.adapter.canWrite=path=>path!=='/api/library/upload';
  x.ctx.onRenderAll();
  assert.equal(x.node('btn-open-upload').disabled,true);
  assert.equal(x.node('btn-edit-profile').disabled,false);
 }finally{x.close()}
});

test('each gallery card has an independent delete action with cancellation, retry and versioned snapshot removal',async()=>{
 const x=fixture();try{
  const {project,adapter,ctx,node,calls}=x;
  project.library.assets=[{id:'photo',type:'image/png',name:'website.png',size:100,sourceUrl:'https://example.com/website.png'},{id:'clip',type:'video/mp4',name:'clip.mp4',size:300}];
  project.assets=[{id:'screen',title:'Reviewed',type:'screenshot',snapshotVersion:4}];
  let fail=true;
  adapter.deleteAsset=async id=>{calls.push(id);if(fail)throw Error('offline');project.library.assets=project.library.assets.filter(f=>f.id!==id)};
  adapter.deleteSnapshotAsset=async(id,v)=>{calls.push([id,v]);project.assets=[]};
  const cards=()=>node('asset-gallery').children;
  const dialog=()=>walk(node('modal-body')).filter(n=>n.tagName==='button');
  renderAssetsView(ctx);
  assert.equal(cards().length,3);
  for(const card of cards()){
   assert.equal(card.tagName,'div');
   assert.deepEqual(card.children.map(n=>n.tagName),['button','button','input','button']);
   assert.equal(card.children[1].textContent,'删除');
  }
  const video=cards()[1].children[1];
  assert.match(video.getAttribute('aria-label'),/clip.mp4/);
  video.onclick();assert.match(node('modal-body').textContent,/clip.mp4/);
  dialog()[0].onclick();assert.deepEqual(calls,[]);
  video.onclick();await dialog()[1].onclick();
  assert.match(node('modal-body').textContent,/Please retry/);assert.equal(cards().length,3);
  fail=false;const submit=dialog()[1];await Promise.all([submit.onclick(),submit.onclick()]);
  assert.deepEqual(calls,['clip','clip']);assert.equal(cards().length,2);
  cards()[1].children[1].onclick();await dialog()[1].onclick();
  assert.deepEqual(calls.at(-1),['screen',4]);assert.equal(cards().length,1);
  assert.match(cards()[0].textContent,/website.png/);
  cards()[0].children[1].onclick();await dialog()[1].onclick();
  assert.equal(calls.at(-1),'photo');assert.equal(cards()[0].className,'asset-gallery-empty');
 }finally{x.close()}
});

test('profile review leads to inline approval and follows source guards',()=>{
 const x=fixture();try{
  renderAssetsView(x.ctx);
  const review=()=>walk(x.node('library-profile-summary')).find(n=>n.getAttribute('data-ui-key')==='library-profile-review');
  assert.equal(review().textContent,'核对与确认');
  review().onclick();
  assert.equal(x.nodes.has('modal-body'),false);
  assert.ok(walk(x.node('library-copy-actions')).some(n=>n.getAttribute('data-ui-key')==='library-approve'));
  x.project.library.generating=true;renderAssetsView(x.ctx);assert.equal(review().disabled,false);
  assert.equal(walk(x.node('library-copy-actions')).find(n=>n.getAttribute('data-ui-key')==='library-approve').disabled,true);
  x.project.library.generating=false;x.project.library.site.version++;renderAssetsView(x.ctx);assert.equal(review().disabled,true);
  x.project.library.approved=x.project.library.draft;delete x.project.library.draft;renderAssetsView(x.ctx);assert.equal(review(),undefined);
 }finally{x.close()}
});

test('capture history is available from the profile only when there are versions to compare',()=>{
 const x=fixture();try{
  for(const count of [0,1,2,1]){
   x.project.library.history=Array.from({length:count},(_,i)=>({version:i+1}));
   renderAssetsView(x.ctx);
   assert.equal(x.node('btn-version-history').hidden,count<2);
   assert.equal(x.nodes.has('library-source-note'),false);
  }
 }finally{x.close()}
});

test('direct approval saves the unchanged version once and rejects stale, edited and busy states',async()=>{
 const x=fixture();try{
  const approve=()=>walk(x.node('library-copy-actions')).find(n=>n.getAttribute('data-ui-key')==='library-approve');
  let release;x.adapter.saveLibrary=(...args)=>{x.calls.push(args);return new Promise(resolve=>release=resolve)};
  renderAssetsView(x.ctx);const original=structuredClone(x.project.library.draft.content);
  const click=approve().onclick;const pending=click();await click();
  assert.equal(x.calls.length,1);
  assert.deepEqual(x.calls[0],[original,true,{revision:7,sourceVersion:2,expectedVersion:3}]);
  assert.equal(approve().disabled,true);release();await pending;
  renderAssetsView(x.ctx);const stale=approve().onclick;
  x.project.library.site.version++;await stale();assert.equal(x.calls.length,1);
  x.project.library.site.version--;renderAssetsView(x.ctx);
  x.node('library-copy-actions').children[0].onclick();
  const input=walk(x.node('modal-body')).find(n=>n.id==='library-edit-positioning');
  input.value='Unsaved';input.oninput();renderAssetsView(x.ctx);
  assert.equal(approve().disabled,true);await approve().onclick();assert.equal(x.calls.length,1);
 }finally{x.close()}
});


test('gallery manages mixed selections, cancels safely and scopes select-all to visible product items',async()=>{
 const x=fixture();try{
  const {ctx,adapter,project,node,calls}=x;
  project.library.assets=[{id:'p',type:'image/png',name:'photo',size:10,revision:2},{id:'v',type:'video/mp4',name:'video',size:12}];
  project.assets=[{id:'s',type:'screenshot',title:'Old',snapshotVersion:4,preferred:true}];
  adapter.manageAssets=async(items,changes)=>{calls.push({items,changes})};
  const bar=()=>node('asset-selection').children;
  const pick=()=>bar()[0].children[0];
  const cards=()=>node('asset-gallery').children;
  const actions=()=>walk(node('modal-body')).filter(n=>n.tagName==='button');
  renderAssetsView(ctx);
  assert.match(cards()[0].textContent,/Old/);
  pick().checked=true;pick().onchange();
  assert.ok(cards().every(c=>c.children[2].checked));
  bar()[3].onclick();actions()[0].onclick();assert.deepEqual(calls,[]);
  adapter.state.assetFilter='screenshot';renderAssetsView(ctx);
  assert.equal(cards().length,2);assert.ok(!pick().checked);assert.equal(bar()[3].hidden,true);
  pick().checked=true;pick().onchange();bar()[2].onclick();
  const cover=walk(node('modal-body')).find(n=>n.tagName==='label'&&n.textContent.includes('封面')).children[0];
  cover.checked=true;cover.onchange();await actions()[1].onclick();
  assert.deepEqual(calls,[{items:[{id:'s',snapshotVersion:4,revision:0},{id:'p',snapshotVersion:null,revision:2}],changes:{role:'cover'}}]);
  assert.equal(bar()[2].hidden,true);
  cards()[1].children[2].checked=true;cards()[1].children[2].onchange();
  bar()[3].onclick();const confirm=actions()[1];await Promise.all([confirm.onclick(),confirm.onclick()]);
  assert.deepEqual(calls[1],{items:[{id:'p',snapshotVersion:null,revision:2}],changes:{remove:true}});assert.equal(calls.length,2);
  pick().checked=true;pick().onchange();bar()[3].onclick();
  const stale=actions()[1];project.productId='other';renderAssetsView(ctx);await stale.onclick();
  assert.equal(calls.length,2);assert.equal(bar()[3].hidden,true);
 }finally{x.close()}
});

test('product page ignores persisted style preferences and sample tasks in every language',()=>{
 const x=fixture();try{
  x.project.mail={outreach:{campaign:{preferences:{version:2,tone:'friendly',mode:'individual'},previews:[{subject:'Legacy sample'}],tasks:[{kind:'preview',status:'pending'}]}}};
  for(const lang of [...Object.keys(I18N),'system']){
   setLang(lang);renderAssetsView(x.ctx);
   assert.equal(x.nodes.has('library-promotion'),false);
   assert.equal(x.nodes.has('library-copy-title'),false);
  }
  assert.equal(x.calls.length,0);
 }finally{x.close()}
});


test('website schedule exposes readable status and reconnect keeps disable available in four languages',async()=>{
 const x=fixture();try{
  x.project.library.monitor={enabled:true,automation:{status:'missing',nextAt:'2026-12-17T01:00:00Z',lastAt:'2026-12-16T01:00:00Z',result:'review'}};
  x.adapter.monitorLibrary=async enabled=>x.calls.push(enabled);x.ctx.runAction=async action=>action();
  for(const lang of ['zh-CN','en','ja','de']){setLang(lang);renderMonitorControl(x.ctx,x.project);assert.doesNotMatch(x.node('library-monitor').textContent,/MAH/);assert.match(x.node('library-monitor').textContent,/09:00/);assert.match(x.node('library-monitor').textContent,/2026/)}
  setLang('zh-CN');renderMonitorControl(x.ctx,x.project);
  const records=walk(x.node('library-monitor')).find(n=>n.className==='monitor-records');assert.ok(records);assert.equal(records.open,false);
  const controls=walk(x.node('library-monitor'));
  await controls.find(n=>n.tagName==='button'&&n.textContent==='恢复自动同步').onclick();
  const toggle=controls.find(n=>n.id==='library-monitor-enabled');assert.equal(toggle.disabled,false);toggle.checked=false;await toggle.onchange();
  assert.deepEqual(x.calls,[true,false]);
 }finally{x.close()}
});


test('product summary keeps review and core facts visible while supplementary facts are folded',()=>{
 const x=fixture();try{
  renderAssetsView(x.ctx);
  const summary=x.node('library-profile-summary'),more=walk(summary).find(n=>n.className==='library-profile-more');
  assert.ok(more);assert.equal(more.open,false);
  assert.match(more.textContent,/Audience/);assert.match(more.textContent,/Scenario/);assert.match(more.textContent,/Difference/);
  const visible=summary.children.filter(n=>n!==more).map(n=>n.textContent).join(' ');
  assert.match(visible,/Original positioning/);assert.match(visible,/Feature/);assert.match(visible,/待审核/);
  assert.ok(walk(x.node('library-copy-actions')).find(n=>n.textContent==='确认当前版本'));
 }finally{x.close()}
});

test('failed website sync offers an actionable route without changing its enabled state',async()=>{
 const x=fixture();try{
  const navigations=[];x.ctx.onNavigate=view=>navigations.push(view);
  x.project.library.monitor={enabled:true,error:'failed'};
  renderMonitorControl(x.ctx,x.project);
  const nodes=walk(x.node('library-monitor'));
  await nodes.find(n=>n.tagName==='button'&&n.textContent==='前往更新资料').onclick();
  assert.deepEqual(navigations,['assets']);
  assert.equal(nodes.find(n=>n.id==='library-monitor-enabled').checked,true);assert.deepEqual(x.calls,[]);
 }finally{x.close()}
});
