import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../src/server.mjs';
import {createWorkbenchAdapter} from '../public/core/adapter.js';

const critique=(issues=[])=>({issues,dimensions:Object.fromEntries(
 ['headline','fit','value','specificity','tone'].map((key,i)=>[key,{score:12+i,reason:'对读者的实际价值不够明确',suggestion:'用会议记录中的一个具体问题开场'}])
)});

test('real API through isolated Gmail transport binds drafts, consent, receipt and outcome to the selected product',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'outreach-api-')),sent=[];
 const app=createApp({projectId:'outreach-test',dataPath:join(dir,'data.sqlite'),mailOptions:{generateDraft:async(_prompt,data)=>({
  model:'fixture',content:data.draft?critique():{subject:'Team notes',text:'Research notes for your column.',quote:'Notes review',rationale:'渠道关注团队笔记，因此介绍研究笔记用途。',issues:[]}
 })}});
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 const origin='http://127.0.0.1:'+(await app.listen()).port;
 const account='sender@example.org';
 Object.assign(app.gmail,{state:()=>({connected:true}),profile:async()=>account,send:async request=>{
  request.beforeSend();sent.push(request.raw);return {id:'test-message',threadId:'test-thread'};
 }});
 app.briefs.state=()=>({site:{version:1,url:'https://app.domore.bot/'},approved:{id:1,sourceVersion:1,content:{positioning:'Research notebook'}}});
 app.store.db.exec("INSERT INTO news_candidates VALUES('candidate','press.example.org','Press','https://press.example.org','https://press.example.org/article','Notes review','notes','US','today','pending','manual work','',1)");
 const read=async()=>await (await fetch(origin+'/api/channel-state')).json();
 const token=(await read()).csrf;
 async function post(action,body,code=200,csrf=token){
  const response=await fetch(origin+'/api/mail/'+action,{method:'POST',headers:{origin,'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify(body)});
  const result=await response.json();assert.equal(response.status,code,JSON.stringify(result));return result;
 }
 const prepare={candidateId:'candidate',expectedVersion:1,draftVersion:0,language:'auto'};
 await post('prepare',prepare,403,'wrong');await post('prepare',prepare);
 const first=(await read()).mail.outreach.drafts[0];
 assert.equal(first.version,1);assert.equal(first.review.checked,false);assert.equal(first.to,'');assert.equal(first.stale,false);
 await post('edit-draft',{candidateId:'candidate',draftVersion:1,to:'editor@press.example.org',subject:first.subject,text:first.text});
 await post('recheck-draft',{candidateId:'candidate',draftVersion:2});
 const consent={mode:'batch',due:'',confirmed:true,expectedSender:account,items:[{candidateId:'candidate',version:3}]};
 await post('authorize',consent,409);assert.equal(sent.length,0);
 await post('enable',{});await post('authorize',{...consent,confirmed:false},400);
 await post('authorize',{...consent,items:[{candidateId:'candidate',version:1}]},409);
 const {ids}=await post('authorize',consent);
 const state=await read();assert.equal(state.live.candidates[0].draft,'manual work');
 assert.equal(state.mail.outreach.jobs[0].id,ids[0]);assert.equal(state.mail.outreach.jobs[0].status,'sent');
 assert.equal(state.mail.outreach.stats.sent,1);assert.equal(state.mail.outreach.stats.published,0);
 await post('authorize',consent,409);assert.equal(sent.length,1);
 await post('outcome',{candidateId:'candidate',expectedVersion:0,status:'published',url:'https://press.example.org/published'});
 assert.equal((await read()).mail.outreach.stats.published,1);
 await post('stop',{});assert.equal((await read()).formalEnabled,false);
});

test('scheduler uses the exact reviewed free-channel snapshot and cancels superseded versions',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'outreach-tick-')),sent=[];
 let now=Date.parse('2026-12-15T00:00:00Z');
 const app=createApp({projectId:'schedule-test',dataPath:join(dir,'state.sqlite'),mailOptions:{clock:()=>new Date(now),
  generateDraft:async(_prompt,data)=>({model:'fixture',content:data.draft?critique():{subject:'Testing',text:'A notebook for teams',quote:'Notes review',rationale:'渠道关注团队笔记，因此介绍研究笔记用途。',issues:[]}})}});
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 const expectedSender='owner@example.org',candidateId='candidate';
 Object.assign(app.gmail,{state:()=>({connected:true}),profile:async()=>expectedSender,send:async request=>{
  request.beforeSend();sent.push(request.raw);return {id:'msg-1',threadId:'thread-1'};
 }});
 app.briefs.state=()=>({site:{version:1,url:'https://app.domore.bot/'},approved:{id:1,sourceVersion:1,content:{positioning:'Research notebook'}}});
 const db=app.store.db;
 db.exec("INSERT INTO news_candidates VALUES('candidate','press.example.org','Press','https://press.example.org','https://press.example.org/article','Notes review','notes','US','today','pending','manual work','',1)");
 const snapshot={id:'r',status:'completed',items:[]};
 db.exec("INSERT INTO news_runs VALUES('r','notes','US','today','completed',1,NULL)");
 db.prepare('INSERT INTO market_batches VALUES(?,?,?)').run('r',process.pid,JSON.stringify(snapshot));
 db.prepare('INSERT INTO channel_reviews VALUES(?,?,?)').run(candidateId,'r',JSON.stringify({url:'https://press.example.org/contact',email:'editor@press.example.org',fee:'free',feeQuote:'Submission is free.',login:'unknown',at:new Date(now).toISOString()}));
 await app.mail.action('enable',{});
 const draft=await app.drafts.prepare({candidateId,expectedVersion:1,draftVersion:0,language:'en'});
 const grant=version=>app.queue.authorize({mode:'auto',due:new Date(now+60000).toISOString(),expectedSender,confirmed:true,items:[{candidateId,version}]});
 await assert.rejects(grant(1),{code:'MAIL_SOURCE_CHANGED'});
 const reviewed=await app.drafts.recheck({candidateId,draftVersion:1});
 assert.equal(reviewed.review.editorial.score,70);
 await grant(2);
 await assert.rejects(app.drafts.recheck({candidateId,draftVersion:2}),{code:'DRAFT_CONFLICT'});
 assert.equal(app.queue.list()[0].status,'queued');
 app.drafts.edit({candidateId,draftVersion:2,to:draft.to,subject:'Reviewed',text:draft.text});
 assert.equal(app.queue.list()[0].status,'cancelled');
 assert.equal(app.drafts.get(candidateId).review.editorial,undefined);
 await app.drafts.recheck({candidateId,draftVersion:3});
 await grant(4);
 await app.tick();assert.equal(sent.length,0);
 now+=60000;await Promise.all([app.tick(),app.tick()]);
 assert.equal(sent.length,1);assert.equal(app.channelState().mail.outreach.stats.sent,1);
 assert.equal(app.mail.state().threads[0].subject,'Reviewed');
 await app.mail.action('stop',{});
});

