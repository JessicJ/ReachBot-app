import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,cpSync,mkdirSync,unlinkSync,symlinkSync,lstatSync,readdirSync,readlinkSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createProjectReleaseAdapter} from '../scripts/release-adapter.mjs';
const ownerRoot=resolve(fileURLToPath(new URL('..',import.meta.url))),projectRoot=resolve(ownerRoot,'../..');
const directory=mkdtempSync(join(tmpdir(),'domore-release-check-'));
try{
 const manifest=JSON.parse(readFileSync(join(projectRoot,'.mah-project/release-profiles.json'))),profile=manifest.release_profiles[0];
 const effect={effect_id:randomUUID(),effect_scope:profile.effect_scope,material_fingerprint:'sha256:'+createHash('sha256').update('受控适配器测试，不是MAH发布').digest('hex')};
 const adapter=createProjectReleaseAdapter({projectRoot,ownerRoot,releaseRoot:directory,gitExecutable:process.env.MAH_GIT_EXECUTABLE??'git',credentials:{read(){throw Error('受控测试不得读取凭据。')}}});
 const ignored=join(ownerRoot,'src','release-check-fixture.sqlite');
 if((await import('node:fs')).existsSync(ignored))throw Error('测试文件已存在，拒绝覆盖。');
 writeFileSync(ignored,'受控非敏感夹具');try{await assert.rejects(adapter.apply({profile,effect}));assert.equal((await adapter.readback({profile,effect})).state,'missing');}finally{rmSync(ignored);}
 assert.equal((await adapter.eligibility({profile})).eligible,true);assert.equal((await adapter.readback({profile,effect})).state,'missing');
 await adapter.apply({profile,effect});const first=await adapter.readback({profile,effect});assert.equal(first.state,'published');await adapter.apply({profile,effect});assert.deepEqual(await adapter.readback({profile,effect}),first);
 const published=await adapter.published({profile});assert.equal(published.releases.length,1);
 const artifact=join(directory,effect.effect_id,'app'),buildManifest=JSON.parse(readFileSync(join(artifact,'build-manifest.json')));
 assert.equal(buildManifest.sourceCommit,published.releases[0].components[0].head);assert.equal(buildManifest.formalSending,false);
 const git=process.env.MAH_GIT_EXECUTABLE??'git';
 assert.match(buildManifest.sourceCommit,/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/,'源码提交须为完整提交编号。');
 const catalogBytes=execFileSync(git,['-C',ownerRoot,'show',buildManifest.sourceCommit+':src/catalog.json']);
 assert.deepEqual(readFileSync(join(artifact,'src/catalog.json')),catalogBytes,'产物目录须与声明提交逐字节一致。');
 assert.equal(createHash('sha256').update(catalogBytes).digest('hex'),buildManifest.files['src/catalog.json'],'目录摘要须与构建清单一致。');
 const catalog=JSON.parse(catalogBytes);
 assert.equal(catalog.generated,true);assert.equal(catalog.canonicalSource,'docs/architecture/domore-editorial-submission.md');assert.ok(Array.isArray(catalog.items));
 // 唯一设计的十阶段编号、八项用户事项及设计内的发布后验证项保持稳定。
 const numbered=(prefix,count)=>Array.from({length:count},(_,i)=>prefix+'-'+String(i+1).padStart(2,'0'));
 const ids=[...[10,6,8,7,8,8,9,8,10,12].flatMap((count,i)=>numbered(String(i+1).padStart(2,'0'),count)),...numbered('H',8),'R-01'];
 const catalogIds=catalog.items.map(item=>item?.id);
 assert.equal(new Set(catalogIds).size,catalogIds.length,'目录编号不得重复。');assert.deepEqual([...catalogIds].sort(),[...ids].sort(),'目录须保留全部稳定编号。');
 for(const item of catalog.items){
  assert.ok(item&&typeof item==='object'&&!Array.isArray(item));
  for(const field of ['id','title','standard','evidenceRequirement','verificationScope'])assert.ok(typeof item[field]==='string'&&item[field].trim(),item.id+'：缺少必要字段 '+field);
  assert.ok(['未开始','进行中','等待用户','受阻','已验证'].includes(item.status),item.id+'：状态无效。');
  assert.ok(Array.isArray(item.evidence),item.id+'：证据须为数组。');assert.ok(Array.isArray(item.dependencies),item.id+'：依赖须为数组。');
  assert.equal(new Set(item.dependencies).size,item.dependencies.length,item.id+'：依赖不得重复。');
  if(item.id==='R-01'){assert.deepEqual(item.dependencies,['全部源码切片']);continue;}
  if(item.id.startsWith('H-'))assert.deepEqual(item.dependencies,[]);
  for(const dependency of item.dependencies){
   assert.equal(typeof dependency,'string',item.id+'：依赖须为编号或编号范围。');
   const range=dependency.match(/^(\d{2}-\d{2}) 至 (\d{2}-\d{2})$/),references=range?ids.slice(ids.indexOf(range[1]),ids.indexOf(range[2])+1):[dependency];
   if(range)assert.ok(ids.includes(range[1])&&ids.includes(range[2])&&range[1].slice(0,2)===range[2].slice(0,2)&&ids.indexOf(range[1])<=ids.indexOf(range[2]),item.id+'：依赖范围无效。');
   for(const reference of references)assert.ok(ids.includes(reference)&&ids.indexOf(reference)<ids.indexOf(item.id),item.id+'：依赖须引用前置条目。');
  }
 }
 // 独立从精确提交目录推导预期；不调用待测进度聚合函数。
 const expected={total:catalog.items.length,verified:catalog.items.filter(item=>item.status==='已验证').length,userItems:catalog.items.filter(item=>item.status==='等待用户').map(item=>item.id),statuses:Object.fromEntries(catalog.items.map(item=>[item.id,item.status]))};
 const checkProgress=progress=>{
  assert.ok(progress&&Array.isArray(progress.items),'接口须返回逐项目录。');
  assert.equal(progress.items.length,expected.total);assert.equal(new Set(progress.items.map(item=>item.id)).size,expected.total,'接口编号不得重复。');
  assert.deepEqual(Object.fromEntries(progress.items.map(item=>[item.id,item.status])),expected.statuses,'接口逐项编号和状态须与提交目录一致。');
  assert.equal(progress.runtime.historicalVerified,expected.statuses['R-01']==='已验证');assert.equal(progress.runtime.viewedIdentity.sourceCommit,buildManifest.sourceCommit);if(progress.runtime.identity?.sourceCommit!==buildManifest.sourceCommit)assert.equal(progress.runtime.currentVersionState,'unverified');assert.equal(progress.total,expected.total);assert.equal(progress.verified,expected.verified);assert.deepEqual(progress.userItems,expected.userItems);
 };
 const tracked=execFileSync(git,['-C',ownerRoot,'ls-files','-z','--','src','public','package.json'],{encoding:'utf8'}).split('\0').filter(Boolean).sort();
 assert.deepEqual(Object.keys(buildManifest.files).sort(),tracked);
 const child=spawn(process.execPath,[realpathSync(join(artifact,'src/server.mjs'))],{cwd:artifact,env:{...process.env,PORT:'0',DOMORE_PROJECT_ID:'isolated-release-test',DOMORE_DATA_PATH:join(directory,'runtime/db.sqlite')},stdio:['ignore','pipe','pipe']});
 const closed=once(child,'close');let state;
 try{
  const origin=await new Promise((resolve,reject)=>{let text='';const timeout=setTimeout(()=>reject(Error('隔离服务启动超时。')),10000);child.stdout.on('data',chunk=>{text+=chunk;const match=text.match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timeout);resolve(match[0]);}});child.once('error',error=>{clearTimeout(timeout);reject(error)});child.once('exit',()=>{clearTimeout(timeout);reject(Error('隔离服务未能启动。'))});});
  const response=await fetch(origin+'/api/state');state=await response.json();assert.equal(response.status,200);assert.equal(state.formalEnabled,false);assert.equal(state.config.confirmed,false);checkProgress(state.progress);
  const corruptions=[
   ['旧已验证总数',progress=>{progress.verified=31;}],
   ['逐项状态错误',progress=>{progress.items[0].status=progress.items[0].status==='已验证'?'未开始':'已验证';}],
   ['重复编号',progress=>{progress.items[1].id=progress.items[0].id;}]
  ];
  for(const [name,mutate] of corruptions){const corrupted=structuredClone(state.progress);mutate(corrupted);assert.throws(()=>checkProgress(corrupted),assert.AssertionError,name+'须被独立校验拒绝。');}
 }finally{child.kill('SIGTERM');await closed;}
 const backup=join(directory,'backup');cpSync(artifact,backup,{recursive:true});
 const manifestPath=join(artifact,'build-manifest.json'),receiptPath=join(directory,effect.effect_id,'receipt.json'),receiptBytes=readFileSync(receiptPath);
 const snapshot=path=>{const info=lstatSync(path);return info.isSymbolicLink()?['link',readlinkSync(path)]:info.isDirectory()?['directory',readdirSync(path).sort().map(n=>[n,snapshot(join(path,n))])]:['file',readFileSync(path).toString('hex')];};
 const cases=[
  ['清单外普通文件',()=>writeFileSync(join(artifact,'src/unlisted.txt'),'用户内容')],
  ['清单外空目录',()=>mkdirSync(join(artifact,'src/unlisted'))],
  ['嵌套同名清单',()=>writeFileSync(join(artifact,'src/build-manifest.json'),'{}')],
  ['文件符号链接',()=>{unlinkSync(join(artifact,'public/index.html'));symlinkSync(join(backup,'public/index.html'),join(artifact,'public/index.html'));}],
  ['目录符号链接',()=>{rmSync(join(artifact,'public'),{recursive:true});symlinkSync(join(backup,'public'),join(artifact,'public'));}],
  ['移除登记文件',()=>unlinkSync(join(artifact,'src/server.mjs'))],
  ['摘要损坏',()=>writeFileSync(join(artifact,'public/index.html'),'用户改动')],
  ['清单结构损坏',()=>{writeFileSync(manifestPath,JSON.stringify({...buildManifest,files:[]}));writeFileSync(receiptPath,JSON.stringify({...JSON.parse(receiptBytes),manifestSha256:createHash('sha256').update(readFileSync(manifestPath)).digest('hex')}));}]
 ];
 for(const [name,mutate] of cases){mutate();const before=snapshot(directory);assert.equal((await adapter.readback({profile,effect})).state,'missing',name);assert.deepEqual(await adapter.published({profile}),{releases:[]},name);await assert.rejects(adapter.apply({profile,effect}));assert.deepEqual(snapshot(directory),before,name);rmSync(artifact,{recursive:true,force:true});cpSync(backup,artifact,{recursive:true});writeFileSync(receiptPath,receiptBytes);assert.deepEqual(await adapter.readback({profile,effect}),first);assert.equal((await adapter.published({profile})).releases.length,1);await adapter.apply({profile,effect});}
 console.log(JSON.stringify({ok:true,mode:'controlled_adapter_test',source_commit:buildManifest.sourceCommit,formal_sending:state.formalEnabled,confirmed:state.config.confirmed,catalog_total:state.progress.total,verified_total:state.progress.verified,catalog_sha256:buildManifest.files['src/catalog.json'],user_items:expected.userItems,progress_item_checks:expected.total,oracle_negative_cases:3,integrity_cases:cases.length,packaged_files:tracked.length,readback:first,checks:['忽略文件拒绝且无成功回读','干净源码构建','完整打包src/public/package.json','源码版本与摘要回读','提交目录字节与清单摘要一致','稳定编号与目录结构完整','接口逐项状态及汇总与提交目录一致','旧总数、错误状态和重复编号反例拒绝','同副作用幂等','独立进程启动产物','缺配置正式关闭',...cases.map(([name])=>name+'：拒绝、内容保留、恢复回读')],rationale:'仅在仓外临时目录调用开发发布适配器，未运行MAH发布、未写发布域记录；测试后删除隔离产物。'},null,2));
}finally{rmSync(directory,{recursive:true,force:true});}
