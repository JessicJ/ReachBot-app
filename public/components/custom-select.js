// 统一下拉与时间选择控件：原生控件仅作为值模型，交互层使用统一视觉与键盘可达的浮层。
import {words} from '../core/i18n.js';
let active = null;
let activeTime = null;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const pad2 = n => String(n).padStart(2, '0');
export function closeCustomSelects({restoreFocus = false, commitTime = false} = {}) {
  if (active) {
    const {trigger, menu} = active;
    menu.remove(); trigger.setAttribute('aria-expanded', 'false'); active = null;
    if (restoreFocus) trigger.focus?.();
  }
  if (activeTime) {
    const current = activeTime;
    activeTime = null;
    current.close({restoreFocus, commit: commitTime ? 'outside' : false});
  }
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
  const label = document.createElement('span'); label.className = 'cselect-label'; const arrow=document.createElement('span'); arrow.className='cselect-chevron'; arrow.setAttribute('aria-hidden','true'); trigger.append(label,arrow);wrap.append(trigger); select._cselectLabel=label; select._cselectTrigger=trigger;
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

function clockIcon() {
  if (typeof document.createElementNS === 'function') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('class', 'ctime-icon');
    svg.setAttribute('aria-hidden', 'true');
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', '8'); circle.setAttribute('cy', '8'); circle.setAttribute('r', '6.25');
    circle.setAttribute('fill', 'none'); circle.setAttribute('stroke', 'currentColor'); circle.setAttribute('stroke-width', '1.35');
    const hands = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    hands.setAttribute('d', 'M8 4.6v3.6l2.5 1.5');
    hands.setAttribute('fill', 'none'); hands.setAttribute('stroke', 'currentColor'); hands.setAttribute('stroke-width', '1.35'); hands.setAttribute('stroke-linecap', 'round'); hands.setAttribute('stroke-linejoin', 'round');
    svg.append(circle, hands);
    return svg;
  }
  const span = document.createElement('span');
  span.className = 'ctime-icon';
  span.setAttribute('aria-hidden', 'true');
  return span;
}

export function syncTimeInput(input) {
  if (!input?._ctimeValue) return;
  const val = HHMM.test(input.value || '') ? input.value : '';
  input._ctimeValue.textContent = val || '--:--';
  input._ctimeValue.classList?.toggle?.('is-placeholder', !val);
  input._ctimeTrigger.disabled = Boolean(input.disabled);
  const label = input.getAttribute?.('aria-label') || (input.id ? document.querySelector?.(`label[for="${input.id}"]`)?.textContent : '');
  if (label) input._ctimeTrigger.setAttribute('aria-label', `${label}: ${val || '--:--'}`);
}

