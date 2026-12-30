import {t,languagePreference,words,automationLines} from '../core/i18n.js';
import {syncCustomSelect,enhanceTimeInput} from '../components/custom-select.js';
import {openModal,closeModal,showToast} from '../components/modal.js';
import {openOutreachReview,currentCampaignDrafts,campaignIssues} from './tasks-view.js';
const fields={
 'pref-project-name':['name','lbl_proj_name'],
 'pref-domain':['domain','lbl_domain'],
 'pref-audience':['audience','lbl_audience'],
 'pref-site-url':['siteUrl','lbl_site'],
 'pref-signature':['signature','lbl_signature']
};
const quotaKeys=['dailyCalls','runCalls','searchRequests','searchSeconds'];
const quotaMax=key=>key==='searchSeconds'?86400:1000;
const quotaDefault=key=>({dailyCalls:20,runCalls:20,searchRequests:12,searchSeconds:900})[key];
const quotaLabel=key=>key==='searchRequests'?words('单次发现搜索次数','Searches per discovery','1回の検索回数上限','Suchanfragen pro Suche'):key==='searchSeconds'?words('单次发现最长耗时（秒）','Max discovery time (seconds)','1回の検索の最長時間（秒）','Max. Suchdauer (Sekunden)'):key==='dailyCalls'?words('每日总次数上限','Daily total limit','1日の合計上限','Tägliches Gesamtlimit'):words('单轮任务次数上限','Limit per run','1回あたりの上限','Limit pro Durchlauf');
const quotaHint=(key,rawValue)=>{
 if(key==='dailyCalls')return words('每天自动或批量 AI 任务（发现、批量写稿、自动审稿）累计最多执行次数；手动单篇操作不计入','Daily cap for automated and batch AI tasks (discovery, batch drafting, auto review); manual single-draft actions do not count.','自動・一括 AI 処理（検索・一括作成・自動レビュー）の1日上限です。手動の個別操作は含みません。','Tageslimit für automatische und Stapel-KI-Aufgaben (Suche, Stapelentwürfe, Auto-Prüfung); manuelle Einzelaktionen zählen nicht mit.');
 if(key==='runCalls')return words('单次发现或批量处理最多消耗次数，防止一次用完当天额度','Caps one discovery or batch run so a single run won’t use the whole day’s allowance.','1回の実行で当日分を使い切らないための上限です。','Begrenzt einen Durchlauf, damit das Tageskontingent nicht auf einmal verbraucht wird.');
 if(key==='searchRequests')return words('每次「立即发现」或定时发现时，最多执行几轮联网检索','Maximum web search rounds performed in one discovery run.','1回のチャネル発見で行う検索ラウンド数の上限です。','Maximale Suchrunden pro Kanalsuche.');
 const sec=Number(rawValue);
 const duration=Number.isFinite(sec)&&sec>=60
  ?(sec%60===0?words(`（当前约 ${sec/60} 分钟）`,` (~${sec/60} min)`,`（約 ${sec/60} 分）`,` (ca. ${sec/60} Min.)`):words(`（当前约 ${(sec/60).toFixed(1)} 分钟）`,` (~${(sec/60).toFixed(1)} min)`,`（約 ${(sec/60).toFixed(1)} 分）`,` (ca. ${(sec/60).toFixed(1)} Min.)`))
  :'';
 return words('超过此时长自动停止搜索并保留已找到的渠道','Stops discovery automatically after this limit and keeps channels already found','この時間を超えると自動で停止し、見つかったチャネルを保持します','Stoppt die Suche nach Ablauf automatisch und behält gefundene Kanäle')+duration;
};
const quotaChanges=project=>quotaKeys.filter(key=>prefsDraft.quotas[key]!==String(project.config?.[key]??quotaDefault(key)));
export function renderQuotaSettings(project,{disabled=false,values={},invalid=[]}={}){
 const host=document.getElementById('runtime-quota');if(!host)return;
 const el=tag=>document.createElement(tag);
 const usage=project.budget?.daily,day=project.budget?.day;
 let nodes=host.quotaNodes;
 if(!nodes){
  const heading=el('h2'),card=el('div'),summary=el('div'),used=el('strong'),remaining=el('span'),meter=el('progress'),desc=el('p'),meta=el('p'),note=el('p');
  card.className='prefs-card';summary.className='prefs-quota-head';summary.setAttribute('aria-live','polite');
  meter.className='prefs-quota-progress';desc.className='prefs-quota-desc';meta.className='prefs-quota-meta';note.className='prefs-card-note';
  summary.append(used,remaining);
  const options=el('details'),toggle=el('summary');options.className='prefs-quota-options';options.append(toggle);
  nodes={heading,summary,used,remaining,meter,desc,meta,note,options,toggle,inputs:{},labels:{},hints:{}};
  card.append(summary,meter,desc);
  for(const key of quotaKeys){
   const row=el('div');row.className='pref-row prefs-quota-row';
   const copy=el('div');copy.className='pref-label';
   const label=el('label');label.className='label-strong';label.htmlFor='pref-'+key;
   const hint=el('span');hint.className='prefs-quota-hint';
   copy.append(label,hint);
   const input=el('input');input.id='pref-'+key;input.name=key;input.className='input-compact';input.type='number';input.min='1';input.max=String(quotaMax(key));input.step='1';
   row.append(copy,input);options.append(row);nodes.inputs[key]=input;nodes.labels[key]=label;nodes.hints[key]=hint;
  }
  options.append(meta,note);card.append(options);host.replaceChildren(heading,card);host.quotaNodes=nodes;
 }
 nodes.toggle.textContent=words('调整用量上限','Adjust usage limits','利用上限を調整','Nutzungslimits anpassen');
 if(invalid.length||quotaKeys.some(key=>values[key]!==undefined&&values[key]!==String(project.config?.[key]??quotaDefault(key))))nodes.options.open=true;
 nodes.heading.textContent=words('每日 AI 用量','Daily AI usage','1日の AI 利用量','Tägliche KI-Nutzung');
 nodes.used.textContent=usage?words(`今日已用 ${usage.used} / ${usage.limit} 次`,`Used today: ${usage.used} / ${usage.limit}`,`本日の利用：${usage.used} / ${usage.limit} 回`,`Heute genutzt: ${usage.used} / ${usage.limit}`):words('今日用量暂不可用','Today’s usage is unavailable','本日の利用量は取得できません','Heutiger Verbrauch nicht verfügbar');
 nodes.remaining.textContent=usage?words(`剩余 ${usage.remaining} 次`,`${usage.remaining} left`,`残り ${usage.remaining} 回`,`${usage.remaining} übrig`):'';
 nodes.desc.textContent=words('仅用于限制自动或批量任务（渠道发现、批量写稿与自动审稿）的每日消耗；手动单篇改写、审稿与翻译不受此限。','Applies only to automated and batch tasks (discovery, batch drafting, and automatic review). Manual single-draft edits, reviews, and translations are not capped.','自動・一括処理（チャネル検索・一括作成・自動レビュー）の消費を抑えるための上限です。手動の個別改稿・レビュー・翻訳は対象外です。','Begrenzt nur automatische und Stapelaufgaben (Kanalsuche, Stapelentwürfe, automatische Prüfung). Manuelle Einzelbearbeitungen, Prüfungen und Übersetzungen sind nicht begrenzt.');
 const period=[day,project.timezone].filter(Boolean).join(' · ');
 nodes.meta.textContent=period?words('统计周期：','Usage period: ','集計期間：','Zeitraum: ')+period:'';
 nodes.meta.hidden=!nodes.meta.textContent;
 nodes.meter.max=usage?.limit??1;nodes.meter.value=Math.min(usage?.used??0,nodes.meter.max);nodes.meter.hidden=!usage;nodes.meter.setAttribute('aria-label',words('今日 AI 用量','Today’s AI usage','本日の AI 利用量','Heutige KI-Nutzung'));
 for(const key of quotaKeys){
  const input=nodes.inputs[key],value=values[key]??String(project.config?.[key]??quotaDefault(key));
  nodes.labels[key].textContent=quotaLabel(key);nodes.hints[key].textContent=quotaHint(key,value);
  if(input.value!==value)input.value=value;input.disabled=disabled;
  if(invalid.includes(key))input.setAttribute('aria-invalid','true');else input.removeAttribute?.('aria-invalid');
 }
 nodes.note.textContent=words('修改上限不会清零今日已用次数；搜索渠道时会自动留出足够次数完成核验与筛选。','Changing limits keeps today’s usage. Discovery reserves enough actions to finish verification and filtering.','上限変更後も本日の利用数は保持されます。検索時は確認と選別に必要な回数を自動で確保します。','Änderungen behalten den heutigen Verbrauch bei. Die Suche reserviert genügend Schritte für Prüfung und Filterung.');
}
function productChanges(){
 return Object.values(fields).filter(([key])=>prefsDraft.values[key]!==prefsDraft.base[key]);
}
function resetProduct(project,keepChanges=false){
 const edits=keepChanges?Object.fromEntries(productChanges().map(([k])=>[k,prefsDraft.values[k]])):{};
 prefsDraft.base=Object.fromEntries(Object.values(fields).map(([k])=>[k,project.metadata?.[k]??'']));
 prefsDraft.values={...prefsDraft.base,...edits};
 prefsDraft.version=project.metadata?.version;
}
function validateProduct(){
 const {name,siteUrl}=prefsDraft.values;
 if(!name.trim())return 'pref-project-name';
 try{
  const url=new URL(siteUrl);
  if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password)return null;
 }catch{}
 return 'pref-site-url';
}
let prefsDraft=null, owner=null, error=null, initializedTrusted=false, ownerEpoch=null, generation=0;
let autoStagesOpen=false, autoStagesOwner=null;
const manualStageRunning=new Set();
export function resetSettingsDraft(){prefsDraft=null;owner=null;error=null;initializedTrusted=false;ownerEpoch=null;autoStagesOpen=false;autoStagesOwner=null;manualStageRunning.clear();generation++}

