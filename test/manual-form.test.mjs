import {activateApp,controlledAppOptions} from './control-helper.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {manualFormPackage,downloadBoundAsset,submissionFields} from '../src/manual-form.mjs';
import {Submission} from '../src/submission.mjs';
import {createApp} from '../src/server.mjs';
import {createWorkbenchAdapter} from '../public/core/adapter.js';
import {I18N} from '../public/core/i18n.js';
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=','base64');
const asset={id:'screen',purpose:'隔离PNG夹具',url:'https://app.domore.bot/screen.png',format:'png',width:1,height:1,fileDigest:createHash('sha256').update(bytes).digest('hex'),verification:'已读取实际字节',sources:[{pageId:'page',excerpt:'截图'}]};
function intent(){return {id:'intent',draftId:'draft',status:'pending_form',binding:{method:'form'},editorialId:'editor',topicId:'topic',snapshot:{input:{editorial:{name:'示例编辑部'},topic:{name:'示例选题'},entry:{address:'https://editor.example/submit'},materialPackage:{screenshots:[structuredClone(asset)]}},content:{method:'form',title:'Original title',body:'Deutscher Text',displayName:'DoMore Team',signature:'DoMore Team',fields:{productUrl:'https://app.domore.bot/',secret:'不可公开'},attachments:[structuredClone(asset)]}}};}
function response(body=bytes,options={}){return new Response(body,{headers:{'content-type':'image/png'},...options});}
const tableBytes=store=>JSON.stringify(store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,store.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()]));
test('填写包唯一来自意图快照，共用实际提交字段并拒绝旧值及不安全入口',()=>{
 const i=intent(),pack=manualFormPackage(i);assert.deepEqual(Submission.prototype.publicIntent.call({},i).formPackage,pack);assert.equal(pack.fields.find(f=>f.key==='body').value,submissionFields(i.snapshot.content).body);assert.equal(pack.fields.some(f=>f.key==='secret'),false);
 i.snapshot.content.body='后来更改';assert.equal(pack.fields.find(f=>f.key==='body').value,'Deutscher Text\n\nDoMore Team');assert.deepEqual(manualFormPackage({}),{fields:[],attachments:[],submitUrl:null});assert.equal(Submission.prototype.publicIntent.call({},{id:'old'}).formPackage.fields.length,0);
 for(const url of ['javascript:alert(1)','https://user:password@example.org/','data:text/html,x']){i.snapshot.input.entry.address=url;assert.equal(manualFormPackage(i).submitUrl,null)}
 for(const key of ['url','format','width','height','fileDigest','verification']){const bad=intent();bad.snapshot.content.attachments[0][key]='changed';assert.equal(manualFormPackage(bad).attachments[0].downloadAvailable,false)}
 const missing=intent();delete missing.snapshot.content.signature;assert.equal(manualFormPackage(missing).fields.some(f=>f.key==='signature'),false);
 const noAttachments=intent();noAttachments.snapshot.content.attachments=[];assert.deepEqual(manualFormPackage(noAttachments).attachments,[]);
 for(const key of ['purpose','sources']){const mismatch=intent();mismatch.snapshot.content.attachments[0][key]=key==='sources'?[]:'different';assert.equal(manualFormPackage(mismatch).attachments[0].downloadAvailable,false)}
 const controlled=intent();controlled.snapshot.content.attachments[0].origin='controlled_test';assert.equal(manualFormPackage(controlled).attachments[0].downloadAvailable,false);delete controlled.snapshot.content.attachments[0].url;assert.equal(manualFormPackage(controlled).attachments[0].downloadAvailable,false);
 for(const lang of ['zh-CN','en','ja','de'])for(const key of ['package','copy','download','no_url','unavailable'])assert.ok(I18N[lang]['form_'+key]);
});
test('下载只使用绑定官网 URL，拒绝重定向、类型、摘要、签名、超限及超时',async()=>{
 let calls=0;const fetchImpl=async(url,options)=>{calls++;assert.equal(url,asset.url);assert.equal(options.redirect,'manual');assert.equal(options.credentials,'omit');return response()};const result=await downloadBoundAsset(intent(),'screen',{fetchImpl});assert.deepEqual(result.bytes,bytes);assert.equal(result.filename,'domore-screen.png');await assert.rejects(downloadBoundAsset(intent(),'unknown',{fetchImpl}),{code:'ASSET_UNAVAILABLE'});assert.equal(calls,1);
 for(const r of [response(null,{status:302,headers:{location:'https://other.test'}}),response(bytes,{headers:{'content-type':'text/html'}}),response(Buffer.from('wrong')),response(bytes,{headers:{'content-type':'image/png','content-length':'99999999'}})])await assert.rejects(downloadBoundAsset(intent(),'screen',{fetchImpl:async()=>r}),{code:'ASSET_DOWNLOAD_FAILED'});
 await assert.rejects(downloadBoundAsset(intent(),'screen',{maxBytes:2,fetchImpl:async()=>response()}),{code:'ASSET_DOWNLOAD_FAILED'});
 const bad=intent();bad.snapshot.input.materialPackage.screenshots[0].fileDigest='0'.repeat(64);bad.snapshot.content.attachments[0].fileDigest='0'.repeat(64);await assert.rejects(downloadBoundAsset(bad,'screen',{fetchImpl:async()=>response()}),{code:'ASSET_DOWNLOAD_FAILED'});
 await assert.rejects(downloadBoundAsset(intent(),'screen',{timeoutMs:5,fetchImpl:(_url,{signal})=>new Promise((_r,reject)=>signal.addEventListener('abort',()=>reject(new Error('abort'))))}),{code:'ASSET_DOWNLOAD_FAILED'});
});
test('HTTP 与 adapter 绑定、CSRF、复制和保存失败不写库或投递',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'domore-form-'));let calls=0,saved=0,copied='';const app=createApp({dataPath:join(dir,'state.sqlite'),projectId:'form-test',...controlledAppOptions,assetDownloadOptions:{fetchImpl:async()=>{calls++;return response()}}});await app.listen();t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 await activateApp(app);const draft=await app.writing.demo({variant:'de'});app.control.stop();const i=intent();i.editorialId=draft.input.editorial.id;i.topicId=draft.input.topic.id;app.store.db.prepare('INSERT INTO editorial_intents VALUES(?,?,?,?,?)').run(i.id,i.editorialId,i.topicId,i.status,JSON.stringify(i));const before=tableBytes(app.store),origin=`http://127.0.0.1:${app.server.address().port}`;const stateResponse=await fetch(origin+'/api/channel-state');assert.equal(stateResponse.status,200);const state=await stateResponse.json();assert.ok(state.csrf);const path='/api/submission/asset?intentId=intent&assetId=screen',headers={'x-csrf-token':state.csrf};
 assert.equal(calls,0);assert.equal((await fetch(origin+path)).status,403);assert.equal((await fetch(origin+path,{headers:{...headers,origin:'https://evil.test'}})).status,403);assert.equal((await fetch(origin+path+'&url=https://evil.test',{headers})).status,400);assert.equal(calls,0);const r=await fetch(origin+path,{headers});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes);
 let deny=false;const adapter=createWorkbenchAdapter({location:{href:origin+'/?projectId=form-test'},storage:null,clipboard:{writeText:async value=>{if(deny)throw Error();copied=value}},saveBlob:async blob=>{if(deny)throw Error();saved++;assert.equal(blob.size,bytes.length)},fetch:(url,opts)=>fetch(origin+url,opts)});await adapter.refresh();const m=adapter.currentProject().messages.find(m=>m.intentId==='intent');assert.equal(m.pitch,'');assert.equal(m.submitUrl,'https://editor.example/submit');assert.equal(calls,1);await adapter.copyFormField(m.id,'body');assert.equal(copied,'Deutscher Text\n\nDoMore Team');await adapter.downloadAttachment(m.id,'screen');assert.equal(saved,1);
 deny=true;await assert.rejects(adapter.copyFormField(m.id,'body'),{code:'COPY_FAILED'});await assert.rejects(adapter.downloadAttachment(m.id,'screen'),{code:'DOWNLOAD_FAILED'});await assert.rejects(adapter.downloadAttachment(m.id,'unknown'),{code:'ACTION_BINDING'});assert.equal(tableBytes(app.store),before);assert.equal(app.submission.project().daily.used,0);assert.equal(app.submission.project().formalEnabled,false);assert.equal(app.submission.project().authorization.realConnectionAvailable,false);
});
