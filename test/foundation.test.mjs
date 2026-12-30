import {reconfigureStopped} from './control-helper.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,statSync,symlinkSync,mkdirSync,writeFileSync,unlinkSync,cpSync,readdirSync,lstatSync,readlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer,request} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.mjs';
import {defaults,validateConfig,publicAssets} from '../src/config.mjs';
import {createOutbound,mailDiagnostic,submitControlledForm} from '../src/outbound.mjs';
import {ControlledSchedule,schedulePreview} from '../src/schedule.mjs';
import {RunControl} from '../src/run-control.mjs';
import {createApp} from '../src/server.mjs';
import {build,validateArtifact} from '../scripts/build.mjs';
const exec=promisify(execFile);const temporary=t=>{const dir=mkdtempSync(join(tmpdir(),'domore-foundation-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir};
const auth={kind:'controlled-reference',permissions:['send','read']};
// 独立于被测登记的公开协议预期，避免两个派生投影相等掩盖遗漏。
const expectedPublicAssets=[
 ['/', 'index.html', 'text/html; charset=utf-8'],
 ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
 ['/styles.css', 'styles.css', 'text/css; charset=utf-8'],
 ['/favicon.svg', 'favicon.svg', 'image/svg+xml'],
 ['/core/adapter.js', 'core/adapter.js', 'text/javascript; charset=utf-8'],
 ['/core/operations.js', 'core/operations.js', 'text/javascript; charset=utf-8'],
 ['/core/i18n.js', 'core/i18n.js', 'text/javascript; charset=utf-8'],
 ['/core/market-time.js', 'core/market-time.js', 'text/javascript; charset=utf-8'],
 ['/core/submission.js', 'core/submission.js', 'text/javascript; charset=utf-8'],
 ['/core/locales.js', 'core/locales.js', 'text/javascript; charset=utf-8'],
 ['/core/task-locales.js', 'core/task-locales.js', 'text/javascript; charset=utf-8'],
 ['/core/phrases.js', 'core/phrases.js', 'text/javascript; charset=utf-8'],
 ['/core/asset-locales.js', 'core/asset-locales.js', 'text/javascript; charset=utf-8'],
 ['/components/custom-select.js', 'components/custom-select.js', 'text/javascript; charset=utf-8'],
 ['/components/modal.js', 'components/modal.js', 'text/javascript; charset=utf-8'],
 ['/components/page-reload.js', 'components/page-reload.js', 'text/javascript; charset=utf-8'],
 ['/components/next-step.js', 'components/next-step.js', 'text/javascript; charset=utf-8'],
 ['/components/ui.js', 'components/ui.js', 'text/javascript; charset=utf-8'],
 ['/views/topbar.js', 'views/topbar.js', 'text/javascript; charset=utf-8'],
 ['/views/inbox-view.js', 'views/inbox-view.js', 'text/javascript; charset=utf-8'],
 ['/views/tasks-view.js', 'views/tasks-view.js', 'text/javascript; charset=utf-8'],
 ['/views/assets-view.js', 'views/assets-view.js', 'text/javascript; charset=utf-8'],
 ['/views/settings-view.js', 'views/settings-view.js', 'text/javascript; charset=utf-8']
];
test('22项公开资源独立清单、不可变登记、实际HTTP字节与拒绝边界',async t=>{
 assert.deepEqual(publicAssets.map(({path,file,type})=>[path,file,type]),expectedPublicAssets);
 assert.equal(Object.isFrozen(publicAssets),true);for(const asset of publicAssets)assert.equal(Object.isFrozen(asset),true);
 assert.throws(()=>publicAssets.push({path:'/fictional'}),TypeError);assert.throws(()=>{publicAssets[0].file='app.js'},TypeError);
 const app=createApp({projectId:'isolated-public-assets',dataPath:join(temporary(t),'db.sqlite')});await app.listen();t.after(()=>app.close());
 const origin=`http://127.0.0.1:${app.server.address().port}`;
 for(const [path,file,type] of expectedPublicAssets)for(const suffix of ['', '?fixture=public-assets']){
  const response=await fetch(origin+path+suffix);assert.equal(response.status,200,path+suffix);assert.equal(response.headers.get('content-type'),type);
  assert.equal(response.headers.get('cache-control'),'no-store');assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),readFileSync(new URL('../public/'+file,import.meta.url)),path+suffix);
 }
 const raw=(path,method='GET')=>new Promise((resolveResult,reject)=>{
  const req=request(origin,{path,method,timeout:3000},res=>{res.resume();res.once('end',()=>resolveResult(res.statusCode))});
  req.once('error',reject);req.once('timeout',()=>req.destroy(Error('HTTP反例超时')));req.end();
 });
 for(const path of ['/unregistered.js','/core/','/core/unknown.js','/src/config.mjs','/scripts/project-entry.mjs','/channel-preview.html','/../app.js','/core/../app.js','/%2e%2e/app.js','//app.js','/%61pp.js','/app.js/','/public/index.html'])assert.equal(await raw(path),404,path);
 for(const method of ['HEAD','POST','PUT','DELETE'])assert.equal(await raw('/app.js',method),404,method);
 t.diagnostic('22项独立预期各核对普通GET和查询串GET的字节、MIME、CSP及no-store；13项未登记或非法路径与4项非GET请求均拒绝。');
});
test('配置白名单、非法时区、非法限额及未确认默认值',()=>{const c=defaults();assert.equal(c.confirmed,false);assert.equal(validateConfig({...c,reportLocation:'history'}).reportLocation,'history');for(const value of [{...c,unexpected:'private'},{...c,schemaVersion:2},{...c,time:'25:00'},{...c,timezone:'invalid'},{...c,dailyCalls:1001},{...c,markets:['DE','DE']},{...c,confirmed:'true'}])assert.throws(()=>validateConfig(value),{code:'CONFIG_INVALID'});});
test('新建、独立进程重启、跨日及跨进程事务竞争不超额，重试占用额度',async t=>{const dir=temporary(t),path=join(dir,'db.sqlite');let s=new Store(path);assert.equal(s.enabled(),false);const c={...defaults(),timezone:'UTC',confirmed:true};s.saveConfig(c);s.close();const runs=await Promise.all(Array.from({length:8},(_,i)=>exec(process.execPath,['test/counter-worker.mjs',path,`run_${i}`])));assert.equal(runs.reduce((n,r)=>n+Number(r.stdout),0),20);s=new Store(path);assert.deepEqual(s.config(),c);assert.equal(s.enabled(),false);assert.throws(()=>s.reserveCall('retry',new Date('2026-11-27T23:59:00Z')),{code:'BUDGET_EXHAUSTED'});for(let i=0;i<20;i++)s.reserveCall('next_day',new Date('2026-11-28T00:00:00Z'));assert.throws(()=>s.reserveCall('next_day',new Date('2026-11-29T00:00:00Z')),{code:'BUDGET_EXHAUSTED'});s.close();assert.equal(statSync(path).mode&0o777,0o600);});
test('旧版本迁移保持关闭，未知版本拒绝启动，仓内数据库拒绝',t=>{const dir=temporary(t),path=join(dir,'db.sqlite');const db=new DatabaseSync(path);db.exec('CREATE TABLE settings(id INTEGER PRIMARY KEY,config TEXT,enabled INTEGER);PRAGMA user_version=1');db.prepare('INSERT INTO settings VALUES(1,?,1)').run(JSON.stringify(defaults()));db.close();const s=new Store(path);assert.equal(s.enabled(),false);s.close();const future=new DatabaseSync(path);future.exec('PRAGMA user_version=99');future.close();assert.throws(()=>new Store(path),{code:'SCHEMA_UNKNOWN'});assert.throws(()=>new Store(join(process.cwd(),'test.sqlite')),{code:'DATA_LOCATION'});});
test('受控时钟计划公开结构预览、显式开启后一次触发且重启不重复',async t=>{const path=join(temporary(t),'db.sqlite');let store=new Store(path);reconfigureStopped(store,{...defaults(),timezone:'Europe/Berlin',confirmed:true});let count=0;const clock=()=>new Date('2026-11-27T09:00:00Z'),port={preview:async x=>x,trigger:async()=>count++},options={mode:'controlled',serviceOrigin:'http://127.0.0.1:4318',authorization:()=>auth,clock};let control=new RunControl({...options,store});let schedule=new ControlledSchedule({store,port,clock,control});assert.deepEqual(await schedule.preview(),{kind:'cron',expression:'0 10 * * *',timezone:'Europe/Berlin'});assert.equal((await schedule.tick()).triggered,false);control.enable({explicit:true});await control.recover();assert.equal((await schedule.tick()).triggered,true);control.stop();store.close();store=new Store(path);control=new RunControl({...options,store});control.enable({explicit:true});await control.recover();schedule=new ControlledSchedule({store,port,clock,control});assert.equal((await schedule.tick()).triggered,false);assert.equal(count,1);control.stop();store.close();});
test('实际HTTP出口：正式模式零到达、授权拒绝、外部拒绝、重定向拒绝及表单反例',async t=>{let arrivals=0,redirectArrivals=0,blockedPosts=0,submittedFields=false;const server=createServer((req,res)=>{arrivals++;if(req.method==='POST'&&['/login','/captcha'].includes(req.url))blockedPosts++;if(req.method==='POST'){let body='';req.on('data',c=>body+=c);req.on('end',()=>{if(req.url==='/ok')submittedFields=JSON.parse(body).fields.title==='受控测试';});}else req.resume();if(req.url==='/redirect'){res.writeHead(302,{location:'/destination'});res.end();return}if(req.url==='/destination')redirectArrivals++;res.setHeader('content-type','application/json');res.end(JSON.stringify(req.url==='/login'?{requiresLogin:true}:req.url==='/captcha'?{requiresCaptcha:true}:req.method==='GET'?{formAvailable:true}:req.url==='/unknown'?{}:{confirmed:true,receipt:'controlled-confirmation'}));});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const origin=`http://127.0.0.1:${server.address().port}`;
 for(const options of [{},{mode:'formal',authorization:()=>auth,serviceOrigin:origin,enabled:true}])await assert.rejects(createOutbound(options)(origin),{code:'FORMAL_DISABLED'});assert.equal(arrivals,0);
 await assert.rejects(createOutbound({mode:'controlled',serviceOrigin:origin})(origin),{code:'AUTH_REQUIRED'});assert.equal(arrivals,0);
 const request=createOutbound({mode:'controlled',serviceOrigin:origin,authorization:()=>auth});await assert.rejects(request('https://example.com/'),{code:'OUTBOUND_DENIED'});await assert.rejects(request(origin+'/redirect'),{code:'REDIRECT_DENIED'});assert.equal(redirectArrivals,0);
 assert.equal((await submitControlledForm(request,origin+'/ok',{title:'受控测试'})).status,'confirmed');assert.match((await submitControlledForm(request,origin+'/login',{})).reason,/登录/);assert.match((await submitControlledForm(request,origin+'/captcha',{})).reason,/验证码/);assert.equal((await submitControlledForm(request,origin+'/unknown',{})).status,'unknown');assert.equal(blockedPosts,0);assert.equal(submittedFields,true);assert.equal(JSON.stringify(mailDiagnostic({...auth,secret:'should-never-appear'})).includes('should-never-appear'),false);
});
test('实际HTTP页面/API、保存回读、同源/CSRF/体积保护及中文安全错误',async t=>{const dir=temporary(t);const app=createApp({projectId:'isolated-test-project',dataPath:join(dir,'db.sqlite')});await app.listen();t.after(()=>app.close());const origin=`http://127.0.0.1:${app.server.address().port}`;const html=await(await fetch(origin)).text();assert.match(html,/id="view-settings"/);assert.match(html,/id="pref-mailbox-desc"/);assert.match(html,/type="module" src="\/app.js"/);const state=await(await fetch(origin+'/api/state')).json();assert.equal(state.progress.total,95);assert.equal(state.progress.userItems.length,8);assert.equal(state.progress.verified,state.progress.items.filter(x=>x.status==='已验证').length);assert.equal(state.formalEnabled,false);const headers={'content-type':'application/json',origin,'x-csrf-token':state.csrf};let res=await fetch(origin+'/api/config',{method:'POST',headers,body:JSON.stringify({config:{...state.config,time:'11:20'},expectedVersion:state.configVersion})});assert.equal(res.status,200);assert.equal((await(await fetch(origin+'/api/state')).json()).config.time,'11:20');res=await fetch(origin+'/api/config',{method:'POST',headers:{...headers,origin:'https://other.test'},body:'{}'});assert.equal(res.status,403);res=await fetch(origin+'/api/config',{method:'POST',headers,body:'x'.repeat(9000)});assert.equal(res.status,413);res=await fetch(origin+'/api/config',{method:'POST',headers,body:JSON.stringify({...state.config,secret:'do-not-leak'})});assert.equal(res.status,400);const error=await res.text();assert.equal(error.includes('do-not-leak'),false);assert.equal(error.includes(dir),false);res=await fetch(origin+'/api/enable',{method:'POST',headers,body:'{}'});assert.equal(res.status,403);});
test('自包含产物可启动，摘要与源码提交可回读',async t=>{const dir=temporary(t);const result=build({output:join(dir,'artifact')});assert.match(result.manifest.sourceCommit,/^[a-f0-9]{40}$/);assert.equal(result.manifest.formalSending,false);for(const file of ['src/server.mjs','src/catalog.json','public/index.html'])assert.match(result.manifest.files[file],/^[a-f0-9]{64}$/);const {createApp:artifactApp}=await import(`file://${join(dir,'artifact/src/server.mjs')}`);const app=artifactApp({projectId:'isolated-test-project',dataPath:join(dir,'runtime/db.sqlite')});await app.listen();t.after(()=>app.close());assert.equal((await fetch(`http://127.0.0.1:${app.server.address().port}/api/state`)).status,200);});

test('事务中断回滚；单次与每日额度独立、配置时区跨日',t=>{const path=join(temporary(t),'db.sqlite'),s=new Store(path);s.saveConfig({...defaults(),timezone:'Europe/Berlin',runCalls:2,dailyCalls:3});assert.throws(()=>s.transaction(()=>{s.db.prepare('INSERT INTO calls(run_id,day) VALUES(?,?)').run('rolled_back','2026-11-27');throw Error('模拟中断')}));assert.equal(s.db.prepare('SELECT count(*) n FROM calls').get().n,0);s.reserveCall('first',new Date('2026-11-27T22:59:00Z'));s.reserveCall('first',new Date('2026-11-27T22:59:00Z'));assert.throws(()=>s.reserveCall('first',new Date('2026-11-27T22:59:00Z')),{code:'BUDGET_EXHAUSTED'});s.reserveCall('second',new Date('2026-11-27T22:59:00Z'));assert.throws(()=>s.reserveCall('third',new Date('2026-11-27T22:59:00Z')),{code:'BUDGET_EXHAUSTED'});assert.equal(s.reserveCall('third',new Date('2026-11-27T23:00:00Z')).dailyCalls,1);s.close();});
test('拒绝数据库符号链接、项目治理仓内和宽权限目录',t=>{const dir=temporary(t);const original=join(dir,'original.sqlite');const db=new DatabaseSync(original);db.close();symlinkSync(original,join(dir,'link.sqlite'));assert.throws(()=>new Store(join(dir,'link.sqlite')),{code:'DATA_LOCATION'});assert.throws(()=>new Store(join(process.cwd(),'../../unsafe-data/db.sqlite')),{code:'DATA_LOCATION'});mkdirSync(join(dir,'public'),{mode:0o755});assert.throws(()=>new Store(join(dir,'public/db.sqlite')),{code:'DATA_LOCATION'});});

test('默认重建与共享校验逐项拒绝异常，完整保留文件、目录和链接',async t=>{
 const dir=temporary(t),owner=join(dir,'owner');mkdirSync(join(owner,'scripts'),{recursive:true});
 cpSync(new URL('../scripts/build.mjs',import.meta.url),join(owner,'scripts/build.mjs'));
 for(const entry of ['src','public','package.json'])cpSync(new URL('../'+entry,import.meta.url),join(owner,entry),{recursive:true});
 const {build:isolatedBuild}=await import((await import('node:url')).pathToFileURL(join(owner,'scripts/build.mjs')).href);
 const rebuild=()=>isolatedBuild({sourceCommit:'a'.repeat(40)}),first=rebuild(),second=rebuild();assert.deepEqual(second.manifest.files,first.manifest.files);
 const artifact=second.output,backup=join(dir,'backup');cpSync(artifact,backup,{recursive:true});
 const snapshot=path=>{const info=lstatSync(path);return info.isSymbolicLink()?['link',readlinkSync(path)]:info.isDirectory()?['directory',readdirSync(path).sort().map(n=>[n,snapshot(join(path,n))])]:['file',readFileSync(path).toString('hex')];};
 const manifest=change=>{const p=join(artifact,'build-manifest.json'),m=JSON.parse(readFileSync(p));writeFileSync(p,JSON.stringify(change(m)));};
 const cases=[
  ['清单外普通文件',()=>writeFileSync(join(artifact,'src/unlisted.txt'),'用户内容')],
  ['清单外空目录',()=>mkdirSync(join(artifact,'src/unlisted'))],
  ['嵌套同名清单',()=>writeFileSync(join(artifact,'src/build-manifest.json'),'{}')],
  ['文件符号链接',()=>{unlinkSync(join(artifact,'public/index.html'));symlinkSync(join(backup,'public/index.html'),join(artifact,'public/index.html'));}],
  ['目录符号链接',()=>{rmSync(join(artifact,'public'),{recursive:true});symlinkSync(join(backup,'public'),join(artifact,'public'));}],
  ['根清单符号链接',()=>{unlinkSync(join(artifact,'build-manifest.json'));symlinkSync(join(backup,'build-manifest.json'),join(artifact,'build-manifest.json'));}],
  ['产物根符号链接',()=>{rmSync(artifact,{recursive:true});symlinkSync(backup,artifact);}],
  ['缺少登记文件',()=>unlinkSync(join(artifact,'src/server.mjs'))],
  ['摘要损坏',()=>writeFileSync(join(artifact,'public/index.html'),'用户改动')],
  ['非法JSON',()=>writeFileSync(join(artifact,'build-manifest.json'),'{')],
  ...[null,[],{}, {files:[]}].map((value,i)=>['非法清单结构'+i,()=>manifest(()=>value)]),
  ['缺少入口登记',()=>manifest(m=>{delete m.files[m.entry];return m})],
  ['非法摘要',()=>manifest(m=>{m.files['package.json']='bad';return m})],
  ['越界路径',()=>manifest(m=>{m.files['../escape']='a'.repeat(64);return m})],
  ['嵌套同名清单登记',()=>{writeFileSync(join(artifact,'src/build-manifest.json'),'{}');manifest(m=>{m.files['src/build-manifest.json']='a'.repeat(64);return m});}]
 ];
 for(const [name,mutate] of cases)await t.test(name,()=>{
  mutate();const before=snapshot(dir);assert.throws(()=>validateArtifact(artifact));assert.throws(rebuild);assert.deepEqual(snapshot(dir),before);
  rmSync(artifact,{recursive:true,force:true});cpSync(backup,artifact,{recursive:true});assert.deepEqual(validateArtifact(artifact).manifest,second.manifest);
 });
 assert.deepEqual(rebuild().manifest.files,first.manifest.files);
});
