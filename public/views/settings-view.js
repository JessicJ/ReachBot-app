import {t,getLang} from '../core/i18n.js';
import {syncCustomSelect} from '../components/custom-select.js';
import {showToast} from '../components/modal.js';
let prefsDraft=null, owner=null, error=null, initializedTrusted=false, ownerEpoch=null, generation=0;
export function resetSettingsDraft(){prefsDraft=null;owner=null;error=null;initializedTrusted=false;ownerEpoch=null;generation++}
export function hasSettingsDraft(adapter) {
  if (!initializedTrusted && adapter.state.trusted) return false;
  if (!prefsDraft || owner !== adapter.state.currentProjectId || ownerEpoch !== adapter.state.projectEpoch) return false;
  const project = adapter.currentProject();
  return prefsDraft.timezone !== project.timezone || prefsDraft.confirmed !== Boolean(project.config?.confirmed);
}
function init(adapter){generation++;error=null;ownerEpoch=adapter.state.projectEpoch;owner=adapter.state.currentProjectId;prefsDraft={timezone:adapter.currentProject().timezone || '',confirmed:Boolean(adapter.currentProject().config?.confirmed)};initializedTrusted=adapter.state.trusted}
function feedback(message,invalid=false,failed=false){const element=document.getElementById('settings-feedback');element.textContent=message;element.setAttribute('role',failed?'alert':'status');invalid?document.getElementById('pref-custom-timezone').setAttribute('aria-invalid','true'):document.getElementById('pref-custom-timezone').removeAttribute('aria-invalid')}
export function renderSettingsView({adapter}) {
  const project=adapter.currentProject();if(!prefsDraft||owner!==adapter.state.currentProjectId||ownerEpoch!==adapter.state.projectEpoch||(!initializedTrusted&&adapter.state.trusted))init(adapter);
  for(const [id,key]of [['pref-project-name','name'],['pref-domain','domain'],['pref-site-url','siteUrl'],['pref-signature','signature']])document.getElementById(id).value=project[key] || t('unknown');
  const lang=document.getElementById('pref-language');lang.value=getLang();syncCustomSelect(lang);
  const timezone=document.getElementById('pref-timezone');for(let index=timezone.options.length-1;index>=0;index--)if(timezone.options[index].settingsDraftOption)timezone.remove(index);if(prefsDraft.timezone&&![...timezone.options].some(option=>option.value===prefsDraft.timezone)){const option=document.createElement('option');option.settingsDraftOption=true;option.value=prefsDraft.timezone;option.textContent=prefsDraft.timezone;timezone.append(option)}timezone.value=prefsDraft.timezone;timezone.disabled=adapter.state.saving;syncCustomSelect(timezone);
  document.getElementById('pref-custom-timezone').value=prefsDraft.timezone;document.getElementById('pref-custom-timezone').disabled=adapter.state.saving;
  document.getElementById('pref-confirmed').checked=prefsDraft.confirmed;
  const changes=[];
  if(prefsDraft.timezone!==project.timezone)changes.push(t('diff_tz')+': '+(project.timezone||t('unknown'))+' → '+prefsDraft.timezone);
  if(prefsDraft.confirmed!==Boolean(project.config?.confirmed))changes.push(t('confirm_config')+': '+t(project.config?.confirmed?'yes':'no')+' → '+t(prefsDraft.confirmed?'yes':'no'));
  document.getElementById('save-bar').hidden=!changes.length;document.getElementById('save-bar-text').textContent=changes.length?t('save_pending_prefix')+changes.join(' · '):'';
  const running=Boolean(project.settingsLocked);
  timezone.disabled=adapter.state.saving||running||!adapter.state.trusted;syncCustomSelect(timezone);document.getElementById('pref-custom-timezone').disabled=adapter.state.saving||running||!adapter.state.trusted;document.getElementById('pref-confirmed').disabled=adapter.state.saving||running||!adapter.state.trusted;
  document.getElementById('btn-save-prefs').disabled=adapter.state.saving||!adapter.canWrite()||running||adapter.state.conflicted;document.getElementById('btn-discard-prefs').disabled=adapter.state.saving;document.getElementById('btn-reload-baseline').disabled=adapter.state.saving;
  document.getElementById('pref-mailbox-desc').textContent=[adapter.text(project.capabilities.environment==='controlled'?'permission_unverified':'environment_unsupported'),adapter.text(project.capabilities.state==='ready'?'running_status':project.capabilities.state),adapter.text(typeof project.capabilities.configConfirmed==='boolean'?(project.capabilities.configConfirmed?'saved_confirmed':'saved_unconfirmed'):'saved_confirmation_unknown')].join(' · ');
  feedback(error ? (error.fields?.includes('timezone')?adapter.text('timezone_invalid'):adapter.errorText(error)) : (running?t('settings_lock'):''),Boolean(error?.fields?.includes('timezone')),Boolean(error));
}
export function bindSettingsEvents({adapter,onRenderAll,onLanguageChanged}) {
  document.getElementById('pref-language').addEventListener('change',event=>{adapter.setLanguage(event.target.value);onLanguageChanged();showToast(t('toast_lang'))});
  const change=event=>{if(!prefsDraft)init(adapter);if(event.target.id==='pref-language'||adapter.state.saving)return;if(event.target.id==='pref-confirmed'){prefsDraft.confirmed=event.target.checked;error=null;renderSettingsView({adapter});return;}if(event.target.id==='pref-timezone'||event.target.id==='pref-custom-timezone'){prefsDraft.timezone=event.target.value;error=null;renderSettingsView({adapter})}};
  document.getElementById('prefs-form').addEventListener('input',change);document.getElementById('prefs-form').addEventListener('change',change);document.getElementById('prefs-form').addEventListener('submit',event=>event.preventDefault());
  document.getElementById('btn-discard-prefs').addEventListener('click',()=>{prefsDraft=null;error=null;renderSettingsView({adapter});showToast(t('toast_discarded'))});
  const context=()=>({project:adapter.state.currentProjectId,epoch:adapter.state.projectEpoch,generation});
  const current=start=>start.project===adapter.state.currentProjectId&&start.epoch===adapter.state.projectEpoch&&start.generation===generation;
  document.getElementById('btn-reload-baseline').addEventListener('click',async()=>{
    const start=context();
    try{const pending=adapter.reloadBaseline();onRenderAll();await pending;if(!current(start)){onRenderAll();return;}error=null;onRenderAll();}
    catch(reason){if(current(start))error=reason;onRenderAll();if(current(start)&&adapter.state.currentView==='settings'){const feedback=document.getElementById('settings-feedback');feedback.tabIndex=-1;feedback.focus();}}
  });
  document.getElementById('btn-save-prefs').addEventListener('click',async()=>{
    if(!prefsDraft)return;const start=context();
    try{const patch={timezone:prefsDraft.timezone,confirmed:prefsDraft.confirmed};const pending=adapter.saveProjectSettings(patch);onRenderAll();await pending;if(!current(start)){onRenderAll();return;}prefsDraft=null;error=null;onRenderAll();showToast(t('save_ok'));}
    catch(reason){if(!current(start)){onRenderAll();return;}error=reason;onRenderAll();const target=document.getElementById(error?.fields?.includes('timezone')?'pref-custom-timezone':'settings-feedback');if(target.id==='settings-feedback')target.tabIndex=-1;if(adapter.state.currentView==='settings')target.focus();}
  });
  document.getElementById('btn-connect-mail').addEventListener('click',()=>showToast(t('toast_mail_oauth')));
}
