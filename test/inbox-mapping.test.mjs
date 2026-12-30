import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkbenchAdapter} from '../public/core/adapter.js';
import {setLang} from '../public/core/i18n.js';

test('Gmail conversations share inbox categories, retain unknown results and remain product scoped',async()=>{
 const threads=[
  {candidateId:'a',name:'Publication A',status:'sent',replies:[],at:'2026-12-15'},
  {candidateId:'b',name:'Publication B',status:'sent',replies:[{text:'Received message',at:'2026-12-16'}]},
  {candidateId:'c',name:'Publication C',status:'unknown',replies:[{text:'Message'}]},
  {candidateId:'d',name:'Publication D',status:'sent',followupStatus:'unknown',replies:[]}
 ];
 const location={href:'http://localhost/?projectId=fixture'};
 const raw={projectId:'fixture',productId:'default',csrf:'token',configVersion:1,config:{},history:{entries:[{title:'Development history'}]},mail:{threads},replies:{threads:[{intentId:'legacy',editorialName:'Legacy',messages:[{kind:'automatic_ack',summary:'Receipt'}]}]}};
 const adapter=createWorkbenchAdapter({location,storage:null,fetch:async()=>Response.json({...raw,productId:new URL(location.href).searchParams.get('productId')??'default',mail:{threads:location.href.includes('other')?[]:threads}})});
 await adapter.refresh();
 for(const lang of ['zh-CN','en','ja','de']){
  setLang(lang);const project=adapter.currentProject(),messages=project.messages;
  assert.equal(project.history,undefined);
  assert.deepEqual(messages.map(m=>m.category),['sent','replies','needs_assets','needs_assets','system']);
  assert.deepEqual(messages.filter(m=>m.gmailCandidateId!==undefined).map(m=>m.gmailCandidateId),['a','b','c','d']);
  assert.equal(messages[1].summary,'Received message');assert.equal(messages[1].time,'2026-12-16');
  assert.equal(messages[0].id,'gmail:a');
 }
 location.href='http://localhost/?projectId=fixture&productId=other';
 await adapter.refresh();assert.equal(adapter.currentProject().messages.some(m=>m.gmailCandidateId),false);
 setLang('zh-CN');
});
