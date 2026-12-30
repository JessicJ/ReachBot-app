import {preserveView,uiKey} from '../components/ui.js';
import {t,words,getLang} from '../core/i18n.js';
import {openModal,closeModal,showToast,makeModalField} from '../components/modal.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
export function formatAssetSize(bytes){
 if(!Number.isFinite(bytes)||bytes<0)return '—';
 const [amount,unit]=bytes<1024?[bytes,'B']:bytes<1048576?[bytes/1024,'KB']:[bytes/1048576,'MB'];
 return amount.toLocaleString(undefined,{maximumFractionDigits:unit==='B'?0:2})+' '+unit;
}
const size=asset=>formatAssetSize(asset.size);
const formatAssetType=type=>({'image/png':'PNG','image/jpeg':'JPEG','image/gif':'GIF','image/webp':'WebP','video/mp4':'MP4','video/webm':'WebM'})[type]??type;
const uiIconPattern=/^(?:favicon|apple-touch-icon|android-chrome|mstile|mask-icon|safari-pinned-tab|google-play|app-store|play-store|download-on-the-app-store|get-it-on-google-play)(?:[-_.\d]|$)/i;
const thumbCache=new Map();
function pruneThumbCache(productId,assets){
 const valid=new Set((assets??[]).map(asset=>productId+'|'+asset.id));
 for(const [key,value]of thumbCache.entries()){
  if(!valid.has(key)){
   if(typeof value==='string'&&value.startsWith('blob:'))URL.revokeObjectURL(value);
   thumbCache.delete(key);
  }
 }
}
function mountThumbMedia(thumb,asset,url,video){
 const node=el(video?'video':'img');
 node.className=video?'asset-thumb-video':'asset-thumb-img';
 node.src=url;
 if(video){node.muted=true;node.playsInline=true;node.preload='metadata'}else node.alt=asset.name;
 thumb.className='asset-thumb';
 if(video){const badge=el('span','▷');badge.className='asset-thumb-play';thumb.replaceChildren(node,badge)}
 else thumb.replaceChildren(node);
}
function attachAssetThumb(ctx,project,asset,thumb,video){
 if(typeof URL?.createObjectURL!=='function'||typeof ctx.adapter.libraryRead!=='function')return;
 const key=project.productId+'|'+asset.id,cached=thumbCache.get(key);
 if(typeof cached==='string'&&cached.startsWith('blob:')){mountThumbMedia(thumb,asset,cached,video);return}
 if(cached==='pending')return;
 thumbCache.set(key,'pending');
 ctx.adapter.libraryRead('file',asset.id).then(blob=>{
  const url=URL.createObjectURL(blob);
  if(thumbCache.get(key)!=='pending'){URL.revokeObjectURL(url);return}
  thumbCache.set(key,url);
  if(thumb.isConnected)mountThumbMedia(thumb,asset,url,video);
 }).catch(()=>{if(thumbCache.get(key)==='pending')thumbCache.delete(key)});
}
function pendingSiteMedia(project){
 const library=project.library??{},site=library.site;
 if(!site||!library.media?.length)return [];
 let siteHost='';try{siteHost=new URL(site.url).hostname.replace(/^www\./,'')}catch{return []}
 const imported=new Set((library.assets??[]).map(asset=>asset.sourceUrl).filter(Boolean));
 return library.media.filter(item=>{
  if(imported.has(item.url)||uiIconPattern.test(item.name??''))return false;
  try{return new URL(item.url).hostname.replace(/^www\./,'')===siteHost}catch{return false}
 }).sort((a,b)=>Number(b.type?.startsWith('video'))-Number(a.type?.startsWith('video'))).slice(0,12);
}
const libraryDrafts=new WeakMap();
const owner=adapter=>JSON.stringify([adapter.state.currentProjectId,adapter.state.projectEpoch,adapter.currentProject().productId]);
export function hasLibraryDraft(adapter){const draft=libraryDrafts.get(adapter);if(draft?.owner!==owner(adapter)){libraryDrafts.delete(adapter);return false}return Boolean(draft?.dirty)}
export function discardLibraryDraft(adapter){libraryDrafts.delete(adapter)}
const fields=[
 ['positioning',1000,['产品定位','Positioning','製品の位置づけ','Positionierung']],
 ['features',1000,['核心功能','Key features','主な機能','Kernfunktionen']],
 ['difference',1000,['产品差异','Differentiation','製品の特長','Unterscheidungsmerkmale']],
 ['audience',1000,['目标受众','Audience','対象ユーザー','Zielgruppe']],
 ['scenarios',1000,['使用场景','Use cases','利用シーン','Anwendungsfälle']],
 ['evidence',500,['原文证据','Source evidence','原文の根拠','Quellenbelege']],
 ['keywords',300,['推广关键词','Keywords','キーワード','Schlüsselwörter']]
];
const label=values=>words(...values);
const button=(text,action,{disabled=false,primary=false,compact=false}={})=>{const node=el('button',text);node.type='button';node.className=(primary?'btn-primary':'btn-secondary')+(compact?' btn-compact':'');node.disabled=disabled;node.onclick=action;return node};
const empty=(container,text)=>{const note=el('p',text);note.className='library-empty';container.append(note)};
const date=value=>value?new Date(value).toLocaleString():'—';
function safeHttpUrl(value){try{const parsed=new URL(value);return parsed.protocol==='https:'||parsed.protocol==='http:'?parsed.href:''}catch{return ''}}
function currentContent(library){return library.draft??library.approved}
function draftFor(adapter){
 const project=adapter.currentProject(),library=project.library??{},saved=libraryDrafts.get(adapter);
 if(saved?.owner===owner(adapter)&&saved.dirty)return saved;
 const source=currentContent(library)?.content??{};
 const content=Object.fromEntries(fields.map(([key])=>[key,source[key]??'']));content.copies=structuredClone(source.copies??[]);
 const draft={owner:owner(adapter),content,dirty:false,base:{revision:library.revision,sourceVersion:library.site?.version,expectedVersion:project.metadata?.version}};
 libraryDrafts.set(adapter,draft);return draft;
}
export function openLibraryEditor(ctx){
 const {adapter}=ctx;if(libraryBusy(adapter.currentProject().library)||approvalStates.get(adapter)?.busy||!adapter.canWrite('/api/library/review'))return;const draft=draftFor(adapter),identity=draft.owner;
 const source=adapter.currentProject().library?.site;
 const stale=()=>libraryBusy(adapter.currentProject().library)||draft.base.expectedVersion!==adapter.currentProject().metadata?.version||draft.base.sourceVersion!==adapter.currentProject().library?.site?.version||draft.base.revision!==adapter.currentProject().library?.revision;
 openModal(words('核对产品资料','Review product details','製品情報を確認','Produktdaten prüfen'),body=>{
  const form=el('form');form.className='library-editor';const editors=[];const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const note=el('p',words('核对内容后确认，确认资料可用于新的推广草稿。已有人工稿件保持原样。','Review details before approval. Approved details can be used in new promotion drafts. Existing drafts are preserved.','内容を確認して承認してください。承認済み資料は新規紹介文に使えます。既存の下書きは保持されます。','Prüfen Sie die Angaben vor der Freigabe. Freigegebene Angaben können für neue Werbeentwürfe genutzt werden. Bestehende Entwürfe bleiben erhalten.'));note.className='library-help';form.append(note);
  const sourceDetails=el('details');sourceDetails.className='library-evidence';sourceDetails.append(el('summary',words('查看当前官网原文','Read current website text','現在の公式サイト原文','Aktuellen Website-Text ansehen')),el('p',source?.text||'—'));
  form.append(sourceDetails);
  if(stale()){const warn=el('p',words('官网资料已更新。人工编辑已保留，请复制需要保留的文字，放弃此稿后再编辑最新资料。','The website details changed. Your edits are retained. Copy any text you need, discard this draft, then edit the latest details.','サイト資料が更新されました。編集内容は保持されています。必要な文章をコピーして下書きを破棄し、最新資料を編集してください。','Die Website-Angaben wurden aktualisiert. Ihre Änderungen bleiben erhalten. Kopieren Sie benötigten Text, verwerfen Sie diesen Entwurf und bearbeiten Sie die aktuellen Angaben.'));warn.className='library-stale-banner';form.append(warn)}
  function inputField(parent,key,max,title,value,write,suffix=''){
   const wrap=el('label');wrap.className='library-field';const head=el('span');head.className='library-field-head';const caption=el('span',title);caption.className='library-field-label';const count=el('small',words('最多 ','Up to ','上限 ','Maximal ')+max+words(' 字',' characters','文字',' Zeichen'));head.append(caption,count);const input=el('textarea');input.value=value;input.maxLength=max;input.rows=key==='long'?5:3;input.id='library-edit-'+key+suffix;input.setAttribute('aria-label',title+(suffix?' · '+suffix:''));input.oninput=()=>{write(input.value);draft.dirty=true;status.textContent=t('save_unsaved')};
   editors.push(input);wrap.append(head,input);parent.append(wrap);
  }
  for(const [key,max,title]of fields.filter(([key])=>key!=='evidence'))inputField(form,key,max,label(title),draft.content[key],value=>draft.content[key]=value);
  const footer=el('div');footer.className='library-editor-footer';
  const actions=el('div');actions.className='outreach-actions';
  const submit=async approve=>{
   if(identity!==owner(adapter)||stale()||!adapter.canWrite('/api/library/review'))return;
   controls.forEach(n=>n.disabled=true);editors.forEach(n=>n.disabled=true);status.textContent=words('正在保存…','Saving…','保存中…','Wird gespeichert…');
   try{await adapter.saveLibrary(structuredClone(draft.content),approve,draft.base);if(identity!==owner(adapter))return;libraryDrafts.delete(adapter);if(form.isConnected){closeModal();showToast(approve?words('资料已确认','Details approved','資料を承認しました','Angaben freigegeben'):t('save_ok'))}}
   catch(error){if(identity===owner(adapter)&&form.isConnected)status.textContent=adapter.errorText(error)}
   finally{if(identity===owner(adapter)){controls.slice(0,2).forEach(n=>n.disabled=!adapter.canWrite('/api/library/review')||stale());controls[2].disabled=false;editors.forEach(n=>n.disabled=false);ctx.onRenderAll()}}
  };
  const controls=[button(words('保存待审稿','Save draft','下書きを保存','Entwurf speichern'),()=>submit(false)),button(words('保存并确认','Save and approve','保存して承認','Speichern und freigeben'),()=>submit(true),{primary:true}),button(t('btn_discard'),()=>{libraryDrafts.delete(adapter);closeModal();ctx.onRenderAll()})];
  controls.slice(0,2).forEach(n=>n.disabled=!adapter.canWrite('/api/library/review')||stale());actions.append(...controls);form.onsubmit=e=>e.preventDefault();footer.append(status,actions);form.append(footer);body.append(form);
 });
}
export function libraryChanges(previous={},current={}){
 const withMedia=site=>({...site,media:(site.media??[]).map(m=>m.url).join('\n')});
 previous=withMedia(previous);current=withMedia(current);
 const changes=[];for(const key of ['title','description','text','url','media']){const before=String(previous[key]??''),after=String(current[key]??'');if(before!==after)changes.push({key,before,after})}return changes;
}
function renderComparison(parent,previous,current){
 const changes=libraryChanges(previous,current);if(!changes.length)return empty(parent,words('内容未变化','Content unchanged','内容の変更なし','Inhalt unverändert'));
 const names={title:words('标题','Title','タイトル','Titel'),description:words('描述','Description','説明','Beschreibung'),text:words('正文','Text','本文','Text'),url:t('lbl_site'),media:words('素材来源','Media sources','素材の出典','Medienquellen')};
 for(const change of changes){const group=el('section');group.className='library-diff';group.append(el('h4',names[change.key]));const columns=el('div');columns.className='library-diff-columns';for(const [title,text,kind]of [[words('此前','Before','変更前','Vorher'),change.before,'before'],[words('此版','This version','この版','Diese Version'),change.after,'after']]){const column=el('div');column.className='library-diff-'+kind;column.append(el('strong',title),el('p',text||'—'));columns.append(column)}group.append(columns);parent.append(group)}
}
function showLibraryHistory(ctx){
 const project=ctx.adapter.currentProject(),history=project.library?.history??[];
 openModal(t('modal_ver_title'),body=>{
  for(let index=0;index<history.length;index++){
   const version=history[index],details=el('details'),content=el('div');details.className='library-version';details.append(el('summary',date(version.at)+' · '+(version.title||version.url||words('官网快照','Website snapshot','サイトの記録','Website-Aufnahme'))),content);
   let loading=false;details.ontoggle=async()=>{if(!details.open||loading||content.children.length)return;loading=true;try{const current=await ctx.adapter.libraryRead('version',version.version);if(!details.isConnected)return;showSite(content,current);const older=history.slice(index+1).find(item=>item.version!==version.version);if(older){const previous=await ctx.adapter.libraryRead('version',older.version);if(details.isConnected)renderComparison(content,previous,current)}else empty(content,words('首个采集版本','First captured version','最初の取得版','Erste erfasste Version'))}catch(error){if(details.isConnected){content.replaceChildren();empty(content,ctx.adapter.errorText(error));content.append(button(words('重试','Retry','再試行','Erneut versuchen'),()=>{content.replaceChildren();loading=false;details.ontoggle()}))}}finally{loading=false}};body.append(details);
  }
  for(const record of project.materialHistory??[])body.append(el('p','v'+record.version+(record.createdAt?' · '+date(record.createdAt):'')));
  if(!body.children.length)empty(body,t('no_history'));
 });
}
const approvalStates=new WeakMap();
export function focusLibraryReview(){
 const target=document.getElementById('library-copy-actions');
 target?.scrollIntoView?.({behavior:'smooth',block:'center'});
 const control=target?.querySelector?.('[data-ui-key="library-approve"]:not(:disabled)')??target?.querySelector?.('button:not(:disabled)');
 control?.focus();
}
async function approveCurrentLibrary(ctx,record,base,identity){
 const {adapter}=ctx;
 const current=adapter.currentProject();
 if(identity!==owner(adapter)||current.library?.draft!==record||hasLibraryDraft(adapter)||libraryBusy(current.library)||approvalStates.get(adapter)?.busy||!adapter.canWrite('/api/library/review')||
  current.library.revision!==base.revision||current.library.site?.version!==base.sourceVersion||current.metadata?.version!==base.expectedVersion)return;
 const state={owner:identity,busy:true,error:''};approvalStates.set(adapter,state);ctx.onRenderAll();
 try{
  await adapter.saveLibrary(structuredClone(record.content),true,base);
  if(identity===owner(adapter)){approvalStates.delete(adapter);libraryDrafts.delete(adapter)}
 }catch(error){if(identity===owner(adapter)){state.error=adapter.errorText(error);state.busy=false}}
 finally{if(identity===owner(adapter))ctx.onRenderAll()}
}
function renderLibrary(ctx,project){
 const {adapter}=ctx,library=project.library??{},site=library.site,record=currentContent(library),can=adapter.canWrite('/api/library/review')&&!libraryBusy(library);hasLibraryDraft(adapter);
 const currentRecord=Boolean(record&&site&&record.sourceVersion===site.version);
 for(const [id,values]of [['library-profile-title',['产品档案','Product profile','製品プロフィール','Produktprofil']],['library-media-title',['视觉素材','Visual assets','画像・動画','Bild- und Videomaterial']]])document.getElementById(id).textContent=label(values);
 document.getElementById('btn-version-history').hidden=!(library.history?.length>1||project.materialHistory?.length>1);
 const summary=document.getElementById('library-profile-summary');
 const expanded=Boolean(summary.querySelector?.('.library-profile-more')?.open);summary.replaceChildren();
 if(record){
  const isDraft=record===library.draft;
  const status=el('span',isDraft?words('待审核','Needs review','確認待ち','Prüfung ausstehend'):words('已确认','Approved','承認済み','Freigegeben'));
  status.className='library-status '+(isDraft?'is-draft':'is-approved');
  const more=el('details');more.className='library-profile-more';more.open=expanded;more.append(el('summary',words('受众、场景与产品差异','Audience, use cases and differences','対象者・用途・特長','Zielgruppe, Anwendungsfälle und Unterschiede')));
  for(const [key,,title]of fields.filter(([key])=>key!=='evidence'&&key!=='keywords')){
   const card=el('div');
   card.className=key==='positioning'?'library-fact library-fact-lead':'library-fact';
   if(key==='positioning'){
    const head=el('div');head.className='library-fact-head';
    const titleGroup=el('div');titleGroup.className='library-fact-title';titleGroup.append(el('h3',label(title)),status);
    head.append(titleGroup);
    if(isDraft)head.append(uiKey(button(words('核对与确认','Review and approve','確認して承認','Prüfen und freigeben'),()=>focusLibraryReview(),{disabled:!currentRecord,compact:true}),'library-profile-review'));
    card.append(head,el('p',record.content?.[key]||words('待核实','Unverified','未確認','Ungeprüft')));
   }else{
    card.append(el('h3',label(title)),el('p',record.content?.[key]||words('待核实','Unverified','未確認','Ungeprüft')));
   }
   if(['audience','scenarios','difference'].includes(key))more.append(card);else summary.append(card);
  }
  summary.append(more);
 }else{empty(summary,words('先从官网整理产品资料，确认后即可准备投稿。','Start with your website, then approve the details to prepare submissions.','公式サイトから情報を整理し、承認して投稿を準備できます。','Website-Inhalte aufbereiten und freigeben, um Einreichungen vorzubereiten.'))}
 const needsReview=Boolean(hasLibraryDraft(adapter)||(currentRecord&&library.draft));
 let approval=approvalStates.get(adapter);
 if(approval?.owner!==owner(adapter)){approvalStates.delete(adapter);approval=null}
 const actions=document.getElementById('library-copy-actions');actions.replaceChildren(uiKey(button(hasLibraryDraft(adapter)?words('继续编辑档案','Continue editing profile','編集を続ける','Profil weiter bearbeiten'):words('编辑档案内容','Edit profile copy','プロフィール内容を編集','Profilinhalte bearbeiten'),()=>openLibraryEditor(ctx),{disabled:!can||Boolean(approval?.busy)||(!currentRecord&&!hasLibraryDraft(adapter)),primary:needsReview&&!library.draft}),'library-edit'));
 if(library.draft){
  const base={revision:library.revision,sourceVersion:site?.version,expectedVersion:project.metadata?.version};
  const identity=owner(adapter);
  actions.append(uiKey(button(approval?.busy?words('正在确认…','Approving…','承認中…','Wird freigegeben…'):words('确认当前版本','Approve this version','この版を承認','Diese Version freigeben'),()=>approveCurrentLibrary(ctx,record,base,identity),{disabled:!can||!currentRecord||hasLibraryDraft(adapter)||Boolean(approval?.busy),primary:true}),'library-approve'));
 }
 if(record&&!currentRecord)actions.append(el('p',words('官网内容已更新，原确认版仍可用于分发。请重新整理后核对。','The website changed. The approved profile remains available for distribution. Organize the updated content for review.','公式サイトが更新されました。承認済みプロフィールは配信に利用できます。新版を整理して確認してください。','Die Website wurde aktualisiert. Das freigegebene Profil bleibt für die Verteilung verfügbar. Neue Inhalte aufbereiten und prüfen.')));
 if(approval?.error){const error=el('p',approval.error);error.setAttribute('role','alert');actions.append(error)}

 const discovered=document.getElementById('library-discovered-media');discovered.replaceChildren();
}