function pauseReasonText(reason){
 const map={
  website_updated:words('官网内容已更新，待确认新版产品档案后自动继续（已发邮件仍正常查收）。','Website changes detected. Confirm the updated profile to resume new drafting and sending (reply checks continue).','公式サイトが更新されました。新しい製品プロフィールを確認すると再開します（返信確認は継続中）。','Website aktualisiert. Neues Produktprofil bestätigen, um fortzufahren (Antwortabruf läuft weiter).'),
  gmail_disconnected:words('Gmail 连接已断开，重新连接后可恢复自动发信与查收。','Gmail is disconnected. Reconnect to resume automatic sending and reply checks.','Gmail の接続が切れました。再接続すると再開できます。','Gmail getrennt. Neu verbinden, um Versand und Abruf fortzusetzen.'),
  gmail_account_changed:words('检测到发件邮箱已变更，请核对后重新开启。','The connected Gmail account changed. Review and resume to continue.','送信メールアカウントが変更されました。確認して再開してください。','Das Gmail-Konto hat sich geändert. Prüfen und fortsetzen.'),
  keychain_blocked:words('系统钥匙串访问未完成，请重试授权后恢复。','Keychain access was interrupted. Retry access to resume.','キーチェーンアクセスが中断されました。再試行して再開してください。','Schlüsselbundzugriff unterbrochen. Erneut versuchen zum Fortsetzen.'),
  profile_unapproved:words('产品档案待确认，确认后可继续运行。','Product profile needs confirmation before resuming.','製品プロフィールの確認が必要です。','Produktprofil muss bestätigt werden.')
 };
 return map[reason]??words('已暂停，请核对前置条件后恢复。','Paused. Check prerequisites to resume.','一時停止中です。条件を確認して再開してください。','Pausiert. Voraussetzungen prüfen zum Fortsetzen.');
}

function triggerGmailConnect(ctx,project){
 const {adapter,onRenderAll}=ctx;
 const current=project??adapter.currentProject?.()??{};
 const connection=current.gmail??{};
 if(connection.authorizing){
  showToast(words('正在等待浏览器完成 Gmail 授权…','Waiting for Gmail authorization in your browser…','ブラウザで Gmail の認証完了を待っています…','Warten auf die Gmail-Autorisierung im Browser…'));
  return;
 }
 const run=async operation=>{
  try{const pending=operation();onRenderAll?.();await pending;}
  catch(e){showToast(adapter.errorText(e))}
  finally{onRenderAll?.()}
 };
 if(connection.configured){
  if(!adapter.canWrite('/api/gmail/connect'))return;
  void run(()=>adapter.gmailAction('connect'));
  return;
 }
 if(!adapter.canWrite('/api/gmail/configure'))return;
 const input=document.createElement('input');
 input.type='file';input.accept='.json,application/json';
 input.onchange=()=>{if(input.files[0])void run(()=>adapter.configureGmail(input.files[0]))};
 input.click();
}

function openAutomationPrereqModal(ctx,project,auto,{needProfile,needGmail}){
 openModal(words('开启全自动推广前还差一步','One step left before enabling Automatic Promotion','全自動プロモーション開始前の準備','Ein Schritt vor Aktivierung der Automatik'),body=>{
  const intro=document.createElement('p');
  intro.textContent=words('完成以下必要准备后，即可一键开启当前产品的全自动推广：','Complete the required steps below to enable Automatic Promotion for this product:','以下の準備を完了すると、この製品の全自動プロモーションを開始できます：','Schließen Sie diese Schritte ab, um die Automatik für dieses Produkt zu aktivieren:');
  body.append(intro);
  const list=document.createElement('div');list.className='auto-prereq-list';
  const addRow=(done,title,actionLabel,onAction)=>{
   const row=document.createElement('div');row.className='auto-prereq-row'+(done?' is-done':'');
   const text=document.createElement('span');text.textContent=(done?'✓ ':'• ')+title;
   row.append(text);
   if(!done&&actionLabel){
    const btn=document.createElement('button');btn.type='button';btn.className='btn-primary btn-compact';
    btn.textContent=actionLabel;
    btn.onclick=()=>{closeModal({restoreFocus:false});onAction()};
    row.append(btn);
   }
   list.append(row);
  };
  if(needProfile){
   addRow(Boolean(auto.prerequisites?.profileApproved),
    words('在「产品与素材」中采集并确认最新官网档案','Capture and approve the latest product profile in Product & Assets','「製品と素材」で最新の製品プロフィールを承認','Produktprofil unter Produkt und Medien bestätigen'),
    words('去确认档案','Review profile','確認へ','Profil prüfen'),
    ()=>ctx.reviewProfile?ctx.reviewProfile():ctx.onNavigate?.('assets'));
  }
  if(needGmail){
   const gmailConfigured=Boolean(project?.gmail?.configured);
   const gmailAuthorizing=Boolean(project?.gmail?.authorizing);
   addRow(Boolean(auto.prerequisites?.gmailConnected),
    words('连接当前产品的 Gmail 发件账号','Connect a Gmail account for this product','この製品の Gmail アカウントを接続','Gmail-Konto für dieses Produkt verbinden'),
    gmailAuthorizing
     ? words('等待授权','Waiting','認証待ち','Warten')
     : gmailConfigured
      ? words('去连接 Gmail','Connect Gmail','Gmail 接続へ','Gmail verbinden')
      : words('导入桌面应用配置','Import desktop client','デスクトップ設定を読み込む','Desktop-Client importieren'),
    ()=>{document.getElementById('btn-connect-mail')?.scrollIntoView?.({behavior:'smooth',block:'center'});triggerGmailConnect(ctx,project)});
  }
  body.append(list);
 });
}

function openAutomationConfirmModal(ctx,auto,onConfirm){
 const stages=auto.stages;
 const activeCount=Object.values(stages).filter(s=>s.enabled).length;
 openModal(words('开启全自动推广','Enable Automatic Promotion','全自動プロモーションを開始','Automatische Promotion aktivieren'),body=>{
  const lines=[
   words(`已勾选 ${activeCount} / ${auto.totalStages??5} 个自动化环节，电脑或服务重启后将持续生效。`,
    `${activeCount} of ${auto.totalStages??5} automation stages selected. Remains active across restarts.`,
    `${activeCount} / ${auto.totalStages??5} ステップが有効です。再起動後も維持されます。`,
    `${activeCount} von ${auto.totalStages??5} Schritten aktiv. Bleibt nach Neustarts erhalten.`),
   stages.sending.enabled
    ? words(`自动发信：每日最多 ${stages.sending.dailyLimit} 封（各市场当地时间 ${stages.sending.sendTime}），仅自动发送非付费、无需登录、同域编辑邮箱且通过独立审稿（≥${auto.minEditorialScore??75} 分）的邮件。`,
       `Auto-send: up to ${stages.sending.dailyLimit} emails/day (${stages.sending.sendTime} market local time), restricted to verified non-paid, no-login, same-domain editorial addresses passing editorial review (≥${auto.minEditorialScore??75}).`,
       `自動送信：1日最大 ${stages.sending.dailyLimit} 通（現地 ${stages.sending.sendTime}）。非有料・同ドメインの編集部メールかつ独立レビュー合格（${auto.minEditorialScore??75}点以上）のみ送信します。`,
       `Auto-Versand: bis zu ${stages.sending.dailyLimit} E-Mails/Tag (${stages.sending.sendTime} Ortszeit), nur nicht kostenpflichtige Redaktionsadressen gleicher Domain mit Prüfung ≥${auto.minEditorialScore??75}.`)
    : words('已关闭「自动发送邮件」：系统将自动完成发现、写稿与独立审稿，所有邮件停在待审阅状态由你放行。',
       'Auto-send is unchecked: discovery, drafting, and review run automatically while all emails wait for your approval before sending.',
       '自動送信はオフ：検索・作成・レビューまで自動実行し、送信前にあなたが確認します。',
       'Auto-Versand deaktiviert: Suche, Entwurf und Prüfung laufen automatisch; alle E-Mails warten vor dem Versand auf Ihre Freigabe.')
  ];
  if((stages.sending.enabled||stages.replies.enabled)&&auto.prerequisites?.gmailAccount){
   lines.push(words('发件邮箱：','Sender mailbox: ','送信メール：','Absender: ')+auto.prerequisites.gmailAccount);
  }
  for(const text of lines){const p=document.createElement('p');p.textContent=text;body.append(p)}
  const footer=document.createElement('div');footer.className='modal-footer';
  const cancel=document.createElement('button');cancel.type='button';cancel.className='btn-text';
  cancel.textContent=words('取消','Cancel','キャンセル','Abbrechen');cancel.onclick=()=>closeModal();
  const confirmBtn=document.createElement('button');confirmBtn.type='button';confirmBtn.className='btn-primary';
  confirmBtn.textContent=words('确认开启','Enable now','開始する','Jetzt aktivieren');
  confirmBtn.onclick=async()=>{
   confirmBtn.disabled=true;cancel.disabled=true;
   try{await onConfirm();closeModal({restoreFocus:false})}
   catch{confirmBtn.disabled=false;cancel.disabled=false}
  };
  footer.append(cancel,confirmBtn);body.append(footer);
 });
}

