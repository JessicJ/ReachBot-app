// 薄入口仅协调界面；业务读写全部由 adapter 完成。
import {createWorkbenchAdapter} from './core/adapter.js';
import {applyLanguageToDom,t,words,languagePreference,setLang} from './core/i18n.js';
import {installCustomSelectGlobals,syncAllCustomSelects} from './components/custom-select.js';
import {installModalGlobals,showToast,resetTransientUi,openModal,closeModal} from './components/modal.js';
import {renderTopbar,bindTopbarEvents,closeProjectMenu} from './views/topbar.js';
import {renderInboxView,bindInboxEvents} from './views/inbox-view.js';
import {renderMarketProgress,workbenchTaskText,renderTaskOperationState,renderTasksView,bindTasksEvents,hasCandidateDrafts,hasLiveInputDraft} from './views/tasks-view.js';
import {focusLibraryReview,renderAssetsView,renderLibraryProgress,bindAssetsEvents,hasLibraryDraft,discardLibraryDraft} from './views/assets-view.js';
import {renderSettingsView,bindSettingsEvents,resetSettingsDraft,hasSettingsDraft} from './views/settings-view.js';

import {renderNextStep} from './components/next-step.js';
import {createPageReload,createAutomaticUpdate} from './components/page-reload.js';

const adapter=createWorkbenchAdapter();
const statusBar=document.createElement('section');statusBar.id='read-status';statusBar.className='read-status';statusBar.setAttribute('role','status');statusBar.hidden=true;
const statusMessage=document.createElement('span');statusMessage.id='read-message';statusMessage.className='read-status-message';
const statusActions=document.createElement('div');statusActions.className='read-status-actions';
const refreshButton=document.createElement('button');refreshButton.id='refresh-state';refreshButton.type='button';refreshButton.className='refresh-state';refreshButton.textContent='↻';
const workPill=document.createElement('button');workPill.id='topbar-work-pill';workPill.type='button';workPill.className='topbar-work-pill';workPill.hidden=true;
workPill.addEventListener('click',()=>onNavigate(workPill.dataset?.targetView||'tasks'));
const reloadButton=document.createElement('button');reloadButton.id='reload-page';reloadButton.type='button';reloadButton.className='btn-text btn-compact';
document.querySelector('.topbar-right').append(workPill,refreshButton);
statusActions.append(reloadButton);
statusBar.append(statusMessage,statusActions);document.querySelector('main').before(statusBar);
const pageReload=createPageReload({
 adapter,
 hasDraft:adapter=>hasSettingsDraft(adapter)||hasCandidateDrafts(adapter)||hasLibraryDraft(adapter)||hasLiveInputDraft(adapter),
 documentProject:()=>new URL(location.href).searchParams.get('projectId'),
 documentProduct:()=>new URL(location.href).searchParams.get('productId')||'default',
 confirmationOpen:()=>!document.getElementById('modal-backdrop').hidden,
 cancelConfirmation:()=>closeModal({restoreFocus:false}),
 reload:()=>window.location.reload(),
 confirmDiscard:(confirm,cancel)=>openModal(t('reload_page'),body=>{
  const description=document.createElement('p');description.textContent=t('reload_draft_warning');
  const cancelButton=document.createElement('button');cancelButton.type='button';cancelButton.className='btn-secondary modal-inline-action';cancelButton.textContent=t('cancel');
  cancelButton.onclick=()=>{cancel();closeModal();};
  const confirmButton=document.createElement('button');confirmButton.type='button';confirmButton.className='btn-primary modal-inline-action';confirmButton.textContent=t('reload_discard');
  confirmButton.onclick=()=>{closeModal({restoreFocus:false});confirm();};
  body.append(description,cancelButton,confirmButton);
 })
});
const hasDraft=adapter=>hasSettingsDraft(adapter)||hasCandidateDrafts(adapter)||hasLibraryDraft(adapter)||hasLiveInputDraft(adapter);
const automaticUpdate=createAutomaticUpdate({adapter,hasDraft,
 blocked:()=>!document.getElementById('modal-backdrop').hidden||Boolean(document.activeElement?.matches?.('input, textarea, select, [contenteditable="true"]')),
 reload:()=>window.location.reload(),onChange:()=>renderReadStatus()});