test('adapter reads back channel drafts and a requested rewrite without granting or sending',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'outreach-adapter-rewrite-')),requests=[],sent=[];
 const app=createApp({projectId:'rewrite-test',dataPath:join(dir,'state.sqlite'),mailOptions:{generateDraft:async(_prompt,data)=>{
  requests.push(data);
  return {model:'fixture',content:{subject:data.revisionRequest?'Practical research notes':'Research notebook',text:'Research notes for your column.',quote:'Notes review',rationale:'渠道评测团队笔记，因此从研究用途切入。',issues:[]}};
 }}});
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 app.gmail.send=async request=>{sent.push(request);throw Error('unexpected send')};
 app.briefs.state=()=>({site:{version:1,url:'https://app.domore.bot/'},approved:{id:1,sourceVersion:1,content:{positioning:'Research notebook'}}});
 app.store.db.exec("INSERT INTO news_candidates VALUES('candidate','press.example.org','Press','https://press.example.org','https://press.example.org/article','Notes review','notes','US','today','pending','','',1)");
 const origin='http://127.0.0.1:'+(await app.listen()).port;
 const adapter=createWorkbenchAdapter({storage:null,location:{href:origin+'/?projectId=rewrite-test'},fetch:(path,options)=>fetch(origin+path,{...options,headers:{...options.headers,origin}})});
 await adapter.refresh();
 const input={candidateId:'candidate',expectedVersion:1,draftVersion:0,language:'auto'};
 await adapter.mailAction('prepare',input);
 const first=adapter.state.raw.mail.outreach.drafts[0];
 assert.equal(first.version,1);assert.equal(first.subject,'Research notebook');assert.ok(first.rationale);
 await adapter.mailAction('prepare',{...input,draftVersion:1,revisionRequest:'开头更直接说明实际用途'});
 const outreach=adapter.state.raw.mail.outreach,rewritten=outreach.drafts[0];
 assert.equal(rewritten.version,2);assert.equal(rewritten.subject,'Practical research notes');
 assert.equal(rewritten.rationale,'渠道评测团队笔记，因此从研究用途切入。');
 assert.equal(requests[1].revisionRequest,'开头更直接说明实际用途');
 assert.deepEqual(outreach.jobs,[]);assert.equal(sent.length,0);assert.equal(adapter.state.raw.formalEnabled,false);
});