export function openUploadAssetModal(ctx){
 openModal(t('btn_upload_media'),body=>{
  const files=el('input');files.type='file';files.multiple=true;files.hidden=true;
  files.accept='.png,.jpg,.jpeg,.gif,.webp,.mp4,.webm';
  files.setAttribute('aria-label',t('btn_upload_media'));
  const drop=el('div');drop.className='dropzone';drop.setAttribute('role','button');drop.tabIndex=0;
  const dropTitle=el('p',words('点击选择或拖拽图片、视频到这里','Click or drop images or videos here','クリックまたはドラッグで画像・動画を追加','Klicken oder Bilder/Videos hier ablegen'));dropTitle.className='req-title';
  const dropSub=el('p',words('支持 PNG、JPEG、GIF、WebP、MP4、WebM，单个 ≤ 20 MB','PNG, JPEG, GIF, WebP, MP4, WebM · up to 20 MB each','PNG・JPEG・GIF・WebP・MP4・WebM（最大 20 MB）','PNG, JPEG, GIF, WebP, MP4, WebM · max. 20 MB'));dropSub.className='section-sub';
  drop.append(dropTitle,dropSub);
  const queue=el('div');queue.className='req-list';queue.hidden=true;
  const progress=el('p');progress.className='tasks-feedback';progress.setAttribute('role','status');
  const footer=el('div');footer.className='modal-footer';
  const cancel=el('button',words('取消','Cancel','キャンセル','Abbrechen'));cancel.type='button';cancel.className='btn-secondary';cancel.onclick=()=>closeModal();
  const uploadBtn=el('button',words('上传到当前产品','Upload to product','製品に保存','Hochladen'));
  uploadBtn.type='button';uploadBtn.className='btn-primary';uploadBtn.disabled=true;
  footer.append(cancel,uploadBtn);
  let selected=[];
  const refreshQueue=()=>{
   queue.replaceChildren();
   queue.hidden=!selected.length;
   uploadBtn.disabled=!selected.length||files.disabled;
   uploadBtn.textContent=selected.length?words('上传（'+selected.length+'）','Upload ('+selected.length+')','アップロード（'+selected.length+'）','Hochladen ('+selected.length+')'):words('上传到当前产品','Upload to product','製品に保存','Hochladen');
   selected.forEach((file,index)=>{
    const row=el('div');row.className='req-row';
    const main=el('div');main.className='req-main';
    const icon=el('span',file.type?.startsWith('video/')?'▷':'▧');icon.className='library-media-icon';
    const info=el('div');info.className='library-media-info';
    info.append(el('strong',file.name),el('small',formatAssetSize(file.size)));
    main.append(icon,info);
    const remove=el('button','✕');remove.type='button';remove.className='icon-close';remove.disabled=files.disabled;
    remove.setAttribute('aria-label',words('移除','Remove','削除','Entfernen'));
    remove.onclick=()=>{selected.splice(index,1);refreshQueue()};
    row.append(main,remove);queue.append(row);
   });
  };
  const addFiles=list=>{
   const seen=new Set(selected.map(f=>f.name+'|'+f.size+'|'+f.lastModified));
   for(const file of Array.from(list??[])){
    const key=file.name+'|'+file.size+'|'+file.lastModified;
    if(!seen.has(key)){seen.add(key);selected.push(file)}
   }
   progress.textContent='';progress.setAttribute('role','status');
   refreshQueue();
  };
  drop.onclick=()=>{if(!files.disabled)files.click()};
  drop.onkeydown=event=>{if((event.key==='Enter'||event.key===' ')&&!files.disabled){event.preventDefault();files.click()}};
  files.onchange=()=>{addFiles(files.files);files.value=''};
  drop.ondragover=event=>{event.preventDefault();event.dataTransfer.dropEffect='copy'};
  drop.ondrop=event=>{
   event.preventDefault();
   if(files.disabled)return;
   addFiles(event.dataTransfer.files);
  };
  uploadBtn.onclick=async()=>{
   if(!ctx.adapter.canWrite('/api/library/upload')||uploadBtn.disabled)return;
   files.disabled=uploadBtn.disabled=cancel.disabled=true;
   refreshQueue();
   let done=0;
   try{
    for(const file of selected){
     if(!uploadBtn.isConnected)return;
     progress.setAttribute('role','status');
     progress.textContent=file.name+' · '+(done+1)+' / '+selected.length;
     await ctx.adapter.addAsset(file);done++;
    }
    if(uploadBtn.isConnected){closeModal();ctx.adapter.setAssetFilter('all');showToast(t('save_ok'));}
   }catch(e){
    progress.setAttribute('role','alert');
    progress.textContent=done+' / '+selected.length+' · '+selected[done].name+' · '+ctx.adapter.errorText(e);
    selected.splice(0,done);
   }
   finally{files.disabled=cancel.disabled=false;refreshQueue();ctx.onRenderAll()}
  };
  body.append(files,drop,queue,progress,footer);
 });
}
function deleteButton(ctx,asset,snapshot){
 const {adapter}=ctx,origin=owner(adapter);
 const name=snapshot?asset.title:asset.name;
 const path=snapshot?'/api/library/remove-snapshot':'/api/library/remove';
 const payload=snapshot?{id:asset.id,version:asset.snapshotVersion}:{id:asset.id};
 const allowed=()=>origin===owner(adapter)&&adapter.canWrite(path,payload);
 const remove=el('button',words('删除','Delete','削除','Löschen'));
 remove.type='button';remove.className='btn-danger-text asset-delete';
 remove.setAttribute('aria-label',t('modal_delete_asset')+' · '+name);
 remove.disabled=!allowed();
 remove.onclick=()=>{
  if(remove.disabled||!allowed())return;
  openModal(t('modal_delete_asset'),body=>{
   const message=el('p',snapshot
    ?words('从视觉素材中移除此截图？已审核的资料快照会保留。','Remove this screenshot from the gallery? The reviewed snapshot will be kept.','この画像を一覧から削除しますか？確認済みの資料は保持されます。','Screenshot aus der Galerie entfernen? Die geprüfte Version bleibt erhalten.')
    :words('确定删除此素材？此操作无法撤销。','Delete this file? This cannot be undone.','この素材を削除しますか？元に戻せません。','Diese Datei unwiderruflich löschen?'));
   const title=el('strong',name);title.className='asset-title';
   const error=el('p');error.setAttribute('role','alert');
   const footer=el('div');footer.className='modal-footer';
   const cancel=el('button',t('cancel')),submit=el('button',remove.textContent);
   cancel.type=submit.type='button';cancel.className='btn-secondary';submit.className='btn-secondary btn-danger-text';
   cancel.onclick=()=>closeModal();
   submit.onclick=async()=>{
    if(submit.disabled||!allowed())return;
    submit.disabled=cancel.disabled=true;
    try{
     if(snapshot)await adapter.deleteSnapshotAsset(asset.id,asset.snapshotVersion);
     else await adapter.deleteAsset(asset.id);
     if(submit.isConnected)closeModal();
    }catch(e){
     if(submit.isConnected){error.textContent=adapter.errorText(e);cancel.disabled=false;submit.disabled=!allowed()}
    }finally{ctx.onRenderAll()}
   };
   footer.append(cancel,submit);body.append(title,message,error,footer);
  });
 };
 return remove;
}
const selections=new WeakMap();
function assetKey(asset){return JSON.stringify([asset.snapshotVersion??null,asset.id,asset.revision??0])}
function assetRef(asset){return {id:asset.id,snapshotVersion:asset.snapshotVersion??null,revision:asset.revision??0}}
function roles(){
 return {
  general:words('通用','General','汎用','Allgemein'),
  cover:words('封面','Cover','カバー','Titelbild'),
  screenshot:words('主要截图','Key screenshot','主要スクリーンショット','Hauptansicht'),
  other:words('其他','Other','その他','Sonstiges')
 };
}
const priorityLabel=()=>words('优先使用','Preferred','優先','Bevorzugt');
const manageLabel=()=>words('设置用途和优先级','Set purpose and priority','用途と優先度を設定','Zweck und Priorität festlegen');
function manageSelection(ctx,assets,selection,remove){
 const {adapter}=ctx,items=assets.map(assetRef),origin=owner(adapter);
 const allowed=()=>origin===owner(adapter)&&adapter.canWrite('/api/library/manage',{items});
 if(!items.length||!allowed())return;
 const deleting=words('删除所选素材','Delete selected assets','選択した素材を削除','Auswahl löschen');
 openModal((remove?deleting:manageLabel())+' · '+assets.length,body=>{
  const list=el('ul');list.className='asset-batch-list';
  for(const asset of assets)list.append(el('li',asset.name??asset.title));
  body.append(list);
  const changes={},error=el('p'),footer=el('div');
  error.setAttribute('role','alert');footer.className='modal-footer';
  const cancel=button(t('cancel'),()=>closeModal());
  const submit=button(remove?deleting:words('保存','Save','保存','Speichern'),async()=>{
   if(submit.disabled||!allowed())return;
   submit.disabled=cancel.disabled=true;
   try{
    await adapter.manageAssets(items,remove?{remove:true}:changes);
    for(const asset of assets)selection.delete(assetKey(asset));
    if(submit.isConnected&&origin===owner(adapter))closeModal();
   }catch(e){
    if(submit.isConnected){error.textContent=adapter.errorText(e);cancel.disabled=false;submit.disabled=!allowed()}
   }finally{ctx.onRenderAll()}
  },{primary:!remove,disabled:!remove});
  if(remove){
   submit.className='btn-secondary btn-danger-text';
   body.append(el('p',words('删除后无法撤销。历史投递和已审核快照将保留。','Deletion is permanent. Delivery history and reviewed snapshots are kept.','削除は取り消せません。送信履歴と確認済みの記録は残ります。','Löschen ist endgültig. Versandverlauf und geprüfte Aufnahmen bleiben erhalten.')));
  }else{
   const group=(name,label,options,read)=>{
    const field=el('fieldset');field.className='asset-options';field.append(el('legend',label));
    const first=read(assets[0]),mixed=assets.some(a=>read(a)!==first);
    if(mixed)options.unshift([null,words('保持原样','Keep existing','変更しない','Beibehalten')]);
    for(const [value,title]of options){
     const option=el('label'),radio=el('input');radio.type='radio';radio.name=name;radio.checked=mixed?value===null:value===first;
     radio.onchange=()=>{
      if(!radio.checked)return;
      if(value===null||(!mixed&&value===first))delete changes[name];else changes[name]=value;
      submit.disabled=cancel.disabled||!Object.keys(changes).length||!allowed();
     };
     option.append(radio,el('span',title));field.append(option);
    }
    body.append(field);
   };
   group('role',words('素材用途','Purpose','用途','Zweck'),Object.entries(roles()),a=>a.role??'general');
   group('preferred',words('推荐顺序','Order','表示順','Reihenfolge'),[[true,priorityLabel()],[false,words('普通','Normal','通常','Normal')]],a=>Boolean(a.preferred));
   body.append(el('p',words('优先素材会排在图库和附件列表前面。发送前仍需手动选择附件。','Preferred items appear first in the gallery and attachment list. Select attachments manually.','優先素材は一覧の先頭に表示されます。添付は手動で選択してください。','Bevorzugte Medien stehen vorne. Anhänge müssen Sie selbst auswählen.')));
  }
  footer.append(cancel,submit);body.append(error,footer);
 });
}
function gallerySelection(ctx,visible){
 const {adapter}=ctx,bar=document.getElementById('asset-selection');
 const origin=owner(adapter),scope=JSON.stringify([origin,adapter.state.assetFilter]);
 let state=selections.get(adapter);
 if(state?.scope!==scope){state={scope,selected:new Set()};selections.set(adapter,state)}
 const {selected}=state,keys=new Set(visible.map(assetKey));
 for(const key of selected)if(!keys.has(key))selected.delete(key);
 const checks=new Map();
 const current=()=>selections.get(adapter)===state&&owner(adapter)===origin;
 const chosen=()=>visible.filter(a=>selected.has(assetKey(a)));
 const all=el('input');all.type='checkbox';
 const label=el('label'),count=el('span');count.setAttribute('role','status');
 label.append(all,el('span',words('全选当前列表','Select all shown','表示中を全選択','Alle angezeigten auswählen')+' · '+visible.length));
 const edit=button(manageLabel(),()=>current()&&manageSelection(ctx,chosen(),selected,false),{compact:true});
 const remove=button(words('删除所选','Delete selected','選択を削除','Auswahl löschen'),()=>current()&&manageSelection(ctx,chosen(),selected,true),{compact:true});
 remove.className+=' btn-danger-text';
 function update(){
  all.checked=visible.length>0&&selected.size===visible.length;
  all.indeterminate=selected.size>0&&!all.checked;
  const overLimit=selected.size>100;
  count.textContent=overLimit?words('每次最多选 100 项','Select up to 100 at a time','一度に100件まで','Höchstens 100 auf einmal'):selected.size?words('已选 ','Selected ','選択中 ','Ausgewählt ')+selected.size:'';
  edit.hidden=remove.hidden=!selected.size;
  edit.disabled=remove.disabled=overLimit||!selected.size||!adapter.canWrite('/api/library/manage',{items:chosen().map(assetRef)});
  for(const [key,input]of checks)input.checked=selected.has(key);
 }
 all.onchange=()=>{selected.clear();if(all.checked)for(const key of keys)selected.add(key);update()};
 if(bar){bar.hidden=!visible.length;bar.replaceChildren(label,count,edit,remove)}
 update();
 return (wrapper,asset)=>{
  const name=asset.name??asset.title,key=assetKey(asset);
  const check=uiKey(el('input'),'pick:'+key);check.type='checkbox';check.className='asset-pick';
  check.setAttribute('aria-label',words('选择','Select','選択','Auswählen')+' · '+name);
  checks.set(key,check);check.checked=selected.has(key);
  check.onchange=()=>{if(check.checked)selected.add(key);else selected.delete(key);update()};
  const roleLabel=roles()[asset.role]??roles().general;
  const isDefault=!asset.preferred&&(!asset.role||asset.role==='general');
  const purpose=button(asset.preferred?priorityLabel()+' · '+roleLabel:words('用途 · ','Use · ','用途 · ','Zweck · ')+roleLabel,
   ()=>current()&&manageSelection(ctx,[asset],selected,false),{disabled:!adapter.canWrite('/api/library/manage',{items:[assetRef(asset)]})});
  purpose.className='asset-purpose-edit'+(asset.preferred?' is-preferred':'')+(isDefault?' is-default':'');purpose.title=manageLabel();
  purpose.setAttribute('aria-label',[name,purpose.textContent,manageLabel()].join(' · '));
  wrapper.append(check,uiKey(purpose,'purpose:'+key));
 };
}
function appendAssetCard(ctx,gallery,card,asset,snapshot,decorate){
 const wrapper=el('div');wrapper.className='asset-card';
 const remove=deleteButton(ctx,asset,snapshot);
 uiKey(remove,(snapshot?'snapshot-delete:':'local-delete:')+asset.id);
 wrapper.append(card,remove);decorate(wrapper,asset);gallery.append(wrapper);
}
function preview(ctx,asset){
 openModal(asset.name,async body=>{
  const info=el('p',asset.type+' · '+size(asset)+' · '+new Date(asset.at).toLocaleString());
  const media=el(asset.type.startsWith('video/')?'video':'img');
  media.className='asset-preview';media.controls=true;media.alt=asset.name;
  const remove=deleteButton(ctx,asset,false);
  body.append(info,media,remove);
  try{
   const blob=await ctx.adapter.libraryRead('file',asset.id);
   if(!media.isConnected)return;
   const url=URL.createObjectURL(blob);media.src=url;
   const observer=new MutationObserver(()=>{if(!media.isConnected){URL.revokeObjectURL(url);observer.disconnect()}});
   observer.observe(body,{childList:true});
  }catch(e){info.textContent=ctx.adapter.errorText(e)}
 });
}
function showSite(container,site){
 container.replaceChildren();
 const head=el('div');head.className='source-card-head';
 const titleWrap=el('div');titleWrap.className='source-card-title-wrap';
 const title=el('h3',site.title||site.url);
 const safeUrl=safeHttpUrl(site.url);
 const origin=safeUrl?el('a',site.url):el('span',site.url||'—');
 origin.className='source-card-url';
 if(safeUrl){origin.href=safeUrl;origin.target='_blank';origin.rel='noopener noreferrer'}
 titleWrap.append(title,origin);
 const note=el('span',new Date(site.at).toLocaleString());note.className='source-card-date';
 head.append(titleWrap,note);
 const excerpt=el('p',site.description||site.text.slice(0,320));excerpt.className='source-card-excerpt';
 const details=el('details');details.className='source-card-raw';
 details.append(el('summary',t('website_source_original')),el('p',site.text));
 container.append(head,excerpt,details);
}
const workflows=new WeakMap();
function libraryKey(adapter,includeSource=false){
 const {metadata,library}=adapter.currentProject();
 return JSON.stringify([owner(adapter),metadata?.version,metadata?.siteUrl,library?.revision,includeSource?library?.site?.version:null]);
}
function workflow(adapter){
 const flow=workflows.get(adapter);
 if(flow&&flow.key===libraryKey(adapter,flow.phase!=='capture'))return flow;
 workflows.delete(adapter);
}
const libraryBusy=library=>Boolean(library?.collecting||library?.generating||['collecting','submitting','queued','running','waiting'].includes(library?.briefStatus));
function sync(ctx){
 const {adapter}=ctx,previous=workflow(adapter),language=getLang(),library=adapter.currentProject().library;
 if(!adapter.canWrite('/api/library/sync')||hasLibraryDraft(adapter)||libraryBusy(library)||!adapter.currentProject().metadata||(previous&&previous.phase!=='retry'))return;
 const initialOwner=owner(adapter);
 const retry=previous?.phase==='retry',initialSource=library?.site?.version;
 const flow={phase:retry?'generate':'capture',key:libraryKey(adapter,retry)};
 workflows.set(adapter,flow);
 return ctx.runAction(async()=>{
  const finish=adapter.beginEntryOperation?.();
  try{
   return await (retry?adapter.generateLibrary(language):adapter.syncLibrary(language));
  }catch(error){
   if(!error.readbackFailed&&['BRIEF_UNAVAILABLE','BRIEF_INVALID'].includes(error.code)&&owner(adapter)===initialOwner&&(retry||adapter.currentProject().library?.site?.version!==initialSource)){
    flow.phase='retry';flow.key=libraryKey(adapter,true);
   }
   throw error;
  }finally{
   finish?.();
   if(flow.phase!=='retry'&&workflows.get(adapter)===flow)workflows.delete(adapter);
  }
 },{success:()=>words('待审资料已生成','Draft details generated','下書きを生成しました','Entwurf erstellt')});
}
export function renderLibraryProgress(ctx){renderSync(ctx,ctx.adapter.currentProject())}
function renderSync(ctx,project){
 const {adapter}=ctx,localPhase=workflow(adapter)?.phase,collect=document.getElementById('btn-sync-site');
 const library=project.library??{},record=currentContent(library),currentRecord=Boolean(record&&library.site&&record.sourceVersion===library.site.version);
 const phase=libraryBusy(library)?(library.collecting?'capture':'generate'):localPhase;
 const stages={
  collecting:words('正在采集官网…','Capturing website…','公式サイトを取得中…','Website wird erfasst…'),
  submitting:words('正在提交整理任务…','Submitting organization task…','整理を開始中…','Aufbereitung wird gestartet…'),
  queued:words('等待整理…','Waiting to organize…','整理待ち…','Wartet auf Aufbereitung…'),
  running:words('正在整理官网资料…','Organizing website details…','公式サイト情報を整理中…','Website-Angaben werden aufbereitet…'),
  waiting:words('等待整理结果…','Awaiting organized details…','整理結果を待っています…','Wartet auf aufbereitete Angaben…')
 };

 collect.textContent=stages[library.briefStatus]??(phase==='capture'?words('正在采集官网…','Capturing website…','公式サイトを取得中…','Website wird erfasst…'):
  phase==='generate'?words('AI 整理中…','Organizing with AI…','AI で整理中…','KI bereitet Inhalte auf…'):
  phase==='retry'?words('重试 AI 整理','Retry AI organization','AI 整理を再試行','KI erneut starten'):t('btn_sync_site'));
 collect.className=(!currentRecord||phase==='retry')?'btn-primary':'btn-secondary';
 collect.disabled=!adapter.canWrite('/api/library/sync')||!project.metadata||hasLibraryDraft(adapter)||phase==='capture'||phase==='generate'||libraryBusy(library);
 collect.onclick=()=>sync(ctx);
 const warning=project.library?.draft?words('重新生成会替换待审稿。','A new draft replaces the current one.','再生成すると下書きが置き換わります。','Der bestehende Entwurf wird ersetzt.'):'';
 const retry=phase==='retry'?words('官网已采集，重试将沿用本次内容。','Retry uses the captured text.','取得済みの内容で再試行します。','Der nächste Versuch verwendet den erfassten Text.'):'';
 const pending=libraryBusy(library)?words('正在处理官网资料，请等待结果。','Processing website details. Awaiting results.','公式サイト情報を処理中です。結果をお待ちください。','Die Website wird verarbeitet. Ergebnis ausstehend.'):library.briefStatus==='review'?words('旧结果未应用，请检查任务结果。再次采集会发起新任务。','The previous result was not applied. Check the task result. Capturing again starts a new task.','前回の結果は未反映です。タスクの結果を確認してください。再取得すると新しいタスクが始まります。','Das vorherige Ergebnis wurde nicht übernommen. Prüfen Sie das Auftragsergebnis. Erneutes Erfassen startet einen neuen Auftrag.'):'';
 document.getElementById('sync-meta').textContent=[pending,retry,warning].filter(Boolean).join(' ');
}
export function renderAssetsView(ctx){return preserveView(ctx,'assets',()=>renderAssets(ctx))}
function renderAssets(ctx){
  const{adapter}=ctx,project=adapter.currentProject();
  renderLibrary(ctx,project);
  renderSync(ctx,project);
  const upload=document.getElementById('btn-open-upload');if(upload)upload.disabled=!adapter.canWrite('/api/library/upload');
  const editBtn=document.getElementById('btn-edit-profile');
  if(editBtn){
    editBtn.textContent=words('编辑资料','Edit details','編集','Bearbeiten');
    editBtn.hidden=!project.metadata;editBtn.disabled=!adapter.canWrite('/api/products/update')||libraryBusy(project.library);
  }
  const profile=document.getElementById('product-profile');
  if(profile){
    profile.replaceChildren();
    for(const [key,labelKey] of [['name','lbl_proj_name'],['siteUrl','lbl_site'],['signature','lbl_signature']]){
      const item=document.createElement('div');
      item.className='profile-meta-item';
      const term=document.createElement('dt'),value=document.createElement('dd');
      term.textContent=t(labelKey);
      const raw=project.metadata?.[key]||'';
      const safeUrl=key==='siteUrl'?safeHttpUrl(raw):'';
      if(safeUrl){
        const link=document.createElement('a');
        link.className='profile-meta-link';
        link.href=safeUrl;
        link.target='_blank';
        link.rel='noopener noreferrer';
        link.textContent=raw;
        value.append(link);
      }else if(raw){
        value.textContent=raw;
      }else{
        value.className='is-empty';
        value.textContent='—';
      }
      item.append(term,value);
      profile.append(item);
    }
  }
  document.getElementById('assets-next-bar').hidden=true;
  document.getElementById('asset-nudge').hidden=true;
  const grid=document.getElementById('product-facts-grid');
  grid.replaceChildren();
  const hasLegacyFacts=Boolean(project.siteSynced||project.facts.capabilities?.length||project.facts.scenarios?.length||project.facts.languages?.length);
  grid.hidden=project.canImportSnapshot===false||!hasLegacyFacts;
  for(const[key,title]of [['capabilities','facts_col1'],['scenarios','facts_col2'],['languages','facts_col3']]){
    const col=document.createElement('div');
    col.className='fact-col';
    const heading=document.createElement('h3');
    heading.textContent=t(title);
    col.append(heading);
    const list=document.createElement('ul');
    list.className='fact-list';
    const entries=project.facts[key]||[];
    for(const text of entries){
      const item=document.createElement('li');
      item.textContent=text;
      list.append(item);
    }
    col.append(list);
    if(!entries.length){
      const emptyNote=document.createElement('p');
      emptyNote.className='fact-empty';
      emptyNote.textContent=t('empty_category');
      col.append(emptyNote);
    }
    if(key==='capabilities'&&project.siteSynced&&project.facts.summary){
      const source=document.createElement('details');
      source.className='detail-pitch-toggle';
      uiKey(source,'website-source');
      const label=document.createElement('summary');
      label.textContent=t('website_source_original');
      uiKey(label,'website-source:toggle');
      const original=document.createElement('p');
      original.className='preserve-lines';
      original.textContent=project.facts.summary;
      source.append(label,original);
      col.append(source);
    }
    grid.append(col);
  }
  document.querySelectorAll('[data-asset-filter]').forEach(button=>button.setAttribute('aria-selected',String(button.dataset.assetFilter===adapter.state.assetFilter)));
  pruneThumbCache(project.productId,project.library?.assets);
  const gallery=document.getElementById('asset-gallery');
  gallery.replaceChildren();
  const visible=[...(project.library?.assets??[]),...project.assets].filter(asset=>{
    const type=asset.type.startsWith('video')?'video':'screenshot';
    return ['all',type].includes(adapter.state.assetFilter);
  }).sort((a,b)=>Number(Boolean(b.preferred))-Number(Boolean(a.preferred)));
  const decorate=gallerySelection(ctx,visible);
  for(const asset of visible){
   if(asset.type!=='screenshot'&&asset.type!=='video'&&asset.snapshotVersion==null){
    const video=asset.type.startsWith('video/');
    const card=el('button');card.className='asset-item';card.type='button';uiKey(card,'local:'+asset.id);
    const thumb=el('div',video?'▷':'▧');thumb.className='asset-thumb asset-metadata-placeholder';
    const info=el('div');info.className='asset-info';
    const title=el('span',asset.name);title.className='asset-title';
    const specs=el('span',formatAssetType(asset.type)+' · '+size(asset));specs.className='asset-specs';
    const source=el('span',asset.sourceUrl?words('来自官网','Website','公式サイト','Website'):words('手动上传','Uploaded','アップロード','Hochgeladen'));
    source.className='asset-purpose';
    info.append(title,source,specs);card.append(thumb,info);card.onclick=()=>preview(ctx,asset);appendAssetCard(ctx,gallery,card,asset,false,decorate);
    attachAssetThumb(ctx,project,asset,thumb,video);
    continue;
   }
    const card=document.createElement('button');
    card.type='button';
    card.className='asset-item';
    uiKey(card,'asset:'+asset.id);
    const thumb=document.createElement('div');
    thumb.className='asset-thumb asset-metadata-placeholder';
    thumb.textContent=asset.type==='video'?'▷':'▧';
    thumb.setAttribute('aria-hidden','true');
    const info=document.createElement('div');
    info.className='asset-info';
    for(const[key,className]of [['title','asset-title'],['purpose','asset-purpose'],['specs','asset-specs']]){
      const text=document.createElement('span');
      text.className=className;
      text.textContent=asset[key]||t('unknown');
      info.append(text);
    }
    card.append(thumb,info);
    card.onclick=()=>openModal(asset.title,body=>{
      const specs=document.createElement('p');
      specs.textContent=asset.specs;
      body.append(specs);
    });
    appendAssetCard(ctx,gallery,card,asset,true,decorate);
  }
  if(!gallery.children.length){
    const pending=adapter.state.assetFilter==='all'?pendingSiteMedia(project):[];
    if(pending.length&&adapter.state.trusted){
      const box=el('div');box.className='asset-gallery-empty asset-gallery-empty-sync';
      box.append(el('p',words('官网有 '+pending.length+' 项产品素材可直接同步到素材库。',pending.length+' product assets found on the website can be synced here.','公式サイトで見つかった '+pending.length+' 件の素材を取り込めます。',pending.length+' Produkt-Assets auf der Website können direkt übernommen werden.')));
      const importAll=uiKey(button(words('同步官网素材','Sync website assets','公式サイトの素材を取り込む','Website-Assets übernehmen'),()=>ctx.runAction(async()=>{
        for(const item of pending){try{await adapter.importMedia(item.id)}catch(error){if(error?.code==='PRODUCT_CONFLICT')break}}
      },{success:()=>t('save_ok')}),{disabled:!adapter.canWrite('/api/library/import-media'),compact:true}),'library-sync-media');
      box.append(importAll);
      gallery.append(box);
    }else{
      const note=document.createElement('p');
      note.className='asset-gallery-empty';
      note.textContent=adapter.state.trusted?t('empty_category'):t('unknown');
      gallery.append(note);
    }
  }
}
function openEditProfileModal(ctx){
 if(!ctx.adapter.canWrite('/api/products/update')||libraryBusy(ctx.adapter.currentProject().library))return;
 const {adapter}=ctx,meta=adapter.currentProject().metadata;
 if(!meta)return;
 openModal(words('编辑资料','Edit details','製品情報を編集','Produktdaten bearbeiten'),body=>{
  const form=el('form'),editFields={};
  form.className='compose-mail';
  const specs=[
   ['name',words('产品名称','Product name','製品名','Produktname'),true,'text',200],
   ['siteUrl',words('官网地址','Website','公式サイト','Website'),true,'url',500],
   ['signature',words('发信署名（选填）','Signature (optional)','署名（任意）','Signatur (optional)'),false,'text',200]
  ];
  for(const [key,caption,required,type,maxLength] of specs){
   const f=makeModalField(caption,'input',meta[key]??'');
   f.input.required=required;
   f.input.type=type;
   f.input.maxLength=maxLength;
   editFields[key]=f.input;
   form.append(f.wrap);
  }
  const status=el('p');status.className='tasks-feedback';status.setAttribute('role','status');
  const footer=el('div');footer.className='modal-footer';
  const cancel=el('button',words('取消','Cancel','キャンセル','Abbrechen'));cancel.type='button';cancel.className='btn-secondary';cancel.onclick=()=>closeModal();
  const save=el('button',words('保存','Save','保存','Speichern'));save.type='submit';save.className='btn-primary';save.disabled=!adapter.canWrite('/api/products/update')||libraryBusy(adapter.currentProject().library);
  footer.append(cancel,save);form.append(status,footer);
  form.onsubmit=async event=>{
   event.preventDefault();
   if(!adapter.canWrite('/api/products/update')||libraryBusy(adapter.currentProject().library)||save.disabled)return;
   const values=Object.fromEntries(Object.entries(editFields).map(([k,v])=>[k,v.value.trim()]));
   if(!values.name){status.setAttribute('role','alert');status.textContent=words('请填写产品名称。','Enter a product name.','製品名を入力してください。','Produktnamen eingeben.');editFields.name.focus();return}
   if(!safeHttpUrl(values.siteUrl)){status.setAttribute('role','alert');status.textContent=words('请填写完整官网地址。','Enter a complete website URL.','公式サイトの完全な URL を入力してください。','Vollständige Website-URL eingeben.');editFields.siteUrl.focus();return}
   save.disabled=true;cancel.disabled=true;status.textContent='';status.setAttribute('role','status');
   try{
    await adapter.updateProduct({domain:meta.domain??'',audience:meta.audience??'',...values,expectedVersion:meta.version});
    if(form.isConnected){closeModal();showToast(t('save_ok'))}
   }catch(e){
    if(form.isConnected){status.setAttribute('role','alert');status.textContent=adapter.errorText(e);save.disabled=!adapter.canWrite('/api/products/update')||libraryBusy(adapter.currentProject().library);cancel.disabled=false}
   }finally{ctx.onRenderAll()}
  };
  body.append(form);
 });
}
export function bindAssetsEvents(ctx){document.getElementById('btn-edit-profile')?.addEventListener('click',()=>openEditProfileModal(ctx));document.querySelectorAll('[data-asset-filter]').forEach(button=>button.addEventListener('click',()=>{ctx.adapter.setAssetFilter(button.dataset.assetFilter);ctx.onRenderAll()}));document.getElementById('btn-open-upload').addEventListener('click',()=>openUploadAssetModal(ctx));document.getElementById('btn-nudge-upload').addEventListener('click',()=>openUploadAssetModal(ctx));document.getElementById('btn-assets-go-tasks').addEventListener('click',()=>ctx.onNavigate('tasks'));document.getElementById('btn-version-history').addEventListener('click',()=>showLibraryHistory(ctx))}