export function renderAutomationSettings(ctx,project){
 const host=document.getElementById('automation-settings');
 if(!host)return;
 const auto=project.automation;
 if(!auto){host.replaceChildren();host.hidden=true;return;}
 host.hidden=false;
 const {adapter,onRenderAll}=ctx;
 const ownerKey=JSON.stringify([adapter.state.currentProjectId,adapter.state.projectEpoch,project.productId]);
 if(autoStagesOwner!==ownerKey){autoStagesOpen=false;autoStagesOwner=ownerKey;}
 const can=adapter.canWrite('/api/automation');
 const el=(tag,className,text)=>{const n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=text;return n};
 const save=async patch=>{
  try{
   const pending=adapter.updateAutomation({expectedVersion:auto.version,...patch});
   onRenderAll?.();
   await pending;
   showToast(t('save_ok'));
  }catch(e){showToast(adapter.errorText(e));throw e}
  finally{onRenderAll?.()}
 };

 const card=el('div','prefs-card auto-promo-card');
 const head=el('div','auto-promo-head');
 const headCopy=el('div','auto-promo-head-copy');
 const titleRow=el('div','auto-promo-title-row');
 titleRow.append(el('h2','auto-promo-title',words('全自动推广','Automatic Promotion','全自動プロモーション','Automatische Promotion')));
 const pill=el('span','prefs-status-pill '+(auto.enabled?(auto.pausedReason?'is-warn':'is-on'):'is-off'),
  !auto.enabled?words('已关闭','Off','オフ','Aus'):auto.pausedReason?words('已暂停','Paused','一時停止','Pausiert'):words('运行中','Active','稼働中','Aktiv'));
 titleRow.append(pill);
 const gmailConnected=Boolean(auto.prerequisites?.gmailConnected||project.gmail?.connected);
 const gmailAuthorizing=Boolean(project.gmail?.authorizing);
 const gmailConfigured=Boolean(project.gmail?.configured);
 const pauseMessage=auto.pausedReason==='gmail_disconnected'&&gmailConnected
  ? words('Gmail 已重新连接，点击恢复运行即可继续自动发信与查收。','Gmail is reconnected. Click Resume to continue automatic sending and reply checks.','Gmail が再接続されました。「再開」を押すと自動送信と返信確認を再開します。','Gmail ist wieder verbunden. Klicken Sie auf Fortsetzen, um fortzufahren.')
  : pauseReasonText(auto.pausedReason);
 const subText=!auto.enabled
  ? words('当前为发信前人工审阅模式，仍可在「分发任务」中手动发现渠道，自动备稿并审核后发送。','Manual review before sending. You can still discover channels in Distribution, review drafts, and send.','送信前確認モードです。配布タスクで手動検索し、確認後に送信できます。','Manuelle Prüfung vor dem Versand. Sie können weiterhin unter Verteilung Kanäle finden, prüfen und senden.')
  : auto.pausedReason
   ? pauseMessage
   : auto.stages.sending.enabled
    ? words('运行中 · 每日自动发现、备稿审稿并发送合格邮件，重启后保持生效。','Active · Automatically discovers, drafts, reviews, and sends qualifying emails across restarts.','稼働中 · 検索・作成・レビュー・送信を自動継続（再起動後も維持）。','Aktiv · Sucht, entwirft, prüft und sendet automatisch – auch nach Neustarts.')
    : words('运行中（发信前人工审阅）· 自动发现并完成写稿与独立审稿，发信前由你确认。','Active (manual send approval) · Discovers, drafts, and reviews automatically; emails wait for your approval.','稼働中（送信前確認）· 検索・作成・レビューを自動実行し、送信前に確認します。','Aktiv (manuelle Freigabe) · Sucht, entwirft und prüft automatisch; Versand nach Ihrer Freigabe.');
 headCopy.append(titleRow,el('p','auto-promo-sub',subText));

 const toggleWrap=el('label','run-switch prefs-switch');
 const toggle=document.createElement('input');
 toggle.type='checkbox';toggle.id='auto-promo-toggle';toggle.checked=Boolean(auto.enabled&&auto.pausedReason!=='gmail_disconnected');toggle.disabled=!can;
 toggle.setAttribute('aria-label',words('全自动推广','Automatic Promotion','全自動プロモーション','Automatische Promotion'));
 toggle.onchange=()=>{
  const want=toggle.checked;
  if(!want){void save({enabled:false}).catch(()=>{});return;}
  const needProfile=auto.stages.drafting.enabled||auto.stages.sending.enabled;
  const needGmail=auto.stages.sending.enabled||auto.stages.replies.enabled;
  const missingProfile=needProfile&&!auto.prerequisites?.profileApproved;
  const missingGmail=needGmail&&!auto.prerequisites?.gmailConnected;
  toggle.checked=false;
  if(missingProfile||missingGmail){
   openAutomationPrereqModal(ctx,project,auto,{needProfile,needGmail});
   return;
  }
  openAutomationConfirmModal(ctx,auto,()=>save({enabled:true,...(auto.pausedReason?{resume:true}:{})}));
 };
 const track=el('span','switch-track');track.append(el('span','switch-thumb'));
 toggleWrap.append(toggle,track);
 head.append(headCopy,toggleWrap);
 card.append(head);

 if(auto.enabled&&auto.pausedReason){
  const alertBar=el('div','auto-promo-alert');
  alertBar.append(el('span','',pauseMessage));
  const needReconnectGmail=auto.pausedReason==='gmail_disconnected'&&!gmailConnected;
  const actLabel=auto.pausedReason==='website_updated'
   ? words('去确认产品档案','Review profile','プロフィール確認','Profil prüfen')
   : needReconnectGmail
    ? (gmailAuthorizing
       ? words('等待授权','Waiting','認証待ち','Warten')
       : gmailConfigured
        ? words('去连接 Gmail','Connect Gmail','Gmail 接続','Gmail verbinden')
        : words('导入桌面应用配置','Import desktop client','デスクトップ設定を読み込む','Desktop-Client importieren'))
    : words('恢复运行','Resume','再開','Fortsetzen');
  const act=el('button','btn-secondary btn-compact',actLabel);
  act.type='button';
  act.disabled=needReconnectGmail
   ? (gmailAuthorizing||!adapter.canWrite(gmailConfigured?'/api/gmail/connect':'/api/gmail/configure'))
   : !can;
  act.onclick=()=>{
   if(auto.pausedReason==='website_updated')ctx.reviewProfile?ctx.reviewProfile():ctx.onNavigate?.('assets');
   else if(needReconnectGmail)triggerGmailConnect(ctx,project);
   else void save({enabled:true,resume:true}).catch(()=>{});
  };
  alertBar.append(act);
  card.append(alertBar);
 }

 const discoveryUnavailable=auto.enabled&&auto.stages.discovery.enabled&&['paused','missing','unavailable'].includes(project.live?.automation?.status);
 const websiteUnavailable=auto.enabled&&auto.stages.website.enabled&&['paused','missing','unavailable'].includes(project.library?.monitor?.automation?.status);
 if(auto.enabled&&(auto.scheduleError||discoveryUnavailable||websiteUnavailable)){
  const warn=el('div','auto-promo-alert');
  warn.append(el('span','',words('定时任务暂未同步完成，请点击重新同步日程。','Scheduled task sync is incomplete. Click to resync schedules.','予定タスクの同期が未完了です。再同期してください。','Zeitplansynchronisierung unvollständig. Zum Synchronisieren klicken.')));
  const retry=el('button','btn-secondary btn-compact',words('重新同步日程','Resync schedules','再同期','Synchronisieren'));
  retry.type='button';retry.disabled=!can;
  retry.onclick=()=>void save({enabled:true,resume:true}).catch(()=>{});
  warn.append(retry);card.append(warn);
 }

 // Collapsible Round/Stage Settings modeled on MAH Automatic Evolution
 const details=el('details','auto-promo-stages');
 details.open=autoStagesOpen;
 details.ontoggle=()=>{autoStagesOpen=Boolean(details.open)};
 const summary=el('summary','auto-promo-stages-summary');
 summary.append(
  el('span','auto-promo-stages-label',words('↻ 自动化环节设置','↻ Stage Settings','↻ 自動化ステップ設定','↻ Ablaufeinstellungen')),
  el('span','auto-promo-stages-meta',
   (!auto.enabled?words('已关闭','Automation Off','停止中','Aus'):auto.pausedReason?words('已暂停','Paused','一時停止','Pausiert'):words('运行中','Active','稼働中','Aktiv'))
   +' · '+words(`已选 ${auto.activeStageCount} / ${auto.totalStages} 项`,`${auto.activeStageCount} of ${auto.totalStages} Selected`,`${auto.activeStageCount} / ${auto.totalStages} 有効`,`${auto.activeStageCount} von ${auto.totalStages} aktiv`))
 );
 details.append(summary);

 const stageList=el('div','auto-stage-list');
 const stagePlayIcon=()=>{
  if(typeof document.createElementNS==='function'){
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
   svg.setAttribute('viewBox','0 0 16 16');svg.setAttribute('width','12');svg.setAttribute('height','12');svg.setAttribute('aria-hidden','true');
   const path=document.createElementNS('http://www.w3.org/2000/svg','path');
   path.setAttribute('d','M4.2 3.1a.7.7 0 0 1 1.05-.6l7.5 4.9a.7.7 0 0 1 0 1.2l-7.5 4.9a.7.7 0 0 1-1.05-.6V3.1z');
   path.setAttribute('fill','currentColor');
   svg.append(path);
   return svg;
  }
  return el('span','auto-stage-play-icon','▶');
 };
 const runStageNow=async key=>{
  const runId=ownerKey+'|'+key;
  if(manualStageRunning.has(runId))return;
  if(key==='drafting'&&!auto.prerequisites?.profileApproved){
   openAutomationPrereqModal(ctx,project,auto,{needProfile:true,needGmail:false});return;
  }
  if((key==='sending'||key==='replies')&&!auto.prerequisites?.gmailConnected){
   openAutomationPrereqModal(ctx,project,auto,{needProfile:false,needGmail:true});return;
  }
  if(key==='sending'){
   const emailDrafts=(project.mail?.outreach?.drafts??[]).filter(d=>d.kind!=='form');
   if(!emailDrafts.length){
    showToast(words('当前暂无可发送的邮件稿件，请先执行「自动准备与独立审稿」。','No email drafts yet. Run Auto Drafting & Editorial Review first.','送信可能なメール下書きがありません。先に自動下書きを実行してください。','Noch keine E-Mail-Entwürfe. Zuerst Automatisches Entwerfen ausführen.'));
    return;
   }
   const ready=currentCampaignDrafts(project).filter(d=>!campaignIssues(d).length);
   const maxPick=project.mail?.outreach?.campaign?.preferences?.mode==='individual'?1:10;
   openOutreachReview(ctx,ready.length?{eligibleIds:new Set(ready.slice(0,maxPick).map(d=>d.candidateId))}:{});
   return;
  }
  manualStageRunning.add(runId);
  onRenderAll?.();
  try{
   if(key==='discovery'){
    const live=project.live??{};
    const sched=live.schedule??{};
    const strategy=live.strategy??(sched.mode?{mode:sched.mode,markets:sched.markets??[],exclude:sched.exclude??[],brief:sched.brief??'',...(sched.quality?{quality:sched.quality}:{})}:{mode:'auto',markets:[],exclude:[],brief:'',quality:{preference:'auto',types:[]}});
    await adapter.liveAction('search',{...strategy,expectedVersion:live.version??1});
    if(autoStagesOwner===ownerKey)showToast(words('渠道发现已完成，可在「分发任务」查看结果','Channel discovery finished. View results in Distribution.','チャネル検索が完了しました。配布タスクで確認できます。','Kanalsuche abgeschlossen. Ergebnisse unter Verteilung ansehen.'));
   }else if(key==='drafting'){
    await adapter.mailAction('campaign',{profileId:project.library?.approved?.id,version:project.mail?.outreach?.campaign?.preferences?.version??0});
    if(autoStagesOwner===ownerKey)showToast(words('已开始批量准备与独立审稿，可在「分发任务」查看进度','Batch drafting and review started. Track progress in Distribution.','一括作成と独立レビューを開始しました。配布タスクで進捗を確認できます。','Stapelerstellung und Prüfung gestartet. Fortschritt unter Verteilung ansehen.'));
   }else if(key==='replies'){
    if(!project.mail?.enabled){
     await adapter.mailAction('enable');
     if(autoStagesOwner!==ownerKey)return;
    }
    await adapter.mailAction('poll');
    if(autoStagesOwner===ownerKey)showToast(words('已完成邮件查收，有新回复将显示在「收件与待办」','Reply check complete. New replies appear in Inbox & Tasks.','返信確認が完了しました。新着は受信箱に表示されます。','Antwortabruf abgeschlossen. Neue Antworten erscheinen im Posteingang.'));
   }else if(key==='website'){
    await adapter.syncLibrary();
    if(autoStagesOwner===ownerKey)showToast(words('官网同步已完成，可在「产品与素材」核对最新档案','Website sync complete. Review the latest profile in Product & Assets.','公式サイトの同期が完了しました。「製品と素材」で確認できます。','Website-Synchronisierung abgeschlossen. Profil unter Produkt und Medien prüfen.'));
   }
  }catch(e){
   if(autoStagesOwner===ownerKey)showToast(adapter.errorText(e));
  }finally{
   manualStageRunning.delete(runId);
   onRenderAll?.();
  }
 };
 const stageRunning=key=>{
  if(manualStageRunning.has(ownerKey+'|'+key))return true;
  if(key==='discovery')return ['planning','running','pending'].includes(project.live?.lastRun?.status);
  if(key==='drafting')return Boolean(project.mail?.outreach?.campaign?.writing||project.mail?.outreach?.campaign?.batch?.items?.some(i=>i.status==='pending'));
  if(key==='website')return Boolean(project.library?.collecting||project.library?.generating);
  return false;
 };
 const stageCanRun=key=>{
  if(stageRunning(key))return false;
  if(key==='discovery')return adapter.canWrite('/api/live/search');
  if(key==='drafting')return !auto.prerequisites?.profileApproved||adapter.canWrite('/api/mail/campaign');
  if(key==='sending')return !auto.prerequisites?.gmailConnected||adapter.canWrite('/api/mail/authorize');
  if(key==='replies')return !auto.prerequisites?.gmailConnected||adapter.canWrite('/api/mail/poll');
  if(key==='website')return Boolean(auto.prerequisites?.hasWebsiteUrl)&&adapter.canWrite('/api/library/sync');
  return false;
 };
 const makeStageCard=(key,title,checked,desc,controls=[],extraNode=null)=>{
  const box=el('div','auto-stage-card'+(checked?'':' is-unchecked'));
  const headRow=el('div','auto-stage-header');
  const label=el('label','auto-stage-head');
  const cb=document.createElement('input');
  cb.type='checkbox';cb.checked=checked;cb.disabled=!can;cb.dataset.autoStage=key;
  cb.onchange=()=>{
   const nextVal=cb.checked;
   if(auto.enabled&&nextVal){
    const needProfile=(key==='drafting'||key==='sending')&&!auto.prerequisites?.profileApproved;
    const needGmail=(key==='sending'||key==='replies')&&!auto.prerequisites?.gmailConnected;
    if(needProfile||needGmail){
     cb.checked=false;
     openAutomationPrereqModal(ctx,project,auto,{needProfile,needGmail});
     return;
    }
   }
   void save({stages:{[key]:{enabled:nextVal}}}).catch(()=>{cb.checked=checked});
  };
  label.append(cb,el('strong','',title));
  const running=stageRunning(key);
  const runBtn=document.createElement('button');
  runBtn.type='button';
  runBtn.className='auto-stage-run-btn'+(running?' is-running':'');
  runBtn.dataset.autoRun=key;
  runBtn.disabled=!stageCanRun(key);
  const runTip=running
   ?words('正在执行…','Running…','実行中…','Wird ausgeführt…')
   :words('立即手动执行','Run manually now','今すぐ手動実行','Jetzt manuell ausführen');
  runBtn.title=runTip;
  runBtn.setAttribute('aria-label',runTip+' · '+title);
  runBtn.setAttribute('aria-busy',String(running));
  if(!running)runBtn.append(stagePlayIcon());
  runBtn.onclick=()=>runStageNow(key);
  headRow.append(label,runBtn);
  box.append(headRow);
  for(const ctrl of controls)box.append(ctrl);
  if(desc)box.append(el('p','auto-stage-desc',desc));
  if(extraNode)box.append(extraNode);
  return box;
 };
 const makeInputRow=(labelText,inputProps,onCommit)=>{
  const row=el('div','auto-stage-row');
  const id='auto-stage-'+inputProps.name;
  const lbl=el('label','',labelText);lbl.htmlFor=id;
  const input=document.createElement('input');
  Object.assign(input,inputProps,{id,disabled:!can});
  input.className='input-compact auto-stage-input';
  input.onchange=()=>onCommit(input);
  row.append(lbl,inputProps.type==='time'?enhanceTimeInput(input,{labelText}):input);
  return row;
 };

 // Stage 1: Daily Discovery
 stageList.append(makeStageCard(
  'discovery',
  words('每日渠道发现','Daily Channel Discovery','毎日のチャネル検索','Tägliche Kanalsuche'),
  auto.stages.discovery.enabled,
  words('按「分发任务」中的市场与筛选策略，在各市场当地时间定时发现并核验新渠道。','Runs daily at each market’s local time using the market and filter strategy in Distribution.','配布タスクの市場・選別設定に従い、各市場の現地時刻に毎日検索します。','Läuft täglich zur Ortszeit jedes Markts mit der Strategie aus Verteilung.'),
  [makeInputRow(
   words('每日触发时间（市场当地时间）','Daily time (market local time)','毎日の実行時刻（現地時刻）','Tägliche Uhrzeit (Ortszeit)'),
   {type:'time',name:'discovery-time',value:auto.stages.discovery.time},
   input=>{if(/^([01]\d|2[0-3]):[0-5]\d$/.test(input.value))void save({stages:{discovery:{time:input.value}}}).catch(()=>{input.value=auto.stages.discovery.time})}
  )]
 ));

 // Stage 2: Auto Drafting & Editorial Review
 stageList.append(makeStageCard(
  'drafting',
  words('自动准备与独立审稿','Auto Drafting & Editorial Review','自動下書きと独立レビュー','Automatisches Entwerfen & Prüfen'),
  auto.stages.drafting.enabled,
  words('为达标推荐渠道自动写稿并完成独立审稿；未过关自动按建议优化 1 次，表单与异常稿交由你处理。','Automatically drafts and reviews recommended channels; retries once with editorial feedback if below standard, leaving forms and exceptions for you.','おすすめチャネルの原稿作成と独立レビューを自動実行し、不合格時は1回自動改善します。','Erstellt und prüft Entwürfe für empfohlene Kanäle automatisch; bessert einmal nach, Formulare und Ausnahmen bleiben für Sie.'),
  [makeInputRow(
   words('每轮最多准备稿件','Max drafts per run','1回あたりの作成上限','Max. Entwürfe pro Lauf'),
   {type:'number',name:'drafting-max',min:'1',max:'50',step:'1',value:String(auto.stages.drafting.maxPerRun)},
   input=>{
    const n=Number(input.value);
    if(!Number.isInteger(n)||n<1||n>50){showToast(words('请输入 1 至 50 的整数。','Enter an integer from 1 to 50.','1〜50の整数を入力してください。','Bitte eine ganze Zahl von 1 bis 50 eingeben.'));input.value=String(auto.stages.drafting.maxPerRun);return;}
    void save({stages:{drafting:{maxPerRun:n}}}).catch(()=>{input.value=String(auto.stages.drafting.maxPerRun)});
   }
  )]
 ));

 // Stage 3: Auto Sending
 stageList.append(makeStageCard(
  'sending',
  words('自动发送邮件','Automatic Email Sending','メール自動送信','Automatischer E-Mail-Versand'),
  auto.stages.sending.enabled,
  words(`仅自动发送通过独立审稿（≥${auto.minEditorialScore??75} 分）、非付费且同域的已核验编辑邮箱；取消勾选则所有邮件停在待审阅状态，由你手动放行。`,
   `Sends only to verified non-paid, same-domain editorial addresses scoring ≥${auto.minEditorialScore??75} with no blocking issues. Uncheck to review every email before sending.`,
   `独立レビュー合格（${auto.minEditorialScore??75}点以上）・非有料・同ドメインの編集部メールのみ自動送信。オフにすると送信前に手動確認できます。`,
   `Sendet nur an geprüfte, nicht kostenpflichtige Redaktionsadressen gleicher Domain mit ≥${auto.minEditorialScore??75} Punkten. Abwählen für manuelle Freigabe vor dem Versand.`),
  [
   makeInputRow(
    words('每日最多发送邮件','Daily email limit','1日の送信上限','Tägliches Versandlimit'),
    {type:'number',name:'sending-limit',min:'1',max:'100',step:'1',value:String(auto.stages.sending.dailyLimit)},
    input=>{
     const n=Number(input.value);
     if(!Number.isInteger(n)||n<1||n>100){showToast(words('请输入 1 至 100 的整数。','Enter an integer from 1 to 100.','1〜100の整数を入力してください。','Bitte eine ganze Zahl von 1 bis 100 eingeben.'));input.value=String(auto.stages.sending.dailyLimit);return;}
     void save({stages:{sending:{dailyLimit:n}}}).catch(()=>{input.value=String(auto.stages.sending.dailyLimit)});
    }
   ),
   makeInputRow(
    words('当地发信时间','Local send time','現地送信時刻','Lokale Versandzeit'),
    {type:'time',name:'sending-time',value:auto.stages.sending.sendTime},
    input=>{if(/^([01]\d|2[0-3]):[0-5]\d$/.test(input.value))void save({stages:{sending:{sendTime:input.value}}}).catch(()=>{input.value=auto.stages.sending.sendTime})}
   )
  ]
 ));

 // Stage 4: Auto Replies & Follow-up
 stageList.append(makeStageCard(
  'replies',
  words('自动查收回复与跟进','Auto Reply Polling & Follow-up','返信確認と自動フォロー','Automatischer Antwortabruf & Nachfassen'),
  auto.stages.replies.enabled,
  words('后台持续查收已发邮件线程；收到编辑回复立刻停止后续跟进并在「收件与待办」提醒你。','Continuously checks sent threads for replies; immediately stops follow-ups on any reply and notifies you in Inbox & Tasks.','送信済みスレッドを自動確認し、返信があればフォローを即停止して受信箱に通知します。','Prüft gesendete Threads laufend; stoppt Nachfassen bei jeder Antwort sofort.')
 ));

 // Stage 5: Daily Website Sync
 const siteMeta=el('div','auto-stage-meta');
 const mon=project.library?.monitor;
 if(mon?.lastCheck)siteMeta.append(el('span','',words('上次同步：','Last synced: ','最終同期：','Zuletzt synchronisiert: ')+new Date(mon.lastCheck).toLocaleString()));
 if(mon?.error){
  const fix=el('button','btn-text btn-compact',words('同步异常 · 前往更新资料','Sync issue · Update profile','同期エラー・資料を更新','Sync-Fehler · Profil aktualisieren'));
  fix.type='button';fix.onclick=()=>ctx.onNavigate?.('assets');
  siteMeta.append(fix);
 }
 stageList.append(makeStageCard(
  'website',
  words('每日官网同步','Daily Website Sync','毎日の公式サイト同期','Tägliche Website-Synchronisierung'),
  auto.stages.website.enabled,
  words('检测到官网内容变化时生成新版待确认档案并暂停新发信，已发邮件查收不受影响。','Checks your website daily. When content changes, generates a new profile draft and pauses new sending until confirmed; reply checks continue.','毎日公式サイトを確認し、変更時は新しい下書きを作成して確認まで新規送信を一時停止します。','Prüft täglich die Website; bei Änderungen pausiert neuer Versand bis zur Bestätigung.'),
  [makeInputRow(
   words('每日检查时间（本机时间）','Daily check time (local time)','毎日の確認時刻（ローカル時刻）','Tägliche Prüfzeit (Ortszeit)'),
   {type:'time',name:'website-time',value:auto.stages.website.time},
   input=>{if(/^([01]\d|2[0-3]):[0-5]\d$/.test(input.value))void save({stages:{website:{time:input.value}}}).catch(()=>{input.value=auto.stages.website.time})}
  )],
  siteMeta.children.length?siteMeta:null
 ));

 details.append(stageList);
 card.append(details);
 host.replaceChildren(card);
}
export function hasSettingsDraft(adapter) {
  if (!initializedTrusted && adapter.state.trusted) return false;
  if (!prefsDraft || owner !== adapter.state.currentProjectId || ownerEpoch !== adapter.state.projectEpoch) return false;
  const project = adapter.currentProject();
  return quotaChanges(project).length>0 || productChanges().length>0 || (document.getElementById('pref-timezone')&&prefsDraft.timezone !== project.timezone) || prefsDraft.confirmed !== Boolean(project.config?.confirmed);
}
function init(adapter){
 const project=adapter.currentProject();
 generation++;error=null;ownerEpoch=adapter.state.projectEpoch;owner=adapter.state.currentProjectId;
 prefsDraft={
  quotas:Object.fromEntries(quotaKeys.map(key=>[key,String(project.config?.[key]??quotaDefault(key))])),
  timezone:project.timezone||'',confirmed:Boolean(project.config?.confirmed)
 };
 resetProduct(project);initializedTrusted=adapter.state.trusted;
}
function feedback(message,invalid=false,failed=false){const element=document.getElementById('settings-feedback');element.textContent=message;element.setAttribute('role',failed?'alert':'status');invalid?document.getElementById('pref-custom-timezone')?.setAttribute('aria-invalid','true'):document.getElementById('pref-custom-timezone')?.removeAttribute('aria-invalid')}
// Both parts of the form share a draft, even when saving it takes two requests.
const savingPrefs=adapter=>Boolean(prefsDraft?.saving||adapter.isBusy?.('/api/config'));
export function renderSettingsView(ctx) {
  const {adapter}=ctx;
  const project=adapter.currentProject();if(!prefsDraft||owner!==adapter.state.currentProjectId||ownerEpoch!==adapter.state.projectEpoch||(!initializedTrusted&&adapter.state.trusted))init(adapter);
  if(!productChanges().length&&prefsDraft.version!==project.metadata?.version)resetProduct(project);
  for(const [id,[key]] of Object.entries(fields)){
    const input=document.getElementById(id);
    if(!input)continue;
    if(input.value!==prefsDraft.values[key])input.value=prefsDraft.values[key];
    input.disabled=savingPrefs(adapter)||!adapter.canWrite('/api/products/update')||Boolean(project.library?.collecting||project.library?.generating)||!project.metadata;
    if(error?.field===id)input.setAttribute('aria-invalid','true');
    else input.removeAttribute('aria-invalid');
  }
  const lang=document.getElementById('pref-language');lang.value=languagePreference();syncCustomSelect(lang);
  const timezone=document.getElementById('pref-timezone');
  // Older embedded pages can still have an unsaved time-zone field during an update.
  if(timezone){for(let index=timezone.options.length-1;index>=0;index--)if(timezone.options[index].settingsDraftOption)timezone.remove(index);if(prefsDraft.timezone&&![...timezone.options].some(option=>option.value===prefsDraft.timezone)){const option=document.createElement('option');option.settingsDraftOption=true;option.value=prefsDraft.timezone;option.textContent=prefsDraft.timezone;timezone.append(option)}timezone.value=prefsDraft.timezone;timezone.disabled=savingPrefs(adapter);syncCustomSelect(timezone);
  document.getElementById('pref-custom-timezone').value=prefsDraft.timezone;document.getElementById('pref-custom-timezone').disabled=savingPrefs(adapter);}
  document.getElementById('pref-confirmed').checked=prefsDraft.confirmed;
  renderQuotaSettings(project,{values:prefsDraft.quotas,disabled:savingPrefs(adapter)||project.settingsLocked||!adapter.canWrite('/api/config'),invalid:error?.fields??[]});
  const changes=productChanges().map(([,label])=>t(label));
  for(const key of quotaChanges(project))changes.push(quotaLabel(key)+' → '+prefsDraft.quotas[key]);
  if(timezone&&prefsDraft.timezone!==project.timezone)changes.push(t('diff_tz')+': '+(project.timezone||t('unknown'))+' → '+prefsDraft.timezone);
  if(prefsDraft.confirmed!==Boolean(project.config?.confirmed))changes.push(t('confirm_config')+': '+t(project.config?.confirmed?'yes':'no')+' → '+t(prefsDraft.confirmed?'yes':'no'));
  document.getElementById('save-bar').hidden=!changes.length;document.getElementById('save-bar-text').textContent=changes.length?t('save_pending_prefix')+changes.join(' · '):'';
  const running=Boolean(project.settingsLocked);
  if(timezone){timezone.disabled=savingPrefs(adapter)||running||!adapter.state.trusted;syncCustomSelect(timezone);document.getElementById('pref-custom-timezone').disabled=savingPrefs(adapter)||running||!adapter.state.trusted;}document.getElementById('pref-confirmed').disabled=savingPrefs(adapter)||running||!adapter.state.trusted;
  const controlledEnv=project.capabilities?.environment==='controlled';
  const customTzRow=document.getElementById('pref-custom-timezone')?.closest?.('.pref-row');
  if(customTzRow)customTzRow.hidden=!controlledEnv;
  const confirmedRow=document.getElementById('pref-confirmed')?.closest?.('.pref-row');
  if(confirmedRow)confirmedRow.hidden=!controlledEnv;
  document.getElementById('btn-save-prefs').disabled=savingPrefs(adapter)||!adapter.canWrite('/api/config')||Boolean(productChanges().length&&(!adapter.canWrite('/api/products/update')||project.library?.collecting||project.library?.generating))||running||adapter.state.conflicted;document.getElementById('btn-discard-prefs').disabled=savingPrefs(adapter);
  document.getElementById('pref-mailbox-desc').textContent='';
  const mailboxAddress=document.getElementById('pref-mailbox-address');
  if(mailboxAddress)mailboxAddress.textContent='';
  if(ctx.onRenderAll)renderAutomationSettings(ctx,project);
  if(ctx.onRenderAll)gmailControls(ctx,project);
  if(document.getElementById('library-monitor'))renderMonitorControl(ctx,project);
  let message=running?t('settings_lock'):'';
  if(error){
   if(error.quota)message=words('各项次数上限须为 1 至 1000 的整数，单次发现最长耗时须为 1 至 86400 秒。','Action limits must be integers from 1 to 1000; max discovery time must be 1 to 86400 seconds.','各回数上限は1〜1000、最長時間は1〜86400秒の整数を入力してください。','Aktionslimits müssen 1 bis 1000, maximale Suchdauer 1 bis 86400 Sekunden betragen.');
   else if(error.field==='pref-project-name')message=words('请填写项目名称。','Enter a product name.','製品名を入力してください。','Produktnamen eingeben.');
   else if(error.field==='pref-site-url')message=words('请填写完整官网地址。','Enter a complete website URL.','公式サイトの完全な URL を入力してください。','Vollständige Website-URL eingeben.');
   else message=error.fields?.includes('timezone')?adapter.text('timezone_invalid'):adapter.errorText(error);
   if(error.productSaved)message=words('产品资料已保存。','Product details saved. ','製品情報は保存済みです。','Produktdaten gespeichert. ')+message;
  }
  feedback(message,Boolean(error?.fields?.includes('timezone')),Boolean(error));
}
export function bindSettingsEvents(ctx) {
  const {adapter,onRenderAll,onLanguageChanged}=ctx;
  document.getElementById('pref-language').addEventListener('change',event=>{adapter.setLanguage(event.target.value);onLanguageChanged();showToast(t('toast_lang'))});
  const change=event=>{if(event.target?.closest?.('#automation-settings'))return;if(!prefsDraft)init(adapter);if(event.target.id==='pref-language'||savingPrefs(adapter))return;if(quotaKeys.some(key=>event.target.id==='pref-'+key)){prefsDraft.quotas[event.target.id.slice(5)]=event.target.value;error=null;renderSettingsView(ctx);return;}if(Object.hasOwn(fields,event.target.id)){
    prefsDraft.values[fields[event.target.id][0]]=event.target.value;
    error=null;renderSettingsView(ctx);return;
  }if(event.target.id==='pref-confirmed'){prefsDraft.confirmed=event.target.checked;error=null;renderSettingsView(ctx);return;}if(event.target.id==='pref-timezone'||event.target.id==='pref-custom-timezone'){prefsDraft.timezone=event.target.value;error=null;renderSettingsView(ctx)}};
  document.getElementById('prefs-form').addEventListener('input',change);document.getElementById('prefs-form').addEventListener('change',change);document.getElementById('prefs-form').addEventListener('submit',event=>event.preventDefault());
  document.getElementById('btn-discard-prefs').addEventListener('click',()=>{if(savingPrefs(adapter))return;prefsDraft=null;error=null;renderSettingsView(ctx);showToast(t('toast_discarded'))});
  const context=()=>({project:adapter.state.currentProjectId,epoch:adapter.state.projectEpoch,generation});
  const current=start=>start.project===adapter.state.currentProjectId&&start.epoch===adapter.state.projectEpoch&&start.generation===generation;
  document.getElementById('btn-save-prefs').addEventListener('click',async()=>{
    if(!prefsDraft||savingPrefs(adapter)||!adapter.canWrite('/api/config'))return;const start=context();
    const project=adapter.currentProject();
    const configChanged=quotaChanges(project).length>0||Boolean(document.getElementById('pref-timezone')&&prefsDraft.timezone!==project.timezone)||prefsDraft.confirmed!==Boolean(project.config?.confirmed);
    const submitted=prefsDraft;
    let productSaved=false;
    try{
      const invalid=quotaKeys.filter(key=>!/^\d+$/.test(prefsDraft.quotas[key])||Number(prefsDraft.quotas[key])<1||Number(prefsDraft.quotas[key])>quotaMax(key));
      if(invalid.length){error={fields:invalid,quota:true};renderSettingsView(ctx);document.getElementById('pref-'+invalid[0])?.focus();return;}
      if(productChanges().length){
        if(!adapter.canWrite('/api/products/update')||project.library?.collecting||project.library?.generating)return;
        const field=validateProduct();
        if(field){error={field};renderSettingsView(ctx);document.getElementById(field).focus();return;}
        submitted.saving=true;
        const pending=adapter.updateProduct({...prefsDraft.values,expectedVersion:prefsDraft.version});
        onRenderAll();
        await pending;
        if(!current(start)){onRenderAll();return;}
        resetProduct(adapter.currentProject());
        productSaved=true;
      }
      if(configChanged){
        submitted.saving=true;
        const pending=adapter.saveProjectSettings({timezone:document.getElementById('pref-timezone')?prefsDraft.timezone:project.timezone,confirmed:prefsDraft.confirmed,...Object.fromEntries(quotaChanges(project).map(key=>[key,Number(prefsDraft.quotas[key])]))});
        onRenderAll();
        await pending;
        if(!current(start)){onRenderAll();return;}
      }
      prefsDraft=null;error=null;onRenderAll();showToast(t('save_ok'));
    }catch(reason){
      if(!current(start)){onRenderAll();return;}
      submitted.saving=false;
      error=Object.assign(reason,{productSaved});onRenderAll();
      const target=document.getElementById(error?.fields?.includes('timezone')?'pref-custom-timezone':'settings-feedback')??document.getElementById('settings-feedback');
      if(target.id==='settings-feedback')target.tabIndex=-1;
      if(adapter.state.currentView==='settings')target.focus();
    }
  });

}