test('real authorization API enforces individual review and rejects unchecked empty issues',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'outreach-review-gate-')),sent=[];
 const app=createApp({projectId:'review-gate',dataPath:join(dir,'state.sqlite')});
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 const account='sender@example.org';
 Object.assign(app.gmail,{state:()=>({connected:true}),profile:async()=>account,send:async request=>{sent.push(request);throw Error('unexpected send')}});
 await app.mail.action('enable',{});
 const docs=new Map(['a','b'].map(candidateId=>[candidateId,{candidateId,version:1,candidateVersion:1,to:'editor@'+candidateId+'.example.org',subject:'Notes',text:'Research notes',review:{checked:true,issues:[]}}]));
 app.drafts.get=id=>docs.get(id);
 for(const id of ['a','b'])app.store.db.prepare("INSERT INTO news_candidates VALUES(?,?,?,?,?,'Notes review','notes','US','today','pending','','',1)").run(id,id+'.example.org',id,'https://'+id+'.example.org','https://'+id+'.example.org/article');
 const origin='http://127.0.0.1:'+(await app.listen()).port;
 const state=await (await fetch(origin+'/api/channel-state')).json();
 const post=async(action,body,status)=>{
  const response=await fetch(origin+'/api/mail/'+action,{method:'POST',headers:{origin,'content-type':'application/json','x-csrf-token':state.csrf},body:JSON.stringify(body)});
  const result=await response.json();assert.equal(response.status,status,JSON.stringify(result));return result;
 };
 await post('preferences',{version:0,mode:'individual'},200);
 const consent={confirmed:true,expectedSender:account,mode:'batch',due:'',items:[{candidateId:'a',version:1},{candidateId:'b',version:1}]};
 await post('authorize',consent,400);
 docs.get('a').review={checked:false,issues:[]};
 await post('authorize',{...consent,items:[{candidateId:'a',version:1}]},409);
 assert.deepEqual(app.queue.list(),[]);assert.equal(sent.length,0);
});

test('GLOBAL form stays out of Gmail, keeps revisions, and only explicit submission survives restart',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'form-review-api-'));
 const options={projectId:'form-http',dataPath:join(dir,'data.sqlite'),mailOptions:{generateDraft:async(_prompt,input)=>{
  if(input.draft)return {content:critique()};
  assert.equal(input.language,'en');assert.equal(input.format,'product listing form');
  return {content:{subject:'Notebook',text:'Shared notes for teams.',quote:'Notes review',rationale:'公开目录关注笔记工具。',issues:[]}};
 }}};
 const account='sender@example.org';let app,origin,sent=0;
 const open=async()=>{
  app=createApp(options);
  Object.assign(app.gmail,{state:()=>({connected:true}),profile:async()=>account,send:async()=>{sent++;throw Error('unexpected mail')}});
  app.briefs.state=()=>({site:{version:1,url:'https://app.domore.bot/'},approved:{id:1,sourceVersion:1,content:{positioning:'Research notebook'}}});
  origin='http://127.0.0.1:'+(await app.listen()).port;
 };
 await open();t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 const read=async()=>await (await fetch(origin+'/api/channel-state',{headers:{connection:'close'}})).json();
 const post=async(path,body,expected=200)=>{
  const res=await fetch(origin+'/api/'+path,{method:'POST',headers:{origin,connection:'close','content-type':'application/json','x-csrf-token':(await read()).csrf},body:JSON.stringify(body)});
  assert.equal(res.status,expected,await res.text());
 };
 app.store.db.exec("INSERT INTO news_candidates VALUES('form','press.example.org','Press','https://press.example.org','https://press.example.org/article','Notes review','notes','GLOBAL','today','pending','','https://press.example.org/submit',1)");
 await post('mail/prepare',{candidateId:'form',expectedVersion:1,draftVersion:0,language:'auto'});
 const draft=(await read()).mail.outreach.drafts[0];
 assert.equal(draft.kind,'form');assert.equal(draft.to,'');
 const edit={candidateId:'form',draftVersion:1,to:'editor@example.org',subject:'Updated title',text:draft.text};
 await post('mail/edit-draft',edit,400);
 await post('mail/edit-draft',{...edit,to:''});
 await post('mail/recheck-draft',{candidateId:'form',draftVersion:2});
 await post('mail/enable',{});
 await post('mail/send',{...edit,draftVersion:3,expectedSender:account,expectedVersion:1,confirmed:true,assetIds:[],followupText:'',reason:''},409);
 await post('mail/authorize',{mode:'batch',due:'',expectedSender:account,confirmed:true,items:[{candidateId:'form',version:3}]},409);
 assert.equal((await read()).live.candidates[0].status,'pending');
 await post('live/save',{id:'form',expectedVersion:1,status:'submitted',draft:'',entryUrl:'https://press.example.org/submit'});
 await app.close();await open();
 const after=await read();
 assert.equal(after.live.candidates[0].status,'submitted');
 assert.equal(after.mail.outreach.drafts[0].subject,'Updated title');
 assert.equal(after.mail.outreach.drafts[0].review.editorial.score,70);
 assert.equal(after.mail.outreach.jobs.length,0);assert.equal(sent,0);
});

