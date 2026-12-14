// 薄入口仅协调界面；业务读写全部由 adapter 完成。
import {createWorkbenchAdapter} from './core/adapter.js';
import {applyLanguageToDom,t} from './core/i18n.js';
import {installCustomSelectGlobals,syncAllCustomSelects} from './components/custom-select.js';
import {installModalGlobals,showToast,resetTransientUi,openModal,closeModal} from './components/modal.js';
import {renderTopbar,bindTopbarEvents,closeProjectMenu} from './views/topbar.js';
import {renderInboxView,bindInboxEvents} from './views/inbox-view.js';
import {renderTasksView,bindTasksEvents} from './views/tasks-view.js';
import {renderAssetsView,bindAssetsEvents} from './views/assets-view.js';
import {renderSettingsView,bindSettingsEvents,resetSettingsDraft,hasSettingsDraft} from './views/settings-view.js';

import {createPageReload} from './components/page-reload.js';

const adapter=createWorkbenchAdapter();
const reloaded = globalThis.performance?.getEntriesByType?.('navigation')[0]?.type === 'reload';
const statusBar=document.createElement('section');statusBar.id='read-status';statusBar.className='read-status';statusBar.setAttribute('role','status');
const statusMessage=document.createElement('span');statusMessage.id='read-message';statusMessage.className='read-status-message';
const statusActions=document.createElement('div');statusActions.className='read-status-actions';
const refreshButton=document.createElement('button');refreshButton.id='refresh-state';refreshButton.type='button';refreshButton.className='btn-secondary btn-compact';
const reloadButton=document.createElement('button');reloadButton.id='reload-page';reloadButton.type='button';reloadButton.className='btn-secondary btn-compact';
statusActions.append(refreshButton,reloadButton);
statusBar.append(statusMessage,statusActions);document.querySelector('main').before(statusBar);
const pageReload=createPageReload({
 adapter,
 hasDraft:hasSettingsDraft,
 documentProject:()=>new URL(location.href).searchParams.get('projectId'),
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
reloadButton.addEventListener('click',()=>pageReload.request());
let renderedProject=null,renderedEpoch=-1;
function renderReadStatus(){
 const s=adapter.state;
 pageReload.sync();
 reloadButton.textContent=t('reload_page');reloadButton.disabled=!pageReload.available();
 statusBar.setAttribute('role',s.readFailed?'alert':'status');
 statusBar.classList.toggle('is-stale',s.readFailed);
 statusMessage.textContent=s.loading?adapter.text('loading'):s.readFailed?(s.error?adapter.errorText(s.error):adapter.text('read_failed')):s.trusted?adapter.text('read_ready'):adapter.text('unknown');
 if (reloaded && s.trusted && !s.loading && !s.readFailed) {
  statusMessage.textContent += ' · ' + t('page_reloaded');
 }
 if(s.lastSuccess)statusMessage.textContent+=' · '+adapter.text('last_success')+' '+new Date(s.lastSuccess).toLocaleString();
 refreshButton.textContent=adapter.text('refresh');refreshButton.setAttribute('aria-disabled',String(s.loading||s.saving));
}
function onRenderAll(){
 const project=adapter.currentProject();
 const identityChanged=renderedProject!==project.id||renderedEpoch!==adapter.state.projectEpoch;
 if(identityChanged){resetTransientUi();resetSettingsDraft();renderedProject=project.id;renderedEpoch=adapter.state.projectEpoch;}
 document.title=`${project.name} · ${t('page_title')}`;
 renderTopbar(ctx);renderReadStatus();
 const view=adapter.state.currentView;
 if(identityChanged||view==='inbox')renderInboxView(ctx);
 if(identityChanged||view==='tasks')renderTasksView(ctx);
 if(identityChanged||view==='assets')renderAssetsView(ctx);
 if(identityChanged||view==='settings')renderSettingsView(ctx);
 if(view!=='settings') document.getElementById('save-bar').hidden=true;
 syncAllCustomSelects();
}
function onNavigate(view,{focus=false}={}){
 adapter.setView(view);
 document.querySelectorAll('.nav-tab').forEach(tab=>tab.setAttribute('aria-selected',String(tab.dataset.view===adapter.state.currentView)));
 document.querySelectorAll('.view').forEach(section=>{section.hidden=section.id!=='view-'+adapter.state.currentView;});
 onRenderAll();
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
async function refresh(){
 if(adapter.state.loading||adapter.state.saving)return;
 const pending=adapter.refresh();renderReadStatus();
 try{await pending;}catch{}
 onRenderAll();
}
const ctx={adapter,onRenderAll,onNavigate,onLanguageChanged,onResetSettingsDraft:resetSettingsDraft,runAction};
adapter.restoreUiState();installCustomSelectGlobals();installModalGlobals(closeProjectMenu);
bindTopbarEvents(ctx);bindInboxEvents(ctx);bindTasksEvents(ctx);bindAssetsEvents(ctx);bindSettingsEvents(ctx);
refreshButton.addEventListener('click',refresh);
window.addEventListener('hashchange',()=>{const view=location.hash.slice(1);onNavigate(view,{focus:true});});
window.addEventListener('popstate',()=>{onNavigate(location.hash.slice(1));void refresh();});
applyLanguageToDom(adapter.currentProject().name,syncAllCustomSelects);onNavigate(adapter.state.currentView);void refresh();
