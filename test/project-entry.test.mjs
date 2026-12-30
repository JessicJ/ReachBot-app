import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,cpSync,writeFileSync,readFileSync,rmSync,appendFileSync,realpathSync,symlinkSync,existsSync,readdirSync,statSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {Store} from '../src/store.mjs';
import {DailyReport} from '../src/daily-report.mjs';
import {createWorkbenchAdapter} from '../public/core/adapter.js';
import {publicPaths} from '../scripts/project-entry.mjs';
const expectedPublicPaths=['/','/app.js','/styles.css','/favicon.svg','/core/adapter.js','/core/operations.js','/core/i18n.js','/core/market-time.js','/core/submission.js','/core/locales.js','/core/task-locales.js','/core/phrases.js','/core/asset-locales.js','/components/custom-select.js','/components/modal.js','/components/page-reload.js','/components/next-step.js','/components/ui.js','/views/topbar.js','/views/inbox-view.js','/views/tasks-view.js','/views/assets-view.js','/views/settings-view.js'];
test('公开地址派生投影保留完整23项及登记顺序且不可修改',()=>{
 assert.deepEqual(publicPaths,expectedPublicPaths);assert.equal(Object.isFrozen(publicPaths),true);
 assert.throws(()=>publicPaths.push('/fictional'),TypeError);
});
const source=fileURLToPath(new URL('..',import.meta.url));
async function port(){const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const value=server.address().port;await new Promise(r=>server.close(r));return value}
function fixture(t){const root=realpathSync(mkdtempSync(resolve(tmpdir(),'domore-entry-')));const stateRoot=realpathSync(mkdtempSync(resolve(tmpdir(),'domore-entry-state-')));mkdirSync(resolve(root,'.mah-project'));mkdirSync(resolve(root,'components/app'),{recursive:true});for(const name of ['src','public','scripts','package.json'])cpSync(resolve(source,name),resolve(root,'components/app',name),{recursive:true});writeFileSync(resolve(root,'.mah-project/project.json'),JSON.stringify({project_id:'entry-project',components:[{component_id:'app',path:'components/app'}]}));const services=[];t.after(async()=>{for(const pid of services)await stop(pid);for(const pid of services)assert.equal(alive(pid),false,'夹具服务必须全部退出');rmSync(root,{recursive:true,force:true});rmSync(stateRoot,{recursive:true,force:true})});return {root,stateRoot,services}}
function launch(f,p){const projectId=JSON.parse(readFileSync(resolve(f.root,'.mah-project/project.json'))).project_id;const entry={id:'channel-operations',label:'渠道运营',kind:'cli',target:process.execPath,args:[resolve(f.root,'components/app/scripts/project-entry.mjs'),'--project-root',f.root,'--state-root',f.stateRoot,'--port',String(p)],component_id:'app',launch_mode:'foreground',open_mode:'internal',content_url:`http://127.0.0.1:${p}/?${new URLSearchParams({projectId})}`};const entryFile=resolve(f.root,'.mah-project/project-entries.json');writeFileSync(entryFile,JSON.stringify({schema_version:2,entries:[entry]}));const readback=JSON.parse(readFileSync(entryFile)).entries[0];assert.deepEqual(readback,entry);return new Promise(resolveResult=>{const child=spawn(readback.target,readback.args,{stdio:['ignore','pipe','pipe'],timeout:30000,killSignal:'SIGKILL'});let stdout='',stderr='';child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);child.on('close',code=>{let result;try{result=JSON.parse(stdout.trim())}catch{}if(code===0){assert.equal(result.url,readback.content_url);assert.equal(result.projectId,projectId)}if(result?.pid&&result.pid!==process.pid&&!f.services.includes(result.pid))f.services.push(result.pid);for(const id of readdirSync(f.stateRoot)){const file=resolve(f.stateRoot,id,'service.json');if(existsSync(file)){const record=JSON.parse(readFileSync(file));if(record.pid&&record.pid!==process.pid&&!f.services.includes(record.pid))f.services.push(record.pid)}}resolveResult({code,result,stderr})})})}
function invoke(args,input=''){return new Promise(resolveResult=>{const child=spawn(process.execPath,args,{stdio:['pipe','pipe','pipe'],timeout:30000,killSignal:'SIGKILL'});let stdout='',stderr='';child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);child.stdin.end(input);child.on('close',code=>resolveResult({code,stdout,stderr}))})}
const registry=f=>resolve(f.stateRoot,'entry-project/service.json');
const alive=pid=>{try{process.kill(pid,0);return true}catch{return false}};
async function stop(pid){try{process.kill(pid,'SIGTERM')}catch{}for(let i=0;i<40;i++){try{process.kill(pid,0)}catch{return}await new Promise(r=>setTimeout(r,50))}throw Error('服务未能退出')}
test('隔离副本只改共享登记，真实服务与就绪遍历跟随额外地址，坏响应拒绝后恢复',async t=>{
 const f=fixture(t),p=await port(),alias='/fictional-registry-resource.svg',file='favicon.svg';
 const configFile=resolve(f.root,'components/app/src/config.mjs'),original=readFileSync(configFile,'utf8'),marker='\n].map(Object.freeze));';
 assert.equal(original.split(marker).length,2,'仅修改唯一登记，不修改任何消费者');
 writeFileSync(configFile,original.replace(marker,`,\n {path:'${alias}',file:'${file}',type:'image/svg+xml'}${marker}`));
 const entry=pathToFileURL(resolve(f.root,'components/app/scripts/project-entry.mjs')).href;
 const projected=await invoke(['--input-type=module','-e',`const {publicPaths}=await import(${JSON.stringify(entry)});console.log(JSON.stringify(publicPaths));`]);
 assert.equal(projected.code,0,projected.stderr);assert.deepEqual(JSON.parse(projected.stdout),[...expectedPublicPaths,alias]);
 const started=await launch(f,p);assert.equal(started.code,0,started.stderr);assert.equal(started.result.state,'started');
 const response=await fetch(new URL(alias+'?fixture=propagation',started.result.url));assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/svg+xml');
 assert.equal(response.headers.get('cache-control'),'no-store');assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),readFileSync(resolve(f.root,'components/app/public',file)));
 await stop(started.result.pid);assert.equal(alive(started.result.pid),false);
 // 保持同一源码与实际项目身份，以受控响应单独破坏新增地址，证明准备器确实遍历它。
 const record={...JSON.parse(readFileSync(registry(f))),instanceId:randomUUID(),pid:process.pid};writeFileSync(registry(f),JSON.stringify(record));
 const expectedFiles=new Map(expectedPublicPaths.map(path=>[path,path==='/'?'index.html':path.slice(1)]));expectedFiles.set(alias,file);
 let broken=true;const seen=[];const server=createServer((req,res)=>{
  res.setHeader('content-security-policy',"default-src 'self'; frame-ancestors 'none'");
  if(req.url==='/__project-entry')return res.end(JSON.stringify(record));
  if(req.url==='/api/channel-state')return res.end(JSON.stringify({projectId:record.projectId,formalEnabled:false}));
  seen.push(req.url);if(broken&&req.url===alias)return res.end('虚构的额外地址损坏响应');
  const name=expectedFiles.get(req.url);if(!name){res.statusCode=404;return res.end()}
  res.end(readFileSync(resolve(f.root,'components/app/public',name)));
 });await new Promise(r=>server.listen(p,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const before=readFileSync(registry(f)),rejected=await launch(f,p);assert.equal(rejected.code,1);assert.match(rejected.stderr,/RESOURCE_NOT_READY/);
 assert.deepEqual(seen,[...expectedPublicPaths,alias]);assert.deepEqual(readFileSync(registry(f)),before);assert.equal(server.listening,true);
 broken=false;seen.length=0;const recovered=await launch(f,p);assert.equal(recovered.code,0,recovered.stderr);assert.equal(recovered.result.state,'reused');
 assert.equal(recovered.result.instanceId,record.instanceId);assert.deepEqual(seen,[...expectedPublicPaths,alias]);assert.deepEqual(readFileSync(registry(f)),before);
 t.diagnostic('仓外副本仅修改config登记并复用favicon.svg；真实服务提供新增地址，准备器逐项访问扩展后的清单。只损坏新增地址时拒绝，修复后复用；真实子进程已退出，响应夹具由清理钩子关闭。');
});
test('源码项目入口',async t=>{
 await t.test('stdin只导入模块，不误运行命令入口',async t=>{const f=fixture(t);const url=pathToFileURL(resolve(f.root,'components/app/scripts/project-entry.mjs')).href;const result=await invoke(['--input-type=module','-'],`await import(${JSON.stringify(url)});console.log('已导入');`);assert.equal(result.code,0,result.stderr);assert.equal(result.stdout.trim(),'已导入')});
 await t.test('求值模式携带模块路径参数时仍只导入',async t=>{const f=fixture(t),file=resolve(f.root,'components/app/scripts/project-entry.mjs');const result=await invoke(['--input-type=module','-e',`await import(${JSON.stringify(pathToFileURL(file).href)});console.log('已导入');`,file]);assert.equal(result.code,0,result.stderr);assert.equal(result.stdout.trim(),'已导入')});
 for(const preserve of [false,true])await t.test(preserve?'保留入口符号链接模式正常准备服务':'同目录符号链接入口正常准备服务',async t=>{const f=fixture(t),p=await port(),file=resolve(f.root,'components/app/scripts/project-entry-alias.mjs');symlinkSync('project-entry.mjs',file);const result=await invoke([...(preserve?['--preserve-symlinks-main']:[]),file,'--project-root',f.root,'--state-root',f.stateRoot,'--port',String(p)]);assert.equal(result.code,0,result.stderr);const record=JSON.parse(result.stdout.trim());f.services.push(record.pid);assert.equal(record.state,'started');assert.equal(record.projectId,'entry-project')});

 await t.test('冷启动核对资源、安全与业务只读，顺序及并发进程复用',async t=>{
  const f=fixture(t),p=await port();const first=await launch(f,p);assert.equal(first.code,0,first.stderr);assert.equal(first.result.state,'started');
  const db=new DatabaseSync(resolve(f.stateRoot,'entry-project/state.sqlite'),{readOnly:true});const before=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,db.prepare('SELECT * FROM "'+name+'"').all()]);
  const results=await Promise.all([launch(f,p),launch(f,p),launch(f,p)]);for(const result of results){assert.equal(result.code,0,result.stderr);assert.equal(result.result.state,'reused');assert.equal(result.result.instanceId,first.result.instanceId);assert.equal(result.result.pid,first.result.pid)}
  const response=await fetch(first.result.url);assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal((await fetch(`http://127.0.0.1:${p}/api/channel-state`)).status,200);
  assert.equal((await fetch(`http://127.0.0.1:${p}/api/enable`,{method:'POST'})).status,403);
  assert.equal((await fetch(`http://127.0.0.1:${p}/__project-entry`,{headers:{Origin:'http://other.test'}})).status,403);
  const after=before.map(([name])=>[name,db.prepare('SELECT * FROM "'+name+'"').all()]);assert.deepEqual(after,before);db.close();
 });
 await t.test('并发冷启动仅创建一个服务，退出后安全恢复',async t=>{const f=fixture(t),p=await port(),results=await Promise.all([launch(f,p),launch(f,p),launch(f,p)]);for(const result of results)assert.equal(result.code,0,result.stderr);assert.equal(new Set(results.map(x=>x.result.instanceId)).size,1);assert.equal(results.filter(x=>x.result.state==='started').length,1);await stop(results[0].result.pid);const restarted=await launch(f,p);assert.equal(restarted.code,0,restarted.stderr);assert.notEqual(restarted.result.instanceId,results[0].result.instanceId);await identity(restarted.result);t.diagnostic('三个公开参数数组准备进程并发冷启仅启动一实例；原 PID 已退出，重试得到新的实际实例。')});
 await t.test('随机实例不符拒绝复用且不停止持有者',async t=>{
  const f=fixture(t),p=await port(),first=await launch(f,p);assert.equal(first.code,0,first.stderr);
  const original=readFileSync(registry(f)),tampered=JSON.stringify({...JSON.parse(original),instanceId:'different'});writeFileSync(registry(f),tampered);
  const failed=await launch(f,p);assert.equal(failed.code,1);assert.match(failed.stderr,/SERVICE_MISMATCH/);assert.equal(alive(first.result.pid),true);assert.equal(readFileSync(registry(f),'utf8'),tampered);
  writeFileSync(registry(f),original);assert.equal((await launch(f,p)).result.instanceId,first.result.instanceId);
 });
 await t.test('源码更新并发打开只正常重启一次，页面再次更新自动重启且业务历史保持',async t=>{
  const f=fixture(t),p=await port(),seeded=seed(f,'entry-project',{timezone:'Europe/Berlin',reportLocation:'history',day:'2026-01-12'}),before=snapshot(seeded.path),inode=statSync(seeded.path).ino;
  const first=await launch(f,p);assert.equal(first.code,0,first.stderr);await identity(first.result);
  appendFileSync(resolve(f.root,'components/app/src/server.mjs'),'\n// 虚构的源码更新\n');
  const updated=await Promise.all([launch(f,p),launch(f,p),launch(f,p)]);
  for(const result of updated)assert.equal(result.code,0,result.stderr);
  assert.equal(updated.filter(x=>x.result.state==='started').length,1);assert.equal(updated.filter(x=>x.result.state==='reused').length,2);
  assert.equal(new Set(updated.map(x=>x.result.instanceId)).size,1);const second=updated[0].result;
  assert.notEqual(second.instanceId,first.result.instanceId);assert.notEqual(second.pid,first.result.pid);assert.notEqual(second.sourceDigest,first.result.sourceDigest);assert.equal(alive(first.result.pid),false);
  await identity(second);await resources(second);assert.deepEqual(snapshot(seeded.path),before);assert.equal(statSync(seeded.path).ino,inode);
  appendFileSync(resolve(f.root,'components/app/public/styles.css'),'\n/* 虚构的页面更新 */\n');
  const adapterPath=resolve(f.root,'components/app/public/core/adapter.js');
  const originalAdapter=readFileSync(adapterPath,'utf8');
  const servedAdapter=async()=>await (await fetch(new URL('/core/adapter.js',second.url))).text();
  appendFileSync(adapterPath,'\n// changed readback contract\n');
  assert.equal(await servedAdapter(),originalAdapter,'old process must not serve the new adapter');
  const third=await launch(f,p);assert.equal(third.code,0,third.stderr);assert.equal(third.result.state,'started');
  assert.equal(await servedAdapter(),readFileSync(adapterPath,'utf8'));assert.notEqual(third.result.instanceId,second.instanceId);assert.equal(alive(second.pid),false);
  await identity(third.result);await resources(third.result);assert.deepEqual(snapshot(seeded.path),before);assert.equal(statSync(seeded.path).ino,inode);
  const state=await (await fetch(new URL('/api/channel-state',third.result.url))).json();assert.equal(state.formalEnabled,false);assert.equal(state.projectId,'entry-project');
  const reused=await launch(f,p);assert.equal(reused.code,0,reused.stderr);assert.equal(reused.result.state,'reused');assert.equal(reused.result.instanceId,third.result.instanceId);
 });
 await t.test('旧服务未按时退出不强杀、不覆盖登记，正常退出后可重试',async t=>{
  const f=fixture(t),p=await port(),host=resolve(f.root,'components/app/scripts/project-entry-host.mjs');
  // 模拟首次退出请求被延迟，第二次由夹具清理逻辑正常退出。
  appendFileSync(host,"\nconst close=process.listeners('SIGTERM')[0];process.removeListener('SIGTERM',close);process.once('SIGTERM',()=>process.once('SIGTERM',close));\n");
  const first=await launch(f,p);assert.equal(first.code,0,first.stderr);
  const original=readFileSync(registry(f));
  appendFileSync(resolve(f.root,'components/app/public/styles.css'),'\n/* update */\n');
  const failed=await launch(f,p);assert.equal(failed.code,1);assert.match(failed.stderr,/OWNER_UNVERIFIED/);
  await identity(first.result);assert.deepEqual(readFileSync(registry(f)),original);
  await stop(first.result.pid);
  writeFileSync(host,readFileSync(resolve(source,'scripts/project-entry-host.mjs')));
  const retry=await launch(f,p);assert.equal(retry.code,0,retry.stderr);await identity(retry.result);
 });
 await t.test('更新版本缺依赖不报告成功，修复后原地址可重试且数据保留',async t=>{
  const f=fixture(t),p=await port(),first=await launch(f,p);assert.equal(first.code,0,first.stderr);
  const db=resolve(f.stateRoot,'entry-project/state.sqlite'),before=snapshot(db);
  const module=resolve(f.root,'components/app/src/manual-form.mjs'),saved=resolve(f.root,'manual-form.saved');
  renameSync(module,saved);
  const failed=await launch(f,p);assert.equal(failed.code,1);assert.match(failed.stderr,/START_FAILED/);
  renameSync(saved,module);
  const retry=await launch(f,p);assert.equal(retry.code,0,retry.stderr);assert.equal(retry.result.url,first.result.url);
  await identity(retry.result);assert.deepEqual(snapshot(db),before);
 });
 await t.test('伪造一致登记和在线身份的非宿主进程不接收停止信号，登记和数据库保持',async t=>{
  const f=fixture(t),p=await port(),first=await launch(f,p);assert.equal(first.code,0,first.stderr);await stop(first.result.pid);
  const record=JSON.parse(readFileSync(registry(f))),signalFile=resolve(f.stateRoot,'fictional-signal'),before=snapshot(resolve(f.stateRoot,'entry-project/state.sqlite'));
  const child=spawn(process.execPath,['--input-type=module','-e',`
   import {createServer} from 'node:http';import {readFileSync,writeFileSync} from 'node:fs';
   const [file,signal,port]=process.argv.slice(1);
   process.on('SIGTERM',()=>{writeFileSync(signal,'received');process.exit(0)});
   createServer((req,res)=>{res.setHeader('content-type','application/json');res.end(req.url==='/__project-entry'?readFileSync(file):JSON.stringify({projectId:'entry-project',formalEnabled:false}))}).listen(Number(port),'127.0.0.1',()=>console.log('ready'));
  `,registry(f),signalFile,String(p)],{stdio:['ignore','pipe','pipe']});f.services.push(child.pid);
  writeFileSync(registry(f),JSON.stringify({...record,pid:child.pid,instanceId:randomUUID()}));
  await new Promise((resolveReady,reject)=>{child.stdout.once('data',resolveReady);child.once('error',reject);child.once('exit',code=>reject(Error('夹具提前退出 '+code)))});
  appendFileSync(resolve(f.root,'components/app/src/server.mjs'),'\n// 虚构的源码更新\n');const registryBefore=readFileSync(registry(f));
  const rejected=await launch(f,p);assert.equal(rejected.code,1);assert.match(rejected.stderr,/OWNER_UNVERIFIED/);
  assert.equal(alive(child.pid),true);assert.equal(existsSync(signalFile),false);assert.deepEqual(readFileSync(registry(f)),registryBefore);assert.deepEqual(snapshot(resolve(f.stateRoot,'entry-project/state.sqlite')),before);
 });
 await t.test('无关端口占用明确失败，释放后可重试',async t=>{const f=fixture(t),p=await port(),sentinel=resolve(f.stateRoot,'unrelated-sentinel.txt'),server=createServer((_,res)=>res.end('other service'));writeFileSync(sentinel,'虚构无关数据');mkdirSync(resolve(f.stateRoot,'entry-project'),{recursive:true,mode:0o700});const unrelatedRegistry=JSON.stringify({instanceId:'fictional-unrelated',pid:null,port:p});writeFileSync(registry(f),unrelatedRegistry);await new Promise(r=>server.listen(p,'127.0.0.1',r));t.after(()=>server.close());assert.match((await launch(f,p)).stderr,/PORT_CONFLICT/);assert.equal(await (await fetch(`http://127.0.0.1:${p}`)).text(),'other service');assert.equal(readFileSync(sentinel,'utf8'),'虚构无关数据');assert.equal(readFileSync(registry(f),'utf8'),unrelatedRegistry);await new Promise(r=>server.close(r));assert.equal((await launch(f,p)).code,0)});
 await t.test('保留未核实活实例，不按年龄或单独PID解锁',async t=>{const f=fixture(t),p=await port();mkdirSync(resolve(f.stateRoot,'entry-project'),{recursive:true,mode:0o700});const value=JSON.stringify({pid:process.pid,instanceId:'unverified',port:p});writeFileSync(registry(f),value);assert.match((await launch(f,p)).stderr,/OWNER_UNVERIFIED/);assert.equal(readFileSync(registry(f),'utf8'),value)});
 await t.test('两个明确项目隔离服务与数据库并拒绝错项目端口',async t=>{const a=fixture(t),b=fixture(t),p=await port(),q=await port();writeFileSync(resolve(b.root,'.mah-project/project.json'),JSON.stringify({project_id:'other-project',components:[{component_id:'app',path:'components/app'}]}));const first=await launch(a,p);const conflict=await launch(b,p);assert.match(conflict.stderr,/SERVICE_MISMATCH/);const second=await launch(b,q);assert.equal(second.code,0,second.stderr);assert.notEqual(second.result.instanceId,first.result.instanceId);for(const [f,id] of [[a,'entry-project'],[b,'other-project']]){const db=new DatabaseSync(resolve(f.stateRoot,id,'state.sqlite'),{readOnly:true});assert.equal(db.prepare('SELECT project_id FROM project_binding').get().project_id,id);db.close()}});
 await t.test('启动失败释放准备锁，环境修复后可重试',async t=>{const f=fixture(t),p=await port();mkdirSync(resolve(f.stateRoot,'entry-project'),{recursive:true,mode:0o700});writeFileSync(resolve(f.stateRoot,'entry-project/state.sqlite'),'invalid database');assert.match((await launch(f,p)).stderr,/START_FAILED/);rmSync(resolve(f.stateRoot,'entry-project/state.sqlite'));assert.equal((await launch(f,p)).code,0)});
});

