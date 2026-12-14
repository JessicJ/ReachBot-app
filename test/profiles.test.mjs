import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync,cpSync,unlinkSync,symlinkSync,readdirSync,lstatSync,readlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {build,validateArtifact} from '../scripts/build.mjs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createProjectReleaseAdapter} from '../scripts/release-adapter.mjs';
import {validateVerificationManifest,runProfile,runtimeScenarios,runtimeContracts} from '../scripts/verify-profile.mjs';
import {scenarioIds} from '../scripts/controlled-acceptance.mjs';
const manifest=JSON.parse(readFileSync(new URL('../../../.mah-project/verification-profiles.json',import.meta.url)));
const runtimeDeclaration=manifest.verification_profiles.find(p=>p.profile_id==='submission-runtime');
const controlledDeclaration=manifest.verification_profiles.find(p=>p.profile_id==='submission-controlled-acceptance');
const profile={release_profile_id:'submission-development',target:'development',effect_scope:'effect:domore:development',adapter:{component_id:'app'},provider_readback:{success_state:'published'}};
const effect={effect_id:'00000000-0000-4000-8000-000000000001',effect_scope:profile.effect_scope,material_fingerprint:'sha256:'+'a'.repeat(64)};
test('验证配置完整匹配Project Git独立声明和共享九场景',()=>{
 assert.equal(validateVerificationManifest(manifest),manifest);
 assert.deepEqual(runtimeScenarios,runtimeDeclaration.scenarios);
 assert.deepEqual(runtimeContracts,runtimeDeclaration.scenario_contracts);
 assert.equal(controlledDeclaration.phase,'pre_delivery');
 assert.equal(controlledDeclaration.scenarios.length,9);
 assert.deepEqual(controlledDeclaration.checks,['service-restart','trigger-competition','default-closed','page-report-reconciliation','controlled-schedule']);
 assert.deepEqual(scenarioIds,controlledDeclaration.scenarios);
 assert.equal(controlledDeclaration.scenario_contracts.length,9);assert.equal(controlledDeclaration.check_contracts.length,5);
});
test('独立声明的场景和完整合同漂移均拒绝',async t=>{
 const cases=[
  ['空配置',m=>{m.verification_profiles=[];}],
  ['缺配置',m=>{m.verification_profiles.pop();}],
  ['交付前场景漂移',m=>{m.verification_profiles.find(p=>p.profile_id==='submission-controlled-acceptance').scenarios=['foundation'];}],
  ['场景改名',m=>{m.verification_profiles[1].scenarios[0]='renamed';}],
  ['场景乱序',m=>{m.verification_profiles[1].scenarios.reverse();}],
  ['场景删项',m=>{m.verification_profiles[1].scenarios.pop();}],
  ['合同改名',m=>{m.verification_profiles[1].scenario_contracts[0].scenario_id='renamed';}],
  ['合同乱序',m=>{m.verification_profiles[1].scenario_contracts.reverse();}],
  ['合同删项',m=>{m.verification_profiles[1].scenario_contracts.pop();}],
  ['验收映射漂移',m=>{m.verification_profiles[1].scenario_contracts[0].acceptance_ids=['submission.unknown'];}],
  ['运行要求漂移',m=>{m.verification_profiles[1].scenario_contracts[0].runtime_required=false;}],
  ['执行环境漂移',m=>{m.verification_profiles[1].scenario_contracts[0].execution_environment='production';}],
  ['受控检查漂移',m=>{m.verification_profiles.find(p=>p.profile_id==='submission-controlled-acceptance').checks[0]='unknown';}],
  ['发布阶段漂移',m=>{m.verification_profiles[1].phase='pre_delivery';}],
  ...['checks','runtimeChecks','runtimeCheckModule','layer','releaseRoot'].map(key=>['发布后多余字段'+key,m=>{m.verification_profiles[1][key]=[];}]),
  ['根额外字段',m=>{m.unknown=true;}],
  ['基础额外字段',m=>{m.verification_profiles[0].runtimeChecks=[];}],
  ['合同额外字段',m=>{m.verification_profiles[1].scenario_contracts[0].checks=[];}],
  ...['scenario_contracts','check_contracts'].flatMap(key=>[
   ['受控合同删项'+key,m=>{m.verification_profiles.find(p=>p.profile_id==='submission-controlled-acceptance')[key].pop();}],
   ['受控合同多字段'+key,m=>{m.verification_profiles.find(p=>p.profile_id==='submission-controlled-acceptance')[key][0].runtime_required=true;}],
   ['受控映射漂移'+key,m=>{m.verification_profiles.find(p=>p.profile_id==='submission-controlled-acceptance')[key][0].acceptance_ids=['submission.unknown'];}],
   ['受控合同阶段'+key,m=>{m.verification_profiles.find(p=>p.profile_id==='submission-controlled-acceptance')[key][0].phase='post_release';}],
   ['受控合同环境'+key,m=>{m.verification_profiles.find(p=>p.profile_id==='submission-controlled-acceptance')[key][0].execution_environment='production';}],
   ['受控合同缺字段'+key,m=>{delete m.verification_profiles.find(p=>p.profile_id==='submission-controlled-acceptance')[key][0].acceptance_ids;}]
  ])
 ];
 for(const [name,mutate] of cases)await t.test(name,()=>{const altered=structuredClone(manifest);mutate(altered);assert.throws(()=>validateVerificationManifest(altered));});
});
test('无发布身份时仅两项只读合同未就绪，命令退出2',async()=>{
 const result=await runProfile('submission-runtime');
 assert.equal(result.status,'not_ready');assert.equal(result.phase,'post_release');
 const expected=[{scenario_id:'release-integrity',acceptance_ids:['submission.release-integrity'],runtime_required:true,execution_environment:'development',status:'not_ready'},{scenario_id:'natural-records',acceptance_ids:['submission.schedule','submission.persistence','submission.report-ui','submission.default-off'],runtime_required:true,execution_environment:'development',status:'not_ready'}];
 assert.deepEqual(result.scenarios,expected);
 assert.deepEqual(runtimeDeclaration.scenario_contracts,expected.map(({status,...c})=>c));
 const command=spawnSync(process.execPath,['scripts/verify-profile.mjs','submission-runtime'],{cwd:new URL('../',import.meta.url),encoding:'utf8'});
 assert.ifError(command.error);assert.equal(command.status,2);assert.equal(command.stderr,'');assert.deepEqual(JSON.parse(command.stdout),result);
});
test('发布适配器无凭据读取，缺产物及错误范围均不通过',async t=>{const directory=mkdtempSync(join(tmpdir(),'domore-profile-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));assert.throws(()=>createProjectReleaseAdapter({projectRoot:resolve('../..'),ownerRoot:directory,releaseRoot:directory}));const adapter=createProjectReleaseAdapter({projectRoot:resolve('../..'),ownerRoot:process.cwd(),releaseRoot:directory,credentials:{read(){throw Error('不得读取凭据')}}});assert.deepEqual(await adapter.eligibility({profile}),{eligible:true});assert.deepEqual(await adapter.published({profile}),{releases:[]});assert.equal((await adapter.readback({profile,effect})).state,'missing');await assert.rejects(adapter.readback({profile:{...profile,target:'production'},effect}));await assert.rejects(adapter.apply({profile,effect:{...effect,effect_id:'../escape'}}));});
test('完整清单基础十项、官网六项、媒体八项、去重进度七项、投稿写作八项、发信表单八项、回信九项、启停预算八项及日报十项各有独立证据；运行配置覆盖批准合同的场景与验收映射',async()=>{const {readFileSync}=await import('node:fs');const catalog=JSON.parse(readFileSync(new URL('../src/catalog.json',import.meta.url)));const evidence=JSON.parse(readFileSync(new URL('../src/foundation-evidence.json',import.meta.url)));const official=JSON.parse(readFileSync(new URL('../src/official-facts-evidence.json',import.meta.url)));const discovery=JSON.parse(readFileSync(new URL('../src/media-discovery-evidence.json',import.meta.url)));const ledger=JSON.parse(readFileSync(new URL('../src/editorial-ledger-evidence.json',import.meta.url)));const writing=JSON.parse(readFileSync(new URL('../src/local-writing-evidence.json',import.meta.url)));const submission=JSON.parse(readFileSync(new URL('../src/submission-evidence.json',import.meta.url)));const replies=JSON.parse(readFileSync(new URL('../src/reply-followup-evidence.json',import.meta.url)));const runControl=JSON.parse(readFileSync(new URL('../src/run-control-evidence.json',import.meta.url)));const dailyReport=JSON.parse(readFileSync(new URL('../src/daily-report-evidence.json',import.meta.url)));const controlled=JSON.parse(readFileSync(new URL('../src/controlled-acceptance-evidence.json',import.meta.url)));assert.equal(new Set(catalog.items.map(i=>i.id)).size,95);assert.equal(catalog.items.filter(i=>/^\d\d-\d\d$/.test(i.id)).length,86);assert.equal(catalog.items.filter(i=>i.id.startsWith('H-')).length,8);assert.equal(catalog.items.filter(i=>i.status==='已验证').length,87);assert.equal(catalog.items.find(i=>i.id==='R-01').status,'已验证');assert.ok(catalog.runtimeEvidence.agentAcceptance.accept);for(const item of catalog.items){assert.ok(item.standard);assert.ok(Array.isArray(item.dependencies));if(item.status==='已验证'&&item.id!=='R-01'){assert.match(item.id,/^(01|02|03|04|05|06|07|08|09|10)-/);assert.ok((evidence.items[item.id]??official.items[item.id]??discovery.items[item.id]??ledger.items[item.id]??writing.items[item.id]??submission.items[item.id]??replies.items[item.id]??runControl.items[item.id]??dailyReport.items[item.id]??controlled.items[item.id]).evidence.length);}}
 validateVerificationManifest(manifest);assert.deepEqual(runtimeScenarios,runtimeDeclaration.scenarios);assert.deepEqual(runtimeContracts,runtimeDeclaration.scenario_contracts);assert.deepEqual(scenarioIds,controlledDeclaration.scenarios);});

test('阶段04用户结果说明完整，机器验收标准仍保留在目录',async()=>{const{progress}=await import('../src/progress.mjs');const items=progress().items.filter(x=>x.id.startsWith('04-'));assert.equal(items.length,7);for(const item of items){assert.ok(item.displayStandard);assert.ok(item.standard);assert.ok(item.displayStandard!==item.standard);}assert.equal(items[2].standard,'首次投稿持久唯一约束抵抗并发及重试');assert.equal(items[2].displayStandard,'同一编辑部同一选题只能首次投稿一次，重复操作或再次运行不会再次首次投稿。');});

test('发布完整树的回读、列出和既有副作用复用共用拒绝规则且保留异常内容',async t=>{
 const root=mkdtempSync(join(tmpdir(),'domore-integrity-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const directory=join(root,effect.effect_id),artifact=join(directory,'app');mkdirSync(directory);
 const result=build({output:artifact,sourceCommit:'a'.repeat(40)}),manifestPath=join(artifact,'build-manifest.json');
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 const receiptPath=join(directory,'receipt.json');const receipt={schema_version:1,...effect,sourceCommit:result.manifest.sourceCommit,projectGitHead:'b'.repeat(40),formalSending:false,manifestSha256:sha(readFileSync(manifestPath))};writeFileSync(receiptPath,JSON.stringify(receipt));
 const adapter=createProjectReleaseAdapter({projectRoot:resolve('../..'),ownerRoot:process.cwd(),releaseRoot:root});
 const valid=await adapter.readback({profile,effect});assert.equal(valid.state,'published');assert.equal((await adapter.published({profile})).releases.length,1);await adapter.apply({profile,effect});
 const backup=join(root,'backup');cpSync(artifact,backup,{recursive:true});const receiptBytes=readFileSync(receiptPath);
 const snapshot=path=>{const info=lstatSync(path);return info.isSymbolicLink()?['link',readlinkSync(path)]:info.isDirectory()?['directory',readdirSync(path).sort().map(n=>[n,snapshot(join(path,n))])]:['file',readFileSync(path).toString('hex')];};
 const manifest=change=>{writeFileSync(manifestPath,JSON.stringify(change(JSON.parse(readFileSync(manifestPath)))));writeFileSync(receiptPath,JSON.stringify({...receipt,manifestSha256:sha(readFileSync(manifestPath))}));};
 const cases=[
  ['清单外普通文件',()=>writeFileSync(join(artifact,'src/unlisted.txt'),'用户内容')],
  ['清单外空目录',()=>mkdirSync(join(artifact,'src/unlisted'))],
  ['嵌套同名清单',()=>writeFileSync(join(artifact,'src/build-manifest.json'),'{}')],
  ['文件符号链接',()=>{unlinkSync(join(artifact,'public/index.html'));symlinkSync(join(backup,'public/index.html'),join(artifact,'public/index.html'));}],
  ['目录符号链接',()=>{rmSync(join(artifact,'public'),{recursive:true});symlinkSync(join(backup,'public'),join(artifact,'public'));}],
  ['根清单符号链接',()=>{unlinkSync(manifestPath);symlinkSync(join(backup,'build-manifest.json'),manifestPath);}],
  ['产物根符号链接',()=>{rmSync(artifact,{recursive:true});symlinkSync(backup,artifact);}],
  ['缺少登记文件',()=>unlinkSync(join(artifact,'src/server.mjs'))],
  ['摘要损坏',()=>writeFileSync(join(artifact,'public/index.html'),'用户改动')],
  ['非法JSON',()=>writeFileSync(manifestPath,'{')],
  ...[null,[],{}, {files:[]}].map((value,i)=>['非法清单结构'+i,()=>manifest(()=>value)]),
  ['缺少入口登记',()=>manifest(m=>{delete m.files[m.entry];return m})],
  ['非法摘要',()=>manifest(m=>{m.files['package.json']='bad';return m})],
  ['越界路径',()=>manifest(m=>{m.files['../escape']='a'.repeat(64);return m})],
  ['嵌套同名清单登记',()=>{writeFileSync(join(artifact,'src/build-manifest.json'),'{}');manifest(m=>{m.files['src/build-manifest.json']='a'.repeat(64);return m});}]
 ];
 for(const [name,mutate] of cases)await t.test(name,async()=>{
  mutate();const before=snapshot(root);assert.throws(()=>validateArtifact(artifact));assert.equal((await adapter.readback({profile,effect})).state,'missing');assert.deepEqual(await adapter.published({profile}),{releases:[]});await assert.rejects(adapter.apply({profile,effect}));assert.deepEqual(snapshot(root),before);
  rmSync(artifact,{recursive:true,force:true});cpSync(backup,artifact,{recursive:true});writeFileSync(receiptPath,receiptBytes);
  assert.deepEqual(await adapter.readback({profile,effect}),valid);assert.equal((await adapter.published({profile})).releases.length,1);await adapter.apply({profile,effect});
 });
});

test('日报建设顶部按逐项状态变化，保留95项定义和独立用户事项',async()=>{
 const {aggregateProgress}=await import('../src/progress.mjs');
 const catalog=JSON.parse(readFileSync(new URL('../src/catalog.json',import.meta.url)));
 const pending=structuredClone(catalog);pending.runtimeEvidence=null;for(const item of pending.items.filter(x=>x.id.startsWith('09-')||x.id.startsWith('10-')))item.status='未开始';
 const before=aggregateProgress(pending,[]);assert.equal(before.verified,64);assert.equal(before.total,95);assert.equal(before.next,'09-01');assert.equal(before.userItems.length,8);
 const active=structuredClone(pending);active.items.find(x=>x.id==='09-01').status='进行中';assert.equal(aggregateProgress(active,[]).current,'09-01');
 const done=structuredClone(pending);for(const item of done.items.filter(x=>x.id.startsWith('09-')))item.status='已验证';const after=aggregateProgress(done,[]);assert.equal(after.verified,74);assert.equal(after.current,'日报受控验证完成');assert.equal(after.next,'10-01');assert.deepEqual(after.userItems,before.userItems);assert.equal(pending.items.find(x=>x.id==='09-01').status,'未开始');
});
