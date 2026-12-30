// 工作台共享呈现：业务摘要、额度、基础控件与同身份重绘焦点。

import { t, lcountry, words } from '../core/i18n.js';
import { showToast,setModalFocusContext } from './modal.js';

const renderOwners=new WeakMap();
// 只保留当前 DOM 的界面状态；身份变化后不能沿用旧节点的焦点或展开状态。
export function preserveView(ctx,view,render){
  setModalFocusContext(ctx.adapter);
  const {adapter}=ctx,root=document.getElementById('view-'+view);
  if(!root?.querySelectorAll||!root.contains)return render();
  const owner=adapter.state.currentProjectId,epoch=adapter.state.projectEpoch;
  let views=renderOwners.get(adapter);if(!views){views=new Map();renderOwners.set(adapter,views);}
  const identity=JSON.stringify([owner,epoch]),same=views.get(view)===identity;
  const active=document.activeElement;
  const key=element=>element?.getAttribute?.('data-ui-key')||(element?.id?'id:'+element.id:null);
  const focusKey=same&&root.contains(active)?key(active):null;
  const selection=focusKey&&Number.isInteger(active.selectionStart)?[active.selectionStart,active.selectionEnd]:null;
  const scroll=new Map(same?[...root.querySelectorAll('.candidate-drawer')].filter(el=>el.scrollTop).map(el=>[key(el),el.scrollTop]):[]);
  const opened=new Map(same?[...root.querySelectorAll('details[data-ui-key]')].map(element=>[key(element),element.open]):[]);
  const result=render();views.set(view,identity);
  for(const element of root.querySelectorAll('button, a, summary, input')){
    if(typeof element.onclick!=='function')continue;
    const handler=element._viewClick??element.onclick;element._viewClick=handler;
    element.onclick=event=>{if(owner===adapter.state.currentProjectId&&epoch===adapter.state.projectEpoch&&adapter.state.currentView===view)return handler(event);};
  }
  if(owner!==adapter.state.currentProjectId||epoch!==adapter.state.projectEpoch)return result;
  for(const element of root.querySelectorAll('details[data-ui-key]'))if(opened.has(key(element))){
    const open=opened.get(key(element));
    element.open=open;
  }
  if(scroll.size)for(const el of root.querySelectorAll('.candidate-drawer'))if(scroll.has(key(el)))el.scrollTop=scroll.get(key(el));
  if(adapter.state.currentView!==view||!focusKey)return result;
  const controls=[...root.querySelectorAll('[id], [data-ui-key]')];
  // summary 本身在关闭的 details 中仍然可见。
  const available=element=>element&&!element.disabled&&!element.closest('[hidden]')&&element.getClientRects().length>0;
  const target=controls.find(element=>key(element)===focusKey&&available(element));
  const fallback=[...root.querySelectorAll('.msg-row, .filter-tab, button, summary, input')].find(available);
  (target??fallback)?.focus();
  if(selection)target?.setSelectionRange?.(...selection);
  return result;
}

export function uiKey(element,key){element.setAttribute('data-ui-key',key);return element;}