test('editor receives independent channel evidence, blocks unsupported claims and preserves the saved body on a headline revision',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'editor-review-')),calls=[];
 const candidateId='press',account='owner@example.org';
 const app=createApp({projectId:'editor-review',dataPath:join(dir,'state.sqlite'),mailOptions:{generateDraft:async(_prompt,data)=>{
  calls.push(data);
  if(data.draft)return {content:critique(['正文包含未经证实的客户案例'])};
  return {content:{subject:data.revisionRequest?'Whose notes?':'Research notes',text:data.revisionRequest?'Do not use this replacement.':'An unsupported customer story.',quote:'Notes review',rationale:'Only the writer sees this rationale',issues:[]}};
 }}});
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 app.briefs.state=()=>({site:{version:1,url:'https://app.domore.bot/'},approved:{id:1,sourceVersion:1,content:{positioning:'Research notes'}}});
 Object.assign(app.gmail,{state:()=>({connected:true}),profile:async()=>account,send:async()=>assert.fail('Unexpected mail')});
 const db=app.store.db;
 db.exec(`INSERT INTO news_candidates VALUES('press','press.example.org','Press','https://press.example.org','https://press.example.org/article','Notes review','notes','US','today','pending','','',1);
 INSERT INTO news_runs VALUES('search','notes','US','today','completed',1,NULL);
 INSERT INTO market_hits VALUES('press','search','US','notes','Another angle on notes','https://press.example.org/story','2020-01-01T00:00:00Z')`);
 const origin='http://127.0.0.1:'+(await app.listen()).port;
 const adapter=createWorkbenchAdapter({storage:null,location:{href:origin+'/?projectId=editor-review'},fetch:(path,options)=>fetch(origin+path,{...options,headers:{...options.headers,origin}})});
 await adapter.refresh();
 const draft=()=>adapter.state.raw.mail.outreach.drafts[0];
 const prepare={candidateId,expectedVersion:1,draftVersion:0,language:'auto'};
 await adapter.mailAction('prepare',prepare);
 assert.deepEqual(calls[0].channel.relatedHeadlines,['Another angle on notes']);
 const text=draft().text,to='editor@press.example.org';
 await adapter.mailAction('edit-draft',{candidateId,draftVersion:1,to,text,subject:draft().subject});
 await adapter.mailAction('recheck-draft',{candidateId,draftVersion:2});
 assert.deepEqual(calls[1].channel.relatedHeadlines,['Another angle on notes']);
 assert.ok(!JSON.stringify(calls[1]).includes(to));
 assert.ok(!JSON.stringify(calls[1]).includes('Only the writer'));
 assert.equal(draft().review.editorial.score,70);
 assert.deepEqual(draft().review.issues,['正文包含未经证实的客户案例']);
 await app.mail.action('enable',{});
 await assert.rejects(app.queue.authorize({mode:'batch',due:'',expectedSender:account,confirmed:true,items:[{candidateId,version:3}]}),{code:'MAIL_SOURCE_CHANGED'});
 await adapter.mailAction('prepare',{...prepare,draftVersion:3,revisionRequest:'只改标题，正文保持不变。'});
 assert.equal(draft().subject,'Whose notes?');assert.equal(draft().text,text);assert.equal(draft().to,to);
 assert.equal(draft().review.checked,false);assert.equal(draft().review.editorial,undefined);
 assert.deepEqual(app.queue.list(),[]);
});
