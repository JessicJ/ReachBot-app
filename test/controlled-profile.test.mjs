import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,cpSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {runProfile} from '../scripts/verify-profile.mjs';

// 独立预期来自Project Git，不从执行器常量或生成函数复制。
const declaration=JSON.parse(readFileSync(new URL('../../../.mah-project/verification-profiles.json',import.meta.url))).verification_profiles.find(p=>p.profile_id==='submission-controlled-acceptance');
function verifyContracts(result){
 assert.equal(result.phase,declaration.phase);
 assert.deepEqual(result.scenarios.map(s=>s.scenario_id),declaration.scenarios);
 assert.deepEqual(result.checks.map(c=>c.check_id),declaration.checks);
 for(const [items,contracts,id] of [[result.scenarios,declaration.scenario_contracts,'scenario_id'],[result.checks,declaration.check_contracts,'check_id']]){
  assert.equal(items.length,contracts.length);
  for(const contract of contracts){const item=items.find(s=>s[id]===contract[id]);for(const key of Object.keys(contract))assert.deepEqual(item[key],contract[key]);}
 }
}
const cliPath=fileURLToPath(new URL('../scripts/verify-profile.mjs',import.meta.url));
function runCli(script,args,env=process.env){
 const child=spawnSync(process.execPath,[script,...args],{encoding:'utf8',env,timeout:60000,maxBuffer:32*1024*1024});
 assert.ifError(child.error);assert.equal(child.signal,null,child.stderr);
 return child;
}
test('完整CLI执行九场景与五检查，退出0且stdout与outputPath含同一完整合同', {timeout:65000},t=>{
 const directory=realpathSync(mkdtempSync(join(tmpdir(),'controlled-profile-')));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const outputPath=join(directory,'result.json');
 const optionsPath=join(directory,'options.json');writeFileSync(optionsPath,JSON.stringify({outputPath}));
 const child=runCli(cliPath,[declaration.profile_id,optionsPath]);assert.equal(child.status,0,child.stderr);
 const result=JSON.parse(child.stdout);
 verifyContracts(result);assert.equal(result.status,'passed');
 assert.ok(result.scenarios.every(s=>s.status==='passed'));assert.ok(result.checks.every(c=>c.status==='passed'));
 assert.deepEqual(JSON.parse(readFileSync(outputPath)),JSON.parse(JSON.stringify(result)));
 assert.match(result.checks.find(c=>c.check_id==='page-report-reconciliation').observations.browserObservation,/未执行/);
});

test('CLI组合在场景失败、检查失败或抛错时退出2且仍输出保存全部结果',t=>{
 const directory=realpathSync(mkdtempSync(join(tmpdir(),'controlled-aggregation-')));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 cpSync(new URL('../scripts/',import.meta.url),join(directory,'scripts'),{recursive:true});
 // 仅替换隔离复制品中的执行边界，覆盖真实runProfile组合逻辑；生产不提供回调注入口。
 writeFileSync(join(directory,'scripts/controlled-acceptance.mjs'),`export const appRoot='test-source';export async function loadAcceptanceModules(){return {};};export async function startAcceptanceService(){};export async function runControlledAcceptance(options){if(options.outputPath)throw Error('底层不应保存部分结果');return {status:process.env.DOMORE_TEST_SCENARIO_FAILURE?'failed':'passed',scenarios:${JSON.stringify(declaration.scenarios)}.map((scenario_id,i)=>({scenario_id,status:process.env.DOMORE_TEST_SCENARIO_FAILURE&&i===0?'failed':'passed'}))};}`);
 writeFileSync(join(directory,'scripts/controlled-runtime-checks.mjs'),`export function createControlledRuntimeChecks(){return Object.fromEntries(${JSON.stringify(declaration.checks)}.map((id,i)=>[id,async()=>{if(process.env.DOMORE_TEST_CHECK_FAILURE==='throw'&&i===0)throw Error('受控失败');return {status:process.env.DOMORE_TEST_CHECK_FAILURE&&i===0?'failed':'passed'};}]));}`);
 for(const [scenario,check] of [['1',''],['','failed'],['','throw']]){
  const outputPath=join(directory,'result.json'),optionsPath=join(directory,'options.json');
  writeFileSync(optionsPath,JSON.stringify({outputPath}));
  const child=runCli(join(directory,'scripts/verify-profile.mjs'),[declaration.profile_id,optionsPath],{...process.env,DOMORE_TEST_SCENARIO_FAILURE:scenario,DOMORE_TEST_CHECK_FAILURE:check});
  assert.equal(child.status,2,child.stderr);
  const result=JSON.parse(child.stdout);
  verifyContracts(result);assert.equal(result.status,'failed');
  assert.equal(result.scenarios.filter(s=>s.status==='failed').length,scenario?1:0);
  assert.equal(result.checks.filter(c=>c.status==='failed').length,check?1:0);
  assert.deepEqual(JSON.parse(readFileSync(outputPath)),result);
 }

});

test('CLI配置校验成功退出0，参数错误退出1',t=>{
 const directory=realpathSync(mkdtempSync(join(tmpdir(),'controlled-cli-options-')));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const manifestPath=fileURLToPath(new URL('../../../.mah-project/verification-profiles.json',import.meta.url));
 const valid=runCli(cliPath,['--validate',manifestPath]);assert.equal(valid.status,0,valid.stderr);assert.equal(JSON.parse(valid.stdout).ok,true);
 const optionsPath=join(directory,'options.json');writeFileSync(optionsPath,JSON.stringify({only:[]}));
 for(const args of [[declaration.profile_id,optionsPath],['unknown-profile'],['--validate',optionsPath]]){
  const child=runCli(cliPath,args);assert.equal(child.status,1);assert.equal(child.stdout,'');assert.match(child.stderr,/验证未通过/);
 }
});

test('完整受控门禁拒绝回调、场景选择及非规范路径且不读取访问器',async()=>{
 let invoked=false;
 const callback=()=>{invoked=true;};
 for(const options of [null,[],callback,{only:[]},{onResult:callback},{layer:'pre_delivery'},{runtimeChecks:{}},{runtimeCheckModule:'/tmp/module.mjs'},{unknown:true},{targetRoot:callback},{outputPath:callback},{targetRoot:''},{outputPath:'relative.json'},{targetRoot:'/tmp/../tmp/source'},{outputPath:'/tmp//result.json'},{targetRoot:'/tmp/\0source'},Object.create({targetRoot:'/tmp/source'}),{[Symbol('未知')]:true}]){
  await assert.rejects(runProfile('submission-controlled-acceptance',options));
 }
 for(const key of ['targetRoot','outputPath','onResult']){
  const options={};Object.defineProperty(options,key,{get(){invoked=true;return '/tmp/source';}});
  await assert.rejects(runProfile('submission-controlled-acceptance',options));
 }
 assert.equal(invoked,false);
});
