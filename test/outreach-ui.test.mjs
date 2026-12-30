import test from 'node:test';
import assert from 'node:assert/strict';
import {openOutreachReview,renderOutreachPanel,openCampaignSamples} from '../public/views/tasks-view.js';
import {setLang} from '../public/core/i18n.js';
class Node{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.value='';this.attributes={};this.hidden=true;this.disabled=false;this.classList={add(){},remove(){}};this.isConnected=true;}
 append(...nodes){for(const n of nodes){if(typeof n==='string'){const text=new Node();text.textContent=n;this.children.push(text)}else this.children.push(n)}}
 replaceChildren(...nodes){this.children=[];this.append(...nodes)}
 set textContent(s){this.text=String(s);this.children=[]}get textContent(){return (this.text??'')+this.children.map(n=>n.textContent).join(' ')}
 setAttribute(k,v){this.attributes[k]=v}getAttribute(k){return this.attributes[k]}focus(){}
}
const all=n=>[n,...n.children.flatMap(all)];
function fixture(count=1){const prior=globalThis.document,nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)};globalThis.document={getElementById:node,createElement:tag=>new Node(tag),querySelector:node,querySelectorAll:()=>[],activeElement:null};const drafts=Array.from({length:count},(_,i)=>({candidateId:'c'+i,version:2,to:'editor@example.org',subject:'Reviewed subject',text:'Reviewed body',stale:false,review:{checked:true,issues:[]}}));const project={productId:'p',gmail:{connected:true},mail:{enabled:true,sender:'sender@example.org',outreach:{drafts,jobs:[],stats:{sent:2}}},live:{candidates:drafts.map(d=>({id:d.candidateId,name:d.candidateId}))}};const calls=[],ctx={adapter:{state:{currentProjectId:'w',projectEpoch:Math.random()},currentProject:()=>project,canWrite:()=>true,mailAction:async(...a)=>calls.push(a),errorText:e=>e.message},onRenderAll(){}};return {project,ctx,calls,node,find:fn=>all(node('modal-body')).find(fn),many:fn=>all(node('modal-body')).filter(fn),close(){globalThis.document=prior;setLang('zh-CN')}};}
test('real delivery requires selection and explicit confirmation and uses saved versions',async()=>{const x=fixture();try{openOutreachReview(x.ctx);const form=x.find(n=>n.tagName==='form'),boxes=x.many(n=>n.type==='checkbox');await form.onsubmit({preventDefault(){}});assert.equal(x.calls.length,0);boxes[0].checked=true;boxes[1].checked=true;await form.onsubmit({preventDefault(){}});assert.deepEqual(x.calls,[['authorize',{items:[{candidateId:'c0',version:2}],expectedSender:'sender@example.org',mode:'batch',due:'',confirmed:true}]]);}finally{x.close()}});
test('authorization rejects too many items and stale drafts remain unselectable',async()=>{const x=fixture(11);try{openOutreachReview(x.ctx);for(const n of x.many(n=>n.type==='checkbox'))n.checked=true;await x.find(n=>n.tagName==='form').onsubmit({preventDefault(){}});assert.equal(x.calls.length,0);x.project.mail.outreach.drafts[0].stale=true;openOutreachReview(x.ctx);assert.equal(x.many(n=>n.type==='checkbox')[0].disabled,true);}finally{x.close()}});
test('scheduled delivery requires a future time and resets agreement when mode changes',async()=>{const x=fixture();try{openOutreachReview(x.ctx);const mode=x.find(n=>n.tagName==='select');mode.value='auto';mode.onchange();const boxes=x.many(n=>n.type==='checkbox');boxes.forEach(n=>n.checked=true);x.find(n=>n.type==='time').value='bad';x.find(n=>n.type==='time').oninput();boxes.at(-1).checked=true;await x.find(n=>n.tagName==='form').onsubmit({preventDefault(){}});assert.equal(x.calls.length,0);}finally{x.close()}});
test('outreach summaries are localized and queued jobs can be revoked independently',async()=>{const x=fixture();try{const titles=new Set();for(const lang of ['zh-CN','en','de','ja']){setLang(lang);const root=new Node();x.project.mail.outreach.jobs=[{id:'job',candidateId:'c0',status:'queued'}];renderOutreachPanel(x.ctx,x.project,root);titles.add(root.children[0].children[0].children[0].textContent);await all(root).filter(n=>n.tagName==='button').at(-1).onclick();}assert.equal(titles.size,4);assert.deepEqual(x.calls[0],['revoke',{id:'job'}]);}finally{x.close()}});

