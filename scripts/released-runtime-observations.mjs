import {readFileSync, realpathSync, lstatSync} from 'node:fs';
import {homedir} from 'node:os';
import {resolve, join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createProjectReleaseAdapter} from './release-adapter.mjs';
import {validateArtifact} from './build.mjs';

export const runtimeContracts = [
 {scenario_id:'release-integrity',acceptance_ids:['submission.release-integrity'],runtime_required:true,execution_environment:'development'},
 {scenario_id:'natural-records',acceptance_ids:['submission.schedule','submission.persistence','submission.report-ui','submission.default-off'],runtime_required:true,execution_environment:'development'}
];
export function validateRuntimeOptions(options = {}) {
 if (!options || typeof options !== 'object' || Array.isArray(options) || ![Object.prototype,null].includes(Object.getPrototypeOf(options)) || Object.getOwnPropertySymbols(options).length) throw Error('发布后选项不合法。');
 for (const key of Object.getOwnPropertyNames(options)) {
  const descriptor=Object.getOwnPropertyDescriptor(options,key);
  if (!['releaseRef','sourceCommit','targetRoot','origin'].includes(key) || !('value' in descriptor) || typeof descriptor.value !== 'string' || !descriptor.value.trim()) throw Error('发布后验证只接受发布身份、目标和服务地址。');
 }
 if (options.releaseRef && !/^local-dev:[a-f0-9]{64}$/.test(options.releaseRef)) throw Error('发布引用不合法。');
 if (options.sourceCommit && !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(options.sourceCommit)) throw Error('源码版本不合法。');
 if (options.targetRoot && resolve(options.targetRoot)!==options.targetRoot) throw Error('产物目标须为规范绝对路径。');
 if (options.origin) {
  const u=new URL(options.origin);
  if (u.protocol!=='http:' || !['127.0.0.1','[::1]'].includes(u.hostname) || u.origin!==options.origin || u.username || u.password || !u.port) throw Error('服务地址须为带端口的规范回环HTTP来源。');
 }
 return Object.fromEntries(Object.keys(options).map(key=>[key,options[key]]));
}
const appRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const profile={release_profile_id:'submission-development',target:'development',effect_scope:'effect:domore:development',adapter:{component_id:'app'},provider_readback:{success_state:'published'}};
export async function observeReleasedRuntime(options={}) {
 options=validateRuntimeOptions(options);
 const scenarios=runtimeContracts.map(c=>({...c,status:'not_ready'}));
 const result={protocol:'domore/verification-result/1',profile_id:'submission-runtime',phase:'post_release',status:'not_ready',scenarios,rationale:'缺少可核实发布或自然运行身份，不能声明本版本自然验证通过。'};
 if (!options.releaseRef || !options.sourceCommit || !options.targetRoot) return result;
 let identity;
 try {
  const root=join(homedir(),'.domore-submission','development-releases');
  if (lstatSync(root).isSymbolicLink() || realpathSync(root)!==root) return result;
  const adapter=createProjectReleaseAdapter({projectRoot:resolve(appRoot,'../..'),ownerRoot:appRoot});
  const publication=(await adapter.published({profile})).releases.find(r=>r.release_ref===options.releaseRef && r.components.some(c=>c.component_id==='app' && c.head===options.sourceCommit));
  if (!publication) return result;
  const expected=join(root,publication.effect_id,'app');
  if (options.targetRoot!==expected || realpathSync(expected)!==expected) return result;
  const {manifest,manifestBytes}=validateArtifact(expected);
  const receipt=JSON.parse(readFileSync(join(root,publication.effect_id,'receipt.json'),'utf8'));
  const readback=await adapter.readback({profile,effect:{effect_id:publication.effect_id,effect_scope:profile.effect_scope,material_fingerprint:receipt.material_fingerprint}});
  const artifactSha256=createHash('sha256').update(manifestBytes).digest('hex');
  if(readback.state!=='published' || manifest.sourceCommit!==options.sourceCommit || artifactSha256!==receipt.manifestSha256 || options.releaseRef!=='local-dev:'+artifactSha256) return result;
  identity={releaseRef:options.releaseRef,sourceCommit:options.sourceCommit,artifactSha256};
  result.release=identity;
  scenarios[0]={...scenarios[0],status:'passed',release:identity,observations:{completeArtifact:true,adapterReadback:'published'}};
 } catch {return result;}
 scenarios[1].release=identity;
 scenarios[1].rationale='现行计划执行和日报记录缺少产生时发布身份；读取到记录也不能归属本版本。';
 if (!options.origin) return result;
 const summary={};
 let csrf;
 // 固定GET投影，不返回CSRF、配置、记录正文或任何私有响应值。
 for (const [name,path] of [['state','/api/state'],['schedule','/api/schedule'],['dailyReport','/api/daily-report']]) {
  try {
   const response=await fetch(options.origin+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(5000),headers:{origin:options.origin,...(csrf?{'x-csrf-token':csrf}:{})}});
   const observation={httpStatus:response.status};
   if(response.ok) {
    const body=await response.json();
    if(name==='state') {observation.formalEnabled=typeof body.formalEnabled==='boolean'?body.formalEnabled:null;if(typeof body.csrf==='string')csrf=body.csrf;}
    if(name==='schedule') observation.executionPresent=!!body.execution;
    if(name==='dailyReport') {observation.latestPresent=!!body.latest;observation.historyCount=Array.isArray(body.history)?body.history.length:null;}
   }
   summary[name]=observation;
  } catch {summary[name]={available:false};}
 }
 scenarios[1].observations=summary;
 return result;
}