function openSwitchGmailModal(currentMailbox,onConfirm){
 openModal(words('更换发信邮箱','Switch Gmail account','送信メールを変更','Gmail-Konto wechseln'),body=>{
  const lines=[];
  if(currentMailbox){
   lines.push(words('当前发信邮箱：','Current mailbox: ','現在の送信メール：','Aktuelles Postfach: ')+currentMailbox);
  }
  lines.push(
   words('将打开 Google 账号选择页重新授权新邮箱。','This opens the Google account picker to authorize a new Gmail account.','Google アカウント選択画面を開き、新しいメールアドレスを再認証します。','Öffnet die Google-Kontoauswahl zur Autorisierung eines neuen Gmail-Kontos.'),
   words('切换前会自动停止当前发信会话、关闭「全自动推广」并取消未发出的排期队列。','Before switching, active sending stops, Automatic Promotion turns off, and pending scheduled sends are cancelled.','切り替え前に現在の送信を停止し、「全自動プロモーション」をオフにして未送信の予定を取り消します。','Vor dem Wechsel werden aktiver Versand und die Automatik gestoppt sowie geplante Sendungen abgebrochen.'),
   words('已发出的邮件记录仍保留原账号归属，不会通过新账号继续跟进或回复。','Previously sent email threads stay tied to the original account and will not be followed up from the new account.','送信済みのメール履歴は元のアカウントに帰属し、新しいアカウントからフォローや返信は行われません。','Bereits gesendete E-Mail-Threads bleiben dem ursprünglichen Konto zugeordnet und werden nicht vom neuen Konto nachgefasst.')
  );
  for(const text of lines){const p=document.createElement('p');p.textContent=text;body.append(p)}
  const footer=document.createElement('div');footer.className='modal-footer';
  const cancel=document.createElement('button');cancel.type='button';cancel.className='btn-text';
  cancel.textContent=words('取消','Cancel','キャンセル','Abbrechen');cancel.onclick=()=>closeModal();
  const confirmBtn=document.createElement('button');confirmBtn.type='button';confirmBtn.className='btn-primary';
  confirmBtn.textContent=words('去选择新邮箱','Choose new account','新しいメールを選択','Neues Konto wählen');
  confirmBtn.onclick=async()=>{
   confirmBtn.disabled=true;cancel.disabled=true;
   try{await onConfirm();closeModal({restoreFocus:false})}
   catch{confirmBtn.disabled=false;cancel.disabled=false}
  };
  footer.append(cancel,confirmBtn);body.append(footer);
 });
}