test('scheduled emails preview each market time and submit the confirmed per-item instants',async()=>{
 const x=fixture(2);try{
  x.project.mail.outreach.drafts[0].market='JP';x.project.mail.outreach.drafts[1].market='FR';
  openOutreachReview(x.ctx);
  const mode=x.find(n=>n.tagName==='select');mode.value='auto';mode.onchange();
  const boxes=x.many(n=>n.type==='checkbox');boxes[0].checked=boxes[1].checked=true;
  const time=x.find(n=>n.type==='time');time.value='10:00';time.oninput();
  const preview=x.find(n=>n.className==='delivery-time-preview');
  assert.match(preview.textContent,/Asia\/Tokyo/);assert.match(preview.textContent,/Europe\/Paris/);
  boxes.at(-1).checked=true;
  const before=preview.textContent;
  await x.find(n=>n.tagName==='form').onsubmit({preventDefault(){}});
  assert.equal(x.calls.length,1);
  const body=x.calls[0][1];assert.equal(body.localTime,'10:00');assert.equal(body.due,'');
  assert.equal(body.items.length,2);assert.notEqual(body.items[0].due,body.items[1].due);
  for(const item of body.items)assert.ok(before.includes(item.due));
 }finally{x.close()}
});

test('editing local delivery time clears agreement and refreshes the locked preview',()=>{
 const x=fixture();try{
  x.project.mail.outreach.drafts[0].market='JP';openOutreachReview(x.ctx);
  const mode=x.find(n=>n.tagName==='select');mode.value='auto';mode.onchange();
  const boxes=x.many(n=>n.type==='checkbox');boxes[0].checked=true;
  const time=x.find(n=>n.type==='time');time.value='10:00';time.oninput();
  boxes.at(-1).checked=true;time.value='11:00';time.oninput();
  assert.equal(boxes.at(-1).checked,false);
  assert.match(x.find(n=>n.className==='delivery-time-preview').textContent,/11:00/);
 }finally{x.close()}
});
test('smart review selection never grants delivery without a fresh explicit agreement',async()=>{
 const x=fixture(2);
 try{
  openOutreachReview(x.ctx,{eligibleIds:new Set(['c0'])});
  const boxes=x.many(n=>n.type==='checkbox');
  assert.equal(boxes[0].checked,true);
  assert.equal(Boolean(boxes[1].checked),false);
  assert.equal(Boolean(boxes.at(-1).checked),false);
  await x.find(n=>n.tagName==='form').onsubmit({preventDefault(){}});
  assert.equal(x.calls.length,0);
 }finally{x.close()}
});
test('individual review rejects two selected messages even with explicit agreement',async()=>{
 const x=fixture(2);
 try{
  x.project.mail.outreach.campaign={preferences:{mode:'individual'}};
  openOutreachReview(x.ctx);
  for(const box of x.many(n=>n.type==='checkbox'))box.checked=true;
  await x.find(n=>n.tagName==='form').onsubmit({preventDefault(){}});
  assert.equal(x.calls.length,0);
 }finally{x.close()}
});

test('distribution renders every checked group, separates exceptions and opens only the selected group without sending',()=>{
 const x=fixture(8);
 try{
  const {outreach}=x.project.mail,root=new Node();
  outreach.campaign={preferences:{mode:'smart',version:1}};
  outreach.drafts.forEach((d,i)=>{
   Object.assign(d,{market:'US',language:'en',subject:'Subject '+i,text:'Body '+i});
   x.project.live.candidates[i].quality={type:['blog','blog','review','newsletter','directory','launch','tech','blog'][i]};
  });
  outreach.drafts[7].review.issues=['Check this claim'];
  renderOutreachPanel(x.ctx,x.project,root);
  const groups=all(root).filter(n=>n.className==='campaign-sample');
  assert.equal(groups.length,6);
  assert.ok(groups.every(group=>all(group).filter(n=>n.tagName==='pre').length===1));
  assert.match(groups[0].textContent,/Body 0/);
  assert.doesNotMatch(root.textContent,/Body [17]/);
  const issues=all(root).find(n=>n.textContent==='只看异常');
  assert.equal(issues.disabled,false);
  all(groups[0]).find(n=>n.tagName==='button').onclick();
  const body=x.node('modal-body');
  assert.match(body.textContent,/Body 0/);
  assert.doesNotMatch(body.textContent,/Body [2-7]/);
  assert.equal(x.calls.length,0);
 }finally{x.close()}
});