const digest=value=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
function snapshot(path){const db=new DatabaseSync(path,{readOnly:true});try{return db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(({name})=>[name,db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()])}finally{db.close()}}
function descriptor(f,id){writeFileSync(resolve(f.root,'.mah-project/project.json'),JSON.stringify({project_id:id,components:[{component_id:'app',path:'components/app'}]}))}
async function identity(result){const actual=await (await fetch(new URL('/__project-entry',result.url))).json();for(const key of ['instanceId','pid','projectId','projectRoot','sourceDigest'])assert.equal(actual[key],result[key]);assert.equal(alive(actual.pid),true);return actual}
const verifiedKeys=['instanceId','pid','port','projectId','projectRoot','sourceDigest','state','url'];
async function resources(result){for(const path of publicPaths){const response=await fetch(new URL(path,result.url));assert.equal(response.status,200,path);assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal(digest(Buffer.from(await response.arrayBuffer())),digest(readFileSync(resolve(result.projectRoot,'components/app/public',path==='/'?'index.html':path.slice(1)))))}}
function seed(f,id,{timezone,reportLocation,day}){const path=resolve(f.stateRoot,id,'state.sqlite');const store=new Store(path,{projectId:id});try{store.saveConfig({...store.config(),confirmed:true,timezone,reportLocation});store.reserveCall('fictional-history',new Date(day+'T12:00:00Z'));store.claimTrigger('fictional-schedule',day);store.db.prepare('INSERT INTO editorial_history VALUES(?,?,?,?,?)').run(randomUUID(),null,null,'fixture',JSON.stringify({kind:'fixture',createdAt:day+'T12:00:00Z',reason:'虚构的既有业务历史'}));const report=new DailyReport({store,clock:()=>new Date(day+'T15:00:00Z')}).generate({date:day});return {path,reportId:report.id,config:store.config()}}finally{store.close()}}

