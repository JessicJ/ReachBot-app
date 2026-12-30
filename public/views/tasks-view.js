import {submissionTarget} from '../core/submission.js';
import {marketZone,nextMarketTime} from '../core/market-time.js';
import {CHANNEL_DEFS,CADENCE_CODES} from '../core/adapter.js';
import {words,t,getLang,cadenceLabel,marketName,channelName,channelDesc} from '../core/i18n.js';

import {openModal,closeModal,showToast,makeModalField} from '../components/modal.js';
import {enhanceTimeInput} from '../components/custom-select.js';
import {preserveView,uiKey,renderDailySnapshot,renderAllowance,createCountryTag} from '../components/ui.js';
const leadsPageSize=8;
let leadFiltersOpen=false;
let liveFilter='all',liveMarketFilter='all',liveKindFilter='all',liveVisibleLimit=leadsPageSize,liveListOwner=null,liveSeenRunId=null,liveProgressOpen=false,liveStrategyOpen=false;
const liveInputs=new Map();
const candidateDrafts=new Map();
const draftTargets=new Map();
const newLeadView=(tab='all')=>({tab,query:'',sort:null,direction:1});
let leadView=newLeadView();
const prepareErrors=new Map();
function languageName(code){try{return new Intl.DisplayNames([getLang()],{type:'language'}).of(code)}catch{return code}}
function marketLanguage(project,market){return project.live?.catalog?.find(item=>item.code===market)?.language??(market==='GLOBAL'?'en':null)}
function copyLanguageMatch(a,b){
 try{const x=new Intl.Locale(a).maximize(),y=new Intl.Locale(b).maximize();return x.language===y.language&&x.script===y.script}catch{return a===b}
}

