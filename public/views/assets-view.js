import {preserveView,uiKey} from '../components/ui.js';
import {t,getLang} from '../core/i18n.js';
import {openModal} from '../components/modal.js';
export function openUploadAssetModal(){openModal(t('modal_upload_title'),body=>{const note=document.createElement('p');note.textContent=t('phase2');body.append(note)})}
function sync(ctx){return ctx.runAction(()=>ctx.adapter.syncWebsite(),{success:()=>t('snapshot_saved')});}
export function renderAssetsView(ctx){return preserveView(ctx,'assets',()=>renderAssets(ctx))}
function renderAssets(ctx){
  const{adapter}=ctx,project=adapter.currentProject();
  document.getElementById('sync-meta').textContent=project.siteSynced&&project.syncedAt?`${t('snapshot_note')} · ${project.syncedAt}`:t('snapshot_note');
  document.getElementById('btn-sync-site').textContent=t('snapshot_import');
  document.getElementById('btn-sync-site').disabled=!adapter.canWrite();
  document.getElementById('assets-next-bar').hidden=true;
  document.getElementById('asset-nudge').hidden=true;
  const grid=document.getElementById('product-facts-grid');
  grid.replaceChildren();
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
  const gallery=document.getElementById('asset-gallery');
  gallery.replaceChildren();
  for(const asset of project.assets.filter(asset=>adapter.state.assetFilter==='all'||asset.type===adapter.state.assetFilter)){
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
      const note=document.createElement('p');
      note.textContent=t('assets_metadata');
      const specs=document.createElement('p');
      specs.textContent=asset.specs;
      body.append(note,specs);
    });
    gallery.append(card);
  }
  if(!gallery.children.length){
    const note=document.createElement('p');
    note.className='asset-gallery-empty';
    note.textContent=adapter.state.trusted?t('assets_metadata'):t('unknown');
    gallery.append(note);
  }
}
export function bindAssetsEvents(ctx){document.querySelectorAll('[data-asset-filter]').forEach(button=>button.addEventListener('click',()=>{ctx.adapter.setAssetFilter(button.dataset.assetFilter);ctx.onRenderAll()}));document.getElementById('btn-sync-site').addEventListener('click',()=>sync(ctx));document.getElementById('btn-open-upload').addEventListener('click',openUploadAssetModal);document.getElementById('btn-nudge-upload').addEventListener('click',openUploadAssetModal);document.getElementById('btn-assets-go-tasks').addEventListener('click',()=>ctx.onNavigate('tasks'));document.getElementById('btn-version-history').addEventListener('click',()=>openModal(t('modal_ver_title'),body=>{for(const record of ctx.adapter.currentProject().materialHistory||[]){const item=document.createElement('p');item.textContent='v'+record.version+(record.createdAt?' · '+new Date(record.createdAt).toLocaleString():'');body.append(item)}if(!body.children.length){const empty=document.createElement('p');empty.textContent=t('no_history');body.append(empty)}}))}
