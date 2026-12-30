import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const pollSource=source.slice(source.indexOf('const pollFailures='),source.indexOf('function renderReadStatus()'));
const followSource=pollSource+source.slice(source.indexOf('async function followLibrary(){'),source.indexOf("window.setInterval?.(followLibrary,3000)"));
function fixture(){
 const library={revision:1,site:{version:1},collecting:false,generating:true,briefStatus:'queued'};
 let result={collecting:false,generating:true,briefStatus:'running',revision:1,sourceVersion:1},draft=false,refreshes=0,renders=0,requests=0;
 const adapter={currentProject:()=>adapter.state.raw,state:{trusted:true,currentView:'assets',raw:{library},saving:false},canWrite:()=>true,libraryProgress:async()=>{requests++;return result}};
 const document={hidden:false,activeElement:null,getElementById:()=>({hidden:true})};
 const refresh=async()=>{refreshes++;Object.assign(library,result);library.site.version=result.sourceVersion};
 const follow=Function('adapter','document','hasDraft','renderLibraryProgress','ctx','refresh','renderReadStatus','renderTaskOperationState','renderNextStep',`let watchingLibrary=false,libraryRefreshPending=false;${followSource};return Object.assign(followLibrary,{pollFailures})`)(adapter,document,()=>draft,()=>renders++,{},refresh,()=>{},()=>{},()=>{});
 return {library,adapter,document,follow,setResult:r=>result=r,setDraft:d=>draft=d,counts:()=>({refreshes,renders,requests})};
}
test('progress polling updates the button while drafts defer full refresh until safe',async()=>{
 const x=fixture();x.setDraft(true);await x.follow();
 assert.equal(x.library.briefStatus,'running');assert.deepEqual(x.counts(),{refreshes:0,renders:1,requests:1});
 x.setResult({collecting:false,generating:false,briefStatus:null,revision:2,sourceVersion:1});
 await x.follow();assert.equal(x.counts().refreshes,0);
 x.setDraft(false);await x.follow();assert.equal(x.counts().refreshes,1);
 await x.follow();assert.equal(x.counts().refreshes,1);
});
test('polling follows other views while skipping hidden windows and ignores late product changes',async()=>{
 const x=fixture();x.document.hidden=true;await x.follow();assert.equal(x.counts().requests,0);
 x.document.hidden=false;x.adapter.state.currentView='inbox';await x.follow();assert.equal(x.counts().requests,1);
 x.adapter.state.currentView='assets';x.adapter.libraryProgress=async()=>{x.adapter.state.raw.library={};return {generating:false}};
 await x.follow();assert.equal(x.counts().renders,0);
});

test('progress continues in the original window while the sync write is pending',async()=>{
 const x=fixture();x.adapter.state.saving=true;x.adapter.canWrite=()=>false;
 await x.follow();assert.equal(x.library.briefStatus,'running');
 assert.equal(x.counts().requests,1);assert.equal(x.counts().refreshes,0);
});
test('stable business state and changing observation times never replace the page',async()=>{
 const x=fixture();
 x.library.generating=false;x.library.briefStatus=null;
 x.adapter.state.raw.live={lastRun:{status:'completed'},aiTasks:[{kind:'market',status:'running',at:'old'}]};
 x.setResult({collecting:false,generating:false,briefStatus:null,revision:1,sourceVersion:1,marketStatus:'completed',aiTasks:[{kind:'market',status:'running',at:'new'}]});
 await x.follow();assert.equal(x.counts().refreshes,0);
 x.setResult({collecting:false,generating:false,briefStatus:null,revision:1,sourceVersion:1,marketStatus:'completed',aiTasks:[{kind:'market',status:'waiting',at:'newer'}]});
 await x.follow();assert.equal(x.counts().refreshes,0);
 x.setResult({collecting:false,generating:false,briefStatus:null,revision:1,sourceVersion:1,marketStatus:'completed',aiTasks:[{kind:'market',status:'ready',at:'newest'}]});
 await x.follow();assert.equal(x.counts().refreshes,1);
 await x.follow();assert.equal(x.counts().refreshes,1);
});

test('repeated progress failures are tracked until progress returns',async()=>{
 const x=fixture(),progress=x.adapter.libraryProgress;
 x.adapter.libraryProgress=async()=>{throw Error('offline')};
 await x.follow();await x.follow();
 assert.equal(x.follow.pollFailures.get('library').count,2);
 x.adapter.libraryProgress=progress;await x.follow();
 assert.equal(x.follow.pollFailures.has('library'),false);
});

test('reconnection stays quiet, highlights permanent refresh after 30 seconds and clears per source',()=>{
 const code=source.slice(source.indexOf('const pollFailures='),source.indexOf('function onRenderAll()'));
 const raw={library:{},live:{}},state={raw,trusted:true,lastSuccess:1000,readFailed:false};
 const element=()=>({setAttribute(){},classList:{toggle(key,value){this[key]=value}}});
 let now=0;
 const ui={adapter:{state,text:key=>key,isBusy:()=>false},pageReload:{sync(){},available:()=>true},
  t:key=>key,words:zh=>zh,automaticUpdate:{pending:false},workbenchTaskText:()=>'',
  statusBar:element(),statusActions:element(),statusMessage:element(),refreshButton:element(),reloadButton:element()};
 const {trackPoll,renderReadStatus}=Function(...Object.keys(ui),'clock',
  'const Date=class extends globalThis.Date {static now(){return clock()}};'+code+';return {trackPoll,renderReadStatus}')(...Object.values(ui),()=>now);
 const poll=(kind,failed=true)=>trackPoll(kind,raw[kind],failed);
 renderReadStatus();
 poll('library');
 assert.equal(ui.statusBar.hidden,true);
 now=3000;poll('library');
 assert.equal(ui.statusBar.hidden,false);
 assert.equal(ui.statusMessage.textContent,'正在重新连接…');
 assert.equal(ui.statusActions.hidden,true);
 now=29999;poll('library');
 assert.equal(ui.refreshButton.hidden,false);assert.equal(ui.refreshButton.classList['needs-attention'],false);
 now=30000;poll('library');
 assert.equal(ui.refreshButton.hidden,false);
 assert.equal(ui.statusActions.hidden,true);assert.equal(ui.refreshButton.classList['needs-attention'],true);
 assert.equal(ui.reloadButton.hidden,true);
 poll('live');poll('live');poll('library',false);
 assert.equal(ui.refreshButton.hidden,false);assert.equal(ui.refreshButton.classList['needs-attention'],false);
 assert.equal(ui.statusBar.hidden,false);
 trackPoll('live',{},false);
 assert.equal(ui.statusBar.hidden,false);
 poll('live',false);
 assert.equal(ui.statusBar.hidden,true);
 state.readFailed=true;renderReadStatus();
 assert.equal(ui.refreshButton.hidden,false);
 assert.equal(ui.reloadButton.hidden,false);
});