reloadButton.addEventListener('click',()=>pageReload.request());
let renderedProject=null,renderedEpoch=-1;
const pollFailures=new Map();
let renderFailed=false;
function trackPoll(kind,source,failed){
 if(adapter.state.raw?.[kind]!==source)return;
 const {count=0,since=Date.now()}=pollFailures.get(kind)??{};
 if(failed)pollFailures.set(kind,{count:count+1,since});
 else pollFailures.delete(kind);
 if(count>=2||failed&&count===1)renderReadStatus();
}
function renderReadStatus(){
 const s=adapter.state;
 pageReload.sync();
 reloadButton.textContent=t('reload_page');reloadButton.disabled=!pageReload.available();
 const delayed=[...pollFailures.values()].filter(f=>f.count>=2);
 const reconnecting=delayed.length>0;
 const showRefresh=s.readFailed||delayed.some(f=>Date.now()-f.since>=30_000);
 refreshButton.hidden=false;
 refreshButton.title=adapter.text('refresh');
 refreshButton.setAttribute('aria-label',refreshButton.title);
 refreshButton.setAttribute('aria-busy',String(s.loading));
 refreshButton.classList.toggle('needs-attention',showRefresh);
 reloadButton.hidden=!renderFailed&&(!s.readFailed||!s.trusted)&&!automaticUpdate.pending;
 statusActions.hidden=reloadButton.hidden;
 statusBar.setAttribute('role',renderFailed||s.readFailed?'alert':'status');
 statusBar.classList.toggle('is-stale',renderFailed||s.readFailed||reconnecting);
 const work=workbenchTaskText(s.raw?.live,s.raw?.library);
 const hasAlert=Boolean(renderFailed||reconnecting||s.readFailed||automaticUpdate.pending);
 statusBar.hidden=!hasAlert;
 statusMessage.textContent=s.loading?adapter.text('loading'):s.readFailed?(s.error?adapter.errorText(s.error):adapter.text('read_failed')):s.trusted?adapter.text('read_ready'):adapter.text('unknown');
 if(automaticUpdate.pending&&!s.readFailed)statusMessage.textContent=words('新版已就绪，保存或结束编辑后将自动更新页面。','An update is ready. The page will update after you save or finish editing.','更新の準備ができました。保存または編集終了後に自動更新します。','Ein Update ist bereit. Nach dem Speichern oder Bearbeiten wird die Seite automatisch aktualisiert.');
 if(automaticUpdate.pending&&!s.readFailed&&hasLiveInputDraft(adapter))statusMessage.textContent=words(
  '新版已就绪。「分发任务」有未保存的设置，保留修改会暂缓更新。可在「立即发现」旁撤销修改。',
  'An update is ready. Unsaved discovery settings are keeping this page open. You can undo them next to Discover now.',
  '更新の準備ができました。未保存の設定があるため更新を保留しています。「今すぐ探す」の横で変更を取り消せます。',
  'Update bereit. Ungespeicherte Sucheinstellungen verzögern das Update. Neben „Jetzt entdecken“ können Sie Änderungen verwerfen.');
 const pill=globalThis.document?.getElementById?.('topbar-work-pill');
 if(pill){
  if(work&&!hasAlert){
   const live=s.raw?.live??{},library=s.raw?.library??{};
   const pendingStates=['submitting','queued','running','waiting'];
   const activeTasks=(live.aiTasks??[]).filter(item=>pendingStates.includes(item.status));
   const briefRunning=Boolean(library.collecting||library.generating||['collecting',...pendingStates].includes(library.briefStatus)||activeTasks.some(item=>item.kind==='brief'));
   const discoverRunning=Boolean(['planning','running'].includes(live.marketStatus??live.lastRun?.status)||activeTasks.some(item=>['market','score'].includes(item.kind)));
   const draftRunning=Boolean(activeTasks.some(item=>['outreach','check','translate'].includes(item.kind)));
   const briefWarn=Boolean(!briefRunning&&['review','failed'].includes(library.briefStatus));
   pill.dataset.targetView=briefRunning||briefWarn?'assets':'tasks';
   pill.className='topbar-work-pill'+(briefWarn?' is-warn':' is-running');
   pill.textContent=briefRunning?words('正在整理官网','Updating profile','サイト整理中','Profil wird aktualisiert')
    :discoverRunning?words('正在发现渠道','Finding channels','チャネル検索中','Kanalsuche läuft')
    :draftRunning?words('正在准备稿件','Preparing draft','下書き準備中','Entwurf in Arbeit')
    :briefWarn?words('产品资料待处理','Profile needs review','資料の確認が必要','Profil prüfen')
    :words('后台处理中','Working','処理中','Wird verarbeitet');
   pill.title=work;
   pill.hidden=false;
  }else{
   pill.hidden=true;
  }
 }
 if(reconnecting&&!s.readFailed)statusMessage.textContent=words('正在重新连接…','Reconnecting…','再接続しています…','Verbindung wird wiederhergestellt…');
 else if(s.readFailed&&s.lastSuccess)statusMessage.textContent+=' · '+adapter.text('last_success')+' '+new Date(s.lastSuccess).toLocaleString();
 if(renderFailed&&!s.readFailed)statusMessage.textContent=words('页面显示异常，请刷新状态。','Unable to display this page. Refresh status.','画面を表示できません。状態を更新してください。','Seite nicht verfügbar. Status aktualisieren.');
 refreshButton.setAttribute('aria-disabled',String(s.loading||adapter.isBusy('/api/config')));
}
function onRenderAll(){
 renderFailed=false;
 try{renderCurrentView()}
 catch(cause){
  renderFailed=true;
  console.error('Workbench rendering failed',cause?.name);
  renderReadStatus();
 }
}
function renderCurrentView(){
 const project=adapter.currentProject();
 const firstRender=renderedEpoch===-1;
 const identityChanged=renderedProject!==project.id||renderedEpoch!==adapter.state.projectEpoch;
 if(identityChanged){pollFailures.clear();resetTransientUi();resetSettingsDraft();discardLibraryDraft(adapter);renderedProject=project.id;renderedEpoch=adapter.state.projectEpoch;}
 document.title=`${project.name} · ${t('page_title')}`;
 renderTopbar(ctx);renderReadStatus();
 const view=adapter.state.currentView;
 // Render only the selected tab on startup. On identity changes purge old content everywhere.
 const clearPrevious=identityChanged&&!firstRender;
 if(clearPrevious||view==='inbox')renderInboxView(ctx);
 if(clearPrevious||view==='tasks')renderTasksView(ctx);
 if(clearPrevious||view==='assets')renderAssetsView(ctx);
 if(clearPrevious||view==='settings')renderSettingsView(ctx);
 if(view!=='settings') document.getElementById('save-bar').hidden=true;
 renderNextStep(ctx,project);
 syncAllCustomSelects();
}
function onNavigate(view,{focus=false}={}){
 if(view!=='tasks'){
  pollFailures.delete('live');
  for(const row of document.querySelectorAll('#view-tasks .live-candidate[open]'))row.open=false;
 }
 adapter.setView(view);
 document.querySelectorAll('.nav-tab').forEach(tab=>tab.setAttribute('aria-selected',String(tab.dataset.view===adapter.state.currentView)));
 document.querySelectorAll('.view').forEach(section=>{section.hidden=section.id!=='view-'+adapter.state.currentView;});
 onRenderAll();
 void followLibrary();
 if(focus){const heading=document.querySelector('#view-'+adapter.state.currentView+' h1');if(heading){heading.tabIndex=-1;heading.focus();}}
}
function onLanguageChanged(){applyLanguageToDom(adapter.currentProject().name,syncAllCustomSelects);onRenderAll();}
async function runAction(action,{success}={}){
 const owner=adapter.state.currentProjectId,epoch=adapter.state.projectEpoch;
 const current=()=>owner===adapter.state.currentProjectId&&epoch===adapter.state.projectEpoch;
 try{const pending=action();onRenderAll();const result=await pending;onRenderAll();if(current()&&success)showToast(typeof success==='function'?success(result):success);return result;}
 catch(error){onRenderAll();if(current())showToast(adapter.errorText(error));return null;}
 finally{renderReadStatus();}
}
let retryTimer=null;
async function refresh(attempt=0){
 if(adapter.state.loading||adapter.isBusy('/api/config'))return;
 clearTimeout(retryTimer);
 const pending=adapter.refresh();
 renderReadStatus();
 try{await pending;pollFailures.clear()}
 catch(cause){
  const {currentProjectId,projectEpoch,error}=adapter.state;
  if(attempt<3&&['READ_FAILED','READ_TIMEOUT','READ_INVALID'].includes(cause?.code)){
   retryTimer=setTimeout(()=>{
    const s=adapter.state;
    if(s.currentProjectId===currentProjectId&&s.projectEpoch===projectEpoch&&s.readFailed&&s.error===error&&!s.saving)void refresh(attempt+1);
   },[1000,3000,10000][attempt]);
  }
 }
 onRenderAll();automaticUpdate.start();
}
let watchingLibrary=false,libraryRefreshPending=false;
function reveal(id){
 const element=document.getElementById(id);
 if(!element)return;
 element.scrollIntoView?.({block:'center'});
 element.focus?.({preventScroll:true});
}
function reviewProfile(){
 onNavigate('assets');
 const {library}=adapter.currentProject();
 if(library?.site&&library.draft?.sourceVersion===library.site.version&&adapter.canWrite('/api/library/review')){
  focusLibraryReview();
 }else reveal('btn-sync-site');
}
function openMailThread(id){
 const message=adapter.currentProject().messages.find(m=>m.gmailCandidateId===id);
 if(!message){openStep({kind:'queue'});return}
 adapter.setChannelFilter('all');
 adapter.setInboxFilter(message.category);
 adapter.selectMessage(message.id);
 onNavigate('inbox');
 const pane=document.getElementById('message-detail');
 pane.tabIndex=-1;reveal('message-detail');
}
function openStep(step){
 switch(step.kind){
  case 'verify':return openMailThread(step.id);
  case 'queue':onNavigate('tasks');document.querySelector('.outreach-summary')?.scrollIntoView?.({block:'center'});break;
 }
}
const ctx={adapter,onRenderAll,onNavigate,openStep,openMailThread,reviewProfile,onLanguageChanged,onResetSettingsDraft:resetSettingsDraft,runAction};
adapter.restoreUiState();installCustomSelectGlobals();installModalGlobals(closeProjectMenu);
bindTopbarEvents(ctx);bindInboxEvents(ctx);bindTasksEvents(ctx);bindAssetsEvents(ctx);bindSettingsEvents(ctx);
refreshButton.addEventListener('click',()=>refresh());
document.addEventListener('click',event=>{
 if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 const anchor=event.target?.closest?.('a[href][target="_blank"]');
 if(!anchor)return;
 let parsed;
 try{parsed=new URL(anchor.href);}catch{return;}
 if(!['https:','http:'].includes(parsed.protocol)||parsed.origin===location.origin)return;
 event.preventDefault();
 void adapter.openExternalUrl(parsed.href).catch(async()=>{
  const opened=window.open?.(parsed.href,'_blank','noopener,noreferrer');
  if(!opened){
   try{
    await navigator.clipboard?.writeText(parsed.href);
    showToast(words('无法直接打开浏览器，已复制链接：'+parsed.href,'Could not open browser; link copied: '+parsed.href,'ブラウザを開けなかったためリンクをコピーしました：'+parsed.href,'Browser konnte nicht geöffnet werden; Link kopiert: '+parsed.href));
   }catch{
    showToast(words('无法直接打开外部链接，请右键复制链接地址。','Could not open external link. Right-click to copy the URL.','外部リンクを開けませんでした。右クリックでURLをコピーしてください。','Externer Link konnte nicht geöffnet werden. Rechtsklick zum Kopieren.'));
   }
  }
 });
});
window.addEventListener('languagechange',()=>{if(languagePreference()==='system'){setLang('system');onLanguageChanged()}});
window.addEventListener('hashchange',()=>{const view=location.hash.slice(1);onNavigate(view,{focus:true});});
window.addEventListener('popstate',()=>{onNavigate(location.hash.slice(1));void refresh();});


