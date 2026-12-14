import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,readFileSync,writeFileSync,unlinkSync,symlinkSync,cpSync,readdirSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {runControlledAcceptance,scenarioIds,sourceIdentity} from '../scripts/controlled-acceptance.mjs';
import {runProfile,runtimeContracts,controlledScenarios} from '../scripts/verify-profile.mjs';
import {build} from '../scripts/build.mjs';

const declaredScenarios=JSON.parse(readFileSync(new URL('../../../.mah-project/verification-profiles.json',import.meta.url))).verification_profiles.find(p=>p.profile_id==='submission-controlled-acceptance').scenarios;

test('受控场景唯一来源与执行器导出顺序独立核对根声明',()=>{
 assert.deepEqual(controlledScenarios,declaredScenarios);
 assert.deepEqual(scenarioIds,declaredScenarios);
 assert.strictEqual(scenarioIds,controlledScenarios);
});

test('10-01至10-09 统一业务九场景逐项真实执行、原账本与服务对账，不拼接旧专项通过数',async()=>{
 const result=await runControlledAcceptance();assert.equal(result.status,'passed',JSON.stringify(result.scenarios.filter(s=>s.status!=='passed')));assert.deepEqual(result.scenarios.map(s=>s.scenario_id),declaredScenarios);for(const scenario of result.scenarios){assert.equal(scenario.environment.kind,'pre_delivery');assert.equal(scenario.environment.formalSending,false);assert.ok(scenario.source.sourceCommit);assert.match(scenario.source.sourceTreeSha256,/^[a-f0-9]{64}$/);assert.ok(scenario.inputs&&scenario.actions.length&&scenario.observations&&scenario.reconciliation);assert.ok(Date.parse(scenario.finishedAt)>=Date.parse(scenario.startedAt));}
 const duplicate=result.scenarios.find(s=>s.scenario_id==='duplicate-entry');assert.equal(duplicate.reconciliation.servicePosts,1);assert.ok(duplicate.observations.competing.every(p=>p.pid!==process.pid));const restart=result.scenarios.find(s=>s.scenario_id==='restart-day-budget');assert.notEqual(restart.observations.crash.pid,restart.observations.reopen.pid);assert.equal(restart.observations.reopen.value.budget.dailyUsed,0);assert.ok(restart.observations.reopen.value.callDetails.some(c=>c.status==='unknown'));assert.equal(result.scenarios.find(s=>s.scenario_id==='timeout-stop-reply').reconciliation.serviceInitialPosts,1);
});
test('受控目标完整树校验拒绝损坏、未登记内容与缺失清单',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'controlled-target-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const targetRoot=join(directory,'app');build({output:targetRoot,sourceCommit:sourceIdentity().sourceCommit});
 const publicPath=join(targetRoot,'public/index.html'),bytes=readFileSync(publicPath);
 writeFileSync(publicPath,'模拟损坏');await assert.rejects(runControlledAcceptance({targetRoot,only:['mail-report']}));writeFileSync(publicPath,bytes);
 writeFileSync(join(targetRoot,'public/unlisted.txt'),'未登记');await assert.rejects(runControlledAcceptance({targetRoot,only:['mail-report']}));unlinkSync(join(targetRoot,'public/unlisted.txt'));
 unlinkSync(join(targetRoot,'build-manifest.json'));await assert.rejects(runControlledAcceptance({targetRoot,only:['mail-report']}));
});