const reportNode=(tag,text,className='')=>{const element=document.createElement(tag);element.textContent=text;element.className=className;return element;};
export function reportDate(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value??''))return t('unknown');const [y,m,d]=value.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString();}
export function renderAllowance(parent,label,value){
 if(!value)return;
 const item=reportNode('p','','report-allowance');
 const labelEl=reportNode('span',t(label),'report-allowance-label');
 const sep=reportNode('span',': ','report-allowance-sep');
 const valEl=reportNode('span',t('report_allowance',Object.fromEntries(['used','limit','remaining'].map(key=>[key,Number.isFinite(value[key])?value[key]:t('unknown')]))),'report-allowance-value');
 item.append(labelEl,sep,valEl);
 parent.append(item);
}
export function renderDailySnapshot(parent,report,{current=false,extraAllowance=null}={}){
 if(!report)return;
 const section=reportNode('section','','daily-snapshot'+(current?' daily-snapshot-card':''));
 const head=reportNode('div','','daily-snapshot-head');
 const titleGroup=reportNode('div','','daily-snapshot-title-group');
 titleGroup.append(reportNode('h3',t(current?'report_today':'report_saved')),reportNode('span',t('report_date',{date:reportDate(report.date)}),'daily-snapshot-date'));
 head.append(titleGroup);
 if(report.generatedAt)head.append(reportNode('span',t(current?'report_current_at':'report_at',{time:new Date(report.generatedAt).toLocaleString()}),'daily-snapshot-time'));
 section.append(head);
 if(report.realMail?.deliveries?.length){
  const {sent,unknown}=report.realMail;
  section.append(reportNode('p','Gmail · '+words('已发送','Sent','送信済み','Gesendet')+' '+sent+' · '+words('待核实','Unconfirmed','未確認','Unbestätigt')+' '+unknown,'snapshot-metric'));
 }
 const body=current?uiKey(reportNode('details','','daily-details'),'today:details'):section;
 if(current){
  const metrics=reportNode('div','','snapshot-metrics');
  metrics.append(
   reportNode('p',t('report_delivery_counts',Object.fromEntries(['sent','unknown','pending','historical'].map(key=>[key,report.deliverySummary?.[key]??t('unknown')]))),'snapshot-metric'),
   reportNode('p',t('report_reply_count',{count:report.replies?.editorialReplyCount??t('unknown')}),'snapshot-metric'),
   reportNode('p',t('report_todos',{count:report.todos?.length??0}),'snapshot-metric')
  );
  section.append(metrics);
  body.append(uiKey(reportNode('summary',t('detail_record')),'today:details:toggle'));
 }
 const summary=report.deliverySummary??{};body.append(reportNode('h4',t('report_deliveries')),reportNode('p',t('report_delivery_counts',Object.fromEntries(['sent','unknown','pending','historical'].map(key=>[key,summary[key]??t('unknown')])))));
 for(const item of report.deliveries??[])body.append(reportNode('p',[item.editorialName,item.topicName,t('report_'+item.kind),t('report_'+(['sent','confirmed'].includes(item.status)&&!item.verified?'unverified_delivery':item.status)),item.language,item.reason].filter(Boolean).join(' · '),'preserve-lines'));
 body.append(reportNode('h4',t('report_replies')),reportNode('p',t('report_reply_count',{count:report.replies?.editorialReplyCount??t('unknown')})),reportNode('p',t(report.replies?.complete?'report_complete':'report_incomplete')));
 for(const key of ['editorialReply','automaticAck','bounce','userReply','uncertain']){const label={editorialReply:'editorial_reply',automaticAck:'automatic_ack',userReply:'user_reply'}[key]??key;body.append(reportNode('p',t('report_'+label)+': '+(report.replies?.counts?.[key]??t('unknown'))));}
 for(const item of report.replies?.messages??[])body.append(reportNode('p',[item.editorialName,t('report_'+item.kind),item.summary,item.action].filter(Boolean).join(' · '),'preserve-lines'));
 body.append(reportNode('h4',t('report_todos',{count:report.todos?.length??0})));
 for(const item of report.todos??[]){body.append(reportNode('p',[item.editorialName,item.summary,item.action].filter(Boolean).join(' · '),'preserve-lines'));for(const material of item.materials??[])body.append(reportNode('p',[material.purpose,material.format,material.width&&material.height?material.width+' × '+material.height:null,material.count].filter(value=>value!==null&&value!==undefined).join(' · ')));}
 body.append(reportNode('h4',t('report_markets')));
 for(const item of report.markets??[]){body.append(reportNode('p',[t('m_'+item.market),item.stateLabel??t('unknown'),t('report_market_counts',{added:item.added,submitted:item.submitted,skipped:item.skipped?.length??0})].join(' · ')));for(const skipped of item.skipped??[])body.append(reportNode('p',[skipped.editorialName,skipped.reason].filter(Boolean).join(' · '),'preserve-lines'));}
 if(report.exceptions?.length){body.append(reportNode('h4',t('report_exceptions')));for(const item of report.exceptions)body.append(reportNode('p',[item.editorialName,item.reason,item.action].filter(Boolean).join(' · '),'preserve-lines'));}
 const allowances=reportNode('div','','snapshot-allowances');
 renderAllowance(allowances,'report_delivery_allowance',report.allowance?.deliveries);
 renderAllowance(allowances,'report_daily_allowance',report.allowance?.dailyCalls);
 if(extraAllowance)renderAllowance(allowances,extraAllowance.label,extraAllowance.value);
 if(allowances.children.length)section.append(allowances);
 if(current)section.append(body);
 parent.append(section);
}

export function createCountryTag(countryRaw) {
  const tag = document.createElement('span');
  const country = typeof countryRaw === 'string' ? countryRaw.trim() : '';
  tag.className = country ? 'country-tag' : '';
  tag.textContent = country ? lcountry(country) : '';
  tag.hidden = !country;
  if (!country) tag.setAttribute('aria-hidden', 'true');
  return tag;
}

export function createToggleSwitch({ checked, ariaLabel, onChange }) {
  const sw = document.createElement('label');
  sw.className = 'run-switch';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.role = 'switch';
  cb.checked = Boolean(checked);
  if (ariaLabel) cb.setAttribute('aria-label', ariaLabel);
  cb.addEventListener('change', () => onChange(cb.checked));
  const track = document.createElement('span');
  track.className = 'switch-track';
  track.setAttribute('aria-hidden', 'true');
  const thumb = document.createElement('span');
  thumb.className = 'switch-thumb';
  track.append(thumb);
  sw.append(cb, track);
  return sw;
}

export function copyText(value, button) {
  const done = () => {
    const prev = button.textContent;
    button.textContent = t('copied');
    button.classList.add('is-copied');
    showToast(t('copied'));
    setTimeout(() => {
      button.textContent = prev;
      button.classList.remove('is-copied');
    }, 1600);
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(value).then(done).catch(() => showToast(t('copy_failed')));
  else showToast(t('copy_failed'));
}
