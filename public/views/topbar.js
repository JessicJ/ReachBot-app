import {hasCandidateDrafts,discardCandidateDrafts} from './tasks-view.js';
import {hasSettingsDraft} from './settings-view.js';
import {t,words} from '../core/i18n.js';
import {openModal,closeModal,makeModalField} from '../components/modal.js';
export function closeProjectMenu(){document.getElementById('project-menu').hidden=true;document.getElementById('project-trigger').setAttribute('aria-expanded','false')}
let context;
export function openNewProjectModal(){
 const ctx=context,p=ctx.adapter.currentProject().metadata??{};
 openModal(words('新增产品','Add product','製品を追加','Produkt hinzufügen'),body=>{
  const form=document.createElement('form'),fields={};
  form.className='compose-mail';
  const specs=[
   ['name',words('产品名称','Product name','製品名','Produktname'),true,'text',200],
   ['siteUrl',words('官网地址','Website','公式サイト','Website'),true,'url',500],
   ['signature',words('发信署名（选填）','Signature (optional)','署名（任意）','Signatur (optional)'),false,'text',200]
  ];
  for(const [key,label,required,type,maxLength] of specs){
   const f=makeModalField(label,'input','');
   f.input.required=required;
   f.input.type=type;
   f.input.maxLength=maxLength;
   fields[key]=f.input;
   form.append(f.wrap);
  }
  const status=document.createElement('p');
  status.className='tasks-feedback';
  status.setAttribute('role','status');
  const footer=document.createElement('div');
  footer.className='modal-footer';
  const cancel=document.createElement('button');
  cancel.type='button';
  cancel.className='btn-text';
  cancel.textContent=words('取消','Cancel','キャンセル','Abbrechen');
  cancel.onclick=()=>closeModal();
  const save=document.createElement('button');
  save.type='submit';
  save.className='btn-primary';
  save.disabled=!ctx.adapter.canWrite('/api/products/create');
  save.textContent=words('保存','Save','保存','Speichern');
  footer.append(cancel,save);
  form.append(status,footer);
  form.onsubmit=async event=>{
   event.preventDefault();
   if(save.disabled||!ctx.adapter.canWrite('/api/products/create'))return;
   save.disabled=true;
   cancel.disabled=true;
   status.textContent='';
   status.setAttribute('role','status');
   try{
    const values=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value.trim()]));
    const result=await ctx.adapter.createProject({domain:'',audience:'',...values,expectedVersion:p.version});
    ctx.adapter.selectProject(result.product.id);
   }catch(e){
    status.setAttribute('role','alert');
    status.textContent=ctx.adapter.errorText(e);
    save.disabled=false;
    cancel.disabled=false;
   }
  };
  body.append(form);
 });
}
export function renderTopbar(ctx){
 context=ctx;const {adapter}=ctx,project=adapter.currentProject();document.getElementById('project-avatar').textContent=project.name.slice(0,1);document.getElementById('project-name').textContent=project.name;
 const count=project.messages.filter(m=>['replies','needs_assets'].includes(m.category)).length,badge=document.getElementById('nav-inbox-count');badge.textContent=adapter.state.trusted?count:'';badge.hidden=!adapter.state.trusted||count===0;
 const menu=document.getElementById('project-menu');menu.replaceChildren();
 const add=(label,fn,path)=>{const b=document.createElement('button');b.type='button';b.className='popover-item';b.setAttribute('role','menuitem');b.textContent=label;b.disabled=!adapter.canWrite(path);b.onclick=()=>{closeProjectMenu();document.getElementById('project-trigger').focus();fn()};menu.append(b)};
 for(const p of adapter.listProjects())add(p.name+(p.id===project.productId?' ✓':''),()=>{if((hasSettingsDraft(adapter)||hasCandidateDrafts(adapter))&&!globalThis.confirm(words('放弃未保存的更改并切换产品？','Discard unsaved changes and switch products?','未保存の変更を破棄して製品を切り替えますか？','Ungespeicherte Änderungen verwerfen und Produkt wechseln?')))return;discardCandidateDrafts(adapter);adapter.selectProject(p.id)});
 add(t('menu_new_project'),()=>openNewProjectModal(),'/api/products/create');
}
export function bindTopbarEvents(ctx){context=ctx;const trigger=document.getElementById('project-trigger');trigger.addEventListener('click',()=>{const menu=document.getElementById('project-menu');const opening=menu.hidden;menu.hidden=!opening;trigger.setAttribute('aria-expanded',String(opening));if(opening)menu.querySelector('button')?.focus()});document.addEventListener('click',event=>{if(!event.target.closest('.project-switcher-wrap'))closeProjectMenu()});document.getElementById('project-menu').addEventListener('keydown',event=>{if(event.key==='Escape'){closeProjectMenu();trigger.focus()}if(event.key==='Tab'){trigger.focus();closeProjectMenu()}});document.querySelectorAll('.nav-tab').forEach(tab=>{
 tab.addEventListener('pointerdown',()=>tab.classList.add('pointer-focus'));
 for(const event of ['blur','keydown'])tab.addEventListener(event,()=>tab.classList.remove('pointer-focus'));
 tab.addEventListener('click',event=>{if(event.detail>0)tab.classList.add('pointer-focus');ctx.onNavigate(tab.dataset.view)});
})}