let authorizationTimer;
function gmailControls(ctx,project){
 const {adapter,onRenderAll}=ctx,box=document.getElementById('gmail-controls');
 if(!box)return;
 clearTimeout(authorizationTimer);
 box.replaceChildren();
 const extra=document.getElementById('gmail-extra');
 if(extra){extra.replaceChildren();extra.hidden=true;}
 const extraTarget=extra||box;
 const connection=project.gmail??{},mail=project.mail??{};
 const modeBox=document.getElementById('campaign-mode-settings');
 if(modeBox){
  modeBox.replaceChildren();
  const preferences=mail.outreach?.campaign?.preferences;
  if(preferences){
   const row=document.createElement('div');row.className='prefs-mode-row';
   const heading=document.createElement('h3');heading.textContent=words('稿件审核方式','Draft review mode','下書きの確認方法','Entwurfsprüfung');
   const group=document.createElement('div');group.className='segmented-control';group.setAttribute('role','group');group.setAttribute('aria-label',heading.textContent);
   for(const [mode,text]of [['smart',words('批量审核（最多 10 封）','Batch (up to 10)','一括（最大10通）','Stapel (bis zu 10)')],['individual',words('逐封审核','One by one','個別確認','Einzeln')]]){
    const option=document.createElement('button');option.type='button';option.textContent=text;option.setAttribute('aria-pressed',String(preferences.mode===mode));option.disabled=!adapter.canWrite('/api/mail/preferences');
    option.onclick=async()=>{
     if(option.disabled||!adapter.canWrite('/api/mail/preferences'))return;
     option.disabled=true;
     try{const promise=adapter.mailAction('preferences',{version:preferences.version,mode});onRenderAll();await promise}
     catch(e){showToast(adapter.errorText(e))}
     finally{onRenderAll()}
    };group.append(option);
   }
   row.append(heading,group);modeBox.append(row);
  }
 }

 const connect=document.getElementById('btn-connect-mail');
 const label=document.getElementById('pref-mailbox-desc');
 const address=document.getElementById('pref-mailbox-address');
 const mailbox=mail.sender||mail.account||'';
 const permissionNote=document.getElementById('mail-permission-note');
 const autoActive=Boolean(project.automation?.enabled&&!project.automation?.pausedReason&&project.automation?.stages?.sending?.enabled);
 if(permissionNote)permissionNote.textContent=autoActive
  ?words('全自动发信已开启：符合安全门槛与独立审稿标准的邮件将自动排期发送，随时可在上方关闭。','Automatic sending is active: qualifying reviewed emails schedule and send automatically; turn off above anytime.','自動送信が有効です：条件を満たす確認済みメールを自動送信します。上でいつでも停止できます。','Automatischer Versand aktiv: Qualifizierte geprüfte E-Mails werden automatisch gesendet; oben jederzeit abschaltbar.')
  :connection.connected
   ?words('已连接 Gmail。当前为发信前人工审阅模式，在「分发任务」确认稿件即可直接发送，或在上方开启「全自动推广」。','Gmail connected. In manual review mode you can approve and send directly in Distribution, or enable Automatic Promotion above.','Gmail 接続済み。配布タスクで原稿確認後にそのまま送信するか、上で全自動プロモーションを開始できます。','Gmail verbunden. Im Prüfmodus können Sie direkt unter Verteilung bestätigen und senden oder oben die Automatik aktivieren.')
   :words('未连接 Gmail 时仍可发现渠道、自动准备并审稿；连接后可确认发送或开启「全自动推广」。','Discovery, auto-drafting, and review work without Gmail; connect to send manually or enable Automatic Promotion.','未接続でも検索・自動下書き・レビューが可能です。接続すると送信や全自動プロモーションが利用できます。','Suche, automatische Entwürfe und Prüfung funktionieren auch ohne Gmail; zum Senden verbinden.');
 const update=async operation=>{
  try{const pending=operation();onRenderAll();await pending;}
  catch(e){showToast(adapter.errorText(e))}
  finally{onRenderAll()}
 };
 const button=(text,fn,path='/api/gmail/configure',variant='btn-secondary')=>{
  const b=document.createElement('button');b.type='button';b.className=variant;
  b.textContent=text;b.disabled=!adapter.canWrite(path);b.onclick=()=>{if(adapter.canWrite(path))fn()};box.append(b);return b;
 };
 const note=text=>{const p=document.createElement('p');p.className='prefs-mailbox-error';p.textContent=text;extraTarget.append(p);if(extra)extra.hidden=false;};
 const importClient=()=>{
  const input=document.createElement('input');input.type='file';input.accept='.json,application/json';
  input.onchange=()=>{if(input.files[0])void update(()=>adapter.configureGmail(input.files[0]))};
  input.click();
 };
 const setup=words('导入桌面应用配置','Import desktop client','デスクトップ設定を読み込む','Desktop-Client importieren');
 connect.disabled=!adapter.canWrite('/api/gmail/'+(connection.connected?'disconnect':'connect'))||connection.authorizing;
 if(connection.connected){
  if(address)address.textContent=mailbox||words('邮箱地址待核实','Email address not verified yet','メールアドレス未確認','E-Mail-Adresse noch nicht bestätigt');
  if(/^GMAIL_(KEYCHAIN|HELPER)_/.test(connection.error??'')){
   note(words('钥匙串访问未完成，后台查收和发送已暂停。需要时可手动重试。','Keychain access was interrupted. Background mail checks and sending are paused. Retry when ready.','キーチェーンへのアクセスが完了しなかったため、自動受信と送信を一時停止しました。必要に応じて再試行してください。','Schlüsselbundzugriff unterbrochen. Automatische Abrufe und Versand pausieren. Bei Bedarf erneut versuchen.'));
  }
  label.className='prefs-status-pill '+(autoActive||mail.enabled?'is-on':'is-idle');
  label.textContent=autoActive
   ?words('全自动发信中','Auto-sending active','自動送信中','Auto-Versand aktiv')
   :mail.enabled
    ?words('发送已开启','Sending enabled','送信有効','Versand aktiv')
    :words('已连接 · 审阅后发送','Connected · Review before sending','接続済み・確認後送信','Verbunden · Prüfung vor Versand');
  connect.className='btn-text prefs-danger-btn';
  connect.textContent=words('断开连接','Disconnect','接続を解除','Trennen');
  connect.onclick=()=>{if(confirm(words('断开 Gmail 并停止发信及跟进？','Disconnect Gmail and stop sending and follow-ups?','Gmail を解除し送信とフォローを停止しますか？','Gmail trennen und Versand stoppen?')))void update(()=>adapter.gmailAction('disconnect'))};
  button(words('更换邮箱','Switch account','アカウント変更','Konto wechseln'),()=>{
   openSwitchGmailModal(mailbox,()=>update(()=>adapter.gmailAction('connect')));
  },'/api/gmail/connect','btn-secondary');
  if(mail.enabled&&!project.automation?.enabled){
   button(words('停止发信和跟进','Stop sending and follow-ups','送信とフォローを停止','Versand und Nachfassen stoppen'),()=>{
    void update(()=>adapter.mailAction('stop'));
   },'/api/mail/stop','btn-secondary');
  }
 }else if(connection.authorizing){
  if(address)address.textContent='';
  label.className='prefs-status-pill is-warn';
  label.textContent=words('等待授权','Waiting for authorization','認証待ち','Warten auf Autorisierung');
  connect.className='btn-secondary';
  connect.textContent=words('等待授权','Waiting','認証待ち','Warten');
  button(t('cancel'),()=>update(()=>adapter.gmailAction('disconnect')),'/api/gmail/disconnect','btn-text');
  authorizationTimer=setTimeout(async()=>{
   if(adapter.state.currentView!=='settings')return;
   if(!(adapter.isBusy?.('/api/config')??false)&&!adapter.state.loading){try{await adapter.refresh()}catch{}}
   onRenderAll();
  },2500);
 }else{
  if(address)address.textContent='';
  label.className='prefs-status-pill is-off';
  label.textContent=words('未连接','Not connected','未接続','Nicht verbunden');
  connect.className='btn-primary';
  connect.textContent=connection.configured?t('btn_connect_mail'):setup;
  connect.onclick=()=>triggerGmailConnect(ctx,project);
  let setupTarget=extraTarget;
  if(connection.configured){
   const details=document.createElement('details'),summary=document.createElement('summary');
   summary.textContent=words('更换 Gmail 配置','Change Gmail configuration','Gmail 設定を変更','Gmail-Konfiguration ändern');
   details.open=connection.error==='client_rejected'||extra?.gmailSetupOpen===adapter.state.currentProjectId&&!!adapter.state.currentProjectId;
   details.ontoggle=()=>{if(extra&&details.isConnected)extra.gmailSetupOpen=details.open?adapter.state.currentProjectId:null};
   const settings=button(setup,importClient,'/api/gmail/configure','btn-secondary');
   details.append(summary,settings);extraTarget.append(details);setupTarget=details;if(extra)extra.hidden=false;
  }
  if(connection.error){
   const errors={
    grant_expired:words('授权码已失效，请重新连接并使用新打开的授权页。','Authorization code expired. Reconnect using the new page.','認証コードが無効です。新しい認証ページで再接続してください。','Autorisierungscode ungültig. Über die neue Seite erneut verbinden.'),
    refresh_missing:words('未获得离线授权，请重新连接并确认授权。','Offline access missing. Reconnect and confirm access.','オフライン権限がありません。再接続し許可してください。','Offlinezugriff fehlt. Erneut verbinden und Zugriff bestätigen.'),
    api_disabled:words('请在创建客户端的项目中启用 Gmail API，再重新连接。','Enable Gmail API in the client project and reconnect.','同じプロジェクトで Gmail API を有効にして再接続してください。','Gmail API im Clientprojekt aktivieren und erneut verbinden.'),
    scope_missing:words('请重新连接，同时允许读取和发送 Gmail 邮件。','Reconnect and grant both read and send permissions.','読み取りと送信を両方許可してください。','Lesen und Senden erlauben und erneut verbinden.'),
    profile_denied:words('邮箱资料访问被拒绝，请核对账号权限。','Profile access denied. Check account permissions.','アカウントの権限を確認してください。','Zugriff verweigert. Kontoberechtigungen prüfen.'),
    profile_failed:words('无法读取邮箱资料，请核对网络后重试。','Could not read Gmail profile. Check the network.','接続を確認してください。','Gmail-Profil nicht abrufbar. Netzwerk prüfen.'),
    token_exchange:words('无法换取 Google 令牌，请检查网络后重试。','Token exchange failed. Check the network.','トークン交換に失敗しました。接続を確認してください。','Token-Austausch fehlgeschlagen. Netzwerk prüfen.'),
    client_rejected:words('请重新导入当前项目的桌面应用 JSON。','Reimport the desktop client JSON.','デスクトップ用 JSON を再度読み込んでください。','Desktop-Client-JSON erneut importieren.'),
    keychain_failed:words('请允许系统钥匙串访问，再重新连接。','Allow Keychain access and reconnect.','キーチェーンへのアクセスを許可してください。','Schlüsselbundzugriff erlauben und neu verbinden.'),
    save_failed:words('连接状态保存失败，请检查本机数据目录。','Check local storage permissions.','保存先を確認してください。','Lokale Schreibrechte prüfen.')
   };
   if(connection.error.startsWith('GMAIL_'))note(adapter.errorText({code:connection.error}));
   else note(errors[connection.error]??words('授权未完成，请重新连接并使用新打开的授权页。','Reconnect using the newly opened page.','新しい認証ページで再接続してください。','Über die neu geöffnete Seite erneut verbinden.'));
   if(connection.error==='api_disabled'){
    const api=document.createElement('a');api.className='prefs-inline-link';api.href='https://console.cloud.google.com/apis/library/gmail.googleapis.com';api.target='_blank';api.rel='noopener noreferrer';api.textContent='Gmail API ↗';extraTarget.append(api);if(extra)extra.hidden=false;
   }
  }
  const guide=document.createElement('a');guide.className='prefs-inline-link';guide.href='https://console.cloud.google.com/auth/clients';guide.target='_blank';guide.rel='noopener noreferrer';
  guide.textContent=words('在 Google Cloud 创建桌面客户端 ↗','Create desktop client in Google Cloud ↗','Google Cloud で作成 ↗','Desktop-Client in Google Cloud erstellen ↗');setupTarget.append(guide);if(extra)extra.hidden=false;
 }
}