export function reviewedCopy(project,language,length){
 const approved=project.library?.approved;
 if(!approved?.id||!approved.content||!['tagline','short','long'].includes(length))return null;
 const copy=approved.content.copies?.find(item=>copyLanguageMatch(item.language,language));
 const text=copy?.[length];
 return typeof text==='string'&&text.trim()?{text:text.trim(),id:approved.id,sourceVersion:approved.sourceVersion}:null;
}
export function appendReviewedText(existing,text,maxLength){
 const value=[existing,text].filter(Boolean).join('\n\n');
 return maxLength>0&&value.length>maxLength?null:value;
}
function approvedReference(container,project){
 const approved=project.library?.approved;if(!approved)return;
 const details=document.createElement('details'),summary=document.createElement('summary');
 summary.textContent=words('已审核的产品资料','Reviewed product information','確認済み製品情報','Geprüfte Produktinformationen');details.append(summary);
 for(const [key,label]of [['audience',words('受众','Audience','対象ユーザー','Zielgruppe')],['scenarios',words('使用场景','Use cases','利用場面','Anwendungsfälle')],['evidence',words('官网依据','Website evidence','公式サイトの根拠','Website-Belege')]]){
  const value=approved.content?.[key];if(!value)continue;
  const line=document.createElement('p');line.textContent=label+' · '+value;details.append(line);
 }
 const note=document.createElement('p');note.textContent=words('来源版本','Source version','出典バージョン','Quellversion')+' '+approved.sourceVersion+' · '+words('请结合渠道报道核对是否适合','Review suitability against this channel’s coverage','掲載内容と照らし合わせて確認してください','Eignung anhand der Berichterstattung prüfen');details.append(note);container.append(details);
}
function copyPicker(ctx,container,project,target,language){
 const approved=project.library?.approved;if(!approved)return;
 const owner=draftOwner(ctx.adapter);
 const panel=document.createElement('div');panel.className='outreach-box';
 const heading=document.createElement('strong');heading.textContent=words('引用已审核文案','Use reviewed copy','確認済み紹介文を利用','Geprüften Text verwenden');panel.append(heading);
 const languages=(approved.content?.copies??[]).filter(copy=>language&&copyLanguageMatch(copy.language,language)).map(copy=>[copy.language,languageName(copy.language)]);
 if(!languages.length){
  const missing=document.createElement('p');missing.textContent=words('暂无此稿件语言的已确认文案，请自行核对或撰写。','No reviewed copy matches this draft language. Review or write the text yourself.','この言語の確認済み紹介文がありません。本文を確認・作成してください。','Kein geprüfter Text für diese Sprache vorhanden. Text selbst prüfen oder verfassen.');
  panel.append(missing);container.append(panel);return panel;
 }
 const lang=makeModalSelect(words('文案语言','Copy language','紹介文の言語','Textsprache'),languages,languages[0][0]);
 const length=makeModalSelect(words('文案长度','Copy length','紹介文の長さ','Textlänge'),[['tagline',words('一句话','One line','一文','Ein Satz')],['short',words('短版','Short','短文','Kurz')],['long',words('长版','Long','長文','Lang')]],'short');
 const note=document.createElement('p');note.setAttribute('role','status');
 const button=document.createElement('button');button.type='button';button.className='btn-secondary';button.textContent=words('追加到正文','Append to text','本文に追加','An Text anhängen');button.disabled=!ctx.adapter.canWrite();
 button.onclick=()=>{
  if(owner!==draftOwner(ctx.adapter)||ctx.adapter.currentProject().library?.approved?.id!==approved.id||!ctx.adapter.canWrite()||target.disabled||!target.isConnected)return;
  const copy=reviewedCopy(project,lang.select.value,length.select.value);if(!copy)return;
  const value=appendReviewedText(target.value,copy.text,target.maxLength);
  if(value===null){note.textContent=words('正文长度将超过限制，请选择更短文案或先编辑正文。','This would exceed the text limit. Choose shorter copy or edit the text first.','文字数制限を超えます。短い紹介文を選ぶか、本文を編集してください。','Der Text wäre zu lang. Kürzeren Text wählen oder zuerst bearbeiten.');return}
  target.value=value;target.dispatchEvent(new Event('input',{bubbles:true}));
  note.textContent=words('已追加，来源版本','Appended from source version','追加済み。出典バージョン','Angehängt aus Quellversion')+' '+copy.sourceVersion;target.focus();
 };
 panel.append(lang.wrap,length.wrap,button,note);container.append(panel);return panel;
}
const draftOwner=adapter=>JSON.stringify([adapter.state.currentProjectId,adapter.state.projectEpoch,adapter.currentProject().productId]);
const preferenceOrder=['free','high','direct'];
function selectedPreferences(quality){
 const values=quality.preferences??[quality.preference];
 return preferenceOrder.filter(key=>values.includes(key));
}
function discoveryKey({mode,markets,exclude,quality,brief}){
 return JSON.stringify([mode,[...markets].sort(),[...exclude].sort(),selectedPreferences(quality),[...quality.types].sort(),brief]);
}
export function hasLiveInputDraft(adapter){return Boolean(liveInputs.get(draftOwner(adapter))?.dirty)}
export function hasCandidateDrafts(adapter){const owner=draftOwner(adapter);return [...candidateDrafts.values()].some(d=>d.owner===owner&&d.dirty)}
export function discardCandidateDrafts(adapter){const owner=draftOwner(adapter);for(const [k,d]of candidateDrafts)if(d.owner===owner)candidateDrafts.delete(k)}
const expanded=new Set();let expandedOwner=null;
let feedback=null,feedbackEpoch=null;
async function taskAction(ctx,operation){const epoch=ctx.adapter.state.projectEpoch;try{const pending=operation();ctx.onRenderAll();await pending;if(epoch===ctx.adapter.state.projectEpoch)feedback={key:'action_ok'};}catch(reason){if(epoch===ctx.adapter.state.projectEpoch)feedback=reason;}feedbackEpoch=epoch;ctx.onRenderAll();if(epoch===ctx.adapter.state.projectEpoch&&ctx.adapter.state.currentView==='tasks')document.getElementById('tasks-feedback')?.focus();}
const DIST_MARKETS=['US','GB','DE','FR','JP','GLOBAL'];
function openDeleteTaskModal(ctx,task){
 openModal(words('删除分发任务','Delete distribution task','配布タスクを削除','Verteilungsaufgabe löschen'),body=>{
  const note=document.createElement('p');
  note.textContent=words(
   `确认删除「${task.name}」？此操作不可撤销，不会影响已保存的历史投递记录。`,
   `Delete "${task.name}"? This cannot be undone; saved delivery records are preserved.`,
   `「${task.name}」を削除しますか？元に戻せませんが、過去の記録は保持されます。`,
   `„${task.name}“ löschen? Dies kann nicht rückgängig gemacht werden; gespeicherte Einträge bleiben erhalten.`
  );
  const err=document.createElement('p');err.className='modal-error';err.setAttribute('role','alert');err.hidden=true;
  const foot=document.createElement('div');foot.className='modal-footer-split';
  const cancel=document.createElement('button');cancel.type='button';cancel.className='btn-secondary';cancel.textContent=words('取消','Cancel','キャンセル','Abbrechen');cancel.onclick=()=>closeModal();
  const confirmBtn=document.createElement('button');confirmBtn.type='button';confirmBtn.className='btn-primary';confirmBtn.textContent=words('确认删除','Delete','削除する','Löschen');
  confirmBtn.onclick=async()=>{
   confirmBtn.disabled=true;err.hidden=true;
   try{
    await ctx.adapter.deleteTask({id:task.id,expectedVersion:task.version});
    closeModal();
    ctx.onRenderAll?.();
    showToast(words('分发任务已删除','Distribution task deleted','配布タスクを削除しました','Verteilungsaufgabe gelöscht'));
   }catch(reason){
    err.textContent=ctx.adapter.errorText(reason);err.hidden=false;confirmBtn.disabled=false;
   }
  };
  foot.append(cancel,confirmBtn);
  body.append(note,err,foot);
 });
}
export function openTaskModal(ctx,{task=null,channel='directories'}={}){
 const editing=Boolean(task);
 const initialChannel=task?.channel??channel??'directories';
 const initialMarkets=new Set(task?.markets?.length?task.markets:(initialChannel==='media'?['US','GB']:['GLOBAL']));
 openModal(
  editing
   ?words('编辑分发任务','Edit distribution task','配布タスクを編集','Verteilungsaufgabe bearbeiten')
   :words('新建多渠道分发任务','New distribution task','新規配布タスク','Neue Verteilungsaufgabe'),
  body=>{
   const form=document.createElement('form');form.className='modal-form';form.noValidate=true;
   const ch=makeModalSelect(
    words('分发渠道','Channel','チャネル','Kanal'),
    CHANNEL_DEFS.map(item=>[item.id,channelName(item.id)]),
    initialChannel
   );
   const nameField=makeModalField(
    words('任务名称','Task name','タスク名','Aufgabenname'),
    'input',
    task?.name??''
   );
   nameField.input.maxLength=120;
   nameField.input.placeholder=words('例如：海外 AI 目录站提交计划','e.g. Global AI directory submissions','例：海外 AI ディレクトリ提出計画','z. B. Globale AI-Verzeichnis-Einreichungen');

   const marketWrap=document.createElement('div');marketWrap.className='modal-field';
   const marketLabel=document.createElement('label');marketLabel.textContent=words('目标市场','Target markets','対象市場','Zielmärkte');
   const marketGrid=document.createElement('div');marketGrid.className='dist-market-grid';
   const allCodes=[...new Set([...DIST_MARKETS,...initialMarkets])];
   const marketInputs=[];
   for(const code of allCodes){
    const chip=document.createElement('label');chip.className='dist-market-chip';
    const cb=document.createElement('input');cb.type='checkbox';cb.value=code;cb.checked=initialMarkets.has(code);
    const span=document.createElement('span');span.textContent=marketName(code);
    chip.append(cb,span);marketGrid.append(chip);marketInputs.push(cb);
   }
   marketWrap.append(marketLabel,marketGrid);

   const row=document.createElement('div');row.className='modal-row-2';
   const cadence=makeModalSelect(
    words('执行频率','Cadence','頻度','Frequenz'),
    CADENCE_CODES.map(code=>[code,cadenceLabel(code)]),
    task?.cadence??'daily'
   );
   const timeField=makeModalField(
    words('计划时间','Scheduled time','実行時刻','Geplante Zeit'),
    'input',
    task?.runTime??'09:30'
   );
   timeField.input.type='time';
   try{enhanceTimeInput?.(timeField.input);}catch{}
   row.append(cadence.wrap,timeField.wrap);

   const limitField=makeModalField(
    words('每日目标上限（1–100）','Daily target limit (1–100)','1日の上限（1–100）','Tageslimit (1–100)'),
    'input',
    String(task?.dailyLimit??5)
   );
   limitField.input.type='number';limitField.input.min='1';limitField.input.max='100';

   const notesField=makeModalField(
    words('执行说明（选填）','Notes (optional)','メモ（任意）','Notizen (optional)'),
    'textarea',
    task?.notes??''
   );
   notesField.input.rows=3;notesField.input.maxLength=500;
   notesField.input.placeholder=words('例如：优先免费收录入口，每周整理待填表单','e.g. Focus on free listings and weekly manual forms','例：無料掲載を優先し週次でフォーム整理','z. B. Kostenlose Einträge priorisieren');

   const hint=document.createElement('p');hint.className='section-sub';
   hint.textContent=words(
    '此计划按产品独立保存，仅用于组织多渠道分发节奏，不会自动开启正式邮件发送或自动提交网页表单。',
    'Saved per product to organize multi-channel cadence. Does not enable formal email sending or auto-submit web forms.',
    '製品ごとに保存されます。正式メール送信やフォーム自動提出は有効になりません。',
    'Wird pro Produkt gespeichert. Aktiviert weder automatischen E-Mail-Versand noch Formular-Auto-Einreichung.'
   );

   const err=document.createElement('p');err.className='modal-error';err.setAttribute('role','alert');err.hidden=true;

   const foot=document.createElement('div');foot.className='modal-footer-split';
   const leftActions=document.createElement('div');
   if(editing&&ctx?.adapter?.deleteTask){
    const del=document.createElement('button');del.type='button';del.className='btn-text dist-task-delete';
    del.textContent=words('删除任务','Delete task','タスクを削除','Aufgabe löschen');
    del.onclick=()=>openDeleteTaskModal(ctx,task);
    leftActions.append(del);
   }
   const rightActions=document.createElement('div');rightActions.className='outreach-actions';
   const cancel=document.createElement('button');cancel.type='button';cancel.className='btn-secondary';
   cancel.textContent=words('取消','Cancel','キャンセル','Abbrechen');
   cancel.onclick=()=>closeModal();
   const submit=document.createElement('button');submit.type='submit';submit.className='btn-primary';
   submit.textContent=editing
    ?words('保存更改','Save changes','変更を保存','Änderungen speichern')
    :words('创建任务','Create task','タスクを作成','Aufgabe erstellen');
   submit.disabled=!ctx?.adapter?.canWrite?.(editing?'/api/tasks/update':'/api/tasks/create',editing?{id:task.id}:{});
   rightActions.append(cancel,submit);
   foot.append(leftActions,rightActions);

   form.onsubmit=async event=>{
    event.preventDefault();
    if(!ctx?.adapter)return;
    const name=nameField.input.value.trim();
    const markets=marketInputs.filter(cb=>cb.checked).map(cb=>cb.value);
    const runTime=timeField.input.value.trim();
    const dailyLimit=Number(limitField.input.value);
    const notes=notesField.input.value.trim();
    const showErr=msg=>{err.textContent=msg;err.hidden=false;};
    if(!name){showErr(words('请填写任务名称。','Enter a task name.','タスク名を入力してください。','Bitte einen Aufgabennamen eingeben.'));nameField.input.focus();return;}
    if(!markets.length){showErr(words('请至少选择一个目标市场。','Select at least one target market.','対象市場を1つ以上選択してください。','Bitte mindestens einen Zielmarkt wählen.'));return;}
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(runTime)){showErr(words('请选择有效的 24 小时制时间（HH:MM）。','Enter a valid time (HH:MM).','有効な時刻（HH:MM）を入力してください。','Bitte eine gültige Uhrzeit (HH:MM) eingeben.'));timeField.input.focus();return;}
    if(!Number.isInteger(dailyLimit)||dailyLimit<1||dailyLimit>100){showErr(words('每日目标上限需为 1 至 100 的整数。','Daily limit must be an integer between 1 and 100.','1日の上限は 1〜100 の整数で指定してください。','Das Tageslimit muss zwischen 1 und 100 liegen.'));limitField.input.focus();return;}
    err.hidden=true;submit.disabled=true;
    try{
     if(editing){
      await ctx.adapter.updateTask({id:task.id,expectedVersion:task.version,channel:ch.select.value,name,cadence:cadence.select.value,runTime,dailyLimit,markets,notes,enabled:task.enabled});
     }else{
      await ctx.adapter.createTask({channel:ch.select.value,name,cadence:cadence.select.value,runTime,dailyLimit,markets,notes,enabled:false});
     }
     closeModal();
     ctx.onRenderAll?.();
     showToast(editing
      ?words('分发任务已更新','Distribution task updated','配布タスクを更新しました','Verteilungsaufgabe aktualisiert')
      :words('分发任务已创建','Distribution task created','配布タスクを作成しました','Verteilungsaufgabe erstellt'));
    }catch(reason){
     showErr(ctx.adapter.errorText(reason));
     submit.disabled=false;
    }
   };

   form.append(ch.wrap,nameField.wrap,marketWrap,row,limitField.wrap,notesField.wrap,hint,err,foot);
   body.append(form);
  }
 );
}
function renderDistributionTasks(ctx,list){
 const {adapter}=ctx,project=adapter.currentProject();
 const tasks=project.distributionTasks??[];
 if(!project.live&&!tasks.length)return;
 const section=document.createElement('section');
 section.id='distribution-tasks-section';
 section.className='dist-tasks-section';
 const head=document.createElement('div');head.className='dist-tasks-head';
 const titleWrap=document.createElement('div');
 const h2=document.createElement('h2');
 h2.textContent=words('多渠道分发计划','Multi-channel distribution plans','マルチチャネル配布計画','Mehrkanal-Verteilungspläne');
 const sub=document.createElement('p');sub.className='section-sub';
 sub.textContent=words(
  '为目录导航站、应用商店与媒体渠道分别维护分发节奏与目标市场，按产品独立持久化保存。',
  'Organize cadence and target markets across directories, app stores, and media channels per product.',
  'ディレクトリ、アプリストア、メディアごとの配布スケジュールと対象市場を製品別に管理します。',
  'Planen Sie Rhythmus und Zielmärkte für Verzeichnisse, App-Stores und Medien getrennt pro Produkt.'
 );
 titleWrap.append(h2,sub);
 const addBtn=document.createElement('button');
 addBtn.type='button';addBtn.id='btn-new-dist-task';addBtn.className='btn-secondary';
 uiKey(addBtn,'dist-task:new');
 addBtn.textContent=words('新建分发任务','New task','タスクを作成','Neue Aufgabe');
 addBtn.disabled=!adapter.canWrite('/api/tasks/create',{});
 addBtn.onclick=()=>openTaskModal(ctx,{channel:'directories'});
 head.append(titleWrap,addBtn);
 section.append(head);

 if(!tasks.length){
  const empty=document.createElement('p');empty.className='dist-tasks-empty';
  empty.textContent=words(
   '尚未创建自定义多渠道分发任务。点击「新建分发任务」添加目录站、应用商店或媒体分发计划。',
   'No custom distribution tasks yet. Choose "New task" to create a directory, app store, or media plan.',
   'カスタム配布タスクはまだありません。「タスクを作成」から追加できます。',
   'Noch keine benutzerdefinierten Verteilungsaufgaben. Klicken Sie auf „Neue Aufgabe“, um eine anzulegen.'
  );
  section.append(empty);
  list.append(section);
  return;
 }

 const grid=document.createElement('div');grid.className='dist-task-list';
 for(const task of tasks){
  const card=document.createElement('article');
  card.className='dist-task-card'+(task.enabled?' is-enabled':'');
  const cardHead=document.createElement('div');cardHead.className='dist-task-card-head';
  const left=document.createElement('div');left.className='dist-task-title-row';
  const badge=document.createElement('span');badge.className='dist-task-channel';badge.textContent=channelName(task.channel);
  const name=document.createElement('h3');name.textContent=task.name;
  const stateTag=document.createElement('span');stateTag.className='mah-bind-note'+(task.enabled?' is-on':'');
  stateTag.textContent=task.enabled
   ?words('已启用','Active','有効','Aktiv')
   :words('已暂停','Paused','一時停止','Pausiert');
  left.append(badge,name,stateTag);

  const actions=document.createElement('div');actions.className='dist-task-actions';
  const toggleBtn=document.createElement('button');toggleBtn.type='button';
  toggleBtn.className=task.enabled?'btn-secondary btn-compact':'btn-primary btn-compact';
  uiKey(toggleBtn,'dist-task:'+task.id+':toggle');
  toggleBtn.textContent=task.enabled
   ?words('暂停','Pause','一時停止','Pausieren')
   :words('启用','Enable','有効化','Aktivieren');
  toggleBtn.disabled=!adapter.canWrite('/api/tasks/toggle',{id:task.id});
  toggleBtn.onclick=()=>action(ctx,()=>adapter.toggleTask(task.id,!task.enabled),'action_ok');

  const editBtn=document.createElement('button');editBtn.type='button';editBtn.className='btn-text';
  uiKey(editBtn,'dist-task:'+task.id+':edit');
  editBtn.textContent=words('编辑','Edit','編集','Bearbeiten');
  editBtn.disabled=!adapter.canWrite('/api/tasks/update',{id:task.id});
  editBtn.onclick=()=>openTaskModal(ctx,{task});

  const delBtn=document.createElement('button');delBtn.type='button';delBtn.className='btn-text dist-task-delete';
  uiKey(delBtn,'dist-task:'+task.id+':delete');
  delBtn.textContent=words('删除','Delete','削除','Löschen');
  delBtn.disabled=!adapter.canWrite('/api/tasks/delete',{id:task.id});
  delBtn.onclick=()=>openDeleteTaskModal(ctx,task);

  actions.append(toggleBtn,editBtn,delBtn);
  cardHead.append(left,actions);

  const meta=document.createElement('div');meta.className='task-meta-inline';
  for(const code of task.markets??[])meta.append(createCountryTag(marketName(code)));
  const addMeta=text=>{
   if(meta.children.length){const sep=document.createElement('span');sep.className='task-meta-sep';sep.textContent='·';meta.append(sep);}
   const span=document.createElement('span');span.textContent=text;meta.append(span);
  };
  addMeta(cadenceLabel(task.cadence)+' '+task.runTime);
  addMeta(t('task_cap',{n:task.dailyLimit}));

  card.append(cardHead,meta);
  if(task.notes){
   const notes=document.createElement('p');notes.className='dist-task-notes';notes.textContent=task.notes;
   card.append(notes);
  }
  grid.append(card);
 }
 section.append(grid);
 list.append(section);
}
function action(ctx,operation,success='action_ok'){return ctx.runAction(operation,{success:()=>t(success)});}
export function renderTasksView(ctx){return preserveView(ctx,'tasks',()=>renderTasks(ctx))}
function renderTasks(ctx){
  const {adapter,onNavigate}=ctx,project=adapter.currentProject();
  const owner=JSON.stringify([adapter.state.currentProjectId,adapter.state.projectEpoch]);
  if(expandedOwner!==owner){expanded.clear();expandedOwner=owner;}
  const prereq=document.getElementById('tasks-prereq-bar');
  prereq.hidden=true;
  document.getElementById('tasks-prereq-text').textContent='';
  document.getElementById('btn-tasks-sync').textContent=t('snapshot_import');
  document.getElementById('btn-tasks-sync').disabled=!adapter.canWrite()||project.productId!=='default';

  const newTaskBtn=document.getElementById('btn-new-task');
  if(newTaskBtn)newTaskBtn.hidden=Boolean(project.live);

  const list=document.getElementById('tasks-list');
  list.replaceChildren();
  livePanel(ctx,list);
  renderDistributionTasks(ctx,list);

  const showControlled=!project.live||project.tasks.some(task=>task.capabilities?.environment==='controlled');
  for(const task of showControlled?project.tasks:[]){
    const capability=task.capabilities||{state:'unknown',actions:{}};
    const running=capability.state==='ready'&&task.effectiveEnabled;
    const card=document.createElement('article');
    card.className='task-card'+(running?' is-running':'');

    const head=document.createElement('div');
    head.className='task-card-head';
    const titleRow=document.createElement('div');
    titleRow.className='task-card-title-row';
    const title=document.createElement('h2');
    title.textContent=channelName(task.channel);
    const status=document.createElement('span');
    status.className='mah-bind-note'+(running?' is-on':'');
    status.textContent=running?adapter.text('running_status'):adapter.text('stopped');
    titleRow.append(title,status);

    const headLinks=document.createElement('div');
    headLinks.className='task-head-links';
    const settings=document.createElement('button');
    settings.type='button';settings.className='btn-text';
    uiKey(settings,'task:'+task.id+':settings');
    settings.textContent=adapter.text('settings_action');
    settings.onclick=()=>onNavigate('settings',{focus:true});
    const refresh=document.createElement('button');
    refresh.type='button';refresh.className='btn-text';
    uiKey(refresh,'task:'+task.id+':refresh');
    refresh.textContent=adapter.text('refresh');
    refresh.disabled=adapter.state.loading;
    refresh.onclick=()=>taskAction(ctx,()=>adapter.refresh());
    headLinks.append(settings,refresh);
    head.append(titleRow,headLinks);

    const controls=document.createElement('div');
    controls.className='task-card-controls';
    const actionRow=document.createElement('div');
    actionRow.className='task-action-row';

    const add=(name,label,operation,primary=false)=>{
      const rule=capability.actions?.[name]??{available:false,reason:'unknown'};
      const button=document.createElement('button');
      button.type='button';
      button.className=primary&&rule.available?'btn-primary':'btn-secondary';
      button.id='task-'+name;
      button.textContent=adapter.text(label);
      const path={enable:'/api/run-control/enable',reopen:'/api/run-control/enable',stop:'/api/run-control/stop',recover:'/api/run-control/recover',bind:'/api/schedule/bind',tick:'/api/schedule/tick'}[name];
      button.disabled=!adapter.canWrite(path)||!rule.available;
      button.onclick=()=>{if(adapter.canWrite(path))return taskAction(ctx,operation)};
      actionRow.append(button);
    };

    if(capability.state==='recovering')add('recover','recover_task',()=>adapter.recoverTask(task.id),true);
    else if(capability.state==='reopen_required')add('reopen','reopen_task',()=>adapter.reopenTask(task.id),true);
    else add('enable','enable_task',()=>adapter.toggleTask(task.id,true),true);
    add('stop','stop_action',()=>adapter.toggleTask(task.id,false));
    add('bind','bind_schedule',()=>adapter.bindSchedule());
    add('tick','check_schedule',()=>adapter.dryRunTask(task.id));
    controls.append(actionRow);

    const meta=document.createElement('div');
    meta.className='task-meta-inline';
    for(const code of task.markets){meta.append(createCountryTag(marketName(code)));}
    const addMetaItem=text=>{
      if(meta.children.length){
        const sep=document.createElement('span');
        sep.className='task-meta-sep';
        sep.textContent='·';
        meta.append(sep);
      }
      const item=document.createElement('span');
      item.textContent=text;
      meta.append(item);
    };
    addMetaItem(cadenceLabel(task.cadence)+' '+task.runTime);
    addMetaItem(t('task_cap',{n:task.dailyLimit}));
    addMetaItem(task.bindingStatus==='bound'?t('schedule_bound'):task.bindingStatus==='unbound'?t('schedule_unbound'):adapter.text('schedule_unknown'));

    const foot=document.createElement('div');
    foot.className='task-card-foot';
    const recent=document.createElement('span');
    recent.textContent=t('task_recent',{text:task.lastRun});
    const actions=document.createElement('div');
    actions.className='task-foot-actions';
    const prog=document.createElement('button');
    prog.type='button';
    prog.id='task-progress-'+task.id;
    prog.className='task-progress-toggle';
    prog.textContent=expanded.has(task.id)?t('task_prog_hide'):t('task_prog_show');
    prog.setAttribute('aria-expanded',String(expanded.has(task.id)));
    const progressEpoch=adapter.state.projectEpoch;
    prog.onclick=()=>{
      if(progressEpoch!==adapter.state.projectEpoch||adapter.state.currentView!=='tasks')return;
      expanded.has(task.id)?expanded.delete(task.id):expanded.add(task.id);
      renderTasksView(ctx);
      if(progressEpoch===adapter.state.projectEpoch&&adapter.state.currentView==='tasks')document.getElementById('task-progress-'+task.id)?.focus();
    };
    const output=document.createElement('button');
    output.type='button';
    output.className='btn-text-accent';
    uiKey(output,'task:'+task.id+':output');
    output.textContent=t('task_view_out');
    output.onclick=()=>{adapter.setChannelFilter(task.channel);onNavigate('inbox',{focus:true});};
    actions.append(prog,output);
    foot.append(recent,actions);

    card.append(head,meta,controls,foot);
    if(expanded.has(task.id)){
      const rows=document.createElement('div');
      rows.className='task-markets';
      for(const progress of task.marketProgress||[]){
        const row=document.createElement('div');
        row.className='task-market-row';
        const mStatus=document.createElement('span');
        mStatus.className='task-market-state';
        mStatus.textContent=progress.state;
        const mDesc=document.createElement('span');
        mDesc.textContent=progress.desc;
        row.append(createCountryTag(progress.country),mStatus,mDesc);
        rows.append(row);
      }
      card.append(rows);
    }
    list.append(card);
  }

  if(showControlled&&!project.tasks.length){
    const box=document.createElement('div');
    box.className='tasks-empty-box';
    const title=document.createElement('h2');
    title.textContent=adapter.state.trusted?t('task_empty_h'):t('unknown');
    const note=document.createElement('p');
    note.textContent=t('task_empty_p');
    box.append(title,note);
    list.append(box);
  }

  if(feedbackEpoch!==adapter.state.projectEpoch)feedback=null;
  const result=document.createElement('p');
  result.id='tasks-feedback';
  result.className='tasks-feedback';
  result.tabIndex=-1;
  result.setAttribute('role',feedback?.code&&!['not_due','already_processed'].includes(feedback.key)?'alert':'status');
  result.textContent=feedback?(feedback.key==='action_ok'?t('action_ok'):adapter.errorText(feedback)):'';
  list.append(result);

  if(showControlled){
    if(project.today){
      renderDailySnapshot(list,project.today,{current:true,extraAllowance:project.budget?.run?{label:'report_run_allowance',value:project.budget.run}:null});
    }else if(project.budget?.run){
      renderAllowance(list,'report_run_allowance',project.budget.run);
    }
  }

  const channels=new Set(project.tasks.map(task=>task.channel));
  const available=document.getElementById('tasks-available-list');
  available.replaceChildren();
  if(showControlled){
    for(const channel of CHANNEL_DEFS.filter(channel=>!channels.has(channel.id))){
      const card=document.createElement('div');
      card.className='available-card';
      const info=document.createElement('div');
      info.className='available-card-info';
      const title=document.createElement('strong');
      title.textContent=channelName(channel.id);
      info.append(title);
      const button=document.createElement('button');
      button.type='button';
      button.className='btn-secondary';
      button.textContent=words('添加渠道任务','Add channel task','チャネルタスクを追加','Kanalaufgabe hinzufügen');
      uiKey(button,'task:add:'+channel.id);
      button.onclick=()=>openTaskModal(ctx,{channel:channel.id});
      card.append(info,button);
      available.append(card);
    }
  }
  document.getElementById('tasks-available-section').hidden=!available.children.length;
}
export function bindTasksEvents(ctx){document.getElementById('btn-new-task').addEventListener('click',()=>{
 const target=document.querySelector('.live-search-form input[type="time"]');
 if(target){target.scrollIntoView({block:'center'});target.focus();}
 else ctx.onNavigate?.('settings');
});document.getElementById('btn-tasks-sync').addEventListener('click',()=>action(ctx,()=>ctx.adapter.syncWebsite(),'snapshot_saved'))}
function makeModalSelect(label,options,value,compact=false){
  const wrap=document.createElement('div');
  wrap.className='modal-field'+(compact?' live-select-compact':'');
  if(label){
    const lbl=document.createElement('label');
    lbl.textContent=label;
    wrap.append(lbl);
  }
  const selectWrap=document.createElement('span');
  selectWrap.className='select-wrap'+(compact?' select-toolbar':'');
  const select=document.createElement('select');
  if(label)select.setAttribute('aria-label',label);
  for(const [v,text]of options){
    const option=document.createElement('option');
    option.value=v;
    option.textContent=text;
    select.append(option);
  }
  select.value=value;
  selectWrap.append(select);
  wrap.append(selectWrap);
  return {wrap,select};
}
function regionName(code){return ({Asia:words('亚洲','Asia','アジア','Asien'),Europe:words('欧洲','Europe','ヨーロッパ','Europa'),Africa:words('非洲','Africa','アフリカ','Afrika'),Oceania:words('大洋洲','Oceania','オセアニア','Ozeanien'),Americas:words('美洲','Americas','南北アメリカ','Amerika'),Antarctica:words('南极洲','Antarctica','南極','Antarktis')})[code]??code}
const regionLabels=new Map();
function countryName(code){
 if(code==='GLOBAL')return words('全球','Global','グローバル','Weltweit');
 if(!code)return '';
 try{
  const lang=getLang();
  if(!regionLabels.has(lang))regionLabels.set(lang,new Intl.DisplayNames([lang],{type:'region'}));
  return regionLabels.get(lang).of(code)??code;
 }catch{return code}
}
function channelTypeLabels(){return {tech:words('科技媒体','Tech media','テックメディア','Technikmedien'),directory:words('产品目录','Directories','製品ディレクトリ','Verzeichnisse'),review:words('测评渠道','Reviews','レビュー','Rezensionen'),launch:words('产品发布','Launch platforms','製品発表','Launch-Plattformen'),vertical:words('垂直媒体','Industry media','専門メディア','Fachmedien'),community:words('技术社区','Communities','コミュニティ','Communitys'),newsletter:words('邮件通讯','Newsletters','ニュースレター','Newsletter'),blog:words('博客','Blogs','ブログ','Blogs'),resource:words('资源合集','Resource lists','リソース集','Ressourcenlisten')}}
function qualityPreferenceLabels(){return {auto:words('自动筛选','Automatic','自動選別','Automatisch'),free:words('优先免费渠道','Free first','無料を優先','Kostenlos bevorzugen'),high:words('仅推荐高匹配渠道（≥75 分）','High fit (75+)','高い適合度（75点以上）','Hohe Eignung (75+)'),direct:words('仅推荐有投稿入口的渠道','Direct entry only','直接投稿先のみ','Nur direkte Einreichung')}}
export function renderChannelQuality(container,quality,safeLink){
 if(!quality)return;
 const make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
 const details=make('details');details.className='smart-quality-evidence';
 details.append(make('summary',words('推荐依据与入口核验','Recommendation evidence and entry checks','推薦の根拠と投稿先確認','Empfehlungsbelege und Einreichungsprüfung')));
 const unknown=words('未知','Unknown','不明','Unbekannt');
 const kinds={submit:words('投稿入口','Submission page','投稿先','Einreichung'),form:words('投稿表单','Submission form','投稿フォーム','Einreichungsformular'),listing:words('产品收录','Product listing','製品掲載','Produkteintrag'),email:words('编辑邮箱','Editorial email','編集部メール','Redaktionsadresse'),contact:words('普通联系','General contact','一般問い合わせ','Allgemeiner Kontakt'),unknown};
 const fees={free:words('免费','Free','無料','Kostenlos'),paid:words('付费','Paid','有料','Kostenpflichtig'),quote:words('需询价','Request a quote','要見積もり','Preis auf Anfrage'),unknown};
 const logins={yes:words('需要登录','Login required','ログインが必要','Anmeldung erforderlich'),no:words('无需登录','No login required','ログイン不要','Keine Anmeldung nötig'),unknown};
 const providers={news:words('新闻报道','News article','ニュース記事','Nachrichtenartikel'),community:words('技术社区','Community','コミュニティ','Community'),platform:words('公开平台','Public platform','公開プラットフォーム','Öffentliche Plattform')};
 const summary=make('p',[channelTypeLabels()[quality.type]??unknown,Number.isFinite(quality.score)?words('匹配分 ','Fit score ','適合スコア ','Eignungswert ')+quality.score:words('尚未评分','Not scored','未採点','Noch nicht bewertet'),providers[quality.provider]??unknown].join(' · '));details.append(summary);
 if(quality.reason&&container.className!=='live-candidate')details.append(make('p',quality.reason));
 const pointLabels={product:words('产品相关','Product fit','製品との関連','Produktbezug'),audience:words('受众匹配','Audience fit','対象者との適合','Zielgruppe'),coverage:words('相关报道','Relevant coverage','関連報道','Passende Berichte'),activity:words('近期活跃','Recent activity','最近の活動','Aktualität'),access:words('投稿可行','Submission access','投稿の可否','Einreichbarkeit'),market:words('市场匹配','Market fit','市場との適合','Marktpassung')};
 if(quality.points){const points=make('p');points.className='smart-quality-points';points.textContent=Object.entries(pointLabels).filter(([key])=>Number.isFinite(quality.points[key])).map(([key,label])=>label+' '+quality.points[key]).join(' · ');details.append(points)}
 details.append(make('p',[kinds[quality.kind]??unknown,words('费用 ','Fee ','費用 ','Kosten ')+(fees[quality.fee]??unknown),words('登录 ','Login ','ログイン ','Anmeldung ')+(logins[quality.login]??unknown)].join(' · ')));
 if(quality.entryUrl&&!quality.unreachable){const line=make('p');line.append(safeLink(quality.entryUrl,words('查看已核验入口','View checked entry','確認した投稿先を見る','Geprüften Einstieg öffnen')));details.append(line)}
 if(quality.email)details.append(make('p',words('编辑邮箱 ','Editorial email ','編集部メール ','Redaktionsadresse ')+quality.email));
 for(const [key,label]of [['requirements',words('投稿要求','Submission requirements','投稿要件','Einreichungsvorgaben')],['feeQuote',words('费用依据','Fee evidence','費用の根拠','Kostenbeleg')],['loginQuote',words('登录依据','Login evidence','ログインの根拠','Anmeldebeleg')]])if(quality[key]&&(key!=='requirements'||container.className!=='live-candidate'))details.append(make('p',label+' · '+quality[key]));
 if(quality.text){const quote=make('blockquote',quality.text);details.append(quote)}
 if(quality.url){const source=make('p');source.append(safeLink(quality.url,quality.title||words('核验来源','Verification source','確認元','Prüfquelle')));details.append(source)}
 if(quality.evidence)for(const [key,label] of Object.entries(pointLabels)){
  if(quality.points?.[key]>0&&quality.evidence[key])details.append(make('p',label+' · “'+quality.evidence[key]+'”'));
 }
 if(quality.unreachable)details.append(make('p',words('最近一次未能读取站点，以下为历史记录。','Site unavailable at last check. Historical evidence only.','前回の確認時に取得できませんでした。過去の記録です。','Zuletzt nicht erreichbar. Historische Belege.')));
 if(quality.date||quality.at)details.append(make('p',words('核验时间 ','Checked ','確認日時 ','Geprüft ')+(quality.at??quality.date)+(quality.date&&quality.at?' · '+words('发布日期 ','Published ','掲載日 ','Veröffentlicht ')+quality.date:'')));
 container.append(details);
}
function deliveryBoundary(ctx,project,container){
 const p=document.createElement('p');p.className='delivery-boundary';
 const autoOn=Boolean(project.automation?.enabled&&!project.automation?.pausedReason&&project.automation?.stages?.sending?.enabled);
 p.textContent=words('Gmail：','Gmail: ','Gmail：','Gmail: ')+(project.gmail?.connected?words('已连接','Connected','接続済み','Verbunden'):words('未连接','Not connected','未接続','Nicht verbunden'))+' · '+(autoOn?words('全自动发信中','Auto-sending active','自動送信中','Auto-Versand aktiv'):project.gmail?.connected?words('发信前人工审阅','Review before sending','確認後に送信','Prüfung vor Versand'):words('未开启发信','Sending off','送信オフ','Versand aus'));
 const note=document.createElement('p');note.className='delivery-boundary';
 note.textContent=autoOn
  ?words('全自动发信已开启：合格稿件将自动排期发送，也可在此手动审阅或提前放行。','Auto-sending is active: qualifying reviewed drafts schedule automatically; you can also review or send manually here.','自動送信が有効です：条件を満たす原稿は自動で送信予約されます。ここで手動確認も可能です。','Auto-Versand aktiv: Qualifizierte geprüfte Entwürfe werden automatisch geplant; manuelle Freigabe bleibt hier möglich.')
  :words('当前为发信前人工审阅模式。每封或每批稿件须审核并确认后发出；可在「设置」中开启全自动推广。','Review-before-send mode. Confirm each message or batch before sending, or enable Automatic Promotion in Settings.','送信前確認モードです。確認後に送信されます。設定で全自動プロモーションを開始できます。','Prüfmodus vor Versand. Nachrichten vor dem Senden bestätigen oder in den Einstellungen Automatik aktivieren.');
 const settings=document.createElement('button');settings.type='button';settings.className='btn-text';settings.textContent=words('管理自动推广与邮箱','Manage automation & email','自動化とメールを設定','Automatik & E-Mail verwalten');settings.onclick=()=>{if(container.tagName?.toLowerCase()==='form')closeModal({restoreFocus:false});ctx.onNavigate('settings')};
 container.append(p,note,settings);
}
const mahPendingText=()=>words('任务仍在处理。稍后用相同资料重试会查询原任务。','The task is still processing. Retry later with the same information to check the original task.','処理中です。同じ情報で後ほど再試行すると元のタスクを確認します。','Der Auftrag wird noch bearbeitet. Später mit denselben Angaben erneut versuchen, um den ursprünglichen Auftrag abzufragen.');
const unfinished=['submitting','queued','running','waiting','ready'];
const blocking=['submitting','queued','running','waiting'];
export function workbenchTaskText(live={},library={}){
 live=live??{};library=library??{};
 const kinds={translate:words('中文翻译','Chinese translation','中国語訳','Chinesische Übersetzung'),check:words('检查稿件','Check draft','内容を確認','Entwurf prüfen'),brief:words('官网整理','Website profile','公式サイトの整理','Website-Profil'),market:words('市场规划','Market planning','市場計画','Marktplanung'),score:words('渠道评分','Channel scoring','チャネル評価','Kanalbewertung'),outreach:words('投稿写稿','Outreach draft','投稿文案','Anschreiben')};
 const states={submitting:words('正在提交','Submitting','送信中','Wird eingereicht'),queued:words('排队中','Queued','待機中','In Warteschlange'),running:words('执行中','Running','実行中','Wird ausgeführt'),waiting:words('等待回执','Awaiting receipt','結果待ち','Rückmeldung ausstehend'),ready:words('已完成，继续操作取回结果','Completed. Continue to retrieve the result','完了。操作を続けて結果を取得','Abgeschlossen. Fortfahren, um Ergebnis abzurufen')};
 const seen=new Set(),lines=[];
 for(const task of (live.aiTasks??[]).filter(t=>unfinished.includes(t.status)).sort((a,b)=>String(b.at??'').localeCompare(String(a.at??'')))){
  const key=task.kind+(task.candidateId??'');if(seen.has(key))continue;seen.add(key);
  lines.push([kinds[task.kind]??words('任务','Task','タスク','Auftrag'),states[task.status]].join(' · '));
 }
 if(!seen.has('brief')){
  if(library.collecting||library.briefStatus==='collecting')lines.push(words('官网整理 · 采集中','Website profile · Capturing','公式サイトの整理 · 取得中','Website-Profil · Wird erfasst'));
  else if(library.generating)lines.push(words('官网整理 · 执行中','Website profile · Running','公式サイトの整理 · 実行中','Website-Profil · Wird ausgeführt'));
  else if(library.briefStatus==='review')lines.push(words('官网旧结果待核对，请前往产品与素材','Review the previous website result in Product & assets','製品と素材で前回の公式サイト結果を確認','Vorheriges Website-Ergebnis unter Produkt und Medien prüfen'));
  else if(library.briefStatus==='failed')lines.push(words('官网整理未完成，请前往产品与素材重试','Website profile incomplete. Retry in Product & assets','製品と素材で公式サイトの整理を再試行','Website-Profil unvollständig. Unter Produkt und Medien erneut versuchen'));
 }
 if(['planning','running'].includes(live.marketStatus??live.lastRun?.status)&&!seen.has('market')&&!seen.has('score'))lines.push(words('渠道发现 · 执行中','Channel discovery · Running','チャネル検索 · 実行中','Kanalsuche · Wird ausgeführt'));
 return lines.join(' / ');
}
function mahTaskText(tasks){return workbenchTaskText({aiTasks:tasks})}
function discoveryBusy(live){
 return ['planning','running'].includes(live.marketStatus??live.lastRun?.status)||(live.aiTasks??[]).some(t=>['market','score'].includes(t.kind)&&blocking.includes(t.status));
}
function draftBusy(live,id){return (live.aiTasks??[]).some(t=>t.kind==='outreach'&&t.candidateId===id&&blocking.includes(t.status))}
export function renderTaskOperationState(ctx){
 const project=ctx.adapter.currentProject(),live=project.live??{};
 const intro=document.getElementById('live-mah-progress-note');if(intro)intro.textContent=mahTaskText(live.aiTasks);
 const search=document.getElementById('live-discover-submit');
 if(search)search.disabled=!ctx.adapter.canWrite('/api/live/search')||discoveryBusy(live);
 for(const button of document.querySelectorAll?.('[data-outreach-prepare]')??[]){
  const id=button.dataset.outreachPrepare,c=live.candidates?.find(c=>c.id===id);
  button.disabled=!ctx.adapter.canWrite('/api/mail/prepare',{candidateId:id})||draftBusy(live,id)||project.mail?.outreach?.campaign?.batch?.items?.some(i=>i.candidateId===id&&i.status==='pending')||project.mail?.outreach?.jobs?.some(j=>j.candidateId===id&&['queued','sending','unknown','sent'].includes(j.status))||!project.library?.approved||project.library.approved.sourceVersion!==project.library.site?.version||c?.quality?.closed||project.mail?.threads?.some(t=>t.candidateId===id)||!c||['skipped','submitted'].includes(c.status);
 }
}
export function renderMarketProgress(container,run){
 container.replaceChildren();if(!run)return;
 const node=(tag,text,className)=>{const n=document.createElement(tag);n.textContent=text;if(className)n.className=className;return n};
 const states={planning:words('AI 正在规划市场','Planning markets with AI','AI が市場を計画中','KI plant Märkte'),pending:words('等待搜索','Queued','待機中','Wartend'),running:words('正在搜索','Searching','検索中','Suche läuft'),completed:words('已完成','Completed','完了','Abgeschlossen'),partial:words('部分完成','Partially completed','一部完了','Teilweise abgeschlossen'),empty:words('暂无结果','No results','結果なし','Keine Ergebnisse'),failed:words('未完成','Failed','失敗','Fehlgeschlagen'),budget:words('额度已用完','Limit reached','上限に到達','Limit erreicht'),skipped:words('已跳过','Skipped','スキップ','Übersprungen'),interrupted:words('已中断，请核对后重试','Interrupted. Review before retrying.','中断しました。確認後に再試行してください。','Unterbrochen. Vor erneutem Start prüfen.')};
 const heading=node('div',states[run.status]??run.status,'smart-progress-heading');
 if(run.added!==undefined)heading.append(node('span',words('新增 ','Added ','追加 ','Neu ')+run.added,'smart-progress-total'));
 container.append(heading);
 const errors={MAH_PENDING:mahPendingText(),AI_UNAVAILABLE:words('暂时无法完成任务，请检查任务状态和网络。','The task could not be completed. Check its status and connection.','タスクを完了できません。実行状況と接続を確認してください。','Der Auftrag konnte nicht abgeschlossen werden. Status und Verbindung prüfen.'),NO_NEW_QUERY:words('近期查询已覆盖这些方向，请调整要求或稍后再试。','Recent searches cover these directions. Adjust your requirements or try later.','最近の検索と重複しています。条件を変更するか、後で再試行してください。','Diese Themen wurden kürzlich gesucht. Anforderungen ändern oder später versuchen.'),PRODUCT_CHANGED:words('产品资料已变化，请核对后重新发现。','Product details changed. Review them before searching again.','製品情報が変わりました。確認後に再検索してください。','Produktdaten wurden geändert. Vor erneuter Suche prüfen.')};
 const itemErrors={timeout:words('搜索超时','Search timed out','検索がタイムアウトしました','Zeitüberschreitung bei der Suche'),network:words('网络连接失败','Network connection failed','ネットワーク接続に失敗しました','Netzwerkverbindung fehlgeschlagen'),source:words('新闻来源暂时不可用','News source unavailable','ニュースソースを利用できません','Nachrichtenquelle nicht verfügbar'),limited:words('来源请求受限','Source request limited','ソースへのリクエストが制限されました','Anfrage an Quelle begrenzt'),format:words('来源响应格式无法读取','Unreadable source response','ソースの応答を読み取れません','Antwort der Quelle nicht lesbar')};
 if(errors[run.error])container.append(node('p',errors[run.error],'smart-progress-error'));
 if(run.screen){const screen=run.screen;const panel=node('div','','smart-progress-row');panel.append(node('strong',words('社区与平台筛选','Community and platform screening','コミュニティとプラットフォームの選別','Community- und Plattformprüfung')),node('span',screen.status==='pending'?mahPendingText():(states[screen.status]??screen.status),'smart-progress-state'));panel.append(node('p',[words('社区 ','Community ','コミュニティ ','Community ')+(states[screen.community]??screen.community),words('平台成功 ','Platforms checked ','確認済みプラットフォーム ','Geprüfte Plattformen ')+(screen.platforms??0),words('失败页 ','Failed pages ','失敗ページ ','Fehlgeschlagene Seiten ')+(screen.failed??0),words('已核验 ','Verified ','確認済み ','Verifiziert ')+(screen.checked??0),words('已评分 ','Scored ','採点済み ','Bewertet ')+(screen.scored??0)].join(' · '),'smart-progress-query'));container.append(panel)}
 for(const item of run.items??[]){const row=document.createElement('div');row.className='smart-progress-row';row.append(node('strong',countryName(item.market)),node('span',states[item.status]??item.status,'smart-progress-state'));if(item.added!==undefined)row.append(node('span','+'+item.added,'smart-progress-count'));if(item.query)row.append(node('p',item.query,'smart-progress-query'));if(item.reason)row.append(node('p',item.reason,'smart-progress-reason'));if(itemErrors[item.error])row.append(node('p',itemErrors[item.error],'smart-progress-error'));if(item.attempts>1)row.append(node('p',words('已尝试 ','Attempts ','試行回数 ','Versuche ')+item.attempts,'smart-progress-reason'));container.append(row)}
}
function livePanel(ctx,list){
 const p=ctx.adapter.currentProject(),live=p.live;if(!live)return;
 const inputKey=draftOwner(ctx.adapter);
 const hasLatestRun=Array.isArray(live.lastRunCandidateIds);
 const currentRunId=live.lastRun?.id??null;
 if(liveListOwner!==inputKey){leadFiltersOpen=false;liveFilter='all';liveMarketFilter='all';liveKindFilter='all';liveVisibleLimit=leadsPageSize;leadView=newLeadView(hasLatestRun?'latest':'all');liveProgressOpen=false;liveStrategyOpen=false;liveListOwner=inputKey;liveSeenRunId=currentRunId;}
 else if(hasLatestRun&&currentRunId&&liveSeenRunId!==currentRunId){leadView=newLeadView('latest');liveFilter='all';liveMarketFilter='all';liveKindFilter='all';liveVisibleLimit=leadsPageSize;liveSeenRunId=currentRunId;}
 else if(!hasLatestRun&&leadView.tab==='latest'){leadView.tab='all';}
 const saved=liveInputs.get(inputKey)||{};
 const initial=live.strategy??(live.schedule?.mode?live.schedule:{});
 let mode=saved.mode??initial.mode??'auto';let selected=new Set(saved.markets??initial.markets??[]),excluded=new Set(saved.exclude??initial.exclude??[]);
 const totalCandidates=(live.candidates??[]).length;
 const card=document.createElement('section');card.className='task-card live-discovery';
 const make=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n};

 const modeLabels={
  auto:words('AI 自动匹配','Auto match','AI におまかせ','KI-Auswahl'),
  manual:words('仅指定国家','Selected countries','指定国のみ','Nur gewählte Länder'),
  hybrid:words('指定国家 + AI 拓展','Selected + AI','指定国 ＋ AI で拡張','Auswahl + KI')
 };
 const form=make('form',undefined,'live-search-form smart-discovery-form');
 const status=make('p',undefined,'tasks-feedback');status.setAttribute('role','status');status.tabIndex=-1;
 const progress=make('section',undefined,'smart-market-progress');progress.id='live-market-progress';progress.setAttribute('aria-live','polite');renderMarketProgress(progress,live.lastRun);
 const progressActive=['planning','pending','running'].includes(live.lastRun?.status);
 progress.hidden=!live.lastRun||(!liveProgressOpen&&!progressActive);

 const brief=makeModalField(words('补充推广要求（可选）','Promotion requirements (optional)','紹介の要件（任意）','Anforderungen (optional)'),'input',saved.brief??initial.brief??'');brief.input.maxLength=500;brief.input.placeholder=words('填写希望优先覆盖的媒体方向、受众或需要避开的类型','Describe preferred media, audiences or types to avoid','優先したいメディア、対象読者、避けたい種類を入力','Gewünschte Medien, Zielgruppen oder auszuschließende Arten angeben');brief.wrap.className+=' smart-brief';
 const quality=saved.quality??initial.quality??{preference:'auto',types:[]},qualityTypes=new Set(quality.types??[]);
 const preferences=new Set(selectedPreferences(quality));
 const readQuality=()=>{
  const selected=preferenceOrder.filter(key=>preferences.has(key));
  // Preserve the stored shape for automatic and single-choice plans.
  return {...(selected.length>1?{preferences:selected}:{preference:selected[0]??'auto'}),types:[...qualityTypes]};
 };
 const profileReady=p.library?.approved&&p.library.approved.sourceVersion===p.library.site?.version;
 const autoDraftOn=Boolean(profileReady&&(!p.automation?.enabled||p.automation?.stages?.drafting?.enabled!==false));
 const readInput=()=>({quality:readQuality(),mode,markets:[...selected],exclude:[...excluded],brief:brief.input.value});
 const baseline=saved.baseline??readInput();
 const resetInput=make('button',words('撤销未保存的设置','Undo unsaved changes','未保存の変更を取り消す','Ungespeicherte Änderungen verwerfen'),'btn-text');
 resetInput.type='button';resetInput.hidden=!saved.dirty;
 resetInput.onclick=()=>{
  if(inputKey!==draftOwner(ctx.adapter)||resetInput.hidden)return;
  liveInputs.delete(inputKey);
  ctx.onRenderAll();
 };
 const saveStrategy=make('button',words('保存策略','Save strategy','戦略を保存','Strategie speichern'),'btn-secondary');
 saveStrategy.type='button';saveStrategy.id='live-strategy-save';saveStrategy.hidden=!saved.dirty;
 const strategySummaryText=()=>{
  const parts=[];
  if(mode==='auto'){
   const ex=[...excluded];
   parts.push(modeLabels.auto+(ex.length?words(`（排除 ${ex.slice(0,2).map(countryName).join('、')}${ex.length>2?` 等 ${ex.length} 国`:''}）`,` (excl. ${ex.slice(0,2).map(countryName).join(', ')}${ex.length>2?` +${ex.length-2}`:''})`,`（除外：${ex.slice(0,2).map(countryName).join('・')}${ex.length>2?` 他${ex.length-2}`:''}）`,` (ohne ${ex.slice(0,2).map(countryName).join(', ')}${ex.length>2?` +${ex.length-2}`:''})`):''));
  }else{
   const inc=[...selected];
   const listText=inc.length?inc.slice(0,3).map(countryName).join('、')+(inc.length>3?words(` 等 ${inc.length} 个市场`,` +${inc.length-3}`,` 他${inc.length-3}`,` +${inc.length-3}`):''):words('未选择市场','No countries selected','国未選択','Keine Länder gewählt');
   parts.push(modeLabels[mode]+'（'+listText+'）');
  }
  const prefLabels=qualityPreferenceLabels();
  const activePrefs=preferenceOrder.filter(k=>preferences.has(k));
  if(activePrefs.length)parts.push(activePrefs.map(k=>prefLabels[k]).join(' · '));
  const typeLabels=channelTypeLabels();
  const activeTypes=[...qualityTypes];
  parts.push(activeTypes.length?activeTypes.slice(0,2).map(k=>typeLabels[k]??k).join('、')+(activeTypes.length>2?words(` 等 ${activeTypes.length} 类`,` +${activeTypes.length-2}`,` 他${activeTypes.length-2}`,` +${activeTypes.length-2}`):''):words('全部渠道类型','All channel types','すべての種類','Alle Kanaltypen'));
  if(brief.input.value.trim())parts.push(words('含补充要求','Custom brief','追加要望あり','Mit Vorgaben'));
  return parts.join(' · ');
 };
 let summaryLine=null;
 const remember=()=>{
  const value=readInput();
  const dirty=discoveryKey(value)!==discoveryKey(baseline);
  resetInput.hidden=!dirty;
  saveStrategy.hidden=!dirty;
  if(summaryLine)summaryLine.textContent=strategySummaryText();
  liveInputs.set(inputKey,{...value,baseline,dirty});
 };
 brief.input.oninput=remember;
 const execute=async(action,data,button)=>{
  if(inputKey!==draftOwner(ctx.adapter)||!ctx.adapter.canWrite('/api/live/'+action,data))return;
  if(action==='search'){
   if(autoDraftOn)data={...data,prepareEmails:true};
   if(hasLatestRun){leadView=newLeadView('latest');liveFilter='all';liveMarketFilter='all';liveKindFilter='all';liveVisibleLimit=leadsPageSize;}
  }
  const key=inputKey+'|'+data.id,submitted=candidateDrafts.get(key),submittedInput=liveInputs.get(inputKey);button.disabled=true;
  try{
   await ctx.adapter.liveAction(action,data,run=>{if(inputKey===draftOwner(ctx.adapter)&&progress.isConnected!==false){progress.hidden=false;renderMarketProgress(progress,run)}});
   if(inputKey!==draftOwner(ctx.adapter))return;
   if(['search','strategy','schedule'].includes(action)&&submittedInput){
    const latest=liveInputs.get(inputKey);
    if(latest){
     const confirmed={...submittedInput,baseline:undefined};
     latest.baseline=confirmed;
     latest.dirty=discoveryKey(latest)!==discoveryKey(confirmed);
    }
   }
   if(action==='strategy')showToast(t('save_ok'));
   if(action==='save'){const latest=candidateDrafts.get(key);if(latest===submitted)candidateDrafts.delete(key);else if(latest)latest.version=data.expectedVersion+1;}
   ctx.onRenderAll();
  }catch(e){if(inputKey!==draftOwner(ctx.adapter))return;status.setAttribute('role','alert');status.textContent=ctx.adapter.errorText(e);button.disabled=!ctx.adapter.canWrite('/api/live/'+action,data);}
 };

 // Compact top Automation Status Strip linking to Settings (single source of truth)
 if(p.automation){
  const auto=p.automation;
  const strip=make('section',undefined,'auto-status-strip'+(auto.enabled?(auto.pausedReason?' is-warn':' is-on'):''));
  const stripMain=make('div',undefined,'auto-status-main');
  const dot=make('span','','auto-status-dot');dot.setAttribute('aria-hidden','true');
  const labelText=!auto.enabled
   ? words('全自动推广已关闭 · 发信前人工审阅（发现后自动备稿与独立审稿）','Automatic Promotion is off · Review before sending (auto-draft & review enabled)','全自動プロモーション停止中 · 送信前に確認（自動下書き・レビュー有効）','Automatik aus · Prüfung vor Versand (automatisches Entwerfen & Prüfen aktiv)')
   : auto.pausedReason
    ? words('全自动推广已暂停 · 需要处理后恢复','Automatic Promotion paused · Action needed to resume','全自動プロモーション一時停止 · 対応が必要です','Automatik pausiert · Aktion erforderlich')
    : auto.stages?.sending?.enabled
     ? words(`全自动推广运行中 · 每日 ${auto.stages.discovery.time} 发现 · 每日上限 ${auto.stages.sending.dailyLimit} 封`,`Automatic Promotion active · Daily ${auto.stages.discovery.time} · Up to ${auto.stages.sending.dailyLimit}/day`,`全自動プロモーション稼働中 · 毎日 ${auto.stages.discovery.time} · 上限 ${auto.stages.sending.dailyLimit}通/日`,`Automatik aktiv · Täglich ${auto.stages.discovery.time} · Bis zu ${auto.stages.sending.dailyLimit}/Tag`)
     : words(`自动发现与备稿运行中 · 每日 ${auto.stages.discovery.time} · 发信前人工审阅`,`Auto discovery & drafting active · Daily ${auto.stages.discovery.time} · Manual send approval`,`自動検索・下書き稼働中 · 毎日 ${auto.stages.discovery.time} · 送信前確認`,`Auto-Suche & Entwurf aktiv · Täglich ${auto.stages.discovery.time} · Manuelle Freigabe`);
  stripMain.append(dot,make('span',labelText,'auto-status-text'));
  const stripBtn=make('button',auto.enabled&&auto.pausedReason?words('去处理 →','Resolve →','対応する →','Beheben →'):auto.enabled?words('管理自动推广 →','Manage →','管理 →','Verwalten →'):words('开启全自动 →','Enable auto →','全自動を開始 →','Automatik aktivieren →'),'btn-text btn-compact');
  stripBtn.type='button';
  stripBtn.onclick=()=>{
   if(auto.enabled&&auto.pausedReason==='website_updated'&&ctx.reviewProfile)ctx.reviewProfile();
   else ctx.onNavigate('settings');
  };
  strip.append(stripMain,stripBtn);
  list.append(strip);
 }

 // Compact collapsible discovery command bar (keeps Strategy quiet until needed)
 const commandBar=make('div',undefined,'smart-command-bar');
 const commandMain=make('div',undefined,'smart-command-main');
 const headRow=make('div',undefined,'smart-discovery-head');
 headRow.append(make('h2',words('渠道策略与发现','Channel strategy & discovery','チャネル戦略と検索','Kanalstrategie & Suche')));
 if(live.lastRun){
  const runToggle=uiKey(make('button',words('运行记录','Run history','実行履歴','Verlauf'),'btn-text btn-compact'),'discovery-history');
  runToggle.type='button';runToggle.setAttribute('aria-controls',progress.id);runToggle.setAttribute('aria-expanded',String(!progress.hidden));
  runToggle.onclick=()=>{liveProgressOpen=progress.hidden;progress.hidden=!liveProgressOpen;runToggle.setAttribute('aria-expanded',String(!progress.hidden))};
  if(!progressActive)headRow.append(runToggle);
 }
 summaryLine=make('p',strategySummaryText(),'smart-strategy-summary');
 commandMain.append(headRow,summaryLine);

 const settings=make('div',undefined,'smart-settings');
 settings.id='live-strategy-settings';
 const strategyToggle=uiKey(make('button','','btn-secondary btn-compact smart-strategy-toggle'),'smart-strategy-toggle');
 strategyToggle.type='button';strategyToggle.setAttribute('aria-controls',settings.id);
 const syncStrategyOpen=open=>{
  const expanded=Boolean(open||saved.dirty);
  liveStrategyOpen=Boolean(open);
  settings.hidden=!expanded;
  summaryLine.hidden=expanded;
  strategyToggle.setAttribute('aria-expanded',String(expanded));
  strategyToggle.textContent=expanded?words('收起策略','Hide strategy','条件を閉じる','Strategie ausblenden'):words('调整策略','Edit strategy','条件を調整','Strategie anpassen');
 };
 strategyToggle.onclick=()=>{
  const currentlyOpen=!settings.hidden;
  if(currentlyOpen&&hasLiveInputDraft(ctx.adapter)){liveStrategyOpen=false;settings.hidden=true;summaryLine.hidden=false;strategyToggle.setAttribute('aria-expanded','false');strategyToggle.textContent=words('调整策略','Edit strategy','条件を調整','Strategie anpassen');return;}
  syncStrategyOpen(!currentlyOpen);
 };

 const commandActions=make('div',undefined,'smart-command-actions');
 const search=make('button',words('立即发现','Discover now','今すぐ探す','Jetzt entdecken'),'btn-primary');
 search.type='submit';search.id='live-discover-submit';search.disabled=!ctx.adapter.canWrite('/api/live/search')||discoveryBusy(live);
 saveStrategy.disabled=!ctx.adapter.canWrite('/api/live/strategy')||discoveryBusy(live);
 commandActions.append(resetInput,saveStrategy,strategyToggle,search);
 commandBar.append(commandMain,commandActions);
 form.append(commandBar);
 syncStrategyOpen(liveStrategyOpen);

 const taskNote=make('span',mahTaskText(live.aiTasks));taskNote.id='live-mah-progress-note';
 taskNote.className='smart-active-tasks';
 if(taskNote.textContent)commandMain.append(taskNote);

 const modeBar=make('div',undefined,'smart-mode-row');
 const modes=make('div',undefined,'smart-mode-switch');modes.setAttribute('role','group');modes.setAttribute('aria-label',words('市场策略','Market strategy','市場の選択方法','Marktstrategie'));
 const picker=make('section',undefined,'smart-market-picker');
 picker.id='market-catalog';
 const selection=make('div',undefined,'smart-market-selection');
 const chipsBar=make('div',undefined,'smart-selected-chips');
 const pickerToggle=uiKey(make('button','','smart-picker-toggle'),'market-catalog:toggle');
 pickerToggle.type='button';pickerToggle.setAttribute('aria-controls',picker.id);
 const setPickerOpen=open=>{
  picker.hidden=!open;pickerToggle.setAttribute('aria-expanded',String(open));
  pickerToggle.textContent=open?words('完成','Done','完了','Fertig'):mode==='auto'?'＋ '+words('排除市场','Exclude countries','市場を除外','Märkte ausschließen'):'＋ '+words('添加市场','Select countries','市場を追加','Märkte hinzufügen');
 };
 const modeButtons=[];
 const refreshMode=()=>{
  for(const [value,b]of modeButtons)b.setAttribute('aria-pressed',String(value===mode));
 };
 for(const [value,label]of Object.entries(modeLabels)){
  const b=uiKey(make('button',label),'market-mode:'+value);b.type='button';b.disabled=!ctx.adapter.canWrite();
  b.onclick=()=>{
   if(mode===value)return;
   mode=value;status.textContent='';searchCountry.value='';
   remember();refreshMode();setPickerOpen(false);refreshRows();
  };
  b.onkeydown=e=>{
   const index=modeButtons.findIndex(([,button])=>button===b);
   const offset={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.key];
   if(!offset||e.altKey||e.metaKey||e.ctrlKey)return;
   e.preventDefault();
   const next=modeButtons[(index+offset+modeButtons.length)%modeButtons.length][1];
   next.focus();next.click();
  };
  modeButtons.push([value,b]);modes.append(b);
 }
 modeBar.append(modes);
 selection.append(chipsBar,pickerToggle);
 settings.append(modeBar,selection,picker);
 setPickerOpen(false);
 pickerToggle.onclick=()=>{
  setPickerOpen(picker.hidden);
  if(!picker.hidden){searchCountry.value='';refreshRows();searchCountry.focus()}
 };
 picker.onkeydown=e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation?.();setPickerOpen(false);pickerToggle.focus()}
 };
 const catalog=[...(live.catalog??[])].sort((a,b)=>Number(Boolean(b.language))-Number(Boolean(a.language))||countryName(a.code).localeCompare(countryName(b.code),getLang()));
 const popularCodes=['US','GB','JP','DE','FR','CA','AU','SG','KR'].filter(code=>catalog.some(c=>c.code===code&&c.language));
 const quickBar=make('div',undefined,'smart-quick-markets');
 const quickButtons=[];
 if(popularCodes.length){
  quickBar.append(make('span',words('常用市场','Popular','主要市場','Beliebt'),'smart-quick-label'));
  for(const code of popularCodes){
   const b=make('button',countryName(code),'smart-quick-chip');b.type='button';b.disabled=!ctx.adapter.canWrite();
   b.onclick=()=>updateSelection(code,mode==='auto'?'exclude':'include');
   quickButtons.push([code,b]);quickBar.append(b);
  }
  picker.append(quickBar);
 }
 const searchCountry=make('input');searchCountry.type='search';searchCountry.placeholder=words('搜索国家、地区或代码','Search country, region or code','国・地域・コードで検索','Land, Region oder Code suchen');searchCountry.setAttribute('aria-label',searchCountry.placeholder);picker.append(searchCountry);
 const region=makeModalSelect('',[['',words('按地区批量选择','Select a region','地域で一括選択','Region wählen')],...['Asia','Europe','Americas','Africa','Oceania','Antarctica'].map(code=>[code,regionName(code)])],'',true);region.select.setAttribute('aria-label',words('地区','Region','地域','Region'));
 const bulk=make('div',undefined,'smart-market-tools');bulk.append(region.wrap);
 const limit=()=>mode==='hybrid'?8:12;
 const updateSelection=(code,kind)=>{if(kind==='include'){if(selected.has(code))selected.delete(code);else{if(selected.size>=limit()){refreshRows();status.setAttribute('role','alert');status.textContent=words('所选国家已达上限，请先移除一些国家。','Selection limit reached. Remove a country first.','選択数の上限です。先に国を外してください。','Auswahllimit erreicht. Entfernen Sie zuerst ein Land.');return}selected.add(code);excluded.delete(code)}}else{if(excluded.has(code))excluded.delete(code);else{excluded.add(code);selected.delete(code)}}status.textContent='';remember();refreshRows()};
 for(const [kind,label]of [['include',words('加入地区','Include region','地域を追加','Region hinzufügen')],['exclude',words('排除地区','Exclude region','地域を除外','Region ausschließen')]]){const b=make('button',label,'btn-text');b.type='button';b.setAttribute('data-bulk-kind',kind);b.disabled=!ctx.adapter.canWrite()||(kind==='include'&&mode==='auto');b.onclick=()=>{if(!region.select.value)return;
 const eligible=catalog.filter(c=>c.region===region.select.value&&c.language);
 if(!eligible.length){status.textContent=words('此地区暂无可用新闻版。','No editions available in this region.','この地域に配信版がありません。','Keine Ausgabe in dieser Region.');return}
 const overflow=kind==='include'&&new Set([...selected,...eligible.map(c=>c.code)]).size>limit();
 status.textContent=overflow?words('部分加入，已达本轮市场上限。请核对所选市场。','Only some countries fit. Review your selection.','一部のみ追加しました。選択を確認してください。','Nur teilweise hinzugefügt. Bitte Auswahl prüfen.'):'';
 for(const c of eligible){if(kind==='include'){if(mode!=='auto'&&selected.size<limit()){selected.add(c.code);excluded.delete(c.code)}}else{excluded.add(c.code);selected.delete(c.code)}}remember();refreshRows()};bulk.append(b)}picker.append(bulk);
 const rows=make('div',undefined,'smart-country-list'),rowNodes=[];picker.append(rows);
 function refreshChips(){
  chipsBar.replaceChildren();
  const addChip=(code,kind)=>{
   const name=countryName(code);
   const label=kind==='exclude'?words('排除 ','Exclude ','除外 ','Ohne ')+name:name;
   const chip=uiKey(make('button',undefined,'smart-chip is-'+kind),'market-'+kind+':'+code);
   chip.type='button';chip.disabled=!ctx.adapter.canWrite();
   chip.setAttribute('aria-label',kind==='exclude'?words('取消排除 ','Stop excluding ','除外解除 ','Ausschluss aufheben ')+name:words('移除 ','Remove ','削除 ','Entfernen ')+name);
   if(/^[A-Z]{2}$/.test(code)){
    const flag=make('span',String.fromCodePoint(...[...code].map(c=>0x1f1e6+c.charCodeAt(0)-65)));
    flag.setAttribute('aria-hidden','true');chip.append(flag);
   }
   const remove=make('span','×','smart-chip-remove');remove.setAttribute('aria-hidden','true');
   chip.append(make('span',label),remove);
   chip.onclick=()=>{
    if(chip.isConnected===false||inputKey!==draftOwner(ctx.adapter)||!ctx.adapter.canWrite())return;
    const index=[...chipsBar.children].indexOf(chip);
    updateSelection(code,kind);
    (chipsBar.children[index]??chipsBar.children[index-1]??pickerToggle).focus();
   };
   chipsBar.append(chip);
  };
  if(mode!=='auto')for(const code of selected)addChip(code,'include');
  if(mode!=='manual')for(const code of excluded)addChip(code,'exclude');
 }
 function refreshRows(){
  for(const b of bulk.children){
   const k=b.getAttribute('data-bulk-kind');
   if(k==='include'){b.disabled=!ctx.adapter.canWrite()||mode==='auto';b.hidden=mode==='auto'}
   if(k==='exclude'){b.disabled=!ctx.adapter.canWrite();b.hidden=mode==='manual'}
  }
  for(const [code,b]of quickButtons){
   const active=mode==='auto'?excluded.has(code):selected.has(code);
   b.className='smart-quick-chip'+(active?(mode==='auto'?' is-excluded':' is-selected'):'');
   b.setAttribute('aria-pressed',String(active));
  }
  for(const {c,row,include,exclude,includeWrap,excludeWrap}of rowNodes){
   include.checked=selected.has(c.code);exclude.checked=excluded.has(c.code);
   include.disabled=!ctx.adapter.canWrite()||!c.language||mode==='auto';
   exclude.disabled=!ctx.adapter.canWrite()||!c.language;
   includeWrap.hidden=mode==='auto';
   excludeWrap.hidden=mode==='manual';
   const term=searchCountry.value?.trim().toLocaleLowerCase()??'';
   row.hidden=Boolean(term&&!([countryName(c.code),c.code,regionName(c.region)].join(' ').toLocaleLowerCase().includes(term)));
  }
  refreshChips();
 }
 for(const c of catalog){
  const row=make('div',undefined,'smart-country-row'),name=make('span',countryName(c.code)),include=make('input'),exclude=make('input');
  include.type=exclude.type='checkbox';
  include.setAttribute('aria-label',words('选择 ','Select ','選択 ','Auswählen ')+countryName(c.code));
  exclude.setAttribute('aria-label',words('排除 ','Exclude ','除外 ','Ausschließen ')+countryName(c.code));
  include.onchange=()=>updateSelection(c.code,'include');exclude.onchange=()=>updateSelection(c.code,'exclude');
  row.append(name);
  if(!c.language)row.append(make('small',words('暂无新闻地区配置','News edition unavailable','ニュース地域設定なし','Keine News-Region konfiguriert')));
  const choices=make('span',undefined,'smart-country-choices');
  const includeWrap=make('label');includeWrap.className='smart-choice-include';includeWrap.append(include,words('选择','Include','選択','Wählen'));
  const excludeWrap=make('label');excludeWrap.className='smart-choice-exclude';excludeWrap.append(exclude,words('排除','Exclude','除外','Ausschließen'));
  choices.append(includeWrap,excludeWrap);row.append(choices);rows.append(row);
  rowNodes.push({c,row,include,exclude,includeWrap,excludeWrap});
 }
 searchCountry.oninput=refreshRows;searchCountry.onkeydown=e=>{if(e.key==='Enter')e.preventDefault()};
 const qualityPanel=make('section',undefined,'smart-quality-options');
 const optionsRow=make('div',undefined,'smart-options-row');
 const filterTitle=make('h3',words('筛选与要求','Filters and brief','条件と要望','Filter und Vorgaben'),'smart-filter-title');
 filterTitle.id='discovery-filter-title';
 qualityPanel.setAttribute('aria-labelledby',filterTitle.id);
 optionsRow.append(filterTitle);
 const choices=make('div',undefined,'smart-preferences');
 choices.setAttribute('role','group');
 choices.setAttribute('aria-label',words('渠道筛选偏好','Channel preference','チャネルの選別設定','Kanalauswahl'));
 const preferenceLabels=qualityPreferenceLabels();
 for(const key of preferenceOrder){
  const label=make('label'),box=uiKey(make('input'),'preference:'+key);
  box.type='checkbox';box.checked=preferences.has(key);box.disabled=!ctx.adapter.canWrite();
  box.setAttribute('aria-label',preferenceLabels[key]);
  box.onchange=()=>{
   if(box.checked)preferences.add(key);else preferences.delete(key);
   remember();
  };
  label.append(box,make('span',preferenceLabels[key]));choices.append(label);
 }
 const types=make('div',undefined,'smart-quality-types');types.setAttribute('role','group');types.setAttribute('aria-label',words('渠道类型，留空表示全部','Channel types, leave empty for all','チャネル種別。未選択はすべて','Kanaltypen, leer für alle'));
 for(const [type,label]of Object.entries(channelTypeLabels())){const wrap=make('label',undefined,'smart-type-chip'),box=make('input');box.type='checkbox';box.checked=qualityTypes.has(type);box.disabled=!ctx.adapter.canWrite();box.setAttribute('aria-label',label);box.onchange=()=>{if(box.checked)qualityTypes.add(type);else qualityTypes.delete(type);remember()};wrap.append(box,make('span',label));types.append(wrap)}
 qualityPanel.append(optionsRow,choices,types,brief.wrap);
 settings.append(qualityPanel);
 const payload=()=>({quality:readQuality(),mode,markets:mode==='auto'?[]:[...selected],exclude:[...excluded],brief:brief.input.value.trim(),expectedVersion:live.version});
 const valid=()=>{
  if(mode!=='auto'&&(!selected.size||selected.size>limit())){
   setPickerOpen(true);status.setAttribute('role','alert');
   status.textContent=words('请选择 1 至 N 个国家。','Choose 1 to N countries.','1〜N か国を選択してください。','Bitte 1 bis N Länder auswählen.').replace('N',String(limit()));
   status.focus();return false;
  }
  return form.reportValidity?form.reportValidity():true;
 };
 saveStrategy.onclick=()=>{if(discoveryBusy(ctx.adapter.currentProject().live)||!ctx.adapter.canWrite('/api/live/strategy'))return;if(valid()){remember();execute('strategy',payload(),saveStrategy)}};
 form.onsubmit=e=>{e.preventDefault();if(discoveryBusy(ctx.adapter.currentProject().live)||!ctx.adapter.canWrite('/api/live/search'))return;if(valid()){remember();execute('search',payload(),search)}};

 // Only show a quiet fallback bar if a legacy non-market schedule is still active
 const legacy=live.schedule?.enabled&&live.schedule.timeMode!=='market';
 if(legacy){
  const legacyBar=make('div',undefined,'smart-schedule-legacy');
  legacyBar.append(make('span',words('当前每日发现沿用原时区，请暂停或前往「设置 → 全自动推广」切换为各市场当地时间。','Legacy daily discovery still uses the original time zone. Pause it or switch to market local time in Settings.','旧予定は元のタイムゾーンを使用しています。停止するか設定で切り替えてください。','Alter Tagesplan nutzt noch die bisherige Zeitzone. Pausieren oder in den Einstellungen umstellen.')));
  const pauseLegacy=make('button',words('暂停每日发现','Pause daily discovery','毎日の検索を一時停止','Tägliche Suche pausieren'),'btn-secondary btn-compact');
  pauseLegacy.type='button';pauseLegacy.disabled=!ctx.adapter.canWrite('/api/live/pause');
  pauseLegacy.onclick=()=>execute('pause',{expectedVersion:live.version},pauseLegacy);
  legacyBar.append(pauseLegacy);
  settings.append(legacyBar);
 }
 form.append(settings);
 refreshMode();refreshRows();
 card.append(form,status,progress);
 list.append(card);

 // Card 2: High-frequency Email Drafts & Delivery Workspace (above the full candidate pipeline)
 renderOutreachPanel(ctx,p,list);

 // Card 3: Transparent Candidate Channels Pipeline
 const leadsCard=document.createElement('section');leadsCard.className='task-card live-leads-card';
 const safeLink=(url,label,className='')=>{try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)return document.createTextNode('');const a=document.createElement('a');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=label;if(className)a.className=className;return a}catch{return document.createTextNode('')}};
 const labels={pending:words('待核对','Pending review','未確認','Zu prüfen'),shortlisted:words('已选中','Shortlisted','候補入り','Vorgemerkt'),skipped:words('已跳过','Skipped','スキップ','Übersprungen'),submitted:words('已人工提交','Manually submitted','手動で提出済み','Manuell eingereicht')};
 const leadsBar=document.createElement('div');leadsBar.className='live-leads-bar';
 const count=document.createElement('span');count.className='live-leads-count';
 const marketsOf=c=>(c.markets?.length?c.markets:[c.market]).filter(Boolean);
 const recommended=new Set(live.recommendations??[]),recommendationOrder=new Map((live.recommendations??[]).map((id,index)=>[id,index]));
 const latestSet=hasLatestRun?new Set(live.lastRunCandidateIds):null;
 const latestCount=latestSet?(live.candidates??[]).filter(c=>latestSet.has(c.id)).length:0;
 const hasReadyDraft=c=>Boolean(p.mail?.outreach?.drafts?.some(d=>d.candidateId===c.id&&!d.stale)&&!['skipped','submitted'].includes(c.status)&&!(p.mail?.threads??[]).some(t=>t.candidateId===c.id)&&!(p.mail?.outreach?.jobs??[]).some(j=>j.candidateId===c.id&&['queued','sending','sent','unknown'].includes(j.status)));
 const recommendedCount=(live.candidates??[]).filter(c=>recommended.has(c.id)).length;
 const readyDraftCount=(live.candidates??[]).filter(hasReadyDraft).length;
 const submitted=new Set([...(p.mail?.threads??[]),...(p.mail?.outreach?.jobs??[])].filter(m=>m.status==='sent').map(m=>m.candidateId));
 const wasSubmitted=c=>c.status==='submitted'||submitted.has(c.id);
 const query=leadView.query.trim().toLowerCase();
 const allLeads=(live.candidates??[]).filter(c=>{
  if(leadView.tab==='latest'&&latestSet&&!latestSet.has(c.id))return false;
  if(leadView.tab==='recommended'&&!recommended.has(c.id)||leadView.tab==='drafts'&&!hasReadyDraft(c)||leadView.tab==='submitted'&&!wasSubmitted(c))return false;
  if(liveFilter!=='all'&&c.status!==liveFilter||liveMarketFilter!=='all'&&!marketsOf(c).includes(liveMarketFilter)||liveKindFilter!=='all'&&submissionTarget(c).kind!==liveKindFilter)return false;
  return !query||[c.name,c.url,...marketsOf(c),...marketsOf(c).map(countryName)].some(v=>v?.toLowerCase().includes(query));
 });
  const sortKey=c=>leadView.sort==='score'?c.quality?.score:leadView.sort==='market'?marketsOf(c).map(countryName).join(' / '):c.name;
 if(leadView.sort){
  const collator=new Intl.Collator(getLang(),{numeric:true,sensitivity:'base'});
  allLeads.sort((a,b)=>{
   const x=sortKey(a),y=sortKey(b);
   if(leadView.sort==='score'&&(!Number.isFinite(x)||!Number.isFinite(y)))return Number(Number.isFinite(y))-Number(Number.isFinite(x));
   return leadView.direction*(leadView.sort==='score'?x-y:collator.compare(x,y));
  });
 }else if(leadView.tab==='recommended')allLeads.sort((a,b)=>recommendationOrder.get(a.id)-recommendationOrder.get(b.id));
 else{
  // Smart default order: urgent/reviewable items and highest-fit channels rise to the top; paid/skipped sink to the bottom.
  const minScore=p.automation?.minEditorialScore??75;
  const draftMap=new Map((p.mail?.outreach?.drafts??[]).filter(d=>!d.stale).map(d=>[d.candidateId,d]));
  const threadMap=new Map((p.mail?.threads??[]).map(t=>[t.candidateId,t]));
  const jobMap=new Map((p.mail?.outreach?.jobs??[]).filter(j=>!['cancelled','expired'].includes(j.status)).map(j=>[j.candidateId,j]));
  const pipelineMap=p.mail?.outreach?.campaign?.pipeline??{};
  const indexMap=new Map(allLeads.map((c,i)=>[c.id,i]));
  const tier=c=>{
   const t=threadMap.get(c.id),j=jobMap.get(c.id),d=draftMap.get(c.id),pipe=pipelineMap[c.id];
   if(t?.status==='unknown'||t?.followupStatus==='unknown'||j?.status==='unknown')return 0;
   if(c.status==='skipped'||c.quality?.closed)return 8;
   if(t?.status==='sent'||c.status==='submitted')return 7;
   if(j&&['queued','sending'].includes(j.status))return 2;
   if(pipe?.status==='pending')return 3;
   if(d){
    if(d.kind==='form')return 4;
    const ds=d.review?.editorial?.score;
    return (campaignIssues(d).length||(Number.isFinite(ds)&&ds<minScore))?1:2;
   }
   return c.quality?.fee==='paid'?6:5;
  };
  allLeads.sort((a,b)=>{
   const td=tier(a)-tier(b);if(td)return td;
   const sa=a.quality?.score,sb=b.quality?.score;
   if(Number.isFinite(sa)&&Number.isFinite(sb)&&sa!==sb)return sb-sa;
   if(Number.isFinite(sa)!==Number.isFinite(sb))return Number(Number.isFinite(sb))-Number(Number.isFinite(sa));
   return indexMap.get(a.id)-indexMap.get(b.id);
  });
 }
 const visibleLeads=allLeads.slice(0,liveVisibleLimit);
 count.textContent=words('候选渠道','Channels','候補','Kanäle')+' · '+allLeads.length;
 const quickGroup=make('div',undefined,'live-leads-controls');
 const tabs=make('div',undefined,'lead-tabs');
 const refreshLeads=()=>{liveVisibleLimit=leadsPageSize;ctx.onRenderAll()};
 for(const [id,label,n] of [
  ...(hasLatestRun?[['latest',words('本轮','Latest','今回','Aktuell'),latestCount]]:[]),
  ['recommended',words('推荐','Recommended','おすすめ','Empfohlen'),recommendedCount],
  ['drafts',words('已有稿件','Drafts','原稿あり','Mit Entwurf'),readyDraftCount],
  ['submitted',words('已投稿','Submitted','提出済み','Eingereicht')],
  ['all',hasLatestRun?words('全部历史','All history','すべての履歴','Alle bisher'):words('全部','All','すべて','Alle')]
 ]){
  const tab=uiKey(make('button',label+(n?' · '+n:'')),'lead-tab:'+id);
  tab.type='button';tab.setAttribute('aria-pressed',String(leadView.tab===id));
  tab.onclick=()=>{leadView.tab=id;refreshLeads()};tabs.append(tab);
 }
 const searchLead=uiKey(make('input',undefined,'lead-search'),'lead-search');
 searchLead.type='search';searchLead.placeholder=words('搜索渠道或域名','Search channels or domains','チャネル名・ドメイン','Kanal oder Domain suchen');
 searchLead.setAttribute('aria-label',searchLead.placeholder);searchLead.value=leadView.query;
 const searchChanged=()=>{if(inputKey===draftOwner(ctx.adapter)&&searchLead.isConnected!==false&&leadView.query!==searchLead.value){leadView.query=searchLead.value;refreshLeads()}};
 searchLead.oninput=e=>{if(!e?.isComposing)searchChanged()};searchLead.oncompositionend=searchChanged;
 const countryFilter=makeModalSelect('',[['all',words('全部市场','All markets','すべての市場','Alle Märkte')],...[...new Set((live.candidates??[]).flatMap(marketsOf))].sort().map(code=>[code,countryName(code)])],liveMarketFilter,true);countryFilter.select.setAttribute('aria-label',words('筛选市场','Filter markets','市場で絞り込み','Nach Markt filtern'));countryFilter.select.onchange=()=>{liveMarketFilter=countryFilter.select.value;liveVisibleLimit=leadsPageSize;ctx.onRenderAll()};
 const kindFilter=makeModalSelect('',[['all',words('全部方式','All methods','すべての方法','Alle Wege')],['email',words('邮件投稿','Email','メール','E-Mail')],['form',words('在线表单','Web form','フォーム','Formular')]],liveKindFilter,true);kindFilter.select.setAttribute('aria-label',words('筛选投稿方式','Filter submission method','投稿方法で絞り込み','Nach Einreichungsart filtern'));kindFilter.select.onchange=()=>{liveKindFilter=kindFilter.select.value;liveVisibleLimit=leadsPageSize;ctx.onRenderAll()};
 const filter=makeModalSelect('',[['all',words('全部状态','All statuses','すべて','Alle')],...Object.entries(labels)],liveFilter,true);
 filter.select.setAttribute('aria-label',words('筛选候选','Filter leads','候補を絞り込む','Hinweise filtern'));
 filter.select.onchange=()=>{liveFilter=filter.select.value;liveVisibleLimit=leadsPageSize;ctx.onRenderAll()};
 countryFilter.wrap.hidden=kindFilter.wrap.hidden=filter.wrap.hidden=!totalCandidates;
 const filterCount=[liveMarketFilter,liveKindFilter,liveFilter].filter(v=>v!=='all').length;
 const filterButton=make('button',words('筛选','Filters','絞り込み','Filter')+(filterCount?' · '+filterCount:''),'btn-text lead-filter-toggle');
 filterButton.type='button';filterButton.hidden=!totalCandidates;
 const filters=make('div',undefined,'lead-filter-options');filters.id='lead-filter-options';
 filterButton.setAttribute('aria-controls',filters.id);
 const showFilters=open=>{leadFiltersOpen=open;filters.hidden=!open;filterButton.setAttribute('aria-expanded',String(open))};
 filterButton.onclick=()=>showFilters(!leadFiltersOpen);
 showFilters(leadFiltersOpen);
 const clear=make('button',words('清除筛选','Clear filters','条件をクリア','Filter löschen'),'btn-text');
 clear.type='button';clear.hidden=!filterCount;
 clear.onclick=()=>{liveMarketFilter=liveKindFilter=liveFilter='all';liveVisibleLimit=leadsPageSize;ctx.onRenderAll()};
 filters.append(countryFilter.wrap,kindFilter.wrap,filter.wrap,clear);
 quickGroup.hidden=!totalCandidates;quickGroup.append(tabs,searchLead,filterButton);
 leadsBar.append(count,quickGroup);leadsCard.append(leadsBar,filters);
 if(!totalCandidates)leadsCard.append(make('p',words('点击上方「立即发现」，系统将为你寻找匹配的媒体、社区与收录平台。','Select Discover now to find matching publications, communities, and platforms.','「今すぐ探す」を押すと、製品に合うメディアやコミュニティを探します。','Klicken Sie auf „Jetzt entdecken“, um passende Medien, Communitys und Plattformen zu finden.'),'smart-leads-empty'));
 else if(!allLeads.length){
  const isLatestEmpty=leadView.tab==='latest'&&!query&&!filterCount;
  const emptyText=isLatestEmpty
   ?(progressActive
     ?words('本轮正在发现渠道，新结果将陆续显示…','Discovering channels for this run…','今回のチャネルを検索中です…','Kanäle für diesen Durchlauf werden gesucht…')
     :words('本轮暂未发现新渠道','No channels found in this run','今回は新しいチャネルが見つかりませんでした','In diesem Durchlauf wurden keine neuen Kanäle gefunden'))
   :words('没有符合条件的渠道','No matching channels','該当なし','Keine passenden Kanäle');
  const reset=make('button',isLatestEmpty?words('查看全部历史','Show all history','すべての履歴を見る','Alle bisherigen anzeigen'):words('查看全部渠道','Show all channels','すべて表示','Alle Kanäle anzeigen'),'btn-text');
  reset.type='button';reset.onclick=()=>{leadView=newLeadView('all');clear.onclick()};
  leadsCard.append(make('p',emptyText,'smart-leads-empty'),reset);
 }
 const leadsList=make('div',undefined,'live-leads-list');
 const columns=make('div',undefined,'lead-columns');
 for(const [id,label,cls] of [['name',words('渠道','Channel','チャネル','Kanal'),'lead-identity'],['market',words('市场','Market','市場','Markt'),'lead-country'],['score',words('匹配度','Fit','適合度','Passung'),'lead-fit']]){
  const active=leadView.sort===id;
  const button=uiKey(make('button',label+(active?(leadView.direction===1?' ↑':' ↓'):''),cls),'lead-sort:'+id);
  button.type='button';button.setAttribute('aria-pressed',String(active));
  button.onclick=()=>{leadView.direction=active?-leadView.direction:id==='score'?-1:1;leadView.sort=id;ctx.onRenderAll()};
  columns.append(button);
 }
 columns.append(make('span',words('投稿方式','Method','投稿方法','Einreichung'),'lead-method'),make('span',words('进度','Status','進捗','Status'),'lead-action'));
 leadsList.append(columns);
 for(const c of visibleLeads){let candidatePrepare,candidateEdit;const draftKey=inputKey+'|'+c.id;const cached=candidateDrafts.get(draftKey);
 const submission=submissionTarget(c),isForm=submission.kind==='form';
 const thread=p.mail?.threads?.find(t=>t.candidateId===c.id),job=p.mail?.outreach?.jobs?.find(j=>j.candidateId===c.id&&['queued','sending','unknown','sent'].includes(j.status));
 const batchItem=p.mail?.outreach?.campaign?.batch?.items?.find(i=>i.candidateId===c.id);
 const active=batchItem?.status==='pending'||draftBusy(live,c.id)||Boolean(job&&['queued','sending'].includes(job.status));
 const row=document.createElement('details');row.className='live-candidate';uiKey(row,'live:'+c.id);const summary=document.createElement('summary');row.append(summary);
 renderChannelQuality(row,c.quality,safeLink);

 for(const hit of [c,...(c.observations??[])]){
  if(hit!==c&&hit.market===c.market&&hit.sourceUrl===c.sourceUrl&&hit.query===c.query)continue;
  const source=make('p');
  source.append(safeLink(hit.sourceUrl,hit.title||words('来源报道','Source article','出典記事','Quellartikel')));
  const meta=make('p',[countryName(hit.market),hit.at?new Date(hit.at).toLocaleString():null,hit.query].filter(Boolean).join(' · '));
  row.append(source,meta);
 }
 if(!submission.url&&c.url){
  const terms={GB:'"contact" OR "news tips"',US:'"contact" OR "news tips"',DE:'Kontakt OR Redaktion',FR:'contact OR rédaction',JP:'お問い合わせ OR 情報提供'};
  const q='site:'+new URL(c.url).hostname+' '+(terms[c.market]??terms.GB);
  row.append(safeLink('https://www.google.com/search?'+new URLSearchParams({q}),words('查找该站投稿入口 ↗','Find submission page ↗','投稿先を検索 ↗','Einreichungsseite suchen ↗')));
 }
 const entry=makeModalField(words('已核实投稿入口','Verified submission URL','確認済み投稿先','Geprüfte Einreichungsseite'),'input',cached?.entryUrl??c.entryUrl??(submission.verified?submission.url:''));entry.input.type='url';entry.input.maxLength=1500;row.append(entry.wrap);
 if(c.entryUrl)row.append(safeLink(c.entryUrl,words('打开投稿入口','Open submission page','投稿先を開く','Einreichungsseite öffnen')));
 const draft=makeModalField(words('投稿草稿','Outreach draft','投稿の下書き','Anschreiben'),'textarea',cached?.draft??(c.draft||''));draft.input.maxLength=1500;draft.input.rows=6;row.append(draft.wrap);
 const state=makeModalSelect(words('处理状态','Status','処理状況','Status'),Object.entries(labels),cached?.status??c.status);row.append(state.wrap);
 const rememberDraft=()=>candidateDrafts.set(draftKey,{owner:inputKey,dirty:true,entryUrl:entry.input.value,draft:draft.input.value,status:state.select.value,version:cached?.version??c.version});entry.input.oninput=rememberDraft;draft.input.oninput=rememberDraft;state.select.onchange=rememberDraft;

 const save=uiKey(document.createElement('button'),'save-progress:'+c.id);save.type='button';save.className='btn-secondary';save.textContent=words('保存跟进','Save progress','進捗を保存','Fortschritt speichern');save.disabled=!ctx.adapter.canWrite('/api/live/save',{id:c.id});save.onclick=()=>{if(!entry.input.reportValidity())return;execute('save',{id:c.id,status:state.select.value,draft:draft.input.value,entryUrl:entry.input.value,expectedVersion:candidateDrafts.get(draftKey)?.version??c.version},save)};row.append(save);
 if(!p.mail?.outreach)copyPicker(ctx,row,p,draft.input,marketLanguage(p,c.market));
 if(p.mail?.outreach){
 const targetMarkets=[...new Set([c.market,...(c.markets??[])].filter(Boolean))];
 const previousDraft=p.mail.outreach.drafts?.find(d=>d.candidateId===c.id),savedTarget=draftTargets.get(draftKey);
 const originalTask=live.aiTasks?.find(task=>task.kind==='outreach'&&task.candidateId===c.id&&unfinished.includes(task.status));
 const targetControls=make('div',undefined,'candidate-target-controls');
 const target=makeModalSelect(words('目标市场','Target market','対象市場','Zielmarkt'),targetMarkets.map(code=>[code,countryName(code)]),originalTask?.market??savedTarget?.market??previousDraft?.market??c.market);
 targetControls.append(target.wrap);
 const localeCodes=[...new Set([...(live.catalog??[]).map(item=>item.language).filter(Boolean),'zh-CN','zh-TW','fr-CA','es','pt','ko','en','ja','de'])];
 const language=makeModalSelect(words('稿件语言','Draft language','下書き言語','Entwurfssprache'),[['auto',words('按目标市场自动选择','Use target market language','対象市場の言語','Sprache des Zielmarkts')],...localeCodes.map(code=>[code,languageName(code)])],originalTask?.language??savedTarget?.language??'auto');
 const copyHost=make('div');
 const resolved=make('p',undefined,'draft-language-note');
 uiKey(target.select,'market:'+c.id);uiKey(language.select,'language:'+c.id);
 const updateLanguage=()=>{draftTargets.set(draftKey,{market:target.select.value,language:language.select.value});const code=language.select.value==='auto'?marketLanguage(p,target.select.value):language.select.value;resolved.textContent=countryName(target.select.value)+' · '+(code?languageName(code)+' ('+code+')':words('请选择稿件语言','Choose a draft language','言語を選択','Entwurfssprache wählen'));copyHost.replaceChildren();copyPicker(ctx,copyHost,p,draft.input,code)};
 target.select.onchange=language.select.onchange=updateLanguage;updateLanguage();targetControls.append(language.wrap,resolved);row.append(targetControls,copyHost);const aiDraft=p.mail.outreach.drafts?.find(d=>d.candidateId===c.id),prepare=make('button',aiDraft?words('重新准备稿件','Prepare again','下書きを再作成','Entwurf neu erstellen'):words('准备稿件','Prepare with AI','AI で下書き','Mit KI entwerfen'),'btn-secondary');candidatePrepare=prepare;prepare.type='button';prepare.dataset.outreachPrepare=c.id;prepare.disabled=active||Boolean(job)||!ctx.adapter.canWrite('/api/mail/prepare',{candidateId:c.id})||!p.library?.approved||p.library.approved.sourceVersion!==p.library.site?.version||c.quality?.closed||p.mail.threads?.some(t=>t.candidateId===c.id)||['skipped','submitted'].includes(c.status);if(!p.library?.approved||p.library.approved.sourceVersion!==p.library.site?.version)row.append(make('small',words('请先在产品与素材中确认最新官网档案。','Approve the latest website brief in Product & assets first.','製品と素材で最新の概要を承認してください。','Zuerst das aktuelle Produktprofil bestätigen.')));
 prepare.onclick=async()=>{if(prepare.disabled||active||job||inputKey!==draftOwner(ctx.adapter)||draftBusy(ctx.adapter.currentProject().live,c.id)||!ctx.adapter.canWrite('/api/mail/prepare',{candidateId:c.id}))return;if(candidateDrafts.has(draftKey)||candidateDrafts.has(inputKey+'|outreach:'+c.id))return showToast(words('请先保存渠道更改。','Save lead changes first.','先に変更を保存してください。','Zuerst Änderungen speichern.'));prepare.disabled=true;prepareErrors.delete(draftKey);try{await ctx.adapter.mailAction('prepare',{candidateId:c.id,expectedVersion:c.version,draftVersion:aiDraft?.version??0,language:language.select.value,market:target.select.value});if(inputKey!==draftOwner(ctx.adapter))return;const stayOpen=row.open&&row.isConnected!==false;ctx.onRenderAll();const latest=ctx.adapter.currentProject().mail?.outreach?.drafts?.find(d=>d.candidateId===c.id);if(latest&&stayOpen&&ctx.adapter.state.currentView==='tasks'&&document.getElementById('modal-backdrop').hidden)outreachEdit(ctx,c,latest)}catch(error){if(inputKey!==draftOwner(ctx.adapter))return;prepareErrors.set(draftKey,ctx.adapter.errorText(error));showToast(ctx.adapter.errorText(error));if(row.isConnected!==false)row.append(make('p',ctx.adapter.errorText(error),'candidate-prepare-error'));prepare.disabled=!ctx.adapter.canWrite('/api/mail/prepare',{candidateId:c.id})}};row.append(prepare);if(aiDraft){const edit=make('button',outreachWords.edit(),'btn-text');if(!aiDraft.stale)candidateEdit=edit;edit.type='button';edit.onclick=()=>outreachEdit(ctx,c,aiDraft);row.append(edit)}
 const recordedOutcome=p.mail.outreach.outcomes?.find(o=>o.candidateId===c.id);if(recordedOutcome){const names={pending:words('待确认','Pending','確認待ち','Ausstehend'),published:words('已收录','Published','掲載済み','Veröffentlicht'),rejected:words('已拒绝','Rejected','拒否','Abgelehnt'),bounced:words('已退信','Bounced','バウンス','Unzustellbar')},line=make('p',names[recordedOutcome.status]??recordedOutcome.status);if(recordedOutcome.url)line.append(' · ',safeLink(recordedOutcome.url,words('核对收录','Verify publication','掲載を確認','Veröffentlichung prüfen')));row.append(line)}
 if(recordedOutcome||c.status==='submitted'||p.mail.outreach.jobs?.some(j=>j.candidateId===c.id&&j.status==='sent')){const outcome=make('button',words('记录投稿效果','Record outcome','投稿結果を記録','Ergebnis erfassen'),'btn-text');outcome.type='button';outcome.onclick=()=>outreachOutcome(ctx,p,c);row.append(outcome)}}
 if(p.mail&&!isForm){
  const delivery=p.mail.threads.find(item=>item.candidateId===c.id);
  const button=document.createElement('button');button.className='btn-secondary';button.type='button';
  if(delivery){
   button.textContent=words('查看邮件记录','View conversation','履歴を見る','Verlauf ansehen');
   button.onclick=()=>ctx.openMailThread(c.id);
  }else if(!p.gmail?.connected){
   button.textContent=words('连接 Gmail 发信','Connect Gmail','Gmail を接続','Gmail verbinden');
   button.onclick=()=>ctx.onNavigate('settings');
  }else{
   button.textContent=words('撰写邮件','Compose email','メールを作成','E-Mail verfassen');
   button.disabled=active||Boolean(thread)||Boolean(job)||!ctx.adapter.canWrite()||['skipped','submitted'].includes(c.status);
   button.onclick=()=>{
    if(candidateDrafts.has(draftKey)||candidateDrafts.has(inputKey+'|outreach:'+c.id)){showToast(words('请先保存渠道更改。','Save changes to this lead first.','先に変更を保存してください。','Zuerst Änderungen speichern.'));return}
    composeMail(ctx,p,c,p.mail.outreach?.drafts?.find(d=>d.candidateId===c.id&&!d.stale)?.text??draft.input.value);
   };
  }
  row.append(button);
 }
 let primary;
 const makePrimary=(text,action,disabled=false)=>{const b=make('button',text,'btn-primary candidate-primary');b.type='button';b.disabled=disabled;b.onclick=action;return b};
 if(thread?.status==='unknown'||thread?.followupStatus==='unknown'||job?.status==='unknown')
  primary=makePrimary(words('核实投递结果','Verify delivery','送信結果を確認','Versand prüfen'),()=>ctx.openMailThread?.(c.id));
 else if(active)primary=makePrimary(words('正在处理，请稍候','Processing, please wait','処理中です','Wird verarbeitet'),()=>{},true);
 else if(thread||job)primary=makePrimary(words('查看邮件记录','View email record','メール履歴を見る','E-Mail-Verlauf ansehen'),()=>ctx.openMailThread?.(c.id));
 else if(c.status==='submitted'&&p.mail?.outreach)primary=makePrimary(words('记录投稿效果','Record outcome','投稿結果を記録','Ergebnis erfassen'),()=>outreachOutcome(ctx,p,c));
 else if(c.status==='skipped'||c.quality?.closed)primary=null;
 else if(!profileReady&&p.mail?.outreach)primary=makePrimary(words('核对产品档案','Review product profile','製品情報を確認','Produktprofil prüfen'),()=>ctx.reviewProfile?.());
 else if(candidateEdit)primary=candidateEdit;
 else if(candidatePrepare&&!['skipped','submitted'].includes(c.status)&&!c.quality?.closed)primary=candidatePrepare;
 else primary=save;
 if(primary)primary.className='btn-primary candidate-primary';
 const more=make('details',undefined,'candidate-more');more.append(make('summary',words('渠道资料与更多操作','Channel details and more actions','チャネル情報とその他の操作','Kanaldetails und weitere Aktionen')));
 const readyDraft=p.mail?.outreach?.drafts?.find(d=>d.candidateId===c.id&&(!d.stale||c.status==='submitted'));

 const overview=make('p',[isForm&&submission.verified?words('在线表单投稿','Online form submission','オンラインフォーム','Online-Formular'):submission.kind==='email'?words('邮件投稿','Email submission','メール投稿','E-Mail-Einreichung'):words('投稿方式待核实','Submission method unverified','提出方法は未確認','Einreichungsweg ungeprüft'),languageName(readyDraft?.language??marketLanguage(p,c.market)??'en')].join(' · '),'candidate-submission-note');
 const actions=make('div',undefined,'candidate-submit-actions');
 const prepareError=prepareErrors.get(draftKey)??(batchItem?.status==='failed'?batchItem.error:null);
 if(prepareError&&!readyDraft)actions.append(make('p',prepareError,'candidate-prepare-error'));
 if(isForm&&submission.url&&readyDraft?.kind!=='form')actions.append(safeLink(submission.url,submission.verified?words('前往投稿网站 ↗','Go to submission ↗','投稿サイトへ ↗','Zur Einreichung ↗'):words('查看待核实入口 ↗','Check submission link ↗','投稿先を確認 ↗','Link prüfen ↗'),'btn-secondary btn-compact'));
 if(submission.kind==='unknown'&&submission.url)actions.append(safeLink(submission.url,words('查看待核实入口 ↗','Check submission link ↗','投稿先を確認 ↗','Link prüfen ↗'),'btn-secondary btn-compact'));
 if(readyDraft&&!['skipped','submitted'].includes(c.status)&&!thread&&!job){
  renderFormReview(actions,readyDraft);
  const editorialCheck=make('button',words('独立审稿','Editorial review','独立レビュー','Redaktionelle Prüfung'),'btn-secondary btn-compact');editorialCheck.type='button';
  editorialCheck.disabled=active||readyDraft.stale||candidateDrafts.has(draftKey)||candidateDrafts.has(inputKey+'|outreach:'+c.id)||!ctx.adapter.canWrite('/api/mail/recheck-draft',{candidateId:c.id});
  campaignAction(ctx,editorialCheck,'recheck-draft',{candidateId:c.id,draftVersion:readyDraft.version});actions.append(editorialCheck);
 }
 if(isForm&&readyDraft?.kind==='form'){
  const preview=make('div',undefined,'candidate-draft-preview');preview.append(make('strong',readyDraft.subject),make('p',readyDraft.text));actions.append(preview);
  const formBar=make('div',undefined,'candidate-form-actions');
  const copy=make('button',words('复制投稿内容','Copy submission','投稿内容をコピー','Einreichung kopieren'),'btn-secondary btn-compact');copy.type='button';copy.onclick=async()=>{try{await navigator.clipboard.writeText(readyDraft.subject+'\n\n'+readyDraft.text);showToast(words('已复制','Copied','コピーしました','Kopiert'))}catch{showToast(words('复制失败，请选中文稿复制。','Copy failed. Select the text to copy.','コピーできません。本文を選択してください。','Text zum Kopieren auswählen.'))}};formBar.append(copy);
  if(submission.url)formBar.append(safeLink(submission.url,submission.verified?words('前往投稿网站 ↗','Go to submission ↗','投稿サイトへ ↗','Zur Einreichung ↗'):words('查看待核实入口 ↗','Check submission link ↗','投稿先を確認 ↗','Link prüfen ↗'),'btn-secondary btn-compact'));
  if(!['skipped','submitted'].includes(c.status)&&!thread&&!job){const submitted=make('button',words('标记已提交','Mark submitted','提出済みにする','Als eingereicht markieren'),'btn-primary btn-compact');submitted.type='button';submitted.disabled=active||!ctx.adapter.canWrite('/api/live/save',{id:c.id});submitted.onclick=()=>{if(candidateDrafts.has(draftKey)||candidateDrafts.has(inputKey+'|outreach:'+c.id))return showToast(words('请先保存渠道更改。','Save lead changes first.','先に変更を保存してください。','Zuerst Änderungen speichern.'));execute('save',{id:c.id,status:'submitted',draft:c.draft??'',entryUrl:c.entryUrl??'',expectedVersion:c.version},submitted)};formBar.append(submitted)}
  actions.append(formBar);
 }
 for(const child of [...row.children])if(child!==summary&&child!==primary)more.append(child);

 const identity=make('span',undefined,'lead-identity');
 const icon=make('span',Array.from(c.name.trim())[0]?.toUpperCase()||'·','lead-monogram');
 icon.setAttribute('aria-hidden','true');identity.append(icon,make('span',c.name,'lead-name'));identity.title=c.name;
 const marketText=marketsOf(c).map(countryName).join(' / ');
 const country=make('span',marketText,'lead-country');country.title=marketText;
 const score=Number.isFinite(c.quality?.score)?String(c.quality.score):'—';
 const method=isForm?words('表单','Form','フォーム','Formular'):submission.kind==='email'?words('邮件','Email','メール','E-Mail'):'—';
 const fee=c.quality?.fee==='paid'?words('付费','Paid','有料','Kostenpflichtig'):'';
 const methodCell=make('span',[method,fee].filter(Boolean).join(' · '),'lead-method');
 const pipelineItem=p.mail?.outreach?.campaign?.pipeline?.[c.id];
 const minScore=p.automation?.minEditorialScore??75;
 const draftScore=readyDraft?.review?.editorial?.score;
 let statusLabel=labels[c.status],statusTone='is-neutral',statusAction=null;
 if(thread?.status==='unknown'||thread?.followupStatus==='unknown'||job?.status==='unknown'){
  statusLabel=words('结果待核实','Verify delivery','結果未確認','Prüfen');statusTone='is-warn';
  statusAction=()=>ctx.openMailThread?.(c.id);
 }else if(thread?.status==='sent'){
  statusLabel=words('已发送','Sent','送信済み','Gesendet');statusTone='is-done';
  statusAction=()=>ctx.openMailThread?.(c.id);
 }else if(job&&['queued','sending'].includes(job.status)){
  statusLabel=job.mode==='autopilot'?words('待自动发送','Auto-queued','自動送信待ち','Auto-geplant'):words('已排期投递','Scheduled','送信予約','Geplant');statusTone='is-active';
  if(readyDraft&&!isForm)statusAction=()=>outreachEdit(ctx,c,readyDraft);
 }else if(active||pipelineItem?.status==='pending'){
  statusLabel=pipelineItem?.stage==='review'?words('审稿中','Reviewing','レビュー中','Prüft'):pipelineItem?.stage==='rewrite'?words('自动优化中','Improving','自動改善中','Optimiert'):words('备稿中','Drafting','作成中','Entwirft');statusTone='is-active';
 }else if(c.status==='submitted'){
  statusLabel=words('已人工提交','Submitted','提出済み','Eingereicht');statusTone='is-done';
 }else if(c.status==='skipped'){
  statusLabel=words('已跳过','Skipped','スキップ','Übersprungen');statusTone='is-muted';
 }else if(c.quality?.closed){
  statusLabel=words('已停收','Closed','受付終了','Geschlossen');statusTone='is-muted';
 }else if(readyDraft){
  if(isForm){statusLabel=words('表单就绪','Form ready','フォーム準備完','Formular bereit');statusTone='is-ready';}
  else if(campaignIssues(readyDraft).length||(Number.isFinite(draftScore)&&draftScore<minScore)){
   statusLabel=Number.isFinite(draftScore)?words('需核对 · ','Review · ','要確認 · ','Prüfen · ')+draftScore+words('分','','点',''):words('需人工核对','Needs review','要確認','Prüfen');statusTone='is-warn';
   statusAction=()=>outreachEdit(ctx,c,readyDraft);
  }else{
   statusLabel=Number.isFinite(draftScore)?words('待审阅 · ','Ready · ','確認待ち · ','Bereit · ')+draftScore+words('分','','点',''):words('稿件就绪','Draft ready','準備完了','Bereit');statusTone='is-ready';
   statusAction=()=>outreachEdit(ctx,c,readyDraft);
  }
 }else if(submission.kind==='unknown'&&!c.quality?.email&&Number.isFinite(c.quality?.score)&&c.quality.score>=45){
  statusLabel=words('入口待核实','Entry needed','投稿先未確認','Einstieg offen');statusTone='is-muted';
 }
 const action=uiKey(make(statusAction?'button':'span',statusLabel,'lead-action lead-status-pill '+statusTone+(statusAction?' is-interactive':'')),'lead-action:'+c.id);
 if(statusAction){
  action.type='button';
  action.title=readyDraft&&!isForm?words('点击审阅或修改邮件','Click to review or edit email','クリックしてメールを確認・修正','Klicken zum Prüfen oder Bearbeiten'):statusLabel;
  action.setAttribute('aria-label',c.name+' · '+statusLabel);
  action.onclick=event=>{
   event?.preventDefault?.();event?.stopPropagation?.();
   if(row.isConnected===false||inputKey!==draftOwner(ctx.adapter))return;
   statusAction();
  };
 }
 summary.replaceChildren(identity,country,make('span',score,'lead-fit'),methodCell,action);
 const info=make('div',undefined,'lead-overview');
 if(c.url)info.append(safeLink(c.url,words('访问官网 ↗','Website ↗','公式サイト ↗','Website ↗')));
 if(score!=='—')overview.append(make('span',words('匹配 ','Fit ','適合 ','Eignung ')+score,'smart-quality-score'));
 info.append(overview);
 if(c.quality?.reason)info.append(make('h3',words('推荐理由','Why this channel','おすすめの理由','Empfehlungsgrund')),make('p',c.quality.reason));
 const requirements=[fee,c.quality?.login==='yes'?words('需要登录','Login required','ログインが必要','Anmeldung erforderlich'):'',c.quality?.requirements].filter(Boolean);
 if(requirements.length)info.append(make('h3',words('投稿要求','Submission requirements','投稿要件','Vorgaben')),make('p',requirements.join(' · ')));
 if(readyDraft&&readyDraft.kind!=='form'){
  const preview=make('details',undefined,'candidate-draft-preview');
  preview.append(make('summary',readyDraft.subject||words('查看稿件','Preview','プレビュー','Vorschau')),make('p',readyDraft.text));
  actions.append(preview);
 }
 const drawer=make('section',undefined,'candidate-drawer');drawer.setAttribute('role','region');drawer.setAttribute('aria-label',c.name);
 const close=make('button',words('关闭','Close','閉じる','Schließen'),'btn-text candidate-drawer-close');close.type='button';
 const closeDrawer=()=>{row.open=false;summary.setAttribute('aria-expanded','false');summary.focus()};close.onclick=closeDrawer;
 const heading=make('header',undefined,'candidate-drawer-header');heading.append(make('h2',c.name),close);
 uiKey(summary,'lead-summary:'+c.id);uiKey(drawer,'drawer:'+c.id);uiKey(close,'close:'+c.id);
 uiKey(more,'more:'+c.id);uiKey(more.children[0],'more-toggle:'+c.id);
 uiKey(entry.input,'entry:'+c.id);uiKey(draft.input,'draft:'+c.id);uiKey(state.select,'status:'+c.id);
 if(primary&&primary!==save&&!primary.getAttribute?.('data-ui-key'))uiKey(primary,'candidate-action:'+c.id);
 drawer.append(heading,info,...(primary?[primary]:[]),actions,more);
 row.replaceChildren(summary,drawer);
 summary.setAttribute('aria-expanded','false');
 row.onkeydown=e=>{
  if(row.open&&e.key==='Escape'&&document.getElementById('modal-backdrop')?.hidden!==false){
   e.preventDefault();e.stopPropagation?.();closeDrawer();
  }
 };
 row.ontoggle=()=>{
  summary.setAttribute('aria-expanded',String(row.open));
  if(!row.open||row.isConnected===false||inputKey!==draftOwner(ctx.adapter)||ctx.adapter.state.currentView!=='tasks')return;
  for(const other of leadsList.children)if(other!==row&&other.className==='live-candidate')other.open=false;
  // Keep the panel beside its row even after loading multiple pages.
  if(drawer.style&&drawer.offsetParent===leadsList){
   const top=Math.max(0,Math.min(row.offsetTop-100,leadsList.clientHeight-drawer.offsetHeight));
   drawer.style.top=top+'px';
  }
 };
 leadsList.append(row)}
 if(visibleLeads.length)leadsCard.append(leadsList);
 if(allLeads.length>visibleLeads.length){const more=make('button',words('加载更多','Load more','もっと表示','Mehr laden')+' · '+visibleLeads.length+' / '+allLeads.length,'btn-secondary smart-load-more');more.type='button';more.onclick=()=>{liveVisibleLimit+=leadsPageSize;ctx.onRenderAll()};leadsCard.append(more)}
 list.append(leadsCard);
}

