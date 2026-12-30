import test from 'node:test';
import assert from 'node:assert/strict';
import {nextStep,renderNextStep} from '../public/components/next-step.js';
import {setLang} from '../public/core/i18n.js';

function fixture(){
 return {productId:'product',library:{},live:{candidates:[]},mail:{threads:[],outreach:{drafts:[],jobs:[]}}};
}
test('routine profile, channel and draft states never show a workbench banner',()=>{
 const p=fixture();
 const quiet=()=>{for(const view of ['inbox','tasks','assets','settings'])assert.equal(nextStep(p,view),null)};
 quiet();
 p.library={site:{version:1},approved:{sourceVersion:1}};quiet();
 p.live.candidates=[{id:'a',name:'t3n',status:'shortlisted'}];p.live.recommendations=['a'];quiet();
 p.mail.outreach.drafts=[{candidateId:'a',version:1}];quiet();
 p.mail.outreach.drafts[0].kind='form';quiet();
 p.mail.outreach.jobs=[{candidateId:'a',status:'queued'}];quiet();
});
test('uncertain outcomes still point to verification and disappear after resolution',()=>{
 const p=fixture();
 p.mail.outreach.jobs=[{candidateId:'a',status:'unknown'}];
 assert.deepEqual(nextStep(p,'tasks'),{kind:'queue',id:'a'});
 assert.equal(nextStep(p,'settings'),null);
 p.mail.threads=[{candidateId:'b',followupStatus:'unknown'}];
 assert.deepEqual(nextStep(p,'inbox'),{kind:'verify',id:'b'});
 p.mail.outreach.jobs[0].status='sent';p.mail.threads[0].followupStatus='sent';
 assert.equal(nextStep(p,'inbox'),null);
});
test('localized guidance only navigates and rejects stale, switched or untrusted contexts',()=>{
 const prior=globalThis.document;
 function element(){return {children:[],append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes}}}
 const panel=element(),p=fixture(),calls=[],labels=new Set();

 p.mail.threads=[{candidateId:'a',status:'unknown'}];
 const state={currentView:'inbox',projectEpoch:1,trusted:true};
 const ctx={adapter:{state,currentProject:()=>p,canWrite:()=>true},openStep:step=>calls.push(step.kind)};
 globalThis.document={createElement:element,getElementById:()=>panel};
 try{
  for(const lang of ['zh-CN','en','ja','de']){
   setLang(lang);renderNextStep(ctx,p);const go=panel.children[1];
   labels.add(go.textContent);go.onclick();state.projectEpoch++;go.onclick();
  }
  assert.equal(labels.size,4);assert.deepEqual(calls,Array(4).fill('verify'));
  renderNextStep(ctx,p);const stale=panel.children[1];p.mail.threads=[];stale.onclick();
  assert.equal(calls.length,4);
  p.library={site:{version:1},approved:{sourceVersion:1}};
  p.live.candidates=[{id:'a',name:'t3n',status:'shortlisted'}];
  renderNextStep(ctx,p);assert.equal(panel.hidden,true);assert.equal(panel.children.length,0);
  p.mail.threads=[{candidateId:'a',status:'unknown'}];
  state.trusted=false;renderNextStep(ctx,p);assert.equal(panel.hidden,true);assert.equal(panel.children.length,0);
 }finally{globalThis.document=prior;setLang('zh-CN')}
});

test('form drafts stay out of email delivery without a banner',async()=>{
 const {currentCampaignDrafts}=await import('../public/views/tasks-view.js');
 const p=fixture();
 p.library={site:{version:1},approved:{sourceVersion:1}};
 p.live.candidates=[{id:'directory'},{id:'editor'}];
 const email={candidateId:'editor',version:1};
 p.mail.outreach.drafts=[{kind:'form',candidateId:'directory',version:1},email];
 assert.equal(nextStep(p,'tasks'),null);
 assert.deepEqual(currentCampaignDrafts(p),[email]);
 p.live.candidates[0].status='submitted';
 assert.equal(nextStep(p,'tasks'),null);
});