for(const event of ['input','change','pointerdown','keydown'])document.addEventListener(event,pageReload.revoke,true);
window.addEventListener('beforeunload',event=>{if(!pageReload.consumeApproval()&&hasDraft(adapter)){event.preventDefault();event.returnValue='';}});

// Follow scheduled runs and runs started in another window without replacing a form in use.
let watchingMarket=false;
async function followMarkets(){
 const s=adapter.state,live=s.raw?.live;
 if(watchingMarket||document.hidden||s.currentView!=='tasks'||!live||!adapter.canWrite())return;
 watchingMarket=true;
 try{
  const {lastRun,version,marketPlan}=await adapter.liveProgress();
  trackPoll('live',live,false);
  if(s.currentView!=='tasks'||s.raw?.live!==live||!adapter.canWrite())return;
  const target=document.getElementById('live-market-progress');
  if(lastRun?.mode&&target&&['planning','running'].includes(lastRun.status)){
   renderMarketProgress(target,lastRun);
   // Keep the pause control on the current schedule revision.
   if(version!==live.version&&lastRun.scheduled&&!hasDraft(adapter)&&document.getElementById('modal-backdrop').hidden)await refresh();
  }else if((version!==live.version||JSON.stringify(marketPlan??null)!==JSON.stringify(live.marketPlan??null))&&document.getElementById('modal-backdrop').hidden&&!document.activeElement?.matches?.('input,textarea,select')){
   await refresh();
  }
 }catch{if(s.currentView==='tasks')trackPoll('live',live,true)}finally{watchingMarket=false}
}
window.setInterval?.(followMarkets,4000);