test('review shows channel rationale and sends revision feedback only for the selected draft',async()=>{
 const x=fixture();try{
  setLang('en');const d=x.project.mail.outreach.drafts[0];d.rationale='This channel requests practical examples.';d.language='en';d.market='US';
  x.project.live.candidates[0].version=4;
  openCampaignSamples(x.ctx,true);
  assert.ok(x.find(n=>n.textContent===d.rationale));
  const revision=x.find(n=>n.tagName==='textarea');revision.value='  Use a shorter opening  ';
  await x.find(n=>n.tagName==='button'&&n.textContent==='Regenerate').onclick();
  assert.deepEqual(x.calls,[['prepare',{candidateId:'c0',expectedVersion:4,draftVersion:2,language:'en',market:'US',revisionRequest:'Use a shorter opening'}]]);
 }finally{x.close()}
});
test('individual draft editor displays rationale and accepts channel-specific feedback',async()=>{
 const x=fixture();try{
  setLang('en');const d=x.project.mail.outreach.drafts[0];d.rationale='An editorial audience needs concise details.';d.language='en';d.market='US';x.project.live.candidates[0].version=5;
  openCampaignSamples(x.ctx,true);
  await x.find(n=>n.tagName==='button'&&n.textContent==='Review draft').onclick();
  assert.ok(x.find(n=>n.textContent===d.rationale));
  const textareas=x.many(n=>n.tagName==='textarea');textareas.at(-1).value='Emphasize the use case';
  await x.find(n=>n.tagName==='button'&&n.textContent==='Revise with feedback').onclick();
  assert.deepEqual(x.calls,[['prepare',{candidateId:'c0',expectedVersion:5,draftVersion:2,language:'en',market:'US',revisionRequest:'Emphasize the use case'}]]);
 }finally{x.close()}
});
test('unsaved manual changes block single and batch revision and remain available',async()=>{
 const x=fixture();try{
  setLang('en');openCampaignSamples(x.ctx,true);await x.find(n=>n.tagName==='button'&&n.textContent==='Review draft').onclick();
  const message=x.many(n=>n.tagName==='textarea')[0];message.value='Unsaved human copy';message.oninput();
  const rewrite=x.find(n=>n.textContent==='Revise with feedback');assert.equal(rewrite.disabled,true);await rewrite.onclick();assert.equal(x.calls.length,0);
  assert.ok(x.find(n=>n.textContent==='Save draft changes before requesting a revision.'));
  openCampaignSamples(x.ctx,true);assert.equal(x.find(n=>n.tagName==='button'&&n.textContent==='Regenerate').disabled,true);
  await x.find(n=>n.tagName==='button'&&n.textContent==='Review draft').onclick();
  assert.equal(x.many(n=>n.tagName==='textarea')[0].value,'Unsaved human copy');
 }finally{x.close()}
});
test('revision locks editing during its request and preserves any later manual input',async()=>{
 const x=fixture();try{
  setLang('en');let release;x.ctx.adapter.mailAction=()=>new Promise(resolve=>{release=resolve});
  openCampaignSamples(x.ctx,true);await x.find(n=>n.tagName==='button'&&n.textContent==='Review draft').onclick();
  const message=x.many(n=>n.tagName==='textarea')[0],rewrite=x.find(n=>n.textContent==='Revise with feedback');
  const pending=rewrite.onclick();assert.equal(message.disabled,true);
  message.value='Later input';message.oninput();release();await pending;
  assert.equal(message.value,'Later input');assert.equal(message.disabled,false);assert.equal(rewrite.disabled,true);
  assert.equal(x.node('modal-backdrop').hidden,false);
 }finally{x.close()}
});

test('both revision entry points explain saved content use in four languages',async()=>{
 const x=fixture();try{
  const notices=new Set();
  for(const lang of ['zh-CN','en','ja','de']){
   setLang(lang);openCampaignSamples(x.ctx,true);
   const notice=x.find(n=>n.tagName==='p'&&/已保存的主题和正文|saved subject and message|保存済みの件名と本文|gespeicherten Betreff und Text/.test(n.textContent));
   assert.ok(notice);notices.add(notice.textContent);
   const edit=x.find(n=>n.tagName==='button'&&n.textContent===({ 'zh-CN':'审核稿件',en:'Review draft',ja:'下書きを確認',de:'Entwurf prüfen'}[lang]));
   assert.ok(edit);await edit.onclick();
   assert.ok(x.find(n=>n.tagName==='p'&&n.textContent===notice.textContent));
  }
  assert.equal(notices.size,4);
 }finally{x.close()}
});