test('项目入口公开边界的持续回归',async t=>{
 await t.test('缺少真实宿主依赖时启动失败，恢复同一模块后原参数可重试',async t=>{
  const f=fixture(t),p=await port(),module=resolve(f.root,'components/app/src/manual-form.mjs'),saved=resolve(f.root,'manual-form.saved');
  renameSync(module,saved);const failed=await launch(f,p);assert.equal(failed.code,1);assert.equal(JSON.parse(failed.stderr.trim().split('\n').at(-1)).code,'START_FAILED');
  const failedPid=JSON.parse(readFileSync(registry(f))).pid;await stop(failedPid);assert.equal(alive(failedPid),false);
  renameSync(saved,module);const recovered=await launch(f,p);assert.equal(recovered.code,0,recovered.stderr);assert.equal(recovered.result.state,'started');await identity(recovered.result);await resources(recovered.result);
  t.diagnostic('隔离副本移走真实 import 依赖得到 START_FAILED；修复后同一参数数组成功，失败进程已退出。');
 });
 for(const fault of ['missing','bytes','csp'])await t.test('真实身份登记通过后资源校验拒绝 '+fault+'，修复响应可复用',async t=>{
  const f=fixture(t),p=await port(),entry=pathToFileURL(resolve(f.root,'components/app/scripts/project-entry.mjs')).href;
  const computed=await invoke(['--input-type=module','-e',`const {entryConfig}=await import(${JSON.stringify(entry)});console.log(JSON.stringify(entryConfig(process.argv.slice(1))));`,'--','--project-root',f.root,'--state-root',f.stateRoot,'--port',String(p)]);assert.equal(computed.code,0,computed.stderr);
  const config=JSON.parse(computed.stdout),record={schemaVersion:1,...config,instanceId:randomUUID(),pid:process.pid};writeFileSync(registry(f),JSON.stringify(record),{mode:0o600});
  let broken=true,identityRequests=0,resourceRequests=0,mailActive=false;const server=createServer((req,res)=>{
   res.setHeader('content-security-policy',"default-src 'self'; frame-ancestors 'none'");
   if(req.url==='/__project-entry'){identityRequests++;res.setHeader('content-type','application/json');return res.end(JSON.stringify(record))}
   if(req.url==='/api/channel-state'){res.setHeader('content-type','application/json');return res.end(JSON.stringify({projectId:record.projectId,formalEnabled:mailActive,mail:{enabled:mailActive},gmail:{connected:mailActive},submission:{formalEnabled:false}}))}
   resourceRequests++;if(broken&&req.url==='/app.js'){if(fault==='missing'){res.statusCode=404;return res.end()}if(fault==='bytes')return res.end('/* 虚构损坏响应 */');res.removeHeader('content-security-policy')}
   const path=resolve(f.root,'components/app/public',req.url==='/'?'index.html':req.url.slice(1));res.end(readFileSync(path));
  });await new Promise(r=>server.listen(p,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
  const before=readFileSync(registry(f),'utf8'),failed=await launch(f,p);assert.equal(failed.code,1);assert.match(failed.stderr,/RESOURCE_NOT_READY/);assert.ok(identityRequests>0&&resourceRequests>0);assert.equal(readFileSync(registry(f),'utf8'),before);assert.equal(server.listening,true);
  broken=false;const recovered=await launch(f,p);assert.equal(recovered.code,0,recovered.stderr);assert.equal(recovered.result.state,'reused');assert.equal(recovered.result.instanceId,record.instanceId);assert.equal(readFileSync(registry(f),'utf8'),before);
  mailActive=true;assert.equal((await launch(f,p)).result.state,'reused');
  t.diagnostic(`受控 HTTP 夹具使用真实源码摘要、根目录、项目和实际 PID；${fault} 在身份核验后得到 RESOURCE_NOT_READY，修复响应后复用同一实例。`);
 });
 await t.test('两个真实项目共享私有父目录，历史只读保持，真实 adapter 切换与配置写入隔离',async t=>{
  const a=fixture(t),b=fixture(t);b.stateRoot=a.stateRoot;const ids=['fictional-project-a','fictional-project-b'];descriptor(a,ids[0]);descriptor(b,ids[1]);const p=await port(),q=await port();
  const seeds=[seed(a,ids[0],{timezone:'Europe/Berlin',reportLocation:'home',day:'2026-01-12'}),seed(b,ids[1],{timezone:'Asia/Tokyo',reportLocation:'history',day:'2026-01-13'})];
  const before=seeds.map(x=>snapshot(x.path));assert.ok(before.every(tables=>tables.filter(([,rows])=>rows.length).length>=7));
  const [one,two]=await Promise.all([launch(a,p),launch(b,q)]);for(const r of [one,two])assert.equal(r.code,0,r.stderr);assert.equal(new Set([one.result.pid,two.result.pid]).size,2);assert.equal(new Set([one.result.instanceId,two.result.instanceId]).size,2);
  for(const f of [a,b]){const entry=JSON.parse(readFileSync(resolve(f.root,'.mah-project/project-entries.json'))).entries[0];assert.equal(entry.kind,'cli');assert.equal(entry.open_mode,'internal');assert.equal(entry.launch_mode,'foreground');assert.ok(Array.isArray(entry.args))}const identities=await Promise.all([identity(one.result),identity(two.result)]);assert.deepEqual(identities.map(x=>x.projectId),ids);assert.equal(readdirSync(a.stateRoot).filter(id=>existsSync(resolve(a.stateRoot,id,'service.json'))).length,2);for(const id of ids)assert.equal(statSync(resolve(a.stateRoot,id)).mode&0o777,0o700);
  await Promise.all([resources(one.result),resources(two.result)]);const repeated=await Promise.all([launch(a,p),launch(a,p),launch(b,q),launch(b,q)]);assert.equal(repeated.filter(x=>x.result.state==='reused').length,4);assert.deepEqual(new Set(repeated.map(x=>x.result.pid)),new Set([one.result.pid,two.result.pid]));
  const location={href:one.result.url,hash:''},cache=new Map(),requests=[];let hold=null,wrong=false;
  const adapter=createWorkbenchAdapter({location,storage:{getItem:key=>cache.get(key)??null,setItem:(key,value)=>cache.set(key,value)},history:{replaceState(){}},fetch:async(path,options={})=>{
   const target=new URL(path,location.href);requests.push({projectId:new URL(location.href).searchParams.get('projectId'),origin:target.origin,path,method:options.method??'GET'});
   const response=await fetch(wrong?new URL(path,one.result.url):target,{...options,headers:{...options.headers,...(options.method==='POST'?{Origin:target.origin}:{})}});if(hold){const gate=hold;hold=null;gate.reached();await gate.promise}return response;
  }});
  await adapter.refresh();adapter.setView('assets');assert.equal(adapter.state.raw.reports.latest.id,seeds[0].reportId);assert.equal(adapter.state.raw.reports.latest.date,'2026-01-12');assert.equal(adapter.state.raw.reports.location,'home');assert.equal(adapter.getConfigBaseline().config.timezone,seeds[0].config.timezone);assert.equal(adapter.state.raw.formalEnabled,false);
  let release,reached;const responseHeld=new Promise(r=>reached=r);hold={promise:new Promise(r=>release=r),reached};const old=adapter.refresh();await responseHeld;location.href=two.result.url;adapter.currentProject();assert.equal(adapter.state.raw,null);assert.equal(adapter.state.trusted,false);assert.equal(adapter.getConfigBaseline(),null);assert.equal(adapter.canWrite(),false);await assert.rejects(adapter.saveProjectSettings({timezone:'UTC'}),{code:'READ_REQUIRED'});release();await assert.rejects(old,{code:'PROJECT_CHANGED'});
  wrong=true;await assert.rejects(adapter.refresh(),{code:'PROJECT_MISMATCH'});assert.equal(adapter.state.raw,null);assert.equal(adapter.canWrite(),false);wrong=false;
  await adapter.refresh();adapter.setView('settings');assert.equal(adapter.state.raw.projectId,ids[1]);assert.equal(adapter.state.raw.reports.latest.id,seeds[1].reportId);assert.equal(adapter.state.raw.reports.latest.date,'2026-01-13');assert.equal(adapter.state.raw.reports.location,'history');assert.equal(adapter.getConfigBaseline().config.timezone,seeds[1].config.timezone);assert.equal(cache.size,2);assert.ok([...cache.keys()].some(key=>key.endsWith(ids[0])));assert.ok([...cache.keys()].some(key=>key.endsWith(ids[1])));
  for(let i=0;i<3;i++)await adapter.refresh();for(let i=0;i<2;i++)assert.deepEqual(snapshot(seeds[i].path),before[i],'启动、复用、资源加载和只读刷新保持包括业务历史的全表快照');
  const conflict=await launch(b,p);assert.equal(conflict.code,1);assert.match(conflict.stderr,/SERVICE_MISMATCH/);await identity(one.result);await identity(two.result);for(let i=0;i<2;i++)assert.deepEqual(snapshot(seeds[i].path),before[i]);
  await adapter.saveProjectSettings({timezone:'UTC'});assert.deepEqual(snapshot(seeds[0].path),before[0]);assert.equal(adapter.state.raw.config.timezone,'UTC');assert.equal(adapter.state.raw.reports.latest.id,seeds[1].reportId);assert.equal(adapter.state.raw.reports.latest.date,'2026-01-13');assert.equal(adapter.state.raw.reports.location,'history');assert.equal(adapter.state.raw.formalEnabled,false);
  location.href=one.result.url;adapter.currentProject();assert.equal(adapter.state.raw,null);await adapter.refresh();adapter.restoreUiState();assert.equal(adapter.state.currentView,'assets');assert.equal(adapter.state.raw.config.timezone,'Europe/Berlin');await adapter.saveProjectSettings({timezone:'Europe/Paris'});
  const post=requests.filter(r=>r.method==='POST');assert.deepEqual(post.map(r=>[r.projectId,r.origin,r.path]),[[ids[1],new URL(two.result.url).origin,'/api/config'],[ids[0],new URL(one.result.url).origin,'/api/config']]);
  const dbB=new DatabaseSync(seeds[1].path,{readOnly:true});assert.equal(JSON.parse(dbB.prepare('SELECT config FROM settings').get().config).timezone,'UTC');dbB.close();
  t.diagnostic('两个独立 projectId、共享仓外 0700 state-root：'+JSON.stringify(identities.map(({projectId,instanceId,pid})=>({projectId,instanceId,pid})))+'；真实实例数 2，并发复用仍为 2。');
  t.diagnostic('配置与日报公开回读：'+JSON.stringify(seeds.map((seed,i)=>({projectId:ids[i],timezone:seed.config.timezone,reportLocation:seed.config.reportLocation,reportId:seed.reportId,date:i===0?'2026-01-12':'2026-01-13'}))));
  t.diagnostic('既有业务全表摘要 '+before.map(digest).join('、')+'；不同配置/日报、全公开资源、旧响应与错项目响应拒绝、项目缓存和实际 POST 目标隔离已核实，正式发送保持关闭。');
  const saved=seeds.map(x=>snapshot(x.path));await stop(one.result.pid);await stop(two.result.pid);assert.equal(alive(one.result.pid)||alive(two.result.pid),false);const restarted=await Promise.all([launch(a,p),launch(b,q)]);for(let i=0;i<2;i++){assert.equal(restarted[i].code,0,restarted[i].stderr);assert.equal(restarted[i].result.state,'started');assert.notEqual(restarted[i].result.instanceId,identities[i].instanceId);await identity(restarted[i].result);assert.deepEqual(snapshot(seeds[i].path),saved[i]);await stop(restarted[i].result.pid)}t.diagnostic('两个有业务历史的服务正常停止并重启后，全表逻辑快照仍相同；重启服务也已验证退出。');
 });
 await t.test('登记 projectId、projectRoot、sourceDigest 分别篡改均拒绝复用，恢复正确登记后复用同一实例',async t=>{
  const f=fixture(t),p=await port(),expectedRoot=realpathSync(f.root);
  const otherDir=resolve(f.stateRoot,'fictional-other-project');mkdirSync(otherDir,{mode:0o700});const otherFile=resolve(otherDir,'service.json'),otherBytes=Buffer.from(JSON.stringify({schemaVersion:1,projectId:'fictional-other-project',instanceId:'fictional-other',pid:null,port:p})+'\n');writeFileSync(otherFile,otherBytes,{mode:0o600});
  const first=await launch(f,p);assert.equal(first.code,0,first.stderr);assert.equal(first.result.state,'started');assert.deepEqual(Object.keys(first.result).sort(),verifiedKeys);
  const actual=await identity(first.result);assert.equal(first.result.projectId,'entry-project');assert.equal(first.result.projectRoot,expectedRoot);assert.equal(first.result.port,p);
  const original=readFileSync(registry(f)),record=JSON.parse(original),business=snapshot(resolve(f.stateRoot,'entry-project/state.sqlite'));
  for(const [field,value] of [['projectId','fictional-tampered-project'],['projectRoot',resolve(expectedRoot,'..','fictional-tampered-root')],['sourceDigest','0'.repeat(64)]]){
   assert.notEqual(record[field],value);const tampered=Buffer.from(JSON.stringify({...record,[field]:value})+'\n');writeFileSync(registry(f),tampered,{mode:0o600});
   const rejected=await launch(f,p);assert.equal(rejected.code,1,field+' 篡改必须非零退出');assert.equal(rejected.result,undefined,field+' 篡改不得输出复用结果');
   assert.equal(JSON.parse(rejected.stderr.trim().split('\n').at(-1)).code,'SERVICE_MISMATCH');assert.doesNotMatch(rejected.stderr,/reused/);
   assert.equal(alive(first.result.pid),true,field+' 篡改后原服务必须存活');assert.deepEqual(readFileSync(registry(f)),tampered,field+' 篡改登记不得被改写');assert.deepEqual(readFileSync(otherFile),otherBytes);
   assert.deepEqual(await identity(first.result),actual);
  }
  writeFileSync(registry(f),original,{mode:0o600});
  const reused=await launch(f,p);assert.equal(reused.code,0,reused.stderr);assert.equal(reused.result.state,'reused');assert.deepEqual(Object.keys(reused.result).sort(),verifiedKeys);
  assert.equal(reused.result.instanceId,first.result.instanceId);assert.equal(reused.result.pid,first.result.pid);assert.equal(reused.result.url,first.result.url);assert.equal(reused.result.port,p);assert.equal(reused.result.projectRoot,expectedRoot);assert.deepEqual(await identity(reused.result),actual);
  assert.deepEqual(readFileSync(registry(f)),original);assert.deepEqual(readFileSync(otherFile),otherBytes);assert.deepEqual(snapshot(resolve(f.stateRoot,'entry-project/state.sqlite')),business);
  t.diagnostic('三个登记字段分别篡改均得到 SERVICE_MISMATCH 且非零退出，原实例存活、登记与他项目哨兵字节不变；恢复正确登记后复用同一实例：'+JSON.stringify({instanceId:actual.instanceId,pid:actual.pid,projectId:actual.projectId}));
 });
});

test('旧服务替换要核对第二产品的发信、授权和受控执行权',async t=>{
 const {verifyIdleProducts}=await import('../scripts/project-entry.mjs');
 let active='mail';
 const server=createServer((req,res)=>{
  const productId=req.headers['x-product-id']??'default',second=productId==='second';
  const enabled=second&&active==='mail';
  const persistent=second&&active==='auto-mail';
  res.end(JSON.stringify({projectId:'isolation',products:[{id:'default'},{id:'second'}],productId,
   formalEnabled:enabled||persistent,mail:{enabled:enabled||persistent},gmail:{connected:persistent,authorizing:second&&active==='authorizing'},
   automation:persistent?{enabled:true}:undefined,submission:{formalEnabled:false},
   library:{collecting:second&&active==='collecting',generating:second&&active==='generating'},
   runControl:{executionOwned:second&&active==='control'}}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const config={port:server.address().port,projectId:'isolation'};
 await assert.rejects(verifyIdleProducts(config),{code:'SERVICE_MISMATCH'});
 for(active of ['control','authorizing','collecting','generating'])await assert.rejects(verifyIdleProducts(config),{code:'SERVICE_BUSY'});
 active='auto-mail';await verifyIdleProducts(config);
 active=null;await verifyIdleProducts(config);
});

const pause=milliseconds=>new Promise(done=>setTimeout(done,milliseconds));
function automaticFixture(t){
 const f=fixture(t),seen=new Set();
 const track=()=>{try{const record=JSON.parse(readFileSync(registry(f)));if(record.pid&&record.pid!==process.pid){seen.add(record.pid);if(!f.services.includes(record.pid))f.services.push(record.pid)}return record}catch{return null}};
 // Replacement is autonomous, so a launch result cannot account for every child.
 const timer=setInterval(track,50);timer.unref();t.after(()=>clearInterval(timer));
 return {...f,seen,track};
}
async function automaticallyReplaced(f,previous,{timeout=20000}={}){
 const deadline=Date.now()+timeout;
 while(Date.now()<deadline){
  const record=f.track();
  if(record&&record.instanceId!==previous.instanceId){
   try{
    const url=`http://127.0.0.1:${record.port}/?projectId=${record.projectId}`;
    const response=await fetch(new URL('/__project-entry',url),{signal:AbortSignal.timeout(800)}),actual=await response.json();
    if(response.ok&&actual.instanceId===record.instanceId&&actual.pid===record.pid&&actual.sourceDigest===record.sourceDigest&&!alive(previous.pid))return {...record,url};
   }catch{}
  }
  await pause(100);
 }
 assert.fail('源码稳定变化后服务未自动替换');
}
async function automaticReady(result){
 await identity(result);await resources(result);
 const state=await (await fetch(new URL('/api/channel-state',result.url))).json();
 assert.equal(state.projectId,result.projectId);assert.equal(state.entryInstanceId,result.instanceId);assert.equal(state.formalEnabled,false);
}

test('稳定源码更新无需再次打开入口即自动替换，原数据库和历史保持且只替换一次',{timeout:60000},async t=>{
 const f=automaticFixture(t),p=await port(),seeded=seed(f,'entry-project',{timezone:'Europe/Berlin',reportLocation:'history',day:'2026-01-12'}),before=snapshot(seeded.path),inode=statSync(seeded.path).ino;
 const first=await launch(f,p);assert.equal(first.code,0,first.stderr);await automaticReady(first.result);f.track();
 // A syntactically valid broken import must not retire a working instance.
 const page=resolve(f.root,'components/app/public/app.js'),sourceText=readFileSync(page,'utf8');
 for(const broken of ["import './missing.js';","import {missingExport} from './core/adapter.js';"]){
  writeFileSync(page,sourceText+'\n'+broken+'\n');
  const rejected=await launch(f,p);assert.equal(rejected.code,1);assert.match(rejected.stderr,/START_FAILED/);
  await identity(first.result);
 }
 writeFileSync(page,sourceText);
 const adapterFile=resolve(f.root,'components/app/public/core/adapter.js');appendFileSync(adapterFile,'\n// fictional stable automatic reload\n');
 // No further launch command is issued after the valid edit.
 const second=await automaticallyReplaced(f,first.result);assert.notEqual(second.pid,first.result.pid);assert.notEqual(second.sourceDigest,first.result.sourceDigest);
 await automaticReady(second);assert.equal(alive(first.result.pid),false);assert.equal(statSync(seeded.path).ino,inode);assert.deepEqual(snapshot(seeded.path),before);
 const asset=await fetch(new URL('/core/adapter.js',second.url));assert.deepEqual(Buffer.from(await asset.arrayBuffer()),readFileSync(adapterFile));
 await pause(7000);const stable=f.track();assert.equal(stable.instanceId,second.instanceId);assert.equal(stable.pid,second.pid);assert.equal(f.seen.size,2);assert.deepEqual(snapshot(seeded.path),before);
});

test('在途写请求结束后自动替换，语法损坏保留旧实例，修复后恢复且请求只执行一次',{timeout:100000},async t=>{
 const f=automaticFixture(t),p=await port(),seeded=seed(f,'entry-project',{timezone:'Europe/Berlin',reportLocation:'history',day:'2026-01-12'}),before=snapshot(seeded.path),inode=statSync(seeded.path).ino;
 const entered=resolve(f.stateRoot,'fictional-entered'),release=resolve(f.stateRoot,'fictional-release'),executions=resolve(f.stateRoot,'fictional-executions');
 const serverFile=resolve(f.root,'components/app/src/server.mjs'),original=readFileSync(serverFile,'utf8'),needle='const server=createServer(async(req,res)=>{';assert.equal(original.split(needle).length,2);
 const blocking=`if(req.method==='POST'&&req.url==='/fictional-held-write'){fixtureAppend(${JSON.stringify(executions)},'executed\\n');fixtureWrite(${JSON.stringify(entered)},'entered');while(!fixtureExists(${JSON.stringify(release)}))await new Promise(done=>setTimeout(done,50));res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({completed:true}));return;}`;
 const valid="import {writeFileSync as fixtureWrite,appendFileSync as fixtureAppend,existsSync as fixtureExists} from 'node:fs';\n"+original.replace(needle,needle+blocking);writeFileSync(serverFile,valid);
 const first=await launch(f,p);assert.equal(first.code,0,first.stderr);await automaticReady(first.result);f.track();
 // Always release the fixture request before the service cleanup hook runs.
 let response;const request=fetch(new URL('/fictional-held-write',first.result.url),{method:'POST',signal:AbortSignal.timeout(35000)}).then(value=>{response=value;return value.json()});request.catch(()=>{});
 try{
  const deadline=Date.now()+5000;while(!existsSync(entered)&&Date.now()<deadline)await pause(50);assert.equal(existsSync(entered),true,'确认写请求已进入服务');
  appendFileSync(resolve(f.root,'components/app/public/core/adapter.js'),'\n// fictional edit during active request\n');
  await pause(7000);assert.equal(f.track().instanceId,first.result.instanceId);assert.equal(alive(first.result.pid),true);await identity(first.result);
  const reopened=await launch(f,p);assert.equal(reopened.code,0,reopened.stderr);assert.equal(reopened.result.state,'reused');assert.equal(reopened.result.instanceId,first.result.instanceId);
 }finally{writeFileSync(release,'released')}
 assert.deepEqual(await request,{completed:true});assert.equal(response.status,200);assert.equal(readFileSync(executions,'utf8'),'executed\n');
 const second=await automaticallyReplaced(f,first.result);await automaticReady(second);assert.deepEqual(snapshot(seeded.path),before);assert.equal(statSync(seeded.path).ino,inode);
 writeFileSync(serverFile,valid+'\nexport function (\n');
 await pause(7000);assert.equal(f.track().instanceId,second.instanceId);assert.equal(alive(second.pid),true);await identity(second);
 writeFileSync(serverFile,valid+'\n// fictional repaired module\n');
 const third=await automaticallyReplaced(f,second);await automaticReady(third);assert.equal(alive(second.pid),false);assert.equal(readFileSync(executions,'utf8'),'executed\n');assert.deepEqual(snapshot(seeded.path),before);assert.equal(statSync(seeded.path).ino,inode);
 await pause(7000);assert.equal(f.track().instanceId,third.instanceId);assert.equal(f.seen.size,3);
});

test('客户端两个请求之间暂停时等待明确完成通知再自动重启',{timeout:40000},async t=>{
 const f=automaticFixture(t),p=await port(),first=await launch(f,p);
 assert.equal(first.code,0,first.stderr);f.track();
 const operation=randomUUID(),url=new URL('/__project-entry',first.result.url);
 const lease=async headers=>{const result=await (await fetch(url,{headers})).json();assert.equal(result.instanceId,first.result.instanceId)};
 await lease({'x-entry-operation':operation,'x-entry-write':'1'});
 appendFileSync(resolve(f.root,'components/app/public/styles.css'),'\n/* pause between requests */\n');
 await pause(8000);
 await lease({'x-entry-operation':operation});
 assert.equal(f.track().pid,first.result.pid);
 const reopened=await launch(f,p);assert.equal(reopened.code,0,reopened.stderr);assert.equal(reopened.result.state,'reused');assert.equal(reopened.result.instanceId,first.result.instanceId);
 await lease({'x-entry-finished':operation});
 const second=await automaticallyReplaced(f,first.result);
 await automaticReady(second);assert.equal(f.seen.size,2);
});


test('预览任务运行且页面源码已更新时重复打开复用冻结旧页，坏资源及错项目仍拒绝，任务完成后自动更新',{timeout:60000},async t=>{
 const f=automaticFixture(t),p=await port();
 const release=resolve(f.stateRoot,'preview-release'),bad=resolve(f.stateRoot,'response-fault');
 const serverFile=resolve(f.root,'components/app/src/server.mjs'),original=readFileSync(serverFile,'utf8');
 const marker='const server=createServer(async(req,res)=>{';assert.equal(original.split(marker).length,2);
 const faults=`if(fixtureExists(${JSON.stringify(bad)})){const fault=fixtureRead(${JSON.stringify(bad)},'utf8');if(fault==='resource'&&req.url==='/styles.css'){res.writeHead(200,{'content-security-policy':"frame-ancestors 'none'"});res.end('fictional corrupt CSS');return;}if(fault==='state'&&req.url==='/api/channel-state'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({projectId:'other-project',formalEnabled:false}));return;}}`;
 const busy=`const fixtureTask=Promise.resolve().then(async()=>{while(!fixtureExists(${JSON.stringify(release)}))await new Promise(done=>setTimeout(done,25));campaign.active.delete('fictional-preview');});campaign.active.set('fictional-preview',{kind:'sample',task:fixtureTask});`;
 writeFileSync(serverFile,"import {existsSync as fixtureExists,readFileSync as fixtureRead} from 'node:fs';\n"+original.replace(marker,busy+'\n'+marker+faults));
 let first;
 try{
  first=await launch(f,p);assert.equal(first.code,0,first.stderr);f.track();
  const initial=readFileSync(registry(f)),database=resolve(f.stateRoot,'entry-project/state.sqlite'),before=snapshot(database);
  const css=await (await fetch(new URL('/styles.css',first.result.url))).text();
  appendFileSync(resolve(f.root,'components/app/public/styles.css'),'\n/* fictional new CSS while preview runs */\n');
  for(let i=0;i<2;i++){
   const reopened=await launch(f,p);assert.equal(reopened.code,0,reopened.stderr);assert.equal(reopened.result.state,'reused');
   for(const key of ['instanceId','pid','sourceDigest','url'])assert.equal(reopened.result[key],first.result[key]);
   assert.equal(await (await fetch(new URL('/styles.css',first.result.url))).text(),css);
   assert.deepEqual(readFileSync(registry(f)),initial);assert.deepEqual(snapshot(database),before);assert.equal(alive(first.result.pid),true);
  }
  for(const fault of ['resource','state']){
   writeFileSync(bad,fault);const rejected=await launch(f,p);assert.equal(rejected.code,1);assert.match(rejected.stderr,fault==='resource'?/RESOURCE_NOT_READY/:/SERVICE_MISMATCH/);
   assert.deepEqual(readFileSync(registry(f)),initial);assert.deepEqual(snapshot(database),before);assert.equal(alive(first.result.pid),true);
  }
  rmSync(bad);const recovered=await launch(f,p);assert.equal(recovered.code,0,recovered.stderr);assert.equal(recovered.result.instanceId,first.result.instanceId);
 }finally{writeFileSync(release,'released')}
 const replacement=await automaticallyReplaced(f,first.result);await automaticReady(replacement);assert.equal(alive(first.result.pid),false);
});