export function renderMonitorControl(ctx,project){
 const title=document.getElementById('sec-website-monitor');
 if(title)title.textContent=words('官网同步','Website sync','公式サイト同期','Website-Synchronisierung');
 const monitor=document.getElementById('library-monitor');
 if(!monitor)return;
 const {adapter}=ctx,library=project.library??{},can=adapter.canWrite('/api/library/monitor');
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
 const fmtDate=value=>value?new Date(value).toLocaleString():'—';
 const recordsOpen=Boolean(monitor.querySelector?.('.monitor-records')?.open);monitor.replaceChildren();
 const bar=el('div');bar.className='pref-row pref-row-switch library-monitor-bar';
 const copy=el('div');copy.className='pref-label library-monitor-copy';
 const heading=el('label',words('每日自动同步官网内容','Auto-sync website daily','公式サイトを毎日自動同期','Website täglich synchronisieren'));
 heading.htmlFor='library-monitor-enabled';heading.className='library-monitor-title';
 const sub=el('span',words('每日 09:00 自动检查，有变化时提醒确认。','Checks daily at 09:00 local time and notifies you of changes.','毎日 09:00 に自動確認し、変更時に通知します。','Prüft täglich um 09:00 Ortszeit und benachrichtigt bei Änderungen.'));sub.className='library-monitor-sub';
 copy.append(heading,sub);
 const records=el('details');records.className='monitor-records';records.open=recordsOpen;records.append(el('summary',words('最近记录','Recent activity','最近の記録','Letzte Aktivitäten')));
 for(const line of automationLines(library.monitor?.automation))records.append(el('p',line));
 if(library.monitor?.lastCheck){const last=el('span',words('上次同步','Last synced','最終同期','Zuletzt synchronisiert')+' · '+fmtDate(library.monitor.lastCheck));last.className='library-monitor-meta';records.append(last)}
 const toggle=el('label');toggle.className='run-switch prefs-switch';
 const checkbox=el('input');checkbox.type='checkbox';checkbox.id='library-monitor-enabled';
 checkbox.checked=Boolean(library.monitor?.enabled);
 checkbox.disabled=!can||!project.metadata?.siteUrl;
 checkbox.onchange=()=>ctx.runAction?ctx.runAction(()=>adapter.monitorLibrary(checkbox.checked),{success:()=>t('save_ok')}):adapter.monitorLibrary(checkbox.checked);
 const track=el('span');track.className='switch-track';
 const thumb=el('span');thumb.className='switch-thumb';
 track.append(thumb);
 toggle.append(checkbox,track);
 bar.append(copy,toggle);
 monitor.append(bar);if(library.monitor?.automation||library.monitor?.lastCheck)monitor.append(records);
 if(library.monitor?.enabled&&['paused','missing','unavailable'].includes(library.monitor?.automation?.status)){
  const reconnect=el('button',words('恢复自动同步','Resume auto-sync','自動同期を再開','Automatische Synchronisierung fortsetzen'));reconnect.type='button';reconnect.className='btn-secondary';reconnect.disabled=!can;
  reconnect.onclick=()=>ctx.runAction?ctx.runAction(()=>adapter.monitorLibrary(true),{success:()=>t('save_ok')}):adapter.monitorLibrary(true);monitor.append(reconnect);
 }

 if(library.monitor?.error){const err=el('p',words('检查未完成，已保留原资料。请重新采集官网。','The check did not complete. Existing details are retained. Capture the website again.','確認を完了できませんでした。資料は保持されています。再取得してください。','Die Prüfung wurde nicht abgeschlossen. Vorhandene Angaben bleiben erhalten. Erfassen Sie die Website erneut.'));err.className='library-monitor-error';monitor.append(err);if(ctx.onNavigate){const retry=el('button',words('前往更新资料','Update product details','製品情報を更新','Produktdaten aktualisieren'));retry.type='button';retry.className='btn-secondary';retry.onclick=()=>ctx.onNavigate('assets');monitor.append(retry)}}
}
