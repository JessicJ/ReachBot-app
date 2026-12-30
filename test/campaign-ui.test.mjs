import test from 'node:test';
import assert from 'node:assert/strict';
import {campaignIssues,representativeDrafts,campaignDraftGroups} from '../public/views/tasks-view.js';
test('sample coverage prefers unseen market, language and category',()=>{
 const drafts=[
  {candidateId:'a',market:'US',language:'en',text:'short'},
  {candidateId:'b',market:'US',language:'en',text:'same'},
  {candidateId:'c',market:'JP',language:'ja',text:'x'.repeat(1000)},
  {candidateId:'d',market:'DE',language:'de',text:'short'}
 ];
 const sample=representativeDrafts(drafts,[{id:'a',type:'media'},{id:'b',type:'media'},{id:'c',type:'review'},{id:'d',type:'blog'}],3);
 assert.deepEqual(sample.map(x=>x.candidateId),['a','c','d']);
 assert.equal(drafts.length,4);
});
test('only checked current drafts with recipient and no issues qualify',()=>{
 assert.deepEqual(campaignIssues({to:'a@b.org',review:{checked:true,issues:[]}}),[]);
 for(const draft of [
  {to:'a@b.org'},
  {to:'a@b.org',review:{checked:false,issues:[]}},
  {to:'',review:{checked:true,issues:[]}},
  {to:'a@b.org',stale:true,review:{checked:true,issues:[]}},
  {to:'a@b.org',review:{checked:true,issues:['unsupported claim']}}
 ])assert.ok(campaignIssues(draft).length);
});
test('current campaign scope excludes other batches, processed channels and delivered drafts',async()=>{
 const {currentCampaignDrafts}=await import('../public/views/tasks-view.js');
 const project={live:{candidates:[{id:'a'},{id:'b'},{id:'c',status:'skipped'},{id:'d'},{id:'e'}]},mail:{threads:[{candidateId:'d'}],outreach:{drafts:['a','b','c','d','e'].map(candidateId=>({candidateId})),jobs:[{candidateId:'e',status:'sent'}],campaign:{batch:{items:[{candidateId:'a'},{candidateId:'c'},{candidateId:'d'},{candidateId:'e'}]}}}}};
 assert.deepEqual(currentCampaignDrafts(project).map(d=>d.candidateId),['a']);
 project.mail.outreach.campaign.batch=null;
 assert.deepEqual(currentCampaignDrafts(project).map(d=>d.candidateId),['a','b']);
});

test('every market-language-channel group has a real representative without a five-group cap',()=>{
 const drafts=Array.from({length:7},(_,i)=>({candidateId:'g'+i,market:'M'+i,language:'en',subject:'Actual '+i,text:'Actual body '+i}));
 drafts.push({...drafts[0],candidateId:'same-group'});
 const candidates=drafts.map(d=>({id:d.candidateId,quality:{type:'blog'}}));
 const groups=campaignDraftGroups(drafts,candidates);
 assert.equal(groups.length,7);
 assert.equal(groups[0].drafts.length,2);
 assert.equal(groups.reduce((n,g)=>n+g.drafts.length,0),drafts.length);
 assert.ok(groups.every(g=>g.drafts.includes(g.representative)&&drafts.includes(g.representative)));
 assert.equal(drafts.length,8);
});
test('group identity follows actual language and type and preserves an unknown type',()=>{
 const drafts=[{candidateId:'a',language:'en'},{candidateId:'b',language:'ja'},{candidateId:'c',language:'en'},{candidateId:'d',language:'en'}];
 const candidates=[{id:'a',market:'US',quality:{type:'review'}},{id:'b',market:'US',quality:{type:'review'}},{id:'c',market:'US',type:'blog'},{id:'d',market:'US'}];
 const groups=campaignDraftGroups(drafts,candidates);
 assert.equal(groups.length,4);
 assert.deepEqual(groups.map(g=>[g.market,g.language,g.type]),[['US','en','review'],['US','ja','review'],['US','en','blog'],['US','en','']]);
 const good=drafts.filter(d=>!campaignIssues(d).length);
 assert.deepEqual(campaignDraftGroups(good,candidates),[]);
});