export function enhanceTimeInput(input, {labelText = ''} = {}) {
  if (!input) return null;
  if (input._ctimeWrap) { syncTimeInput(input); return input._ctimeWrap; }
  const wrap = document.createElement('div');
  wrap.className = 'ctime-wrap';
  const parent = input.parentNode;
  if (parent && typeof parent.insertBefore === 'function') parent.insertBefore(wrap, input);
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  input.classList?.add?.('ctime-native');

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'ctime-trigger';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');
  const valSpan = document.createElement('span');
  valSpan.className = 'ctime-value';
  trigger.append(valSpan, clockIcon());
  wrap.append(input, trigger);

  input._ctimeWrap = wrap;
  input._ctimeTrigger = trigger;
  input._ctimeValue = valSpan;
  if (labelText && !input.getAttribute?.('aria-label')) input.setAttribute('aria-label', labelText);

  const commitValue = next => {
    if (!HHMM.test(next) || next === input.value) { syncTimeInput(input); return; }
    input.value = next;
    syncTimeInput(input);
    if (typeof input.dispatchEvent === 'function' && typeof Event === 'function') {
      input.dispatchEvent(new Event('input', {bubbles: true}));
      input.dispatchEvent(new Event('change', {bubbles: true}));
    } else {
      input.oninput?.();
      input.onchange?.();
    }
  };

  const open = () => {
    if (input.disabled) return;
    closeCustomSelects({commitTime: true});
    const initial = HHMM.exec(input.value || '');
    let selH = initial ? Number(initial[1]) : 10;
    let selM = initial ? Number(initial[2]) : 0;
    let dirty = false;

    const menu = document.createElement('div');
    menu.className = 'ctime-menu';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', labelText || trigger.getAttribute('aria-label') || words('选择时间', 'Select time', '時刻を選択', 'Uhrzeit wählen'));

    const head = document.createElement('div');
    head.className = 'ctime-head';
    const hLbl = document.createElement('span'); hLbl.textContent = words('时', 'Hr', '時', 'Std');
    const mLbl = document.createElement('span'); mLbl.textContent = words('分', 'Min', '分', 'Min');
    head.append(hLbl, mLbl);

    const cols = document.createElement('div');
    cols.className = 'ctime-cols';
    const hourCol = document.createElement('div');
    hourCol.className = 'ctime-col';
    hourCol.setAttribute('role', 'listbox');
    hourCol.setAttribute('aria-label', hLbl.textContent);
    const minCol = document.createElement('div');
    minCol.className = 'ctime-col';
    minCol.setAttribute('role', 'listbox');
    minCol.setAttribute('aria-label', mLbl.textContent);

    const hourBtns = [];
    const minBtns = [];
    const preview = () => {
      valSpan.textContent = `${pad2(selH)}:${pad2(selM)}`;
      valSpan.classList?.remove?.('is-placeholder');
      hourBtns.forEach((b, i) => b.setAttribute('aria-selected', String(i === selH)));
      minBtns.forEach((b, i) => b.setAttribute('aria-selected', String(i === selM)));
    };

    for (let h = 0; h < 24; h++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctime-opt';
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(h === selH));
      btn.textContent = pad2(h);
      btn.addEventListener?.('click', e => {
        e.stopPropagation();
        selH = h;
        dirty = true;
        preview();
      });
      hourBtns.push(btn);
      hourCol.append(btn);
    }
    for (let m = 0; m < 60; m++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctime-opt';
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(m === selM));
      btn.textContent = pad2(m);
      btn.addEventListener?.('click', e => {
        e.stopPropagation();
        selM = m;
        dirty = true;
        preview();
      });
      minBtns.push(btn);
      minCol.append(btn);
    }
    cols.append(hourCol, minCol);

    const foot = document.createElement('div');
    foot.className = 'ctime-foot';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'ctime-cancel';
    cancelBtn.textContent = words('取消', 'Cancel', 'キャンセル', 'Abbrechen');
    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'ctime-apply';
    applyBtn.textContent = words('确定', 'Done', '決定', 'OK');

    const close = ({restoreFocus = false, commit = false} = {}) => {
      menu.remove();
      wrap.classList?.remove?.('is-open');
      trigger.setAttribute('aria-expanded', 'false');
      const shouldCommit = commit === 'apply' ? (dirty || !initial) : commit === 'outside' ? dirty : Boolean(commit && dirty);
      if (shouldCommit) commitValue(`${pad2(selH)}:${pad2(selM)}`);
      else syncTimeInput(input);
      if (restoreFocus) trigger.focus?.();
    };

    cancelBtn.addEventListener?.('click', e => { e.stopPropagation(); activeTime = null; close({restoreFocus: true, commit: false}); });
    applyBtn.addEventListener?.('click', e => { e.stopPropagation(); activeTime = null; close({restoreFocus: true, commit: 'apply'}); });
    foot.append(cancelBtn, applyBtn);
    menu.append(head, cols, foot);

    if (typeof trigger.getBoundingClientRect === 'function' && typeof window !== 'undefined') {
      const rect = trigger.getBoundingClientRect();
      if (window.innerHeight - rect.bottom < 300 && rect.top > 300) menu.classList.add('is-above');
    }

    wrap.append(menu);
    wrap.classList?.add?.('is-open');
    trigger.setAttribute('aria-expanded', 'true');
    activeTime = {trigger, menu, wrap, close};

    const centerSelected = (col, btn) => {
      if (!btn || typeof col.clientHeight !== 'number' || !col.clientHeight) return;
      col.scrollTop = Math.max(0, btn.offsetTop - col.clientHeight / 2 + btn.offsetHeight / 2);
    };
    centerSelected(hourCol, hourBtns[selH]);
    centerSelected(minCol, minBtns[selM]);
    hourBtns[selH]?.focus?.({preventScroll: true});

    menu.addEventListener?.('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation();
        activeTime = null; close({restoreFocus: true, commit: false});
      } else if (event.key === 'Enter' && document.activeElement !== cancelBtn) {
        event.preventDefault(); event.stopPropagation();
        activeTime = null; close({restoreFocus: true, commit: 'apply'});
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const inHour = hourBtns.includes(document.activeElement);
        const inMin = minBtns.includes(document.activeElement);
        if (!inHour && !inMin) return;
        event.preventDefault();
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        if (inHour) {
          selH = (selH + delta + 24) % 24;
          dirty = true; preview();
          hourBtns[selH]?.focus?.();
        } else {
          selM = (selM + delta + 60) % 60;
          dirty = true; preview();
          minBtns[selM]?.focus?.();
        }
      }
    });
  };

  trigger.addEventListener?.('click', event => {
    event.stopPropagation();
    if (activeTime?.trigger === trigger) {
      const current = activeTime;
      activeTime = null;
      current.close({restoreFocus: false, commit: false});
    } else open();
  });
  trigger.addEventListener?.('keydown', event => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      open();
    }
  });
  input.addEventListener?.('click', event => {
    event.preventDefault();
    trigger.click?.();
  });
  input.addEventListener?.('change', () => syncTimeInput(input));
  input.addEventListener?.('input', () => syncTimeInput(input));
  syncTimeInput(input);
  return wrap;
}

export function installCustomSelectGlobals() {
  syncAllCustomSelects();
  document.addEventListener('click', event => {
    if (active && !event.target.closest?.('.cselect-menu') && !event.target.closest?.('.cselect-trigger')) closeCustomSelects();
    if (activeTime && !event.target.closest?.('.ctime-menu') && !event.target.closest?.('.ctime-trigger')) {
      const current = activeTime;
      activeTime = null;
      current.close({restoreFocus: false, commit: 'outside'});
    }
  });
  window.addEventListener('resize', () => closeCustomSelects());
}