const outreachWords={title:()=>words('邮件稿件与投递','Email drafts and delivery','メール下書きと送信','E-Mail-Entwürfe und Versand'),edit:()=>words('审核稿件','Review draft','下書きを確認','Entwurf prüfen')};
const outreachNode=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
function renderFormReview(container,draft){
 const issues=campaignIssues(draft);
 const box=outreachNode('div');box.className='review-status-group';
 const note=outreachNode('div');
 note.className=issues.length?'review-banner is-error':draft.review?.editorial?'review-banner is-pass':'review-banner is-neutral';
 note.setAttribute('role','status');
 if(issues.length)for(const issue of issues)note.append(outreachNode('p',issue));
 else note.textContent=draft.review?.editorial?words('检查通过','Checks passed','確認済み','Prüfungen bestanden'):words('尚未独立评分','No independent score yet','独立評価は未実施','Noch keine unabhängige Bewertung');
 box.append(note);
 const editorial=draft.review?.checked&&!draft.stale?draft.review?.editorial:null;
 if(editorial){
  const panel=outreachNode('details');panel.className='editorial-review';
  const sum=outreachNode('summary',words('独立审稿','Editorial review','独立レビュー','Redaktionelle Prüfung')+' '+editorial.score+' / 100');
  panel.append(sum);
  const body=outreachNode('div');body.className='editorial-review-body';
  const labels={headline:words('标题','Headline','見出し','Überschrift'),fit:words('渠道匹配','Channel fit','チャネル適合','Kanalpassung'),value:words('读者价值','Reader value','読者価値','Leserwert'),specificity:words('场景与差异','Scenario and distinction','具体性と特徴','Konkretheit'),tone:words('表达与推广感','Tone and promotion','表現と宣伝','Ton und Werbung')};
  for(const [key,label]of Object.entries(labels)){
   const item=editorial.dimensions?.[key];if(!item)continue;
   const row=outreachNode('div');row.className='editorial-dim-row';
   const head=outreachNode('div');head.className='editorial-dim-head';
   head.append(outreachNode('strong',label),outreachNode('span',item.score+' / 20'));
   row.append(head);
   const detail=outreachNode('p',item.reason);detail.className='editorial-dim-reason';row.append(detail);
   if(item.suggestion){const tip=outreachNode('p',item.suggestion);tip.className='editorial-dim-tip';row.append(tip)}
   body.append(row);
  }
  const foot=outreachNode('p',words('评分供改稿参考，提交仍需人工确认。','Scores guide revisions. Submission requires your confirmation.','評価を参考に修正し、提出はご自身で確認してください。','Bewertungen helfen beim Überarbeiten. Bitte bestätigen Sie die Einreichung selbst.'));
  foot.className='editorial-review-foot';
  body.append(foot);panel.append(body);box.append(panel);
 }
 container.append(box);
}
export function openDraftReview(ctx,candidateId){
 const project=ctx.adapter.currentProject();
 const candidate=project.live?.candidates?.find(c=>c.id===candidateId);
 const draft=project.mail?.outreach?.drafts?.find(d=>d.candidateId===candidateId);
 if(candidate&&draft)outreachEdit(ctx,candidate,draft);
}
function outreachEdit(ctx,candidate,draft){
 const isForm=draft.kind==='form';
 const owner=draftOwner(ctx.adapter),key=owner+'|outreach:'+candidate.id;
 openModal(outreachWords.edit(),body=>{
  const form=outreachNode('form'),cached=candidateDrafts.get(key),fields={};form.className='compose-mail draft-editor-modal';body.append(form);
  const meta=outreachNode('div');meta.className='draft-modal-meta';
  meta.append(outreachNode('strong',candidate.name),outreachNode('span',[draft.market?countryName(draft.market):null,languageName(draft.language??'')].filter(Boolean).join(' · ')));
  form.append(meta);
  const fieldsWrap=outreachNode('div');fieldsWrap.className='draft-editor-fields';
  for(const [name,label,type,max]of [['to',words('收件人','Recipient','宛先','Empfänger'),'input',254],['subject',words('主题','Subject','件名','Betreff'),'input',200],['text',words('正文','Message','本文','Nachricht'),'textarea',20000]]){const field=makeModalField(isForm&&name==='subject'?words('产品标题','Product title','製品タイトル','Produkttitel'):isForm&&name==='text'?words('产品介绍','Product description','製品紹介','Produktbeschreibung'):label,type,cached?.values?.[name]??draft[name]??'');if(isForm&&name==='to')field.wrap.hidden=true;field.input.required=name!=='to';field.input.maxLength=max;if(name==='to')field.input.type='email';if(type==='textarea')field.input.rows=7;fields[name]=field.input;fieldsWrap.append(field.wrap)}
  form.append(fieldsWrap);

  const reviewSec=outreachNode('section');reviewSec.className='draft-modal-section';
  renderFormReview(reviewSec,draft);
  if(draft.rationale||draft.quote||draft.sourceUrl){
   const ref=outreachNode('div');ref.className='draft-reference-block';
   if(draft.rationale){
    const rTitle=outreachNode('strong',words('创作依据','Writing rationale','作成の根拠','Begründung'));
    const rBody=outreachNode('p',draft.rationale);
    ref.append(rTitle,rBody);
   }
   if(draft.quote)ref.append(outreachNode('blockquote',draft.quote));
   if(draft.sourceUrl){try{const url=new URL(draft.sourceUrl);if(url.protocol==='https:'&&!url.username&&!url.password){const a=outreachNode('a',words('查看渠道证据 ↗','Channel evidence ↗','チャネルの根拠 ↗','Kanalbeleg ↗'));a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.className='draft-evidence-link';ref.append(a)}}catch{}}
   reviewSec.append(ref);
  }
  form.append(reviewSec);

  const rewriteSec=outreachNode('section');rewriteSec.className='draft-rewrite-box';
  const rewriteHead=outreachNode('div');rewriteHead.className='draft-rewrite-head';
  rewriteHead.append(outreachNode('strong',words('AI 改写','AI revision','AI による修正','KI-Überarbeitung')));
  const rewriteMeta=outreachNode('p',words('改写生成新版本后，需重新审稿。','Revisions create a new version that needs editorial review.','修正すると新しい版が作成され、再レビューが必要です。','Überarbeitungen erstellen eine neue Fassung, die erneut geprüft werden muss.'));
  rewriteMeta.className='draft-rewrite-meta';
  rewriteHead.append(rewriteMeta);
  rewriteSec.append(rewriteHead);

  const revision=makeModalField(words('改写意见','Revision request','修正の希望','Änderungswunsch'),'textarea','');revision.input.maxLength=2000;revision.input.rows=2;
  revision.input.placeholder=words('输入修改方向，例如：按审稿建议优化、只改标题、语气更克制，或补充具体使用场景','Describe what to adjust, e.g., follow review suggestions, revise headline only, or clarify the use case','修正の方向性を入力（例：レビュー提案を反映、見出しのみ変更、落ち着いた表現にする）','Änderungswunsch eingeben, z. B. Vorschläge umsetzen, nur Überschrift ändern oder sachlicher formulieren');
  const rewrite=outreachNode('button',words('按意见改写','Revise with feedback','希望に沿って修正','Mit Feedback überarbeiten'));rewrite.type='button';rewrite.className='btn-secondary btn-compact';
  const firstSave=words('请先保存稿件修改，再按意见改写。','Save draft changes before requesting a revision.','修正を保存してから書き直してください。','Änderungen vor dem Überarbeiten speichern.');
  const note=outreachNode('p');note.className='draft-modal-status';
  const sendNow=!isForm&&!campaignIssues(draft).length&&ctx.adapter.currentProject().gmail?.connected?outreachNode('button',words('审阅无误，去发送','Ready to send','確認済み・送信へ','Bereit zum Senden')):null;
  const recheckNow=!sendNow&&draft.review?.checked!==true&&!draft.stale?outreachNode('button',words('独立审稿','Editorial review','独立レビュー','Redaktionelle Prüfung')):null;
  const save=outreachNode('button',words('保存稿件','Save draft','下書きを保存','Entwurf speichern'));save.type='submit';
  if(sendNow){sendNow.type='button';sendNow.className='btn-primary';sendNow.onclick=()=>{if(!sendNow.disabled)openOutreachReview(ctx,{eligibleIds:new Set([candidate.id])})};}
  const refreshModalOrClose=(toastText)=>{
   ctx.onRenderAll();
   const nextProject=ctx.adapter.currentProject();
   const nextCandidate=nextProject.live?.candidates?.find(c=>c.id===candidate.id)??candidate;
   const nextDraft=nextProject.mail?.outreach?.drafts?.find(d=>d.candidateId===candidate.id);
   if(toastText)showToast(toastText);
   if(nextDraft&&nextDraft.version!==draft.version)outreachEdit(ctx,nextCandidate,nextDraft);
   else closeModal();
  };
  if(recheckNow){
   recheckNow.type='button';recheckNow.className='btn-primary';
   recheckNow.onclick=async()=>{
    updateRewrite();if(recheckNow.disabled||owner!==draftOwner(ctx.adapter))return;
    recheckNow.disabled=rewrite.disabled=save.disabled=true;
    try{
     await ctx.adapter.mailAction('recheck-draft',{candidateId:candidate.id,draftVersion:draft.version});
     if(owner!==draftOwner(ctx.adapter))return;
     refreshModalOrClose(words('独立审稿已完成','Editorial review complete','独立レビューが完了しました','Redaktionelle Prüfung abgeschlossen'));
    }catch(error){if(owner===draftOwner(ctx.adapter))note.textContent=ctx.adapter.errorText(error)}
    finally{if(owner===draftOwner(ctx.adapter)){save.disabled=false;updateRewrite()}}
   };
  }
  const unavailable=()=>{const p=ctx.adapter.currentProject();return ['submitted','skipped'].includes(candidate.status)||draftBusy(p.live??{},candidate.id)||p.mail?.outreach?.jobs?.some(j=>j.candidateId===candidate.id&&!['cancelled','expired'].includes(j.status))||p.mail?.threads?.some(t=>t.candidateId===candidate.id)};
  const updateRewrite=()=>{
   const dirty=candidateDrafts.has(key);
   rewrite.disabled=draft.stale||save.disabled||unavailable()||dirty||!ctx.adapter.canWrite('/api/mail/prepare',{candidateId:candidate.id});
   if(sendNow)sendNow.disabled=draft.stale||save.disabled||unavailable()||dirty;
   if(recheckNow)recheckNow.disabled=draft.stale||save.disabled||unavailable()||dirty||!ctx.adapter.canWrite('/api/mail/recheck-draft',{candidateId:candidate.id});
   save.className=((sendNow||recheckNow)&&!dirty)?'btn-secondary':'btn-primary';
   if(dirty)note.textContent=firstSave;
  };
  const privacyNote=outreachNode('p',words('改写将参考已保存的主题和正文，请勿填写私人信息。','Revisions use the saved subject and message. Please leave out private information.','書き直しには保存済みの件名と本文を使用します。個人情報を入力しないでください。','Die Überarbeitung verwendet den gespeicherten Betreff und Text. Bitte keine privaten Informationen eingeben.'));
  privacyNote.className='draft-rewrite-hint';
  const rewriteBar=outreachNode('div');rewriteBar.className='draft-rewrite-bar';
  rewriteBar.append(privacyNote,rewrite);
  rewriteSec.append(revision.wrap,rewriteBar);
  form.append(rewriteSec);

  const footer=outreachNode('div');footer.className='draft-modal-footer';
  const footerActions=outreachNode('div');footerActions.className='draft-modal-footer-actions';
  footerActions.append(save,...(sendNow?[sendNow]:recheckNow?[recheckNow]:[]));
  footer.append(note,footerActions);
  form.append(footer);
  updateRewrite();
  rewrite.onclick=async()=>{
   updateRewrite();if(rewrite.disabled||owner!==draftOwner(ctx.adapter))return;
   const feedback=revision.input.value;
   rewrite.disabled=save.disabled=true;for(const field of [...Object.values(fields),revision.input])field.disabled=true;
   try{
    await ctx.adapter.mailAction('prepare',{candidateId:candidate.id,expectedVersion:candidate.version,draftVersion:draft.version,language:draft.language,market:draft.market,revisionRequest:feedback.trim()});
    if(owner!==draftOwner(ctx.adapter))return;
    if(!candidateDrafts.has(key)&&revision.input.value===feedback)refreshModalOrClose(words('改写已完成，请查看新版稿件','Revision ready. Review the updated draft.','改稿が完了しました。新しい原稿を確認してください。','Überarbeitung fertig. Aktualisierten Entwurf prüfen.'));
    else note.textContent=words('改写已完成，后续输入已保留。','Revision ready. Your later input is retained.','修正完了。追加の入力は保持しています。','Überarbeitung fertig. Spätere Eingaben bleiben erhalten.');
   }catch(error){if(owner===draftOwner(ctx.adapter))note.textContent=ctx.adapter.errorText(error)}
   finally{if(owner===draftOwner(ctx.adapter)){save.disabled=false;for(const field of [...Object.values(fields),revision.input])field.disabled=false;updateRewrite()}}
  };
  const remember=()=>{candidateDrafts.set(key,{owner,dirty:true,version:cached?.version??draft.version,values:Object.fromEntries(Object.entries(fields).map(([k,n])=>[k,n.value]))});updateRewrite()};for(const field of Object.values(fields))field.oninput=remember;
  form.onsubmit=async e=>{e.preventDefault();if(owner!==draftOwner(ctx.adapter)||save.disabled||!ctx.adapter.canWrite('/api/mail/edit-draft',{candidateId:candidate.id}))return;remember();const submitted=candidateDrafts.get(key);save.disabled=true;updateRewrite();try{await ctx.adapter.mailAction('edit-draft',{candidateId:candidate.id,draftVersion:submitted.version,...submitted.values});if(owner!==draftOwner(ctx.adapter))return;if(candidateDrafts.get(key)===submitted){candidateDrafts.delete(key);refreshModalOrClose(words('稿件已保存，请点击「独立审稿」完成复核','Draft saved. Run Editorial review to verify.','下書きを保存しました。「独立レビュー」で確認してください。','Entwurf gespeichert. Redaktionelle Prüfung starten.'))}else{const latest=ctx.adapter.currentProject().mail?.outreach?.drafts?.find(d=>d.candidateId===candidate.id);if(latest)candidateDrafts.get(key).version=latest.version;note.textContent=words('已保存提交版本，后续编辑仍保留。','Submitted version saved; later edits are retained.','送信した版を保存し、その後の編集は保持しています。','Abgesendete Fassung gespeichert, spätere Änderungen bleiben erhalten.');save.disabled=false}}catch(error){note.textContent=ctx.adapter.errorText(error);save.disabled=false}};
 });
}
export function campaignIssues(draft){
 const issues=[...(draft.review?.issues??[])];
 if(draft.review?.checked!==true)issues.push(words('需要内容检查','Content check required','内容確認が必要','Inhaltsprüfung erforderlich'));
 if(draft.stale)issues.push(words('产品或渠道资料已变化','Product or channel details changed','資料が更新されました','Grundlage geändert'));
 if(draft.kind!=='form'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.to??''))issues.push(words('缺少收件人','Recipient missing','宛先がありません','Empfänger fehlt'));
 return [...new Set(issues)];
}
export function representativeDrafts(drafts,candidates,limit=5){
 const remaining=[...drafts],selected=[],seen=new Set();
 const tokens=d=>new Set((d.subject+' '+d.text).toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]);
 const vocabulary=new Map(drafts.map(d=>[d,tokens(d)]));
 const novelty=d=>{
  const words=vocabulary.get(d);
  return selected.reduce((min,other)=>{
   const known=vocabulary.get(other);
   const common=[...words].filter(w=>known.has(w)).length;
   return Math.min(min,1-common/Math.max(1,known.size+words.size-common));
  },1);
 };
 const keys=d=>{const c=candidates.find(c=>c.id===d.candidateId);return [d.market??c?.market,d.language,c?.quality?.type??c?.type??c?.channel].map((v,i)=>i+':'+(v??''))};
 while(remaining.length&&selected.length<limit){
  let best=0,score=-1;
  remaining.forEach((d,i)=>{const n=keys(d).filter(k=>!seen.has(k)).length+novelty(d)*0.5;if(n>score){best=i;score=n}});
  const draft=remaining.splice(best,1)[0];selected.push(draft);keys(draft).forEach(k=>seen.add(k));
 }
 return selected;
}
export function campaignDraftGroups(drafts,candidates){
 const groups=new Map();
 for(const draft of drafts){
  const candidate=candidates.find(c=>c.id===draft.candidateId);
  const market=draft.market??candidate?.market??'',language=draft.language??'',type=candidate?.quality?.type??candidate?.type??candidate?.channel??'';
  const key=JSON.stringify([market,language,type]);
  if(!groups.has(key))groups.set(key,{key,market,language,type,drafts:[]});
  groups.get(key).drafts.push(draft);
 }
 return [...groups.values()].map(group=>({...group,representative:representativeDrafts(group.drafts,candidates,1)[0]}));
}
function campaignGroupLabel(group){
 return [group.market?countryName(group.market):words('市场待核实','Market unverified','市場未確認','Markt ungeprüft'),group.language?languageName(group.language):words('语言待核实','Language unverified','言語未確認','Sprache ungeprüft'),channelTypeLabels()[group.type]??words('其他渠道','Other channels','その他のチャネル','Weitere Kanäle')].join(' · ');
}
function campaignAction(ctx,button,action,body,done){
 const owner=draftOwner(ctx.adapter);
 button.onclick=async()=>{
  const request=typeof body==='function'?body():body;
  if(button.disabled||owner!==draftOwner(ctx.adapter)||!ctx.adapter.canWrite('/api/mail/'+action,request))return;
  button.disabled=true;
  try{await ctx.adapter.mailAction(action,request);if(owner===draftOwner(ctx.adapter)){ctx.onRenderAll();done?.()}}
  catch(e){if(owner===draftOwner(ctx.adapter))showToast(ctx.adapter.errorText(e))}
  finally{if(owner===draftOwner(ctx.adapter))button.disabled=false}
 };
}
function emailDrafts(state){return (state.drafts??[]).filter(d=>d.kind!=='form')}
export function currentCampaignDrafts(project){
 const state=project.mail?.outreach??{},batch=state.campaign?.batch;
 const ids=batch?new Set((batch.items??[]).map(i=>i.candidateId)):null;
 return emailDrafts(state).filter(d=>{
  const c=project.live?.candidates?.find(c=>c.id===d.candidateId);
  return (!ids||ids.has(d.candidateId))&&c&&!c.quality?.closed&&!['submitted','skipped'].includes(c.status)&&
   !(project.mail?.threads??[]).some(t=>t.candidateId===d.candidateId)&&
   !(state.jobs??[]).some(j=>j.candidateId===d.candidateId&&['queued','sending','sent','unknown'].includes(j.status));
 });
}
export function openCampaignSamples(ctx,showAll=false,filter=null){
 const project=ctx.adapter.currentProject(),state=project.mail?.outreach??{},owner=draftOwner(ctx.adapter);
 const pool=showAll?emailDrafts(state):currentCampaignDrafts(project);
 const filtered=filter==='issues'?pool.filter(d=>campaignIssues(d).length):typeof filter==='function'?pool.filter(filter):pool;
 const drafts=showAll||filter?filtered:campaignDraftGroups(filtered,project.live?.candidates??[]).map(group=>group.representative);
 openModal(showAll?words('全部邮件','All messages','すべてのメール','Alle Nachrichten'):filter==='issues'?words('只看异常','View exceptions','例外のみ表示','Nur Ausnahmen ansehen'):typeof filter==='function'?words('查看本组邮件','View messages in this group','このグループのメール','Nachrichten dieser Gruppe ansehen'):words('代表邮件预览','Representative messages','代表メール','Repräsentative Nachrichten'),body=>{
  let index=0;
  const render=()=>{
   if(owner!==draftOwner(ctx.adapter))return;
   body.replaceChildren();
   if(!drafts.length){body.append(outreachNode('p',words('尚无邮件稿件','No email drafts yet','下書きはありません','Noch keine Entwürfe')));return}
   const d=drafts[index],c=project.live?.candidates?.find(c=>c.id===d.candidateId);
   const wrap=outreachNode('div');wrap.className='sample-modal';
   const header=outreachNode('div');header.className='sample-modal-header';
   const meta=outreachNode('div');meta.className='sample-modal-meta';
   meta.append(outreachNode('strong',(index+1)+' / '+drafts.length+' · '+(c?.name??d.candidateId)),outreachNode('span',[d.market?countryName(d.market):null,languageName(d.language??'en')].filter(Boolean).join(' · ')));
   const pager=outreachNode('div');pager.className='sample-modal-pager';
   const prev=outreachNode('button',words('上一封','Previous','前へ','Zurück'));prev.type='button';prev.className='btn-secondary btn-compact';prev.disabled=index===0;prev.onclick=()=>{index--;render()};
   const next=outreachNode('button',words('下一封','Next','次へ','Weiter'));next.type='button';next.className='btn-secondary btn-compact';next.disabled=index===drafts.length-1;next.onclick=()=>{index++;render()};
   if(drafts.length>1){pager.append(prev,next);header.append(meta,pager)}else header.append(meta);
   wrap.append(header);

   const sampleHint=outreachNode('p',words('抽样用于了解整体表达，不代表你已逐封审核。','Samples illustrate the writing; they do not constitute individual review.','サンプルは全件確認を意味しません。','Stichproben ersetzen keine Einzelprüfung.'));
   sampleHint.className='sample-modal-hint';
   if(!showAll)wrap.append(sampleHint);

   const emailCard=outreachNode('article');emailCard.className='sample-email-card';
   const subj=outreachNode('strong',d.subject);subj.className='sample-email-subject';
   const pre=outreachNode('pre',d.text);pre.className='sample-email-body';
   emailCard.append(subj,pre);
   const translated=state.campaign?.translations?.find(x=>x.candidateId===d.candidateId&&x.version===d.version);
   const transHost=outreachNode('div');transHost.className='sample-translation-host';
   if(translated){
    const tb=outreachNode('div');tb.className='campaign-translation';
    tb.append(outreachNode('strong',words('中文翻译，仅供阅读','Chinese translation for reference','中国語訳（参考）','Chinesische Übersetzung zur Orientierung')),outreachNode('p',translated.subject),outreachNode('pre',translated.text));
    transHost.append(tb);
   }
   emailCard.append(transHost);
   wrap.append(emailCard);

   const issues=campaignIssues(d);
   renderFormReview(wrap,d);
   if(d.rationale){
    const ref=outreachNode('div');ref.className='draft-reference-block';
    ref.append(outreachNode('strong',words('创作依据','Writing rationale','作成の根拠','Begründung')),outreachNode('p',d.rationale));
    wrap.append(ref);
   }

   const rewriteSec=outreachNode('section');rewriteSec.className='draft-rewrite-box';
   if(candidateDrafts.has(owner+'|outreach:'+d.candidateId)){
    const dirtyWarn=outreachNode('p',words('请先保存稿件修改，再按意见改写。','Save draft changes before requesting a revision.','修正を保存してから書き直してください。','Änderungen vor dem Überarbeiten speichern.'));
    dirtyWarn.className='draft-modal-status';rewriteSec.append(dirtyWarn);
   }
   const revisionLabel=outreachNode('label',words('改写意见','Revision request','修正の希望','Änderungswunsch'));revisionLabel.className='modal-field';
   const revision=outreachNode('textarea');revision.maxLength=2000;revision.rows=2;
   revision.placeholder=words('输入修改方向后点击右侧重新生成（可留空直接重写）','Describe adjustments then click Regenerate','修正の希望を入力して再生成','Anpassungen eingeben und neu erstellen');
   revisionLabel.append(revision);
   const regenerate=outreachNode('button',words('重新生成','Regenerate','再生成','Neu erstellen'));regenerate.type='button';regenerate.className='btn-secondary btn-compact';
   regenerate.disabled=candidateDrafts.has(owner+'|outreach:'+d.candidateId)||!c||draftBusy(project.live,c.id)||!ctx.adapter.canWrite('/api/mail/prepare',{candidateId:d.candidateId});
   campaignAction(ctx,regenerate,'prepare',()=>({candidateId:d.candidateId,expectedVersion:c?.version,draftVersion:d.version,language:d.language,market:d.market,...(revision.value?.trim()?{revisionRequest:revision.value.trim()}:{})}),()=>closeModal());
   const privacyNote=outreachNode('p',words('改写将参考已保存的主题和正文，请勿填写私人信息。','Revisions use the saved subject and message. Please leave out private information.','書き直しには保存済みの件名と本文を使用します。個人情報を入力しないでください。','Die Überarbeitung verwendet den gespeicherten Betreff und Text. Bitte keine privaten Informationen eingeben.'));
   privacyNote.className='draft-rewrite-hint';
   const rewriteBar=outreachNode('div');rewriteBar.className='draft-rewrite-bar';
   rewriteBar.append(privacyNote,regenerate);
   rewriteSec.append(revisionLabel,rewriteBar);
   wrap.append(rewriteSec);

   const footer=outreachNode('div');footer.className='sample-modal-footer';
   const utilGroup=outreachNode('div');utilGroup.className='sample-modal-utils';
   if(!translated){
    const translate=outreachNode('button',words('查看中文翻译','View Chinese translation','中国語訳を表示','Chinesische Übersetzung'));translate.type='button';translate.className='btn-secondary btn-compact';
    translate.disabled=state.campaign?.tasks?.some(t=>t.kind==='translate'&&t.candidateId===d.candidateId&&t.version===d.version&&t.status==='pending');
    const request={candidateId:d.candidateId,version:d.version};
    campaignAction(ctx,translate,'translate',request,()=>{
     translate.disabled=true;
     const poll=async()=>{
      if(owner!==draftOwner(ctx.adapter)||transHost.isConnected===false||document.getElementById('modal-backdrop').hidden)return;
      try{
       const result=await ctx.adapter.readTranslation(request);
       if(owner!==draftOwner(ctx.adapter)||transHost.isConnected===false||document.getElementById('modal-backdrop').hidden)return;
       if(result.status==='done'){const tb=outreachNode('div');tb.className='campaign-translation';tb.append(outreachNode('strong',words('中文翻译，仅供阅读','Chinese translation for reference','中国語訳（参考）','Chinesische Übersetzung zur Orientierung')),outreachNode('p',result.subject),outreachNode('pre',result.text));transHost.replaceChildren(tb);return}
       if(result.status==='failed'){transHost.textContent=words('翻译未完成，请重试','Translation incomplete. Try again.','翻訳未完了。再試行してください。','Übersetzung unvollständig. Erneut versuchen.');translate.disabled=false;return}
      }catch{translate.disabled=false;return}
      setTimeout(poll,2000);
     };void poll();
    });
    utilGroup.append(translate);
   }
   const recheck=outreachNode('button',words('独立审稿','Editorial review','独立レビュー','Redaktionelle Prüfung'));recheck.type='button';recheck.className='btn-secondary btn-compact';
   recheck.disabled=d.stale||!c||draftBusy(project.live,d.candidateId)||candidateDrafts.has(owner+'|outreach:'+d.candidateId)||state.jobs?.some(j=>j.candidateId===d.candidateId&&!['cancelled','expired'].includes(j.status))||project.mail?.threads?.some(t=>t.candidateId===d.candidateId);
   campaignAction(ctx,recheck,'recheck-draft',{candidateId:d.candidateId,draftVersion:d.version},()=>closeModal());
   utilGroup.append(recheck);
   if(issues.length&&c){
    const skip=outreachNode('button',words('跳过渠道','Skip channel','チャネルをスキップ','Kanal überspringen'));skip.type='button';skip.className='btn-text btn-compact';
    skip.disabled=!ctx.adapter.canWrite('/api/live/save',{id:c.id})||hasCandidateDrafts(ctx.adapter);
    skip.onclick=async()=>{
     if(skip.disabled||owner!==draftOwner(ctx.adapter))return;
     skip.disabled=true;
     try{await ctx.adapter.liveAction('save',{id:c.id,status:'skipped',draft:c.draft??'',entryUrl:c.entryUrl??'',expectedVersion:c.version});if(owner===draftOwner(ctx.adapter)){closeModal();ctx.onRenderAll()}}catch(e){showToast(ctx.adapter.errorText(e));skip.disabled=false}
    };
    utilGroup.append(skip);
   }
   const edit=outreachNode('button',outreachWords.edit());edit.type='button';edit.className='btn-primary';edit.disabled=!c||d.stale;edit.onclick=()=>outreachEdit(ctx,c,d);
   footer.append(utilGroup,edit);
   wrap.append(footer);
   body.append(wrap);
  };render();
 });
}
function renderCampaignReview(ctx,project,panel,headActions){
 const state=project.mail.outreach,campaign=state.campaign;if(!campaign)return;
 if(!campaign.batch&&!emailDrafts(state).length&&!project.live?.candidates?.length)return;
 const drafts=currentCampaignDrafts(project),good=drafts.filter(d=>!campaignIssues(d).length),groups=campaignDraftGroups(good,project.live?.candidates??[]);
 const allActiveEmails=emailDrafts(state).filter(d=>{
  const c=project.live?.candidates?.find(c=>c.id===d.candidateId);
  return c&&!c.quality?.closed&&!['submitted','skipped'].includes(c.status)&&
   !(project.mail?.threads??[]).some(t=>t.candidateId===d.candidateId)&&
   !(state.jobs??[]).some(j=>j.candidateId===d.candidateId&&['queued','sending','sent','unknown'].includes(j.status));
 });
 const allActiveGood=allActiveEmails.filter(d=>!campaignIssues(d).length);
 const makePrepareBtn=(className='btn-secondary')=>{
  const b=outreachNode('button',words('批量准备稿件','Prepare drafts in batch','原稿を一括作成','Entwürfe gesammelt erstellen'));
  b.type='button';b.className=className;
  b.disabled=!project.library?.approved||project.library.approved.sourceVersion!==project.library.site?.version||campaign.writing||campaign.batch?.items?.some(i=>i.status==='pending')||!ctx.adapter.canWrite('/api/mail/campaign')||hasCandidateDrafts(ctx.adapter);
  campaignAction(ctx,b,'campaign',{profileId:project.library?.approved?.id,version:campaign.preferences.version});
  return b;
 };
 if(!drafts.length&&!allActiveEmails.length&&!emailDrafts(state).length&&!campaign.batch){
  if(headActions)headActions.prepend(makePrepareBtn('btn-secondary btn-compact'));
  return;
 }
 const wrap=outreachNode('section');wrap.className='campaign-preview';panel.append(wrap);
 const summaryPool=allActiveEmails.length?allActiveEmails:drafts;
 const summaryGood=allActiveEmails.length?allActiveGood:good;
 if(summaryPool.length){
  const head=outreachNode('div');head.className='campaign-preview-head';
  head.append(outreachNode('span',words(`已准备 ${summaryPool.length} 封邮件 · ${summaryGood.length} 封达标可发 · ${summaryPool.length-summaryGood.length} 封需核对`,`${summaryPool.length} email drafts · ${summaryGood.length} ready to send · ${summaryPool.length-summaryGood.length} need review`,`メール原稿 ${summaryPool.length} 通・送信可 ${summaryGood.length} 通・要確認 ${summaryPool.length-summaryGood.length} 通`,`${summaryPool.length} E-Mail-Entwürfe · ${summaryGood.length} versandbereit · ${summaryPool.length-summaryGood.length} zu prüfen`)));
  wrap.append(head);
 }
 for(const group of groups){
  const sample=outreachNode('details');sample.className='campaign-sample';
  const d=group.representative,candidate=project.live?.candidates?.find(c=>c.id===d.candidateId);
  sample.append(outreachNode('summary',campaignGroupLabel(group)+' · '+group.drafts.length));
  sample.append(outreachNode('p',candidate?.name??d.candidateId));
  const subject=outreachNode('strong',d.subject),message=outreachNode('pre',d.text);
  if(d.language){subject.setAttribute('lang',d.language);message.setAttribute('lang',d.language)}
  sample.append(subject,message);
  const all=outreachNode('button',words('查看本组邮件','View messages in this group','このグループのメール','Nachrichten dieser Gruppe ansehen')+' · '+group.drafts.length);
  all.type='button';all.className='btn-text';
  const ids=new Set(group.drafts.map(d=>d.candidateId));
  all.onclick=()=>openCampaignSamples(ctx,false,d=>ids.has(d.candidateId));sample.append(all);wrap.append(sample);
 }
 if(campaign.batch){
  const items=campaign.batch.items??[];
  wrap.append(outreachNode('p',words('本批写稿进度','Batch writing progress','一括作成の進捗','Fortschritt der Stapelerstellung')+' '+items.filter(i=>i.status==='done').length+' / '+items.length));
  for(const item of items.filter(i=>i.status==='failed'))wrap.append(outreachNode('p',(project.live?.candidates?.find(c=>c.id===item.candidateId)?.name??item.candidateId)+' · '+(item.error??words('准备未完成','Preparation incomplete','作成未完了','Erstellung unvollständig'))));
 }
 const actions=outreachNode('div');actions.className='campaign-actions';wrap.append(actions);
 const add=(label,fn,className='btn-secondary btn-compact')=>{const b=outreachNode('button',label);b.type='button';b.className=className;b.onclick=fn;actions.append(b);return b};
 if(summaryPool.length||emailDrafts(state).length){
  const all=add(words('查看全部邮件','View all messages','すべてのメール','Alle Nachrichten ansehen'),()=>openCampaignSamples(ctx,true),'btn-secondary btn-compact');all.disabled=!emailDrafts(state).length;
  const issues=add(words('只看异常','View exceptions','例外のみ表示','Nur Ausnahmen ansehen'),()=>openCampaignSamples(ctx,allActiveEmails.length>drafts.length,'issues'),'btn-secondary btn-compact');issues.disabled=!summaryPool.some(d=>campaignIssues(d).length);
 }
 actions.append(makePrepareBtn('btn-text btn-compact'));
}

