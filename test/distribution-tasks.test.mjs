import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/server.mjs';
import {OutreachDrafts} from '../src/outreach-drafts.mjs';
import {createOperations} from '../public/core/operations.js';
import {createWorkbenchAdapter} from '../public/core/adapter.js';

function tempDb(){
 const dir=mkdtempSync(join(tmpdir(),'domore-dist-tasks-'));
 return {dir,db:join(dir,'app.sqlite'),clean:()=>rmSync(dir,{recursive:true,force:true})};
}

async function startApp(dataPath,extra={}){
 const app=createApp({dataPath,projectId:'test-project',port:0,...extra});
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 const {port}=app.server.address();
 const origin=`http://127.0.0.1:${port}`;
 return {app,origin,close:()=>new Promise(resolve=>app.server.close(resolve))};
}

async function getState(origin,productId='default'){
 const res=await fetch(`${origin}/api/channel-state`,{headers:{'x-product-id':productId}});
 assert.equal(res.status,200);
 return res.json();
}

async function postJson(origin,path,csrf,body,productId='default'){
 const res=await fetch(`${origin}${path}`,{
  method:'POST',
  headers:{'content-type':'application/json','origin':origin,'x-csrf-token':csrf,'x-product-id':productId},
  body:JSON.stringify(body)
 });
 return {status:res.status,body:await res.json()};
}

test('多渠道分发任务支持增删改启停、版本冲突校验、产品隔离与重启持久化，正式发送保持关闭',async()=>{
 const t=tempDb();
 try{
  let srv=await startApp(t.db);
  try{
   const s0=await getState(srv.origin);
   assert.deepEqual(s0.distributionTasks,[]);
   assert.equal(s0.formalEnabled,false);

   // 非法输入校验
   const bad=await postJson(srv.origin,'/api/tasks/create',s0.csrf,{
    channel:'invalid',name:'',cadence:'daily',runTime:'99:99',dailyLimit:0,markets:[]
   });
   assert.equal(bad.status,400);
   assert.equal(bad.body.code,'TASK_INVALID');

   // 创建目录站任务
   const created=await postJson(srv.origin,'/api/tasks/create',s0.csrf,{
    channel:'directories',
    name:'海外 AI 目录站提交',
    cadence:'weekdays',
    runTime:'09:30',
    dailyLimit:6,
    markets:['GLOBAL','US'],
    notes:'优先免费收录入口',
    enabled:false
   });
   assert.equal(created.status,200);
   const task=created.body.task;
   assert.equal(task.channel,'directories');
   assert.equal(task.name,'海外 AI 目录站提交');
   assert.equal(task.enabled,false);
   assert.equal(task.version,1);
   assert.deepEqual(task.markets,['GLOBAL','US']);

   // 启用任务
   const toggled=await postJson(srv.origin,'/api/tasks/toggle',s0.csrf,{id:task.id,enabled:true,expectedVersion:1});
   assert.equal(toggled.status,200);
   assert.equal(toggled.body.task.enabled,true);
   assert.equal(toggled.body.task.version,2);

   // 陈旧版本冲突拒绝
   const stale=await postJson(srv.origin,'/api/tasks/toggle',s0.csrf,{id:task.id,enabled:false,expectedVersion:1});
   assert.equal(stale.status,409);
   assert.equal(stale.body.code,'TASK_CONFLICT');

   // 编辑任务
   const updated=await postJson(srv.origin,'/api/tasks/update',s0.csrf,{
    id:task.id,expectedVersion:2,channel:'appstores',name:'应用商店发布计划',
    cadence:'mwf',runTime:'14:15',dailyLimit:4,markets:['US','GB','DE'],notes:'含截图核对',enabled:true
   });
   assert.equal(updated.status,200);
   assert.equal(updated.body.task.version,3);
   assert.equal(updated.body.task.channel,'appstores');
   assert.equal(updated.body.task.name,'应用商店发布计划');

   // 创建第二个产品，验证产品级数据隔离
   const prodRes=await postJson(srv.origin,'/api/products/create',s0.csrf,{
    name:'Second App',siteUrl:'https://second.example.com',domain:'developer tools',audience:'developers',signature:'Second Team',expectedVersion:1
   });
   assert.equal(prodRes.status,200);
   const secondId=prodRes.body.product.id;
   const secondState=await getState(srv.origin,secondId);
   assert.deepEqual(secondState.distributionTasks,[]);

   // 正式发送仍然关闭
   const s1=await getState(srv.origin);
   assert.equal(s1.formalEnabled,false);
   assert.equal(s1.distributionTasks.length,1);
  }finally{await srv.close();}

  // 重启服务验证 SQLite 持久化
  srv=await startApp(t.db);
  try{
   const afterRestart=await getState(srv.origin);
   assert.equal(afterRestart.distributionTasks.length,1);
   const saved=afterRestart.distributionTasks[0];
   assert.equal(saved.name,'应用商店发布计划');
   assert.equal(saved.channel,'appstores');
   assert.equal(saved.enabled,true);
   assert.equal(saved.version,3);

   // 删除任务（旧版本先拒绝，再正确版本删除）
   const badDel=await postJson(srv.origin,'/api/tasks/delete',afterRestart.csrf,{id:saved.id,expectedVersion:2});
   assert.equal(badDel.status,409);
   assert.equal(badDel.body.code,'TASK_CONFLICT');

   const del=await postJson(srv.origin,'/api/tasks/delete',afterRestart.csrf,{id:saved.id,expectedVersion:3});
   assert.equal(del.status,200);
   assert.equal(del.body.ok,true);

   const finalState=await getState(srv.origin);
   assert.deepEqual(finalState.distributionTasks,[]);

   // 再次删除返回 404
   const missing=await postJson(srv.origin,'/api/tasks/delete',finalState.csrf,{id:saved.id,expectedVersion:3});
   assert.equal(missing.status,404);
   assert.equal(missing.body.code,'TASK_NOT_FOUND');
  }finally{await srv.close();}
 }finally{t.clean();}
});

