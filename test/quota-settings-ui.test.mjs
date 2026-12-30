import test from 'node:test';
import assert from 'node:assert/strict';
import {renderQuotaSettings} from '../public/views/settings-view.js';
import {setLang} from '../public/core/i18n.js';

test('runtime allowance shows saved daily counts, zone and bounded fields in four languages',()=>{
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.attrs={}}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes}
  setAttribute(k,v){this.attrs[k]=v}
 }
 const prior=globalThis.document,host=new Element('section');
 globalThis.document={getElementById:()=>host,createElement:tag=>new Element(tag)};
 const walk=n=>[n,...n.children.flatMap(walk)];
 try{
  let previousInputs;
  for(const lang of ['zh-CN','en','ja','de']){
   setLang(lang);
   renderQuotaSettings({timezone:'Asia/Shanghai',config:{dailyCalls:200,runCalls:50,searchRequests:12,searchSeconds:900},budget:{day:'2026-12-16',daily:{used:23,limit:200,remaining:177}}});
   const nodes=walk(host),text=nodes.map(n=>n.textContent??'').join(' ');
   assert.match(text,/23 \/ 200/);assert.match(text,/177/);assert.match(text,/Asia\/Shanghai/);assert.match(text,/2026-12-16/);
   assert.match(text,/15/);
   const options=nodes.find(n=>n.tag==='details');assert.ok(options);assert.notEqual(options.open,true);
   const inputs=nodes.filter(n=>n.tag==='input');
   if(previousInputs)inputs.forEach((input,i)=>assert.equal(input,previousInputs[i]));
   previousInputs=inputs;
   assert.deepEqual(nodes.filter(n=>n.tag==='input').map(n=>[n.value,n.min,n.max]),[['200','1','1000'],['50','1','1000'],['12','1','1000'],['900','1','86400']]);
  }
  renderQuotaSettings({config:{dailyCalls:200}},{values:{dailyCalls:'250'}});
  assert.equal(host.quotaNodes.options.open,true);
  host.quotaNodes.options.open=false;
  renderQuotaSettings({config:{dailyCalls:200}},{invalid:['dailyCalls']});
  assert.equal(host.quotaNodes.options.open,true);
  assert.equal(host.quotaNodes.inputs.dailyCalls.attrs['aria-invalid'],'true');
 }finally{globalThis.document=prior;setLang('zh-CN')}
});