// Query the server-owned operation after navigation or returning to the window.
async function followLibrary(){
 const s=adapter.state,library=s.raw?.library;
 if(watchingLibrary||document.hidden||!library||!s.trusted||s.readFailed||s.loading)return;
 watchingLibrary=true;
 try{
  const update=await adapter.libraryProgress();
  trackPoll('library',library,false);
  if(s.raw?.library!==library||!s.trusted||s.readFailed)return;
  const live=s.raw.live??(s.raw.live={});
  const taskKey=t=>[t.kind,t.candidateId??'',t.status].join('|');
  const previous=live.aiTasks??[],next=update.aiTasks??[];
  const pending=['submitting','queued','running','waiting'];
  const nextKeys=new Set(next.map(taskKey));
  const businessBefore=live.marketStatus??live.lastRun?.status??null;
  const businessAfter=update.marketStatus??businessBefore;
  const completed=previous.some(t=>pending.includes(t.status)&&!nextKeys.has(taskKey(t))&&
   !next.some(n=>n.kind===t.kind&&n.candidateId===t.candidateId&&pending.includes(n.status)))||
   (['planning','running'].includes(businessBefore)&&!['planning','running'].includes(businessAfter));
  Object.assign(live,{aiTasks:next,marketStatus:businessAfter});
  renderReadStatus();
  if(s.currentView==='tasks')renderTaskOperationState(ctx);
  const before=JSON.stringify([library.collecting,library.generating,library.briefStatus,library.revision,library.site?.version??null]);
  const after=JSON.stringify([update.collecting,update.generating,update.briefStatus,update.revision,update.sourceVersion??null]);
  if(before!==after){
   if(library.revision!==update.revision||(library.site?.version??null)!==(update.sourceVersion??null)||
      (library.generating||library.collecting)&&!update.generating&&!update.collecting)libraryRefreshPending=true;
   Object.assign(library,{collecting:update.collecting,generating:update.generating,briefStatus:update.briefStatus});
   if(s.currentView==='assets')renderLibraryProgress(ctx);
  }
  if(before!==after||completed||previous.length!==next.length)renderNextStep(ctx,adapter.currentProject());
  if(completed||update.campaignRevision!==undefined&&update.campaignRevision!==s.raw.mail?.outreach?.campaign?.revision)libraryRefreshPending=true;
  if(libraryRefreshPending&&!hasDraft(adapter)&&document.getElementById('modal-backdrop').hidden&&!document.activeElement?.matches?.('input,textarea,select')&&!adapter.isBusy?.('/api/config')){
   await refresh();libraryRefreshPending=Boolean(s.readFailed);
  }
 }catch{trackPoll('library',library,true)}finally{watchingLibrary=false}
}
window.setInterval?.(followLibrary,3000);
window.addEventListener('focus',()=>void followLibrary());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void followLibrary()});

// Install recovery and draft protection before any view renders. Start the read
// independently so a broken placeholder cannot prevent the first request.
void refresh();
try{
 applyLanguageToDom(adapter.currentProject().name,syncAllCustomSelects);
 onNavigate(adapter.state.currentView);
}catch(cause){renderFailed=true;console.error('Workbench startup failed',cause?.name);renderReadStatus()}
