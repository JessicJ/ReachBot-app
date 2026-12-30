import {t,words,getLang,channelName} from '../core/i18n.js';
import {submissionTarget} from '../core/submission.js';
import {syncCustomSelect} from '../components/custom-select.js';
import {openModal,closeModal,showToast,makeModalField} from '../components/modal.js';
import {createCountryTag,preserveView,uiKey,renderDailySnapshot} from '../components/ui.js';
import {openUploadAssetModal} from './assets-view.js';
import {openDraftReview} from './tasks-view.js';
const node=(tag,className,text)=>{const element=document.createElement(tag);if(className)element.className=className;if(text!==undefined)element.textContent=text;return element};
function time(value){if(!value)return t('unknown');const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString(getLang(),{dateStyle:'medium',timeStyle:'short'}):value}
function action(ctx,operation,success){return ctx.runAction(operation,{success:()=>t(success)});}
function calendar(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return t('unknown');const[y,m,d]=value.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString()}
function originalLink(url,label){try{const parsed=new URL(url);if(!['https:','http:'].includes(parsed.protocol)||parsed.username||parsed.password)return null;const link=node('a','btn-secondary',label);link.href=parsed.href;link.title=parsed.href;link.target='_blank';link.rel='noopener noreferrer';return link}catch{return null}}
function openAssetPickerModal(ctx,message,requirement){openModal(t('modal_pick_title',{title:requirement.title}),body=>{const candidates=ctx.adapter.currentProject().assets.filter(asset=>(requirement.candidateIds||[]).includes(asset.id));for(const asset of candidates){const row=node('div','picker-option');row.append(node('strong','',asset.title),node('span','',asset.specs));body.append(row)}if(!candidates.length)body.append(node('p','',t('unknown')))})}
function renderFormPackage(pane,message,ctx){
 const section=node('section','req-section');section.append(node('h2','',t('form_package')));
 if(!message.formFields?.length)section.append(node('p','',t('form_empty')));
 for(const field of message.formFields||[]){const row=node('div','req-row'),main=node('div','req-main');main.append(node('strong','',t('form_'+field.key)),node('p','preserve-lines',field.value));const copy=node('button','btn-secondary',t('form_copy'));copy.type='button';copy.disabled=!ctx.adapter.canWrite();copy.onclick=()=>action(ctx,()=>ctx.adapter.copyFormField(message.id,field.key),'form_copied');row.append(main,copy);section.append(row)}
 section.append(node('h3','',t('form_attachments')));
 if(!message.attachments?.length)section.append(node('p','',t('form_no_attachments')));
 for(const asset of message.attachments||[]){const row=node('div','req-row');row.append(node('span','',asset.title));if(asset.downloadAvailable){const button=node('button','btn-secondary',t('form_download'));button.type='button';button.disabled=!ctx.adapter.canWrite();button.onclick=()=>action(ctx,()=>ctx.adapter.downloadAttachment(message.id,asset.id),'form_downloaded');row.append(button)}else row.append(node('span','section-sub',t('form_unavailable')));section.append(row)}
 const link=originalLink(message.submitUrl,t('form_open'));section.append(link||node('p','',t('form_no_url')));pane.append(section);
}
function openFormArchiveModal(ctx,message,submitUrl){
 openModal(words('归档表单提交记录','Archive form submission','フォーム提出をアーカイブ','Formulareinreichung archivieren'),body=>{
  const form=document.createElement('form');form.className='modal-form';form.noValidate=true;
  const intro=node('p','section-sub',words(
   `确认已人工完成「${message.media}」的网页表单提交？归档后该条目会移入「已提交」并持久保存回执链接与备注。`,
   `Confirm manual web form submission for "${message.media}"? Archiving moves this item to Sent and stores the receipt link and notes.`,
   `「${message.media}」のフォーム提出を完了しましたか？アーカイブすると「送信・提出済み」に移動し、受付URLとメモを保存します。`,
   `Manuelle Webformular-Einreichung für „${message.media}“ bestätigen? Der Eintrag wird unter „Eingereicht“ archiviert.`
  ));
  const receiptField=makeModalField(
   words('收录或回执链接（选填）','Submission or listing URL (optional)','受付・掲載URL（任意）','Einreichungs- oder Eintrags-URL (optional)'),
   'input',
   ''
  );
  receiptField.input.type='url';
  receiptField.input.maxLength=1500;
  receiptField.input.placeholder=submitUrl||'https://...';
  const notesField=makeModalField(
   words('提交备注（选填）','Submission notes (optional)','提出メモ（任意）','Einreichungsnotizen (optional)'),
   'textarea',
   ''
  );
  notesField.input.rows=3;
  notesField.input.maxLength=1000;
  notesField.input.placeholder=words('例如：已完成表单提交，审核周期约 3 天','e.g. Submitted online, review takes ~3 days','例：フォーム提出済み、審査は約3日','z. B. Online eingereicht, Prüfung ca. 3 Tage');
  const err=node('p','modal-error','');err.setAttribute('role','alert');err.hidden=true;
  const foot=node('div','modal-footer-split');
  const cancel=node('button','btn-secondary',words('取消','Cancel','キャンセル','Abbrechen'));cancel.type='button';cancel.onclick=()=>closeModal();
  const submit=node('button','btn-primary',words('确认归档','Confirm archive','アーカイブを確定','Archivierung bestätigen'));submit.type='submit';
  submit.disabled=!ctx.adapter.canWrite('/api/forms/archive',message.intentId?{targetKind:'intent',targetId:message.intentId}:{targetKind:'candidate',targetId:message.outreachCandidateId});
  foot.append(cancel,submit);
  form.onsubmit=async event=>{
   event.preventDefault();
   const receiptUrl=receiptField.input.value.trim();
   const notes=notesField.input.value.trim();
   if(receiptUrl){
    let valid=false;
    try{const u=new URL(receiptUrl);valid=['https:','http:'].includes(u.protocol)&&!u.username&&!u.password;}catch{}
    if(!valid){
     err.textContent=words('请输入有效的 http 或 https 网址（不含账号密码）。','Enter a valid http or https URL without credentials.','有効な http / https URL を入力してください。','Bitte eine gültige http- oder https-URL ohne Zugangsdaten eingeben.');
     err.hidden=false;receiptField.input.focus();return;
    }
   }
   err.hidden=true;submit.disabled=true;
   try{
    await ctx.adapter.markManualSubmitted(message.id,{receiptUrl,notes});
    closeModal();
    ctx.onRenderAll?.();
    showToast(words('表单提交记录已归档','Form submission archived','フォーム提出をアーカイブしました','Formulareinreichung archiviert'));
   }catch(reason){
    err.textContent=ctx.adapter.errorText(reason);err.hidden=false;submit.disabled=false;
   }
  };
  form.append(intro,receiptField.wrap,notesField.wrap,err,foot);
  body.append(form);
 });
}
function renderPending(pane,message,ctx){
  const head=node('div','detail-head');const left=node('div');left.append(node('h1','',message.media));const meta=node('div','detail-meta');meta.append(createCountryTag(message.country),node('span','',message.status||t('missing_ready')));left.append(meta);head.append(left);
  if(message.actionType==='manual_form'){const mark=node('button','btn-primary',t('mark_submitted'));mark.type='button';mark.disabled=!ctx.adapter.canWrite('/api/forms/archive',{targetKind:'intent',targetId:message.intentId});mark.onclick=()=>openFormArchiveModal(ctx,message,message.submitUrl);head.append(mark)}
  if(message.restoreAvailable){const restore=node('button','btn-primary',t('restore'));restore.type='button';restore.disabled=!ctx.adapter.canWrite('/api/local-writing/restore-materials',{draftId:message.draftId});restore.onclick=()=>action(ctx,()=>ctx.adapter.markAssetsReady(message.id),'restore_ok');head.append(restore)}pane.append(head);
  const summary=node('div','detail-summary-box');summary.append(node('div','detail-summary-title',t(message.editorialId?'saved_evidence':'saved_summary')),node('p','detail-summary-text',message.summary));pane.append(summary);
  if(message.actionType==='manual_form'){renderFormPackage(pane,message,ctx);return}
  const section=node('div','req-section');const sectionHead=node('div','req-section-head');sectionHead.append(node('h2','',t('req_list')));section.append(sectionHead);const list=node('div','req-list');
  for(const requirement of message.requirements||[]){const row=node('div','req-row'+(requirement.done?'':' is-missing'));const main=node('div','req-main');const icon=node('span','req-icon '+(requirement.done?'is-done':'is-missing'),requirement.done?'✓':'!');const text=node('div');text.append(node('div','req-title',requirement.title),node('div','req-desc',requirement.desc));main.append(icon,text);const controls=node('div','req-actions');if(requirement.kind==='asset'&&!requirement.done){const candidates=ctx.adapter.currentProject().assets.filter(asset=>(requirement.candidateIds||[]).includes(asset.id));const canPick=Boolean(requirement.hasLibraryCandidates)&&candidates.length>0;if(canPick){const pick=node('button','btn-text-accent',t('btn_pick_lib'));pick.type='button';pick.onclick=()=>openAssetPickerModal(ctx,message,requirement);controls.append(pick)}const upload=node('button','btn-secondary',canPick?t('btn_upload_new'):t('btn_upload_direct'));upload.type='button';upload.onclick=()=>openUploadAssetModal(ctx);controls.append(upload)}row.append(main,controls);list.append(row)}section.append(list);pane.append(section);
  if(message.pitch){const details=node('details','detail-pitch-toggle');details.append(node('summary','',t('preview_draft')),node('p','preserve-lines',message.pitch));pane.append(details)}
  const footer=node('div','detail-footer-actions');if(message.dispositionAvailable){const skip=node('button','btn-text',t('btn_skip_media'));skip.type='button';skip.disabled=!ctx.adapter.canWrite('/api/editorial-ledger/disposition',{roundId:message.roundId,editorialId:message.editorialId});skip.onclick=()=>action(ctx,()=>ctx.adapter.skipMessage(message.id),'skip_ok');footer.append(skip)}if(footer.children.length)pane.append(footer);
}
function renderOutreachAction(pane,message,ctx){
 const project=ctx.adapter.currentProject();
 const head=node('div','detail-head'),left=node('div');
 left.append(node('h1','',message.media));
 const meta=node('div','detail-meta');
 if(message.country)meta.append(createCountryTag(message.country));
 meta.append(node('span','',message.status));
 left.append(meta);head.append(left);pane.append(head);
 if(message.outreachKind==='website_update'){
  pane.append(node('p','detail-summary-text',message.summary));
  const btn=node('button','btn-primary',words('前往确认产品档案','Review product profile','製品プロフィールを確認','Produktprofil prüfen'));
  btn.type='button';btn.onclick=()=>ctx.reviewProfile?ctx.reviewProfile():ctx.onNavigate('assets');
  pane.append(btn);
  return;
 }
 const candidate=project.live?.candidates?.find(c=>c.id===message.outreachCandidateId);
 const draft=project.mail?.outreach?.drafts?.find(d=>d.candidateId===message.outreachCandidateId);
 if(!candidate||!draft){pane.append(node('p','section-sub',message.summary));return;}
 if(message.outreachKind==='form'){
  const target=submissionTarget(candidate);
  const box=node('div','detail-summary-box');
  box.append(node('div','detail-summary-title',draft.subject),node('p','preserve-lines',draft.text));
  pane.append(box);
  const actions=node('div','outreach-actions');
  const copy=node('button','btn-secondary',words('复制投稿内容','Copy submission','投稿内容をコピー','Einreichung kopieren'));
  copy.type='button';
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(draft.subject+'\n\n'+draft.text);showToast(words('已复制','Copied','コピーしました','Kopiert'))}catch{showToast(words('复制失败，请选中文稿复制。','Copy failed. Select text to copy.','コピーできません。','Text zum Kopieren auswählen.'))}};
  actions.append(copy);
  const link=originalLink(target.url,target.verified?words('前往投稿网站 ↗','Go to submission ↗','投稿サイトへ ↗','Zur Einreichung ↗'):words('查看待核实入口 ↗','Check submission link ↗','投稿先を確認 ↗','Link prüfen ↗'));
  if(link)actions.append(link);
  const mark=node('button','btn-primary',t('mark_submitted'));
  mark.type='button';mark.disabled=!ctx.adapter.canWrite('/api/forms/archive',{targetKind:'candidate',targetId:candidate.id});
  mark.onclick=()=>openFormArchiveModal(ctx,message,target.url);
  actions.append(mark);
  pane.append(actions);
  return;
 }
 const summaryBox=node('div','detail-summary-box');
 summaryBox.append(node('div','detail-summary-title',words('未自动发送原因','Why this draft needs review','自動送信を保留した理由','Warum eine Prüfung nötig ist')),node('p','detail-summary-text',message.summary));
 pane.append(summaryBox);
 const preview=node('div','detail-original');
 preview.append(node('h2','',draft.subject),node('div','email-quote preserve-lines',draft.text));
 pane.append(preview);
 const actions=node('div','outreach-actions');
 const reviewBtn=node('button','btn-primary',words('审阅与修改邮件','Review & edit email','メールを確認・修正','E-Mail prüfen & bearbeiten'));
 reviewBtn.type='button';reviewBtn.onclick=()=>openDraftReview(ctx,candidate.id);
 const go=node('button','btn-secondary',words('前往分发任务','View in Distribution','配布タスクへ','Zu Verteilung'));
 go.type='button';go.onclick=()=>ctx.onNavigate('tasks');
 const skip=node('button','btn-text',words('跳过此渠道','Skip channel','スキップ','Überspringen'));
 skip.type='button';skip.disabled=!ctx.adapter.canWrite('/api/live/save',{id:candidate.id});
 skip.onclick=()=>action(ctx,()=>ctx.adapter.liveAction('save',{id:candidate.id,status:'skipped',draft:candidate.draft??'',entryUrl:candidate.entryUrl??'',expectedVersion:candidate.version}),'skip_ok');
 actions.append(reviewBtn,go,skip);
 pane.append(actions);
}
function renderDetail(message,ctx){const pane=document.getElementById('message-detail');pane.replaceChildren();if(!message){pane.append(node('p','section-sub',t('empty_select')));return}if(message.gmailCandidateId!==undefined){renderGmail(ctx,pane,message.gmailCandidateId);return}if(message.outreachKind){renderOutreachAction(pane,message,ctx);return}if(message.category==='needs_assets'){renderPending(pane,message,ctx);return}const head=node('div','detail-head'),left=node('div');left.append(node('h1','',message.media));const meta=node('div','detail-meta');meta.append(createCountryTag(message.country),node('span','',message.status+' · '+time(message.time)));left.append(meta);head.append(left);if(!message.formArchive){const link=originalLink(message.originalUrl,message.category==='replies'?t('open_mailbox'):t('view_mail_log'));if(link)head.append(link);}pane.append(head);if(message.formArchive){const box=node('div','detail-summary-box');box.append(node('div','detail-summary-title',words('手动表单归档信息','Archived form submission','フォーム提出アーカイブ','Archivierte Formulareinreichung')),node('p','detail-summary-text preserve-lines',message.formArchive.notes||words('已登记人工网页表单提交。','Manual web form submission recorded.','手動ウェブフォーム提出を記録しました。','Manuelle Webformular-Einreichung erfasst.')));const links=node('div','form-archive-links');const receipt=originalLink(message.formArchive.receiptUrl,words('查看收录/回执链接 ↗','Open receipt / listing ↗','受付・掲載URLを開く ↗','Bestätigung / Eintrag öffnen ↗'));const submit=originalLink(message.formArchive.submitUrl,words('查看提交页面 ↗','Open submission page ↗','提出ページを開く ↗','Einreichungsseite öffnen ↗'));if(receipt)links.append(receipt);if(submit)links.append(submit);if(links.children.length)box.append(links);pane.append(box);if(message.pitch){const details=node('details','detail-pitch-toggle');details.append(node('summary','',t('toggle_pitch')),node('p','preserve-lines',message.pitch));pane.append(details)}return}const saved=node('div','detail-original');saved.append(node('h2','',t(message.editorialId?'saved_evidence':'saved_summary')),node('div','email-quote',message.summary||t('unknown')));pane.append(saved);if(message.original){const record=node('div','detail-original');record.append(node('h2','',t('detail_record')),node('div','email-quote',message.original));pane.append(record)}if(message.pitch){const details=node('details','detail-pitch-toggle');details.append(node('summary','',t('toggle_pitch')),node('p','preserve-lines',message.pitch));pane.append(details)}if(message.dispositionAvailable){const skip=node('button','btn-secondary',t('btn_skip_media'));skip.type='button';skip.disabled=!ctx.adapter.canWrite('/api/editorial-ledger/disposition',{roundId:message.roundId,editorialId:message.editorialId});skip.onclick=()=>action(ctx,()=>ctx.adapter.skipMessage(message.id),'skip_ok');pane.append(skip)}}
function renderHistory(adapter,root){
 const project=adapter.currentProject(),archive=uiKey(node('details','history-archive'),'history');archive.append(uiKey(node('summary','',t('view_history')),'history:toggle'));
 for(const report of project.reports?.history||[]){const detail=uiKey(node('details'),'report:'+report.id);detail.append(uiKey(node('summary','',calendar(report.date)),'report:'+report.id+':toggle'),node('p','',t(report.status==='generated'?'report_saved':report.status==='failed'?'report_failed':'report_pending')));if(report.report)renderDailySnapshot(detail,report.report);archive.append(detail)}
 if(archive.children.length>1){root.append(archive);root.hidden=false}
}
export function renderInboxView(ctx){return preserveView(ctx,'inbox',()=>renderInbox(ctx))}
function renderInbox(ctx){renderGmail(ctx);const{adapter,onNavigate}=ctx,project=adapter.currentProject();const toolbar=document.getElementById('inbox-toolbar'),split=document.getElementById('inbox-split'),empty=document.getElementById('inbox-empty'),filter=document.getElementById('inbox-channel-filter');toolbar.hidden=false;filter.value=adapter.state.channelFilter;syncCustomSelect(filter);const channelWrap=document.getElementById('inbox-channel-wrap');
 if(channelWrap)channelWrap.hidden=adapter.state.channelFilter==='all'&&new Set(project.messages.map(m=>m.channel)).size<2;
 const scoped=adapter.state.channelFilter==='all'?project.messages:project.messages.filter(message=>message.channel===adapter.state.channelFilter);for(const[category,id]of [['replies','count-replies'],['needs_assets','count-needs-assets'],['sent','count-sent'],['system','count-system']]){
  const count=scoped.filter(message=>message.category===category).length;
  const badge=document.getElementById(id);
  badge.textContent=adapter.state.trusted?count:'';
  badge.hidden=!adapter.state.trusted||!count;
 }
 document.querySelectorAll('.inbox-toolbar .filter-tab').forEach(button=>button.setAttribute('aria-selected',String(button.dataset.filter===adapter.state.inboxFilter)));
  const filtered=scoped.filter(message=>message.category===adapter.state.inboxFilter);split.hidden=!filtered.length;empty.hidden=Boolean(filtered.length);empty.replaceChildren();if(!filtered.length){document.getElementById('message-list').replaceChildren();document.getElementById('message-detail').replaceChildren();
 const profileDone=Boolean(project.library?.approved&&(!project.library.site||project.library.approved.sourceVersion===project.library.site.version));
 const leadsDone=(project.live?.candidates?.length??0)>0;
 const mailDone=Boolean(project.gmail?.connected);
 const showOnboarding=Boolean(adapter.state.trusted&&project.live&&project.library&&adapter.state.inboxFilter==='replies'&&!(profileDone&&leadsDone));
 if(showOnboarding){
  const board=node('section','onboarding-card');
  const head=node('div','onboarding-head');
  head.append(
   node('h2','',words('开始推广你的产品','Get started with promotion','プロモーションを始めましょう','Starten Sie Ihre Promotion')),
   node('p','',words('完成以下准备，即可持续发现渠道并准备投稿。','Complete these steps to discover channels and prepare outreach.','以下の手順を終えると、チャネル発見と投稿準備を始められます。','Schließen Sie diese Schritte ab, um Kanäle zu finden und Entwürfe vorzubereiten.'))
  );
  const steps=node('div','onboarding-steps');
  const items=[
   {done:profileDone,title:words('完善产品档案','Confirm product profile','製品プロフィールを確認','Produktprofil bestätigen'),desc:words('采集官网并确认产品定位与核心功能','Capture your website and approve positioning & features','公式サイトを取得し、位置づけと主な機能を確認します','Website erfassen und Positionierung sowie Funktionen bestätigen'),cta:words('前往整理','Set up','整理する','Einrichten'),view:'assets',primary:!profileDone},
   {done:leadsDone,title:words('发现推广渠道','Discover promotion channels','プロモーション先を探す','Kanäle entdecken'),desc:words('按目标市场筛选匹配的媒体、社区与收录平台','Find matching publications, communities, and directories','対象市場に合うメディアやコミュニティを探します','Passende Medien, Communitys und Verzeichnisse finden'),cta:words('去发现','Discover','探す','Entdecken'),view:'tasks',primary:profileDone&&!leadsDone},
   {done:mailDone,title:words('连接发信邮箱（选做）','Connect email (optional)','送信メールを接続（任意）','E-Mail verbinden (optional)'),desc:words('连接 Gmail 后可审核并授权发送邮件','Connect Gmail to review and authorize outgoing emails','Gmail を接続すると下書き確認後にメール送信できます','Gmail verbinden, um E-Mails zu prüfen und freizugeben'),cta:words('去设置','Connect','設定する','Verbinden'),view:'settings',primary:false}
  ];
  items.forEach((item,index)=>{
   const row=node('div','onboarding-step'+(item.done?' is-done':''));
   const left=node('div','onboarding-step-left');
   left.append(node('span','onboarding-index',item.done?'✓':String(index+1)));
   const copyWrap=node('div','onboarding-step-copy');
   copyWrap.append(node('span','onboarding-step-title',item.title),node('span','onboarding-step-desc',item.desc));
   left.append(copyWrap);
   row.append(left);
   if(item.done){
    row.append(node('span','onboarding-step-done',words('已完成','Done','完了','Erledigt')));
   }else{
    const btn=node('button',item.primary?'btn-primary':'btn-secondary',item.cta);
    btn.type='button';
    btn.onclick=()=>onNavigate(item.view,{focus:true});
    row.append(btn);
   }
   steps.append(row);
  });
  board.append(head,steps);
  empty.append(board);
  return;
 }
 const copy={
 replies:words('暂时没有收到新回复','No new replies yet','新しい返信はありません','Noch keine neuen Antworten'),
 needs_assets:words('当前没有需要你处理的事项','Nothing needs your attention','対応が必要な項目はありません','Derzeit ist nichts zu bearbeiten'),
 sent:words('暂无已提交的推广记录','No submissions yet','送信・提出の記録はありません','Noch keine Einreichungen'),
 system:words('暂无运行记录','No activity records yet','実行記録はありません','Noch keine Ausführungsprotokolle')
 };const card=node('div','empty-stage-card');const loading=!adapter.state.trusted&&!adapter.state.readFailed;
 card.setAttribute('role','status');
 if(loading)card.className+=' inbox-loading';
 const unavailable=words('暂时无法获取收件信息，请点击右上角刷新。','Inbox unavailable. Use refresh at the top right.','受信情報を取得できません。右上の更新を押してください。','Posteingang nicht verfügbar. Bitte oben rechts aktualisieren.');
 card.append(node('h2','',adapter.state.trusted?copy[adapter.state.inboxFilter]:loading?adapter.text('loading'):unavailable));empty.append(card);if(adapter.state.inboxFilter==='system')renderHistory(adapter,empty);return}
  if(!filtered.some(message=>message.id===adapter.state.selectedMessageId))adapter.state.selectedMessageId=filtered[0].id;const list=document.getElementById('message-list');list.replaceChildren();for(const message of filtered){const button=uiKey(node('button','msg-row'),'message:'+message.id);button.type='button';button.setAttribute('aria-current',String(message.id===adapter.state.selectedMessageId));const top=node('div','msg-row-top');top.append(node('span','msg-sender',message.media),node('span','msg-time',time(message.time)));const meta=node('div','msg-meta-line');meta.append(createCountryTag(message.country),node('span','',message.status));if(adapter.state.channelFilter==='all'&&!channelWrap?.hidden)meta.append(node('span','msg-channel-note','· '+channelName(message.channel)));button.append(top,meta,node('p','msg-preview',message.summary));const epoch=adapter.state.projectEpoch,owner=adapter.state.currentProjectId;button.onclick=()=>{if(epoch!==adapter.state.projectEpoch||owner!==adapter.state.currentProjectId||adapter.state.currentView!=='inbox')return;adapter.selectMessage(message.id);renderInboxView(ctx)};list.append(button)}if(adapter.state.inboxFilter==='system')renderHistory(adapter,list);renderDetail(filtered.find(message=>message.id===adapter.state.selectedMessageId),ctx);const pane=document.getElementById('message-detail');pane.querySelectorAll?.('button, a, details, summary').forEach((element,index)=>uiKey(element,'detail:'+adapter.state.selectedMessageId+':'+index))}