test('真实场景失败后进度回调篡改副本不能升级内部结果',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'controlled-callback-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const targetRoot=join(directory,'app');build({output:targetRoot,sourceCommit:sourceIdentity().sourceCommit});
 const path=join(targetRoot,'src/local-writing.mjs');
 writeFileSync(path,readFileSync(path,'utf8')+"\nLocalWriting.prototype.demoMail=async()=>{throw Error('受控失败夹具');};\n");
 const manifestPath=join(targetRoot,'build-manifest.json'),manifest=JSON.parse(readFileSync(manifestPath));
 manifest.files['src/local-writing.mjs']=createHash('sha256').update(readFileSync(path)).digest('hex');writeFileSync(manifestPath,JSON.stringify(manifest));
 let observed;
 const result=await runControlledAcceptance({targetRoot,only:['mail-report'],onResult:progress=>{
  observed=structuredClone(progress);progress.status='passed';delete progress.failure;progress.scenario_id='已篡改';progress.source.sourceCommit='已篡改';
 }});
 assert.equal(observed.status,'failed');assert.match(observed.failure.message,/受控失败夹具/);
 assert.equal(result.status,'failed');assert.equal(result.scenarios[0].status,'failed');assert.equal(result.scenarios[0].scenario_id,'mail-report');
 assert.match(result.scenarios[0].failure.message,/受控失败夹具/);assert.notEqual(result.scenarios[0].source.sourceCommit,'已篡改');
});


test('验收摘要独立进程绑定来源、执行器与worker字节且不改业务来源',t=>{
 const directory=realpathSync(mkdtempSync(join(tmpdir(),'controlled-harness-')));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const appRoot=fileURLToPath(new URL('../',import.meta.url)),harnessRoot=join(directory,'harness'),targetRoot=join(directory,'target');
 cpSync(join(appRoot,'scripts'),join(harnessRoot,'scripts'),{recursive:true});mkdirSync(join(harnessRoot,'test'));
 cpSync(join(appRoot,'test/controlled-acceptance-worker.mjs'),join(harnessRoot,'test/controlled-acceptance-worker.mjs'));
 build({output:targetRoot,sourceCommit:sourceIdentity().sourceCommit});
 const harnessFiles=['scripts/controlled-acceptance.mjs','scripts/verify-profile.mjs','test/controlled-acceptance-worker.mjs'];
 const realHarnessBytes=harnessFiles.map(file=>readFileSync(join(appRoot,file)));
 const sourceBytes=root=>Object.fromEntries(readdirSync(join(root,'src')).sort().map(file=>[file,readFileSync(join(root,'src',file))]));
 const realSourceBytes=sourceBytes(appRoot),targetSourceBytes=sourceBytes(targetRoot);
 const readIdentity=()=>JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',"const {sourceIdentity}=await import(process.argv[1]);console.log(JSON.stringify(sourceIdentity(process.argv[2])));",pathToFileURL(join(harnessRoot,harnessFiles[0])).href,targetRoot],{encoding:'utf8',timeout:20000,maxBuffer:1024*1024}));
 const expectedHarness=()=>harnessFiles.reduce((hash,file)=>hash.update(readFileSync(join(harnessRoot,file))),createHash('sha256')).digest('hex');
 const baseline=readIdentity();assert.equal(baseline.targetKind,'build');assert.equal(baseline.harnessSha256,expectedHarness());
 for(const file of [harnessFiles[1],harnessFiles[0],harnessFiles[2]]){
  const path=join(harnessRoot,file),original=readFileSync(path);
  writeFileSync(path,Buffer.concat([original,Buffer.from('\n// 验收摘要字节变化夹具。\n')]));
  const changed=readIdentity();
  assert.notEqual(changed.harnessSha256,baseline.harnessSha256,file);assert.equal(changed.harnessSha256,expectedHarness(),file);
  assert.equal(changed.sourceTreeSha256,baseline.sourceTreeSha256,file);assert.equal(changed.sourceCommit,baseline.sourceCommit,file);
  assert.deepEqual(sourceBytes(targetRoot),targetSourceBytes,file);assert.deepEqual(sourceBytes(appRoot),realSourceBytes,file);
  assert.deepEqual(harnessFiles.map(name=>readFileSync(join(appRoot,name))),realHarnessBytes,file);
  writeFileSync(path,original);assert.deepEqual(readIdentity(),baseline,file);
 }
});