test('手动网页表单归档支持真实候选与受控待填意图，防重复、防伪造链接并跨重启保留',async()=>{
 const t=tempDb();
 try{
  let srv=await startApp(t.db);
  const candidateId='cand-form-1';
  const intentId='intent-form-1';
  try{
   // 准备一条真实目录表单候选 + 表单稿件，以及一条受控 pending_form 意图
   srv.app.store.db.prepare(`INSERT INTO news_candidates(id,host,name,url,sourceUrl,title,query,market,at,status,draft,entryUrl,version)
    VALUES(?,?,?,?,?,?,?,?,?,'pending','','https://dir.example.com/submit',1)`)
    .run(candidateId,'dir.example.com','AI Tool Directory','https://dir.example.com','https://dir.example.com/list','AI Directory','ai tools','US','2026-12-22T01:00:00.000Z');
   const sPre=await getState(srv.origin);
   const candObj=sPre.live.candidates.find(c=>c.id===candidateId);
   const binding=OutreachDrafts.prototype.binding(candObj,{product:sPre.product,briefs:sPre.library,candidates:sPre.live.candidates});
   srv.app.store.db.prepare(`INSERT INTO outreach_drafts(candidate_id,version,body,binding) VALUES(?,1,?,?)`)
    .run(candidateId,JSON.stringify({candidateId,version:1,kind:'form',market:'US',language:'en',subject:'DoMore Listing',text:'Short directory pitch',at:'2026-12-22T01:10:00.000Z',stale:false}),binding);

   const pendingIntent={
    id:intentId,draftId:'draft-x',editorialId:'ed-1',topicId:'topic-1',runId:'run-1',day:'2026-12-22',status:'pending_form',
    createdAt:'2026-12-22T01:00:00.000Z',updatedAt:'2026-12-22T01:05:00.000Z',
    binding:{method:'form',entryDigest:'abc'},
    snapshot:{input:{editorial:{name:'Controlled Form Desk'},topic:{name:'Launch'},entry:{address:'https://desk.example.com/form'}},content:{method:'form',language:'en',title:'Controlled Pitch',body:'Controlled body',displayName:'DoMore Team',signature:'DoMore Team',productUrl:'https://app.domore.bot'},check:{verifiedAssets:[]}},
    receipt:null,verificationHistory:[]
   };
   srv.app.store.db.prepare('INSERT INTO editorial_identities VALUES(?,?,?)').run('ed-1','ed-1',JSON.stringify({id:'ed-1',name:'Controlled Form Desk',identityStatus:'confirmed'}));
   srv.app.store.db.prepare('INSERT INTO editorial_intents VALUES(?,?,?,?,?)')
    .run(intentId,'ed-1','topic-1','pending_form',JSON.stringify(pendingIntent));

   const s0=await getState(srv.origin);

   // 使用真实 adapter 连接 HTTP 服务测试端到端流程
   const location={href:`${srv.origin}/?projectId=test-project#inbox`,hash:'#inbox'};
   const adapter=createWorkbenchAdapter({
    location,
    storage:{getItem:()=>null,setItem:()=>{}},
    history:{replaceState(){}},
    fetch:(path,opts)=>fetch(`${srv.origin}${path}`,{...opts,headers:{...(opts?.headers??{}),origin:srv.origin}})
   });
   await adapter.refresh();
   const p0=adapter.currentProject();
   const candMsg=p0.messages.find(m=>m.id==='outreach-form:'+candidateId);
   const intentMsg=p0.messages.find(m=>m.id==='intent:'+intentId);
   assert.ok(candMsg);assert.equal(candMsg.category,'needs_assets');assert.equal(candMsg.outreachKind,'form');
   assert.ok(intentMsg);assert.equal(intentMsg.category,'needs_assets');assert.equal(intentMsg.actionType,'manual_form');

   // 非法回执链接拒绝
   await assert.rejects(adapter.markManualSubmitted(candMsg.id,{receiptUrl:'javascript:alert(1)',notes:'bad'}),{code:'FORM_INVALID'});

   // 归档真实目录候选表单
   const archivedCand=await adapter.markManualSubmitted(candMsg.id,{
    receiptUrl:'https://dir.example.com/listings/domore',
    notes:'已提交并收到审核确认 #402'
   });
   assert.equal(archivedCand.archive.targetKind,'candidate');
   assert.equal(archivedCand.archive.receiptUrl,'https://dir.example.com/listings/domore');

   // 候选已变为 submitted，且收件箱中已移入 sent
   const p1=adapter.currentProject();
   assert.equal(p1.live.candidates.find(c=>c.id===candidateId).status,'submitted');
   assert.equal(p1.messages.some(m=>m.id==='outreach-form:'+candidateId),false);
   const sentCand=p1.messages.find(m=>m.outreachCandidateId===candidateId&&m.category==='sent');
   assert.ok(sentCand);
   assert.equal(sentCand.formArchive.receiptUrl,'https://dir.example.com/listings/domore');
   assert.equal(sentCand.formArchive.notes,'已提交并收到审核确认 #402');

   // 归档受控待填表单意图
   const archivedIntent=await adapter.markManualSubmitted(intentMsg.id,{
    receiptUrl:'https://desk.example.com/receipt/99',
    notes:'受控人工表单已确认归档'
   });
   assert.equal(archivedIntent.archive.targetKind,'intent');
   const p2=adapter.currentProject();
   const sentIntent=p2.messages.find(m=>m.id==='intent:'+intentId);
   assert.equal(sentIntent.category,'sent');
   assert.equal(sentIntent.actionType,null);
   assert.equal(sentIntent.formArchive.receiptUrl,'https://desk.example.com/receipt/99');

   // 重复归档同一意图返回 409 FORM_ALREADY_ARCHIVED
   const dup=await postJson(srv.origin,'/api/forms/archive',s0.csrf,{
    targetKind:'intent',targetId:intentId,channel:'media',receiptUrl:'',notes:'dup'
   });
   assert.equal(dup.status,409);
   assert.equal(dup.body.code,'FORM_ALREADY_ARCHIVED');

   // 不可变 editorial_intents 原始状态未被破坏
   const rawIntentRow=srv.app.store.db.prepare('SELECT status FROM editorial_intents WHERE id=?').get(intentId);
   assert.equal(rawIntentRow.status,'pending_form');
  }finally{await srv.close();}

  // 重启服务后归档记录依然存在
  srv=await startApp(t.db);
  try{
   const sAfter=await getState(srv.origin);
   assert.equal(sAfter.formArchives.length,2);
   assert.ok(sAfter.formArchives.some(a=>a.targetId===candidateId&&a.receiptUrl==='https://dir.example.com/listings/domore'));
   assert.ok(sAfter.formArchives.some(a=>a.targetId===intentId&&a.receiptUrl==='https://desk.example.com/receipt/99'));
  }finally{await srv.close();}
 }finally{t.clean();}
});