export function bindInboxEvents(ctx){document.querySelectorAll('.inbox-toolbar .filter-tab').forEach(button=>button.addEventListener('click',()=>{if(ctx.adapter.state.currentView!=='inbox')return;ctx.adapter.setInboxFilter(button.dataset.filter);renderInboxView(ctx)}));document.getElementById('inbox-channel-filter').addEventListener('change',event=>{if(ctx.adapter.state.currentView!=='inbox')return;ctx.adapter.setChannelFilter(event.target.value);renderInboxView(ctx)})}

function renderGmail(ctx,box=null,candidateId){
 const slot=document.getElementById('inbox-gmail-action');
 if(!box&&slot)slot.replaceChildren();
 const {adapter}=ctx,p=adapter.currentProject(),mail=p.mail;
 if(box)box.replaceChildren();
 const canUseMail=Boolean(mail&&(p.gmail?.connected||mail.threads.length));
 const owner=adapter.state.currentProjectId,epoch=adapter.state.projectEpoch,product=p.productId;
 const current=()=>owner===adapter.state.currentProjectId&&epoch===adapter.state.projectEpoch&&product===adapter.currentProject().productId&&adapter.state.currentView==='inbox';
 const action=(target,label,op,candidateId,cls='btn-secondary')=>{
  const b=node('button',cls,label);b.type='button';
  b.disabled=!adapter.canWrite('/api/mail/'+op,candidateId?{candidateId}:{})||(!p.gmail?.connected&&['poll','verify'].includes(op));
  b.onclick=async()=>{
   if(!current()||!adapter.canWrite('/api/mail/'+op,candidateId?{candidateId}:{}))return;
   if(op==='block'&&!confirm(words('永久停止向此邮箱发信？','Permanently block this address?','今後この宛先への送信を禁止しますか？','Adresse dauerhaft sperren?')))return;
   await ctx.runAction(()=>adapter.mailAction(op,candidateId?{candidateId}:{}));
  };
  target.append(b);
 };
 if(!box&&canUseMail&&slot&&p.gmail?.connected)action(slot,words('查收回复','Check replies','返信を確認','Antworten abrufen'),'poll',null,'btn-secondary btn-compact');
 if(!box&&slot&&mail?.error)slot.append(node('span','section-sub',adapter.text(mail.error==='limit'?'mail_limit':'mail_sync')));
 if(!box)return;
 const thread=mail?.threads?.find(r=>r.candidateId===candidateId);
 if(!thread)return;
 const languageStatus={
  disabled:words('不跟进','No follow-up','フォローなし','Kein Nachfassen'),
  waiting:words('等待跟进','Waiting to follow up','フォロー待ち','Nachfassen geplant'),
  stopped:words('跟进已停止','Follow-up stopped','フォロー停止','Nachfassen gestoppt'),
  sent:words('已跟进一次','Follow-up sent','フォロー済み','Erinnerung gesendet'),
  unknown:words('结果待核实','Delivery unconfirmed','送信未確認','Versand unbestätigt'),
  blocked:words('已拒联','Blocked','連絡停止','Gesperrt')
 };
 const r=thread;
  const line=uiKey(node('section','mail-thread'),'gmail:'+r.candidateId);
  const sent=r.status==='sent'?words('已发送','Sent','送信済み','Gesendet'):languageStatus.unknown;
  const status=r.status==='sent'?languageStatus[r.followupStatus]:'';
  const uncertain=r.status==='unknown'||r.followupStatus==='unknown';
  const head=node('header','mail-heading');
  head.append(node('h1','',r.subject||r.name),node('p',uncertain?'mail-status is-uncertain':'mail-status',
   [r.name,sent,r.followupStatus!=='disabled'?status:'',time(r.at)].filter(Boolean).join(' · ')));
  line.append(head);
  const original=uiKey(node('details','mail-original'),'original:'+r.candidateId);
  original.open=!r.replies.length||uncertain;
  original.append(node('summary','',words('查看原邮件','Original email','元のメール','Ursprüngliche E-Mail')),
   node('p','section-sub',[r.account,r.to].filter(Boolean).join(' → ')),node('p','preserve-lines',r.text));
  line.append(original);
  if(r.attachments?.length)original.append(node('p','section-sub',r.attachments.map(a=>a.name).join(' · ')));
  if(r.followupText){
   const follow=uiKey(node('details'),'followup:'+r.candidateId);
   follow.append(node('summary','',words('跟进正文和依据','Follow-up and reason','フォロー内容と根拠','Erinnerung und Grund')),node('p','preserve-lines',r.followupText),node('p','section-sub',r.reason));
   line.append(follow);
  }
  if(r.syncStatus==='failed')line.append(node('p','settings-feedback',adapter.text('mail_sync')));
  if(r.lastSyncedAt)line.append(node('p','section-sub',words('上次查收','Last checked','前回の確認','Letzter Abruf')+' · '+time(r.lastSyncedAt)));
  if(r.replies.length)line.append(node('h2','reply-heading',words('回复','Replies','返信','Antworten')+' · '+r.replies.length));
  for(const message of r.replies){
   const section=node('blockquote','mail-reply');
   section.append(node('p','section-sub',time(message.at)),node('p','preserve-lines',message.text||t('no_original')));
   line.append(section);
  }
  const buttons=node('div','outreach-actions');
  if(r.status==='unknown'||r.followupStatus==='unknown')action(buttons,words('核实已发送记录','Verify delivery','送信確認','Versand prüfen'),'verify',r.candidateId,'btn-primary');
  if(r.followupStatus==='waiting'&&r.status==='sent'){
   buttons.append(node('span','section-sub',words('最早跟进','Earliest follow-up','フォロー予定','Frühestens')+' · '+time(r.followupDueAt)));
   action(buttons,words('取消跟进','Cancel follow-up','フォローを取消','Nachfassen abbrechen'),'cancel',r.candidateId);
  }
  if(r.followupStatus!=='blocked'){
   const more=uiKey(node('details','mail-more'),'mail-more:'+r.candidateId);
   more.append(node('summary','btn-text',words('更多操作','More actions','その他の操作','Weitere Aktionen')));
   action(more,words('永久拒联','Do not contact','連絡を停止','Kontakt sperren'),'block',r.candidateId,'btn-danger-text');
   buttons.append(more);
  }
  line.append(buttons);box.append(line);
}
