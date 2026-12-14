import {runtimeContracts,validateRuntimeOptions,observeReleasedRuntime} from './released-runtime-observations.mjs';
export {runtimeContracts};
export const controlledScenarios=['mail-report','duplicate-entry','missing-image','timeout-stop-reply','restart-day-budget','mail-recovery','market-budget','contact-wishes','zero-submission'];
export const controlledChecks=['service-restart','trigger-competition','default-closed','page-report-reconciliation','controlled-schedule'];
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const runtimeScenarios=runtimeContracts.map(c=>c.scenario_id);
export const controlledScenarioContracts=controlledScenarios.map(scenario_id=>({scenario_id,acceptance_ids:['submission.'+scenario_id],phase:'pre_delivery',execution_environment:'development'}));
export const controlledCheckContracts=controlledChecks.map((check_id,i)=>({check_id,acceptance_ids:[['submission.persistence','submission.schedule','submission.default-off','submission.report-http','submission.schedule-controlled'][i]],phase:'pre_delivery',execution_environment:'development'}));
function exactKeys(value,keys){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.getOwnPropertySymbols(value).length||!isDeepStrictEqual(Object.keys(value).sort(),[...keys].sort()))throw Error('验证配置含未知或缺少字段。');
}
const baseProfileKeys=['profile_id','component_id','protocol','phase','description','command','requires_credentials','scenarios'];
export function validateVerificationManifest(manifest){
 exactKeys(manifest,['schema_version','project_id','verification_profiles']);
 if(manifest?.schema_version!==1||manifest.project_id!=='6376d0b1-dbf0-433c-9613-7b03efdf2e52'||!Array.isArray(manifest.verification_profiles)||manifest.verification_profiles.length!==12)throw Error('验证配置不完整。');
 for(const [i,id] of ['submission-foundation','submission-runtime','submission-official-facts','submission-media-discovery','submission-editorial-ledger','submission-local-writing','submission-submission','submission-reply-followup','submission-run-control','submission-daily-report','submission-controlled-acceptance'].entries()){
  const p=manifest.verification_profiles[i];
  exactKeys(p,[...baseProfileKeys,...(i===1?['scenario_contracts']:i===10?['checks','scenario_contracts','check_contracts']:[])]);
  if(typeof p.description!=='string'||!p.description.trim())throw Error('验证说明缺失。');
  if(p.profile_id!==id||p.component_id!=='app'||p.protocol!=='domore/verification-profile/1'||p.phase!==(i===1?'post_release':'pre_delivery')||p.requires_credentials!==false||JSON.stringify(p.command)!==JSON.stringify(['node','scripts/verify-profile.mjs',id])||JSON.stringify(p.scenarios)!==JSON.stringify(i===1?runtimeScenarios:i===2?['official-facts']:i===3?['media-discovery']:i===4?['editorial-ledger']:i===5?['local-writing']:i===6?['submission']:i===7?['reply-followup']:i===8?['run-control']:i===9?['daily-report']:i===10?controlledScenarios:['foundation']))throw Error('验证配置与执行接口不一致。');
 }
 if(!isDeepStrictEqual(manifest.verification_profiles[1].scenario_contracts,runtimeContracts))throw Error('运行场景与批准合同不一致。');
 if(!isDeepStrictEqual(manifest.verification_profiles[10].scenario_contracts,controlledScenarioContracts)||!isDeepStrictEqual(manifest.verification_profiles[10].check_contracts,controlledCheckContracts)||!isDeepStrictEqual(manifest.verification_profiles[10].checks,controlledChecks))throw Error('受控检查合同漂移。');
 const channel=manifest.verification_profiles[11];exactKeys(channel,baseProfileKeys);
 if(channel.profile_id!=='channel-operations-source'||channel.component_id!=='app'||channel.protocol!=='domore/verification-profile/1'||channel.phase!=='pre_delivery'||channel.requires_credentials!==false||typeof channel.description!=='string'||!channel.description.trim()||!isDeepStrictEqual(channel.command,['node','scripts/verify-profile.mjs','channel-operations-source'])||!isDeepStrictEqual(channel.scenarios,['channel-operations']))throw Error('渠道运营验证配置漂移。');
 return manifest;
}
function validateControlledOptions(options){
 if(!options||typeof options!=='object'||Array.isArray(options)||![Object.prototype,null].includes(Object.getPrototypeOf(options))||Object.getOwnPropertySymbols(options).length)throw Error('受控门禁选项不合法。');
 const validated={};
 for(const key of Object.getOwnPropertyNames(options)){
  const descriptor=Object.getOwnPropertyDescriptor(options,key);
  if(!['targetRoot','outputPath'].includes(key)||!('value' in descriptor)||typeof descriptor.value!=='string'||!descriptor.value.trim()||descriptor.value.includes('\0')||resolve(descriptor.value)!==descriptor.value)throw Error('受控门禁仅接受规范绝对目标路径和输出路径。');
  validated[key]=descriptor.value;
 }
 return validated;
}
export async function runProfile(id,options={}){
 if(id==='channel-operations-source') {
  exactKeys(options,[]);
  execFileSync(process.execPath,['--test','test/channel-operations.test.mjs','test/manual-form.test.mjs','test/channel-old-writer.test.mjs','test/channel-adapter-api.test.mjs','test/progress.test.mjs','test/channel-runtime-capabilities.test.mjs','test/channel-rendering.test.mjs'],{cwd:root,stdio:'inherit'});
  return {protocol:'domore/verification-result/1',profile_id:id,phase:'pre_delivery',status:'passed',rationale:'渠道运营源码专项通过；仅证明隔离接口与事务检查，真实页面冒烟另行留证，不替代后续独立四页、入口或整体验收。'};
 }
 if(id==='submission-runtime') {
  validateRuntimeOptions(options);
  return observeReleasedRuntime(options);
 }
 if(id==='submission-controlled-acceptance') {
  const {targetRoot:requestedTarget,outputPath}=validateControlledOptions(options);
  const {runControlledAcceptance,appRoot,loadAcceptanceModules,startAcceptanceService}=await import('./controlled-acceptance.mjs');
  const {createControlledRuntimeChecks}=await import('./controlled-runtime-checks.mjs');
  const targetRoot=requestedTarget??appRoot;
  const result=await runControlledAcceptance({targetRoot,only:controlledScenarios});
  const modules=await loadAcceptanceModules(targetRoot),checks=[];
  const runners=createControlledRuntimeChecks(startAcceptanceService);
  for(const check_id of controlledChecks) {
   try {checks.push({...await runners[check_id]({targetRoot,modules}),...controlledCheckContracts.find(c=>c.check_id===check_id)});}
   catch {checks.push({...controlledCheckContracts.find(c=>c.check_id===check_id),status:'failed',rationale:'隔离受控检查未通过。'});}
  }
  const complete={...result,scenarios:result.scenarios.map(s=>({...s,...controlledScenarioContracts.find(c=>c.scenario_id===s.scenario_id)})),checks,status:result.status==='passed'&&checks.every(c=>c.status==='passed')?'passed':'failed',protocol:'domore/verification-result/1',profile_id:id,phase:'pre_delivery',rationale:'九业务场景、四项隔离检查及受控定时完整执行；页面项仅证明HTTP与账本对账。'};
  if(outputPath)writeFileSync(outputPath,JSON.stringify(complete,null,2)+'\n');
  return complete;
 }
 if(!['submission-foundation','submission-official-facts','submission-media-discovery','submission-editorial-ledger','submission-local-writing','submission-submission','submission-reply-followup','submission-run-control','submission-daily-report'].includes(id))throw Error('未知验证配置。');
 const files=id==='submission-daily-report'?['daily-report.test.mjs','daily-report-api.test.mjs']:id==='submission-run-control'?['run-control.test.mjs','run-control-api.test.mjs']:id==='submission-reply-followup'?['reply-followup.test.mjs','reply-followup-api.test.mjs']:id==='submission-submission'?['submission.test.mjs','submission-api.test.mjs']:id==='submission-local-writing'?['local-writing.test.mjs','local-writing-api.test.mjs']:id==='submission-editorial-ledger'?['editorial-ledger.test.mjs','editorial-ledger-api.test.mjs']:id==='submission-official-facts'?['materials.test.mjs']:id==='submission-media-discovery'?['discovery.test.mjs','discovery-api.test.mjs']:['foundation.test.mjs','profiles.test.mjs'];
 for(const file of files)readFileSync(resolve(root,'test',file));
 execFileSync(process.execPath,['--test',...files.map(f=>'test/'+f)],{cwd:root,stdio:'inherit'});
 return {protocol:'domore/verification-result/1',profile_id:id,status:'passed',rationale:id==='submission-daily-report'?'日报十项交付前受控快照、账本对账、日期范围、查收覆盖、不可变历史及隔离接口验证通过；正式发送关闭。':id==='submission-run-control'?'启停与预算八项交付前受控验证通过；模拟授权、全链路停止、执行代次、共享调用硬上限、持久恢复和成本对账分别核对，正式发送关闭。':id==='submission-reply-followup'?'回信与跟进九项受控HTTP邮箱、消息最终语义、分计、接手拒联条件、一次跟进共享预算及分页独立进程恢复验证通过；正式发送关闭。':id==='submission-submission'?'发信与表单八项真实回环HTTP、稿件绑定、授权反例、停止与额度竞争、持久凭据及超时重启核实通过；正式发送关闭。':id==='submission-local-writing'?'投稿写作八项来源、逐稿语义、署名、事实格式、缺图隔离及预算重启受控验证通过；未发生真实模型调用、邮箱或媒体访问。':id==='submission-editorial-ledger'?'编辑部归并、首次投稿去重、处理历史、补查和市场进度受控验证通过；未联系真实媒体。':id==='submission-media-discovery'?'媒体发现八项受控搜索、预算、恢复、来源和入口语义记录及隔离API检查通过；模拟记录不代表真实媒体入口。':id==='submission-official-facts'?'官网资料来源、审查完整性、版本回读与隔离API检查通过；真实产品能力与发布后验证仍未发生。':'基础测试、实际回环接口及隔离构建检查通过；真实授权与发布后验证仍未发生。'};
}
async function main(){
 if(process.argv[2]==='--validate'){
  validateVerificationManifest(JSON.parse(readFileSync(process.argv[3],'utf8')));
  console.log(JSON.stringify({ok:true,rationale:'应用自有验证配置协议校验通过；MAH 将其作为验证目录读取。'}));
 }else{
  let options={};
  if(process.argv[3]){options=JSON.parse(readFileSync(process.argv[3],'utf8'));if(process.argv[2]==='submission-runtime')validateRuntimeOptions(options);}
  const result=await runProfile(process.argv[2],options);
  console.log(JSON.stringify(result));
  if(result.status!=='passed')process.exitCode=2;
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(()=>{console.error('验证未通过，请检查配置与测试结果。');process.exitCode=1;});
}