export function openOutreachReview(ctx,{eligibleIds}={}){
 const project=ctx.adapter.currentProject(),owner=draftOwner(ctx.adapter),outreach=project.mail?.outreach??{};
 openModal(outreachWords.title(),body=>{
  const form=outreachNode('form');form.className='compose-mail outreach-review-modal';body.append(form);
  const knownSender=project.mail?.sender||project.mail?.account||'';
  const senderBar=outreachNode('div');senderBar.className='outreach-sender-bar';
  senderBar.append(outreachNode('strong',words('发件人','From','送信者','Von')+' · '+(knownSender||words('发送时核实已连接的 Gmail 账号','Verified Gmail account on send','送信時に接続済み Gmail を確認','Verbundenes Gmail-Konto beim Versand'))));
  form.append(senderBar);
  deliveryBoundary(ctx,project,form);
  const individual=outreach.campaign?.preferences?.mode==='individual';
  const choices=[];
  if(!emailDrafts(outreach).length){
   form.append(outreachNode('p',words('尚无邮件稿件','No email drafts yet','下書きはありません','Noch keine Entwürfe')));
   return;
  }
  const cardsList=outreachNode('div');cardsList.className='outreach-review-list';
  for(const draft of emailDrafts(outreach)){
   const candidate=project.live?.candidates?.find(c=>c.id===draft.candidateId),row=outreachNode('section');row.className='outreach-review-item';
   const head=outreachNode('div');head.className='outreach-review-head';
   const label=outreachNode('label');label.className='outreach-review-check';
   const box=outreachNode('input');box.type='checkbox';
   const used=outreach.jobs?.some(j=>j.candidateId===draft.candidateId&&j.version===draft.version);
   box.disabled=used||campaignIssues(draft).length>0||!draft.to||draft.stale||!candidate||candidate.quality?.closed||['submitted','skipped'].includes(candidate.status)||project.mail.threads?.some(t=>t.candidateId===draft.candidateId)||!ctx.adapter.canWrite()||hasCandidateDrafts(ctx.adapter);
   box.checked=Boolean(eligibleIds?.has(draft.candidateId))&&!box.disabled;
   const titleMeta=outreachNode('span');titleMeta.className='outreach-review-title-meta';
   titleMeta.append(outreachNode('strong',candidate?.name??draft.candidateId));
   const localeMeta=[draft.market?countryName(draft.market):null,draft.language?languageName(draft.language):null].filter(Boolean).join(' · ');
   if(localeMeta)titleMeta.append(outreachNode('span',localeMeta));
   label.append(box,titleMeta);
   const edit=outreachNode('button',outreachWords.edit());edit.type='button';edit.className='btn-secondary btn-compact';edit.disabled=!candidate||!ctx.adapter.canWrite('/api/mail/edit-draft',{candidateId:draft.candidateId});edit.onclick=()=>outreachEdit(ctx,candidate,draft);
   head.append(label,edit);
   row.append(head);
   const toLine=outreachNode('p',words('收件人','Recipient','宛先','Empfänger')+' · '+(draft.to||'—'));toLine.className='outreach-review-to';
   const subjLine=outreachNode('p',draft.subject);subjLine.className='outreach-review-subject';
   const bodyLine=outreachNode('p',draft.text);bodyLine.className='outreach-review-body';
   row.append(toLine,subjLine,bodyLine);
   const itemIssues=campaignIssues(draft);
   if(itemIssues.length||used||draft.stale){
    const warn=outreachNode('div');warn.className='review-banner is-error';
    for(const issue of itemIssues)warn.append(outreachNode('p',issue));
    if(used)warn.append(outreachNode('p',words('此版本已有投递记录。撤销或过期后，请重新保存再授权。','Version already used. Save a new revision after cancellation or expiry.','使用済みの版です。取消・期限切れ後は再保存してください。','Bereits verwendet. Nach Widerruf oder Ablauf neu speichern.')));
    if(draft.stale)warn.append(outreachNode('p',words('依据已变化，请重新准备稿件。','Sources changed. Prepare a new draft.','根拠が変わりました。下書きを再作成してください。','Grundlage geändert. Neuen Entwurf vorbereiten.')));
    row.append(warn);
   }
   cardsList.append(row);choices.push({box,draft});
  }
  form.append(cardsList);
  const sendPanel=outreachNode('div');sendPanel.className='outreach-send-panel';
  const mode=makeModalSelect(words('投递方式','Delivery mode','送信方法','Versandart'),[['batch',words('立即批量投递','Send selected now','選択分を今すぐ送信','Auswahl jetzt senden')],['auto',words('指定时间投递','Schedule selected','時刻を指定して送信','Zeitgesteuert senden')]],'batch');sendPanel.append(mode.wrap);
  const dueLabel=words('各目标市场的当地投递时间','Delivery time in each target market','各対象市場の現地送信時刻','Lokale Versandzeit je Zielmarkt');
  const due=makeModalField(dueLabel,'input','');due.input.type='time';enhanceTimeInput(due.input,{labelText:dueLabel});due.wrap.hidden=true;sendPanel.append(due.wrap);
  const preview=outreachNode('div');preview.className='delivery-time-preview';preview.hidden=true;sendPanel.append(preview);
  let locked=[],previewValid=false;
  const updatePreview=()=>{
   confirm.checked=false;locked=[];previewValid=false;preview.replaceChildren();
   preview.hidden=due.wrap.hidden=mode.select.value!=='auto';due.input.required=mode.select.value==='auto';
   if(mode.select.value!=='auto')return;
   const now=new Date();
   for(const choice of choices.filter(c=>c.box.checked&&!c.box.disabled)){
    const candidate=project.live?.candidates?.find(c=>c.id===choice.draft.candidateId);
    const market=choice.draft.market??candidate?.market,zone=market?marketZone(market,candidate):null;
    let planned;
    try{if(!zone)throw Error();planned=nextMarketTime(now,due.input.value,zone);if(Date.parse(planned)>+now+86400000)throw Error()}catch{
     preview.append(outreachNode('p',(candidate?.name??choice.draft.candidateId)+' · '+words('无法确定未来 24 小时内的当地投递时间，请核对市场和时间。','Cannot determine a local time within 24 hours. Check market and time.','24時間以内の現地時刻を確定できません。市場と時刻を確認してください。','Keine lokale Zeit innerhalb 24 Stunden bestimmbar. Markt und Zeit prüfen.')));return;
    }
    locked.push({candidateId:choice.draft.candidateId,version:choice.draft.version,due:planned,zone});
    const timing=outreachNode('details');
    timing.append(outreachNode('summary',(candidate?.name??choice.draft.candidateId)+' · '+countryName(market)+' · '+new Intl.DateTimeFormat(getLang(),{timeZone:zone,dateStyle:'medium',timeStyle:'short'}).format(new Date(planned))+' · '+zone),outreachNode('small','UTC '+planned));
    preview.append(timing);
   }
   previewValid=locked.length>0;
   preview.append(outreachNode('p',words('已考虑夏令时。遇到跳时或重复时刻，请核对预览。确认后若预览过期，需重新核对。','Times follow local time zones and daylight saving rules. Review missing or repeated times. An expired preview requires a new review.','現地のタイムゾーンと夏時間で計算します。欠落・重複時刻を確認してください。期限切れ時は再確認が必要です。','Zeiten berücksichtigen Ortszeit und Sommerzeit. Fehlende oder doppelte Zeiten prüfen. Abgelaufene Vorschau erneut bestätigen.')));
  };
  mode.select.onchange=updatePreview;
  const scopeNote=outreachNode('p',individual
   ?words('逐封审核模式：每次仅授权发送一封邮件。','Individual review mode: authorizes one message at a time.','個別確認では1通ずつ許可します。','Einzelprüfung: erlaubt jeweils eine Nachricht.')
   :words('每次最多选择 10 封邮件；定时投递仅支持已核验的免费编辑邮箱，授权在计划时间后 1 小时失效。','Select up to 10 messages per batch. Scheduled delivery requires verified free editorial addresses and expires one hour after the scheduled time.','1回につき最大10通。予約送信は確認済みの無料編集部メールのみで、指定時刻の1時間後に権限が失効します。','Bis zu 10 Nachrichten pro Stapel. Geplanter Versand erfordert geprüfte kostenlose Redaktionsadressen und endet 1 Stunde nach dem Termin.'));
  scopeNote.className='outreach-scope-note';
  sendPanel.append(scopeNote);
  const agreement=outreachNode('label');agreement.className='outreach-consent-box';
  const confirm=outreachNode('input');confirm.type='checkbox';confirm.required=true;
  agreement.append(confirm,outreachNode('span',words('我已核对本次所选邮件的范围、发件人、收件人及内容，授权真实发送所选版本。','I reviewed the selected scope, sender, recipients and content and authorize real delivery of these versions.','各メールの送信者・宛先・件名・本文・投稿要件を確認し、選択した版の実際の送信を許可します。','Ich habe Absender, Empfänger, Betreff, Inhalt und Vorgaben jeder Auswahl geprüft und erlaube den tatsächlichen Versand dieser Fassungen.')));
  sendPanel.append(agreement);
  form.append(sendPanel);
  const footer=outreachNode('div');footer.className='draft-modal-footer';
  const status=outreachNode('p');status.className='draft-modal-status';
  const submit=outreachNode('button',words('授权所选邮件投递','Authorize selected delivery','選択した送信を許可','Ausgewählten Versand freigeben'));submit.type='submit';submit.className='btn-primary';submit.disabled=!ctx.adapter.canWrite()||!project.gmail?.connected;
  footer.append(status,submit);
  form.append(footer);
  due.input.oninput=updatePreview;
  for(const {box}of choices)box.onchange=()=>{if(individual&&box.checked)for(const choice of choices)if(choice.box!==box)choice.box.checked=false;updatePreview()};
  form.onsubmit=async e=>{e.preventDefault();if(owner!==draftOwner(ctx.adapter)||!confirm.checked||submit.disabled)return;const items=choices.filter(c=>c.box.checked&&!c.box.disabled).map(c=>({candidateId:c.draft.candidateId,version:c.draft.version}));if(!items.length||items.length>(individual?1:10)){status.textContent=words('请选择 1–10 封邮件。','Select 1–10 messages.','1〜10通を選択してください。','1–10 Nachrichten auswählen.');return}let selectedItems=items;if(mode.select.value==='auto'){if(!previewValid||locked.length!==items.length||!items.every(item=>locked.some(v=>v.candidateId===item.candidateId&&v.version===item.version))){status.textContent=words('请先核对每封邮件的当地投递时间。','Review each local delivery time first.','各メールの現地送信時刻を確認してください。','Zuerst lokale Versandzeiten prüfen.');return}selectedItems=locked.map(item=>({...item}))}if(!ctx.adapter.canWrite('/api/mail/authorize',{items}))return;submit.disabled=true;try{let sender=project.mail?.sender;if(!ctx.adapter.currentProject().mail?.enabled){await ctx.adapter.mailAction('enable');if(owner!==draftOwner(ctx.adapter))return;sender=ctx.adapter.currentProject().mail?.sender;if(knownSender&&sender&&sender.toLowerCase()!==knownSender.toLowerCase()){status.textContent=words('发件邮箱已变更，请刷新后重新核对。','Sender account changed. Refresh and review again.','送信アカウントが変わりました。更新して再確認してください。','Absenderkonto geändert. Aktualisieren und erneut prüfen.');submit.disabled=false;return;}}await ctx.adapter.mailAction('authorize',{items:selectedItems,expectedSender:sender,mode:mode.select.value,due:'',confirmed:true,...(mode.select.value==='auto'?{localTime:due.input.value}:{})});if(owner===draftOwner(ctx.adapter)){closeModal();ctx.onRenderAll()}}catch(error){status.textContent=ctx.adapter.errorText(error);submit.disabled=false}};
 });
}
export function renderOutreachPanel(ctx,project,container){
 const state=project.mail?.outreach;if(!state)return;
 const panel=outreachNode('section');panel.className='outreach-summary';
 const heading=outreachNode('div');heading.className='outreach-summary-heading';
 const headLeft=outreachNode('div');headLeft.className='outreach-heading-left';
 headLeft.append(outreachNode('h2',outreachWords.title()));
 const autoSending=Boolean(project.automation?.enabled&&!project.automation?.pausedReason&&project.automation?.stages?.sending?.enabled);
 const gmailBadge=outreachNode('span',words('Gmail：','Gmail: ','Gmail：','Gmail: ')+(project.gmail?.connected?words('已连接','Connected','接続済み','Verbunden'):words('未连接','Not connected','未接続','Nicht verbunden'))+' · '+(autoSending?words('全自动发信中','Auto-sending active','自動送信中','Auto-Versand aktiv'):project.gmail?.connected?words('审阅后发送','Review before sending','確認後に送信','Prüfung vor Versand'):words('未连接发信','Sending off','送信オフ','Versand aus')));
 gmailBadge.className='outreach-gmail-pill'+(project.gmail?.connected&&(autoSending||project.mail?.enabled)?' is-on':'');
 headLeft.append(gmailBadge);
 const headActions=outreachNode('div');headActions.className='outreach-heading-actions';
 const draftCount=emailDrafts(state).length;
 const readyEmailDrafts=currentCampaignDrafts(project).filter(d=>!campaignIssues(d).length);
 const maxPick=state.campaign?.preferences?.mode==='individual'?1:10;
 const review=outreachNode('button',words('审阅邮件与发信','Review & send','メール確認・送信','Prüfen & senden')+'（'+draftCount+'）');review.className=(!autoSending&&draftCount>0?'btn-primary':'btn-secondary')+' btn-compact';review.type='button';
 review.onclick=()=>openOutreachReview(ctx,readyEmailDrafts.length?{eligibleIds:new Set(readyEmailDrafts.slice(0,maxPick).map(d=>d.candidateId))}:{});
 headActions.append(review);
 heading.append(headLeft,headActions);
 panel.append(heading);
 const labels={sent:words('已接受','Accepted','受付済み','Akzeptiert'),unknown:words('结果待核实','Unconfirmed','結果未確認','Ungeklärt'),replied:words('有回复','Replied','返信あり','Antworten'),published:words('已收录','Published','掲載済み','Veröffentlicht'),rejected:words('已拒绝','Rejected','拒否','Abgelehnt'),bounced:words('已退信','Bounced','バウンス','Unzustellbar')};
 const hasStats=Object.keys(labels).some(key=>state.stats?.[key]>0);
 if(hasStats){
  const statsBar=outreachNode('div');statsBar.className='outreach-stats-bar';
  for(const [key,label]of Object.entries(labels)){
   const n=state.stats?.[key]??0;
   if(n>0){const chip=outreachNode('span',label+' '+n);chip.className='outreach-stat-chip';statsBar.append(chip)}
  }
  panel.append(statsBar);
 }else if(!draftCount){
  panel.append(outreachNode('p',words('发现渠道后，系统将自动为达标渠道写稿并完成独立审稿，就绪邮件会汇总于此。','After discovery, qualifying channels are drafted and independently reviewed automatically, appearing here when ready.','検索後、対象チャネルの原稿作成と独立レビューが自動で行われ、ここに集約されます。','Nach der Suche werden passende Kanäle automatisch entworfen und geprüft und erscheinen hier.')));
 }
 renderCampaignReview(ctx,project,panel,headActions);
 const statuses={queued:words('等待投递','Queued','送信待ち','Wartend'),sending:words('正在投递','Sending','送信中','Wird gesendet'),sent:labels.sent,unknown:labels.unknown,cancelled:words('已撤销','Revoked','取消済み','Widerrufen'),blocked:words('受阻','Blocked','ブロック','Blockiert'),expired:words('已过期','Expired','期限切れ','Abgelaufen')};
 if(state.jobs?.length){
  const jobsWrap=outreachNode('div');jobsWrap.className='outreach-jobs-list';
  for(const job of state.jobs){const line=outreachNode('div'),candidate=project.live?.candidates?.find(c=>c.id===job.candidateId);
   line.className='outreach-job-row';
   const draft=state.drafts?.find(d=>d.candidateId===job.candidateId),market=draft?.market??candidate?.market,zone=market?marketZone(market,candidate):null;
   let dueLabel=job.due;
   if(job.due){try{dueLabel=new Intl.DateTimeFormat(getLang(),{timeZone:zone??'UTC',dateStyle:'medium',timeStyle:'short'}).format(new Date(job.due))+' · '+(zone??'UTC')}catch{}}
   const modeTag=job.mode==='autopilot'?words('全自动 · ','Auto · ','自動 · ','Auto · '):'';
   line.append(outreachNode('span',modeTag+(candidate?.name??job.candidateId)+' · '+(statuses[job.status]??job.status)+(job.due?' · '+dueLabel:'')));if(job.status==='queued'){const revoke=outreachNode('button',words('撤销','Revoke','取り消す','Widerrufen'));revoke.type='button';revoke.className='btn-text btn-compact';revoke.disabled=!ctx.adapter.canWrite('/api/mail/revoke',{id:job.id});revoke.onclick=async()=>{revoke.disabled=true;try{await ctx.adapter.mailAction('revoke',{id:job.id});ctx.onRenderAll()}catch(error){showToast(ctx.adapter.errorText(error));revoke.disabled=false}};line.append(revoke)}jobsWrap.append(line)}
  panel.append(jobsWrap);
 }
 const boundaryNote=outreachNode('p',autoSending
  ?words('全自动发信已开启：通过独立审稿的免费同域编辑邮箱将按各市场当地时间自动发出，未达标稿件与表单留在此处供你处理。','Auto-sending is active: qualifying free same-domain editorial emails schedule automatically at market local times; exceptions and forms remain here for you.','自動送信が有効です：条件を満たす無料・同ドメイン編集部メールは現地時刻で自動送信され、例外とフォームはここに残ります。','Auto-Versand aktiv: Qualifizierte kostenlose Redaktionsadressen werden automatisch zur Ortszeit gesendet; Ausnahmen und Formulare bleiben hier.')
  :words('每封或每批稿件须审核并授权后发出；如需无人值守发信，请在「设置」开启全自动推广。','Every message or batch requires your confirmation before sending; enable Automatic Promotion in Settings for unattended sending.','各メールまたは一括分は確認・承認後に送信されます。全自動にするには設定で切り替えてください。','Jede Nachricht oder jeder Stapel erfordert Ihre Freigabe; für automatischen Versand in den Einstellungen aktivieren.'));
 boundaryNote.className='delivery-boundary';
 panel.append(boundaryNote);
 container.append(panel);
}
function outreachOutcome(ctx,project,candidate){
 const old=project.mail?.outreach?.outcomes?.find(o=>o.candidateId===candidate.id);
 openModal(words('记录投稿效果','Record outcome','投稿結果を記録','Ergebnis erfassen'),body=>{const form=outreachNode('form');body.append(form);const state=makeModalSelect(words('结果','Outcome','結果','Ergebnis'),[['pending',words('待确认','Pending','確認待ち','Ausstehend')],['published',words('已收录','Published','掲載済み','Veröffentlicht')],['rejected',words('已拒绝','Rejected','拒否','Abgelehnt')],['bounced',words('已退信','Bounced','バウンス','Unzustellbar')]],old?.status??'pending'),url=makeModalField(words('收录链接','Publication URL','掲載リンク','Veröffentlichungslink'),'input',old?.url??'');url.input.type='url';form.append(state.wrap,url.wrap);const sync=()=>{url.wrap.hidden=state.select.value!=='published';url.input.required=state.select.value==='published'};state.select.onchange=sync;sync();const status=outreachNode('p'),save=outreachNode('button',words('保存结果','Save outcome','結果を保存','Ergebnis speichern'));save.type='submit';save.className='btn-primary';form.append(status,save);const owner=draftOwner(ctx.adapter);form.onsubmit=async e=>{e.preventDefault();if(save.disabled||owner!==draftOwner(ctx.adapter)||!ctx.adapter.canWrite('/api/mail/outcome',{candidateId:candidate.id}))return;save.disabled=true;try{await ctx.adapter.mailAction('outcome',{candidateId:candidate.id,expectedVersion:old?.version??0,status:state.select.value,url:state.select.value==='published'?url.input.value.trim():''});if(owner===draftOwner(ctx.adapter)){closeModal();ctx.onRenderAll()}}catch(error){status.textContent=ctx.adapter.errorText(error);save.disabled=false}}});
}

