// 统一下拉控件：原生 select 仅作为值模型，焦点位于可键盘操作的按钮列表。
let active = null;
export function closeCustomSelects({restoreFocus = false} = {}) {
  if (!active) return;
  const {trigger, menu} = active;
  menu.remove(); trigger.setAttribute('aria-expanded', 'false'); active = null;
  if (restoreFocus) trigger.focus();
}
export function syncCustomSelect(select) {
  if (!select?._cselectLabel) return;
  select._cselectLabel.textContent = select.options[select.selectedIndex]?.textContent || '';
  select._cselectTrigger.disabled = select.disabled;
  const label = select.getAttribute('aria-label') || document.querySelector(`label[for="${select.id}"]`)?.textContent;
  if (label) select._cselectTrigger.setAttribute('aria-label', label + ': ' + select._cselectLabel.textContent);
}
export function syncAllCustomSelects() { document.querySelectorAll('.select-wrap > select').forEach(select => {enhanceSelect(select);syncCustomSelect(select)}); }
export function enhanceSelect(select) {
  if (!select || select._cselectEnhanced) { syncCustomSelect(select); return; }
  const wrap = select.closest('.select-wrap'); if (!wrap) return;
  select._cselectEnhanced = true; select.tabIndex = -1; select.setAttribute('aria-hidden','true'); wrap.classList.add('is-custom');
  const trigger = document.createElement('button'); trigger.type = 'button'; trigger.className = 'cselect-trigger'; trigger.setAttribute('aria-haspopup','listbox'); trigger.setAttribute('aria-expanded','false');
  const label = document.createElement('span'); label.className = 'cselect-label'; const arrow=document.createElement('span'); arrow.className='cselect-chevron'; arrow.textContent='⌄'; arrow.setAttribute('aria-hidden','true'); trigger.append(label,arrow);wrap.append(trigger); select._cselectLabel=label; select._cselectTrigger=trigger;
  const open = (edge = null) => {
    if(select.disabled)return;
    closeCustomSelects();const menu=document.createElement('div');menu.className='cselect-menu';menu.setAttribute('role','listbox');menu.setAttribute('aria-label',trigger.getAttribute('aria-label') || '');
    const options=[...select.options].filter(option=>!option.disabled);const buttons=[];
    for(const option of options){const item=document.createElement('button');item.type='button';item.className='cselect-option';item.setAttribute('role','option');item.setAttribute('aria-selected',String(option.value===select.value));item.textContent=option.textContent;item.tabIndex=-1;item.addEventListener('click',()=>{select.value=option.value;syncCustomSelect(select);closeCustomSelects({restoreFocus:true});select.dispatchEvent(new Event('change',{bubbles:true}));select.dispatchEvent(new Event('input',{bubbles:true}))});buttons.push(item);menu.append(item)}
    // 菜单在控件所属容器中定位，避免内联样式与 CSP 冲突。
    wrap.append(menu);trigger.setAttribute('aria-expanded','true');active={trigger,menu,select};const selected=Math.max(0,options.findIndex(option=>option.value===select.value));(buttons[edge==='end'?buttons.length-1:edge==='start'?0:selected])?.focus();
    menu.addEventListener('keydown',event=>{const index=buttons.indexOf(document.activeElement);let next=null;if(event.key==='ArrowDown')next=(index+1)%buttons.length;if(event.key==='ArrowUp')next=(index-1+buttons.length)%buttons.length;if(event.key==='Home')next=0;if(event.key==='End')next=buttons.length-1;if(next!==null){event.preventDefault();buttons[next]?.focus()}if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeCustomSelects({restoreFocus:true})}if(event.key==='Tab'){trigger.focus();closeCustomSelects()}});
  };
  trigger.addEventListener('click',event=>{event.stopPropagation();if(active?.trigger===trigger)closeCustomSelects();else open()});trigger.addEventListener('keydown',event=>{if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();open(event.key==='End'||event.key==='ArrowUp'?'end':'start')}});syncCustomSelect(select);
}
export function installCustomSelectGlobals() {
  syncAllCustomSelects();document.addEventListener('click',event=>{if(active&&!event.target.closest('.cselect-menu')&&!event.target.closest('.cselect-trigger'))closeCustomSelects()});window.addEventListener('resize',()=>closeCustomSelects());
}
