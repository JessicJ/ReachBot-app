import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request} from 'node:http';
import {createApp} from '../src/server.mjs';
import {activateApp,controlledAppOptions} from './control-helper.mjs';

test('05 受保护API拒绝任意批准及外部权限，保存两组关联稿与反例，缺图单媒体隔离和恢复',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'domore-writing-api-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const app=createApp({projectId:'isolated-test-project',...controlledAppOptions,dataPath:join(dir,'state.sqlite')});await app.listen();await activateApp(app);t.after(()=>app.close());
 const origin=`http://127.0.0.1:${app.server.address().port}`,state=await(await fetch(origin+'/api/state')).json(),headers={origin,'x-csrf-token':state.csrf,'content-type':'application/json'};
 const post=(action,body,h=headers)=>fetch(origin+'/api/local-writing/'+action,{method:'POST',headers:h,body:typeof body==='string'?body:JSON.stringify(body)});
 assert.equal((await fetch(origin+'/api/local-writing')).status,403);assert.equal((await fetch(origin+'/api/local-writing',{headers:{...headers,origin:'https://other.test'}})).status,403);
 assert.equal(await new Promise((resolve,reject)=>{const req=request(origin+'/api/local-writing',{headers:{...headers,host:'evil.test'}},res=>{res.resume();resolve(res.statusCode)});req.on('error',reject);req.end();}),403);
 assert.equal((await post('demo',{variant:'de'},{...headers,origin:'https://other.test'})).status,403);assert.equal((await post('demo',{variant:'de'},{...headers,'x-csrf-token':'wrong'})).status,403);assert.equal((await post('demo',{variant:'de'},{...headers,'content-type':'text/plain'})).status,415);assert.equal((await post('demo','x'.repeat(9000))).status,413);
 for(const body of [{variant:'de',approved:true},{variant:'de',review:{}},{variant:'de',address:'https://evil.test'},{variant:3},{variant:'other'},{variant:'de',mode:'formal'}])assert.equal((await post('demo',body)).status,400);
 for(const variant of ['de','en','images','unknown','rejected']){const response=await post('demo',{variant});assert.equal(response.status,200,await response.clone().text());}
 const view=await(await fetch(origin+'/api/local-writing',{headers})).json();assert.equal(view.simulation,true);assert.ok(view.drafts.length>=5);
 for(const draft of view.drafts){for(const key of ['editorialName','topicName','scenario','sourceUrl','languageReason','title','body','displayName','signature','statusLabel','action'])assert.equal(typeof draft[key],'string',key);for(const key of ['semanticResults','factResults','formatResults','missingMaterials','requirementSources'])assert.ok(Array.isArray(draft[key]));}
 assert.ok(view.drafts.some(d=>d.language==='de'));assert.ok(view.drafts.some(d=>d.language==='en'));assert.ok(view.drafts.some(d=>d.missingMaterials.length));assert.ok(view.drafts.some(d=>!d.missingMaterials.length&&d.status==='ready'));assert.ok(view.drafts.some(d=>d.status==='rejected'));assert.ok(view.drafts.some(d=>d.status==='pending_verification'));
 const missing=view.drafts.find(d=>d.missingMaterials.length);const before=app.store.db.prepare('SELECT count(*) n FROM editorial_intents').get().n;assert.equal(before,0);
 for(const body of [{draftId:missing.id,materialsSatisfied:true},{draftId:missing.id,approved:true}])assert.equal((await post('restore-materials',body)).status,400);
 const response=await post('restore-materials',{draftId:missing.id});assert.equal(response.status,200,await response.clone().text());const after=(await response.json()).drafts;assert.ok(after.some(d=>d.editorialName===missing.editorialName&&d.id!==missing.id&&d.missingMaterials.length===0&&d.status==='ready'));assert.ok(after.find(d=>d.id===missing.id).missingMaterials.length>0);assert.equal(app.store.db.prepare('SELECT count(*) n FROM editorial_intents').get().n,before);
 assert.equal((await fetch(origin+'/api/enable',{method:'POST',headers,body:'{}'})).status,403);assert.equal((await(await fetch(origin+'/api/state')).json()).formalEnabled,false);
 const js=readFileSync(new URL('../public/views/inbox-view.js',import.meta.url),'utf8');assert.doesNotMatch(js,/innerHTML|insertAdjacentHTML|document\.write/);assert.match(js,/textContent/);assert.match(await(await fetch(origin)).text(),/id="view-inbox"/);const unified=await fetch(origin+'/api/channel-state').then(r=>r.json());assert.deepEqual(unified.writing.drafts,after);
 assert.ok(view.drafts.every(d=>d.semanticResults.every(row=>!row.reason.includes('逐句审读'))));assert.ok(!JSON.stringify(view).includes('inputDigest'));assert.ok(!JSON.stringify(view).includes('packageDigest'));for(const d of view.drafts){assert.ok(d.requirementSources.length);assert.ok(d.entryReason);assert.ok(d.semanticResults.every(r=>!/[a-z]+Digest|capture及structure|meeting明确/.test(r.reason)));if(d.status==='rejected')assert.ok(d.semanticResults.some(r=>r.label==='正文'&&r.status==='未通过'));}
});

test('05 HTTP服务重启回读草稿和检查，旧页面凭据失效',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'domore-writing-api-restart-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const dataPath=join(dir,'state.sqlite');let app=createApp({projectId:'isolated-test-project',...controlledAppOptions,dataPath});await app.listen();await activateApp(app);let origin=`http://127.0.0.1:${app.server.address().port}`;let state=await(await fetch(origin+'/api/state')).json();let headers={origin,'x-csrf-token':state.csrf,'content-type':'application/json'};
 const response=await fetch(origin+'/api/local-writing/demo',{method:'POST',headers,body:'{"variant":"de"}'});assert.equal(response.status,200);const before=await(await fetch(origin+'/api/local-writing',{headers})).json(),oldToken=state.csrf;await app.close();app=createApp({projectId:'isolated-test-project',...controlledAppOptions,dataPath});await app.listen();await activateApp(app);t.after(()=>app.close());origin=`http://127.0.0.1:${app.server.address().port}`;state=await(await fetch(origin+'/api/state')).json();headers={origin,'x-csrf-token':state.csrf};assert.equal((await fetch(origin+'/api/local-writing',{headers:{...headers,'x-csrf-token':oldToken}})).status,403);assert.deepEqual(await(await fetch(origin+'/api/local-writing',{headers})).json(),before);assert.equal(state.formalEnabled,false);
});