function composeMail(ctx,project,candidate,initialText){
 const {adapter}=ctx;
 openModal(words('确认投稿','Review email','送信内容を確認','E-Mail prüfen'),body=>{
  const form=document.createElement('form');form.className='compose-mail';body.append(form);
  const add=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;form.append(node);return node};
  const input=(label,value='',type='text',max=300)=>{
   const field=makeModalField(label,type==='textarea'?'textarea':'input',value);
   field.input.required=true;field.input.maxLength=max;
   if(type!=='textarea')field.input.type=type;
   form.append(field.wrap);return field.input;
  };
  const check=label=>{
   const node=add('label');node.className='outreach-check';
   const box=document.createElement('input');box.type='checkbox';node.append(box,label);return box;
  };
  const knownSender=project.mail?.sender||project.mail?.account||'';
  add('strong',project.name+' → '+candidate.name);
  add('p',words('发件人','From','送信者','Von')+' · '+(knownSender||words('发送时核实已连接的 Gmail 账号','Verified Gmail account on send','送信時に接続済み Gmail を確認','Verbundenes Gmail-Konto beim Versand')));
  const prepared=project.mail?.outreach?.drafts?.find(d=>d.kind!=='form'&&d.candidateId===candidate.id&&!d.stale);
  const to=input(words('已核实的投稿邮箱','Verified recipient','確認済み宛先','Geprüfter Empfänger'),prepared?.to??'','email',254);
  const subject=input(words('主题','Subject','件名','Betreff'),prepared?.subject??project.name);
  const text=input(words('正文','Message','本文','Nachricht'),initialText,'textarea',20000);text.rows=7;
 if(prepared){
  to.readOnly=subject.readOnly=text.readOnly=true;
  add('p',words('已保存稿件的正文和收件人需在审核稿件中修改，保存后重新检查再发送。','Edit saved recipients and content in Review draft, then save and check again before sending.','保存済みの内容は下書き確認で編集し、保存後に再確認してください。','Gespeicherte Empfänger und Inhalte unter Entwurf prüfen bearbeiten und erneut prüfen.'));
  const editSaved=add('button',outreachWords.edit());editSaved.type='button';editSaved.className='btn-text';editSaved.onclick=()=>outreachEdit(ctx,candidate,prepared);
 }else copyPicker(ctx,form,project,text,marketLanguage(project,candidate.market));
 approvedReference(form,project);
  const site=project.library?.site;
  if(site){
   const details=add('details'),summary=document.createElement('summary'),source=document.createElement('p');
   summary.textContent=words('参考官网摘录，核对后自行引用','Website extract for review','ウェブサイトの抜粋を確認','Webseitenauszug prüfen');
   source.textContent=site.description||site.text.slice(0,1200);details.append(summary,source);
  }
  const assets=project.library?.assets??[];
  if(assets.length)add('strong',words('选择附件（共 20 MB 以内）','Attachments (20 MB total)','添付ファイル（合計 20 MB）','Anhänge (20 MB insgesamt)'));
  const purpose={cover:words('封面','Cover','カバー','Titelbild'),screenshot:words('主要截图','Key screenshot','主要スクリーンショット','Hauptansicht'),other:words('其他','Other','その他','Sonstiges')};
  const choices=assets.map(asset=>({asset,box:check([asset.preferred&&words('优先使用','Preferred','優先','Bevorzugt'),purpose[asset.role],asset.name,(asset.size/1048576).toFixed(2)+' MB'].filter(Boolean).join(' · '))}));
  const follow=check(words('允许在 14 天后无新消息时自动跟进一次','Allow one automatic follow-up after 14 days without new messages','新着がなければ14日後に1回だけ自動送信','Nach 14 Tagen ohne neue Nachricht einmal nachfassen'));
  const why=input(words('允许跟进的依据','Reason and permission for follow-up','フォロー可能な根拠','Grund und Erlaubnis'),'','text',2000);
  const later=input(words('同一会话的跟进正文','Follow-up in this thread','フォロー本文','Erinnerung im selben Thread'),'','textarea',10000);
  const laterCopy=copyPicker(ctx,form,project,later,project.mail?.outreach?.drafts?.find(d=>d.kind!=='form'&&d.candidateId===candidate.id)?.language??marketLanguage(project,candidate.market));
  follow.onchange=()=>{for(const f of [why,later])f.disabled=f.parentElement.hidden=!follow.checked;if(laterCopy)laterCopy.hidden=!follow.checked};
  follow.onchange();
  const confirm=check(words('我已核对收件人、投稿要求及内容，确认真实发送。','I checked the recipient, guidelines and contents and authorize delivery.','宛先と投稿条件、内容を確認し実際に送信します。','Empfänger, Vorgaben und Inhalt geprüft. Versand bestätigen.'));
  confirm.required=true;
  const status=add('p');status.setAttribute('role','alert');
  const send=add('button',words('通过 Gmail 发送','Send via Gmail','Gmail で送信','Mit Gmail senden'));
  send.type='submit';send.className='btn-primary';if(prepared&&campaignIssues(prepared).length)send.disabled=true;
  form.oninput=e=>{if(e.target!==confirm)confirm.checked=false};
  form.onsubmit=async e=>{
   e.preventDefault();
   const selected=choices.filter(x=>x.box.checked).map(x=>x.asset);
   if(selected.length>10||selected.reduce((n,x)=>n+x.size,0)>20971520){
    status.textContent=words('最多 10 个附件，合计不超过 20 MB。','Select up to 10 files, 20 MB total.','最大10件、合計20 MBです。','Maximal 10 Dateien und insgesamt 20 MB.');return;
   }
   if(!confirm.checked||send.disabled||!adapter.canWrite('/api/mail/send',{candidateId:candidate.id}))return;
   send.disabled=true;
   try{
    let sender=project.mail?.sender;
    if(!adapter.currentProject().mail?.enabled){
     await adapter.mailAction('enable');
     sender=adapter.currentProject().mail?.sender;
     if(knownSender&&sender&&sender.toLowerCase()!==knownSender.toLowerCase()){
      status.textContent=words('发件邮箱已变更，请刷新后重新核对。','Sender account changed. Refresh and review again.','送信アカウントが変わりました。更新して再確認してください。','Absenderkonto geändert. Aktualisieren und erneut prüfen.');
      send.disabled=false;return;
     }
    }
    const payload={...(prepared?{draftVersion:prepared.version}:{}),expectedSender:sender,candidateId:candidate.id,expectedVersion:candidate.version,to:to.value.trim(),subject:subject.value.trim(),text:text.value,assetIds:selected.map(a=>a.id),followupText:follow.checked?later.value:'',reason:follow.checked?why.value:'',confirmed:true};
    await adapter.mailAction('send',payload);
    const record=adapter.currentProject().mail.threads.find(r=>r.candidateId===candidate.id);
    if(send.isConnected)closeModal();
    ctx.onRenderAll();
    showToast(record?.status==='sent'?words('已发送，可在收件页查看记录。','Sent. See the Inbox for details.','送信しました。受信箱で確認できます。','Gesendet. Details im Posteingang.'):adapter.text('mail_check'));
   }catch(e){
    status.textContent=adapter.errorText(e);confirm.checked=false;
    send.disabled=!adapter.canWrite('/api/mail/send',{candidateId:candidate.id})||Boolean(adapter.currentProject().mail?.threads.some(r=>r.candidateId===candidate.id));
    ctx.onRenderAll();
   }
  };
 });
}
