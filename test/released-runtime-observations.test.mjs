import {reconfigureStopped} from './control-helper.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,readdirSync,lstatSync,cpSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {build} from '../scripts/build.mjs';
import {runProfile} from '../scripts/verify-profile.mjs';
import {createApp} from '../src/server.mjs';
import {loadAcceptanceModules,startAcceptanceService} from '../scripts/controlled-acceptance.mjs';
const appRoot=fileURLToPath(new URL('..',import.meta.url)),cli=join(appRoot,'scripts/verify-profile.mjs');
const digest=b=>createHash('sha256').update(b).digest('hex');
const snapshot=p=>lstatSync(p).isDirectory()?readdirSync(p).sort().map(n=>[n,snapshot(join(p,n))]):digest(readFileSync(p));
async function command(args,env={}) {
 const preload="import os from 'node:os';import {syncBuiltinESMExports} from 'node:module';os.homedir=()=>process.env.DOMORE_TEST_HOME;syncBuiltinESMExports();";
 const executionArgs=env.DOMORE_TEST_HOME?['--import','data:text/javascript,'+encodeURIComponent(preload),...args]:args;
 const child=spawn(process.execPath,executionArgs,{cwd:appRoot,env:{...process.env,...env},stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
 const deadline=setTimeout(()=>child.kill('SIGKILL'),20000);
 try {const code=await new Promise((res,rej)=>{child.on('error',rej);child.on('close',res);});return {code,stdout,stderr};}
 finally {clearTimeout(deadline);if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');}
}
function fixture(t) {
 const home=realpathSync(mkdtempSync(join(tmpdir(),'released-readonly-')));t.after(()=>rmSync(home,{recursive:true,force:true}));
 const root=join(home,'.domore-submission/development-releases'),id='00000000-0000-4000-8000-000000000091';mkdirSync(join(root,id),{recursive:true});
 const targetRoot=join(root,id,'app'),sourceCommit='a'.repeat(40);build({output:targetRoot,sourceCommit});
 // 合法完整产物含顶层副作用，观察器仍只能核对字节。
 const sentinel=join(targetRoot,'src/server.mjs');writeFileSync(sentinel,"throw Error('不得执行目标模块');\n");
 const path=join(targetRoot,'build-manifest.json'),manifest=JSON.parse(readFileSync(path));manifest.files['src/server.mjs']=digest(readFileSync(sentinel));writeFileSync(path,JSON.stringify(manifest));
 const manifestSha256=digest(readFileSync(path)),releaseRef='local-dev:'+manifestSha256;
 writeFileSync(join(root,id,'receipt.json'),JSON.stringify({schema_version:1,effect_id:id,material_fingerprint:'sha256:'+'b'.repeat(64),sourceCommit,projectGitHead:'c'.repeat(40),formalSending:false,manifestSha256}));
 const options={releaseRef,sourceCommit,targetRoot},optionsPath=join(home,'options.json');writeFileSync(optionsPath,JSON.stringify(options));return {home,root,options,optionsPath};
}
test('拒绝层级、端口、模块、未知参数、函数和继承属性，不能调用回调',async()=>{
 let invoked=false;
 for(const options of [{layer:'pre_delivery'},{layer:'post_release'},{runtimeChecks:{check:()=>{invoked=true;}}},{runtimeCheckModule:'/tmp/拒绝.mjs'},{releaseRoot:'/tmp/拒绝'},{projectRoot:'/tmp/拒绝'},{unknown:true},{origin:()=>{invoked=true;}},{origin:'http://localhost:1234'},{origin:'http://127.0.0.1:1234/'},{origin:'http://127.0.0.1:1234/x'},{origin:'https://127.0.0.1:1234'},Object.create({origin:'http://127.0.0.1:1'})])await assert.rejects(runProfile('submission-runtime',options));
 const getter={};Object.defineProperty(getter,'origin',{get(){invoked=true;return 'http://127.0.0.1:1';}});await assert.rejects(runProfile('submission-runtime',getter));assert.equal(invoked,false);
});
test('CLI拒绝模块参数，发布后不加载受控模块顶层代码',async t=>{
 const f=fixture(t),copy=join(f.home,'harness');mkdirSync(copy);cpSync(join(appRoot,'scripts'),join(copy,'scripts'),{recursive:true});
 const marker=join(f.home,'marker'),payload=`import {writeFileSync} from 'node:fs';writeFileSync(${JSON.stringify(marker)},'不应执行');throw Error('不应加载');`;
 writeFileSync(join(copy,'scripts/controlled-acceptance.mjs'),payload);const malicious=join(f.home,'port.mjs');writeFileSync(malicious,payload);
 writeFileSync(f.optionsPath,JSON.stringify({...f.options,runtimeCheckModule:malicious}));const before=snapshot(f.home);
 let r=await command([join(copy,'scripts/verify-profile.mjs'),'submission-runtime',f.optionsPath],{DOMORE_TEST_HOME:f.home});assert.equal(r.code,1);assert.deepEqual(snapshot(f.home),before);
 writeFileSync(f.optionsPath,'{}');r=await command([join(copy,'scripts/verify-profile.mjs'),'submission-runtime',f.optionsPath],{DOMORE_TEST_HOME:f.home});assert.equal(r.code,2);assert.equal(JSON.parse(r.stdout).phase,'post_release');assert.equal(r.stderr,'');
});
test('规范发布完整回读；无写入和子进程权限仍只GET，伪成功身份不能升级自然验证',async t=>{
 const f=fixture(t),requests=[];const server=createServer((req,res)=>{
  requests.push([req.method,req.url]);res.setHeader('content-type','application/json');
  const identity={releaseRef:f.options.releaseRef,sourceCommit:f.options.sourceCommit};
  const body=req.url==='/api/state'?{csrf:'fixture-private-token',config:{private:'私有配置'},formalEnabled:false}:req.url==='/api/schedule'?{execution:{status:'completed',...identity},status:'passed'}:{latest:{id:'旧报告',...identity},history:[{}],status:'passed'};res.end(JSON.stringify(body));
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 writeFileSync(f.optionsPath,JSON.stringify({...f.options,origin:'http://127.0.0.1:'+server.address().port}));const before=snapshot(f.home);
 const r=await command(['--permission','--allow-fs-read=*',cli,'submission-runtime',f.optionsPath],{DOMORE_TEST_HOME:f.home});assert.equal(r.code,2,r.stderr);
 const result=JSON.parse(r.stdout);assert.equal(result.phase,'post_release');assert.equal(result.scenarios[0].status,'passed');assert.equal(result.scenarios[1].status,'not_ready');assert.equal(result.status,'not_ready');assert.equal(result.release.releaseRef,f.options.releaseRef);
 assert.deepEqual(requests,[['GET','/api/state'],['GET','/api/schedule'],['GET','/api/daily-report']]);assert.equal(result.scenarios[1].observations.schedule.executionPresent,true);assert.equal(result.scenarios[1].observations.dailyReport.historyCount,1);assert.ok(!r.stdout.includes('私有'));assert.ok(!r.stdout.includes('csrf'));assert.ok(!r.stdout.includes('fixture-private-token'));assert.deepEqual(snapshot(f.home),before);
 for(const altered of [{sourceCommit:'d'.repeat(40)},{releaseRef:'local-dev:'+'e'.repeat(64)},{targetRoot:join(f.home,'other')}]){
  writeFileSync(f.optionsPath,JSON.stringify({...f.options,...altered}));const wrong=await command([cli,'submission-runtime',f.optionsPath],{DOMORE_TEST_HOME:f.home});assert.equal(wrong.code,2);assert.ok(JSON.parse(wrong.stdout).scenarios.every(s=>s.status==='not_ready'));
 }
 writeFileSync(join(f.options.targetRoot,'src/unlisted.txt'),'未登记');writeFileSync(f.optionsPath,JSON.stringify(f.options));const corrupt=await command([cli,'submission-runtime',f.optionsPath],{DOMORE_TEST_HOME:f.home});assert.ok(JSON.parse(corrupt.stdout).scenarios.every(s=>s.status==='not_ready'));
});
test('现有真实接口以仅存内存的CSRF读取，数据库内容保持不变',async t=>{
 const f=fixture(t),mock=await startAcceptanceService(await loadAcceptanceModules()),clock=()=>new Date('2026-11-28T10:00:00Z');
 const app=createApp({projectId:'isolated-test-project',dataPath:join(f.home,'state.sqlite'),submissionOptions:{mode:'controlled',serviceOrigin:mock.origin,authorization:()=>({kind:'controlled-reference',permissions:['read','send']}),clock},runControlOptions:{clock}});
 await app.listen();t.after(async()=>{await app.close();await mock.close();});
 reconfigureStopped(app.store,{...app.store.config(),confirmed:true,timezone:'UTC',time:'10:00'});app.control.enable({explicit:true});
 assert.equal((await app.schedule.tick({scheduledFor:'2026-11-28T10:00:00.000Z'})).triggered,true);
 assert.equal(app.schedule.view().execution.status,'completed');assert.ok(app.dailyReport.view().latest);
 const requests=[];app.server.on('request',req=>requests.push([req.method,req.url]));
 writeFileSync(f.optionsPath,JSON.stringify({...f.options,origin:'http://127.0.0.1:'+app.server.address().port}));
 const tables=app.store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r=>r.name);
 const capture=()=>tables.map(name=>[name,app.store.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()]);const before=capture();
 const r=await command(['--permission','--allow-fs-read=*',cli,'submission-runtime',f.optionsPath],{DOMORE_TEST_HOME:f.home});assert.equal(r.code,2,r.stderr);
 const result=JSON.parse(r.stdout);assert.equal(result.scenarios[1].observations.state.formalEnabled,false);assert.equal(result.scenarios[1].observations.schedule.httpStatus,200);assert.equal(result.scenarios[1].observations.schedule.executionPresent,true);assert.equal(result.scenarios[1].observations.dailyReport.httpStatus,200);assert.equal(result.scenarios[1].observations.dailyReport.latestPresent,true);assert.equal(result.scenarios[1].status,'not_ready');assert.deepEqual(capture(),before);assert.deepEqual(requests,[['GET','/api/state'],['GET','/api/schedule'],['GET','/api/daily-report']]);assert.equal(mock.arrivals.length,0);
});
test('拒绝重定向且不请求目标，未知正式开启状态保留未知',async t=>{
 const f=fixture(t),requests=[];const server=createServer((req,res)=>{requests.push(req.url);if(req.url==='/api/state'){res.setHeader('content-type','application/json');res.end('{}');}else{res.writeHead(302,{location:'/forbidden'});res.end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 writeFileSync(f.optionsPath,JSON.stringify({...f.options,origin:'http://127.0.0.1:'+server.address().port}));const r=await command([cli,'submission-runtime',f.optionsPath],{DOMORE_TEST_HOME:f.home});assert.equal(r.code,2);assert.deepEqual(requests,['/api/state','/api/schedule','/api/daily-report']);const observations=JSON.parse(r.stdout).scenarios[1].observations;assert.equal(observations.state.formalEnabled,null);assert.equal(observations.schedule.available,false);assert.equal(observations.dailyReport.available,false);
});

test('不合法中文CSRF保持未就绪，无后续请求或令牌输出',async t=>{
 const f=fixture(t),requests=[];
 const server=createServer((req,res)=>{requests.push(req.url);res.setHeader('content-type','application/json');res.end(JSON.stringify({csrf:'不可作为HTTP头的令牌',formalEnabled:false}));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 writeFileSync(f.optionsPath,JSON.stringify({...f.options,origin:'http://127.0.0.1:'+server.address().port}));
 const r=await command(['--permission','--allow-fs-read=*',cli,'submission-runtime',f.optionsPath],{DOMORE_TEST_HOME:f.home});assert.equal(r.code,2);
 const result=JSON.parse(r.stdout);assert.equal(result.scenarios[0].status,'passed');assert.equal(result.scenarios[1].status,'not_ready');
 assert.deepEqual(requests,['/api/state']);assert.equal(result.scenarios[1].observations.schedule.available,false);assert.equal(result.scenarios[1].observations.dailyReport.available,false);assert.ok(!r.stdout.includes('不可作为HTTP头的令牌'));assert.ok(!r.stdout.includes('csrf'));
});