test('并发锁隔离不同多渠道任务，且候选表单归档与同候选保存互斥',()=>{
 const ops=createOperations();
 const rel1=ops.acquire('/api/tasks/toggle',{id:'task-a'});
 assert.ok(rel1);
 assert.equal(ops.busy('/api/tasks/update',{id:'task-a'}),true);
 assert.equal(ops.busy('/api/tasks/toggle',{id:'task-b'}),false);
 rel1();

 const relForm=ops.acquire('/api/forms/archive',{targetKind:'candidate',targetId:'cand-1'});
 assert.ok(relForm);
 assert.equal(ops.busy('/api/live/save',{id:'cand-1'}),true);
 assert.equal(ops.busy('/api/live/save',{id:'cand-2'}),false);
 relForm();
});

test('本机外链打开接口仅放行公网 http(s) 链接，拒绝内网、凭据、伪协议与缺 CSRF 请求',async()=>{
 const t=tempDb();
 const opened=[];
 try{
  const srv=await startApp(t.db,{openExternal:async url=>{opened.push(url);return true;}});
  try{
   const s=await getState(srv.origin);

   // 缺少 CSRF 拒绝
   const noCsrf=await fetch(`${srv.origin}/api/open-external`,{
    method:'POST',headers:{'content-type':'application/json','origin':srv.origin},
    body:JSON.stringify({url:'https://yourhack.ai/submit-your-tool'})
   });
   assert.equal(noCsrf.status,403);

   // 拒绝非法与本地/内网链接
   for(const badUrl of [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'http://127.0.0.1:4317/',
    'http://localhost:8080/test',
    'https://user:pass@example.com/submit',
    'https://internal.local/form',
    ''
   ]){
    const res=await postJson(srv.origin,'/api/open-external',s.csrf,{url:badUrl});
    assert.equal(res.status,400,badUrl);
    assert.equal(res.body.code,'EXTERNAL_URL_INVALID',badUrl);
   }
   assert.deepEqual(opened,[]);

   // 放行合法公网链接并通过 adapter 触发
   const location={href:`${srv.origin}/?projectId=test-project#inbox`,hash:'#inbox'};
   const adapter=createWorkbenchAdapter({
    location,
    storage:{getItem:()=>null,setItem:()=>{}},
    history:{replaceState(){}},
    fetch:(path,opts)=>fetch(`${srv.origin}${path}`,{...opts,headers:{...(opts?.headers??{}),origin:srv.origin}})
   });
   await adapter.refresh();
   const ok=await adapter.openExternalUrl('https://yourhack.ai/submit-your-tool');
   assert.equal(ok.ok,true);
   assert.deepEqual(opened,['https://yourhack.ai/submit-your-tool']);
  }finally{await srv.close();}
 }finally{t.clean();}
});
