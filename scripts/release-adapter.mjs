import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,existsSync,readdirSync,renameSync,rmSync,realpathSync,lstatSync,statSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {homedir} from 'node:os';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {build,validateArtifact} from './build.mjs';
import {fileURLToPath} from 'node:url';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=()=>{throw Error('开发发布校验未通过。')};
export function createProjectReleaseAdapter({projectRoot,ownerRoot,releaseRoot=join(homedir(),'.domore-submission','development-releases'),gitExecutable=process.env.MAH_GIT_EXECUTABLE??'git'}){
 const root=resolve(releaseRoot),owner=resolve(ownerRoot);
 if(realpathSync(owner)!==realpathSync(resolve(dirname(fileURLToPath(import.meta.url)),'..')))fail();
 const git=(cwd,args)=>execFileSync(gitExecutable,['-C',cwd,...args],{encoding:'utf8'}).trim();
 function profileCheck(profile){if(profile?.release_profile_id!=='submission-development'||profile.target!=='development'||profile.effect_scope!=='effect:domore:development'||profile.adapter?.component_id!=='app'||profile.provider_readback?.success_state!=='published')fail();}
 function effectCheck(profile,effect){profileCheck(profile);if(!effect||!/^[a-f0-9-]{36}$/.test(effect.effect_id)||!/^sha256:[a-f0-9]{64}$/.test(effect.material_fingerprint)||effect.effect_scope!==profile.effect_scope)fail();}
 function privateRoot(){let p=root;while(!existsSync(p))p=dirname(p);let a=realpathSync(p);while(true){if(existsSync(join(a,'.git')))fail();const next=dirname(a);if(next===a)break;a=next;}mkdirSync(root,{recursive:true,mode:0o700});if(lstatSync(root).isSymbolicLink()||(statSync(root).mode&0o077)!==0)fail();}
 function inspect(id){
  const directory=join(root,id);if(!existsSync(directory))return null;
  try{
   if(lstatSync(directory).isSymbolicLink())return null;
   if(!lstatSync(join(directory,'receipt.json')).isFile()||lstatSync(join(directory,'receipt.json')).isSymbolicLink())return null;
   const receipt=JSON.parse(readFileSync(join(directory,'receipt.json'),'utf8'));
   if(receipt.effect_id!==id||receipt.formalSending!==false||!/^[a-f0-9]{40,64}$/.test(receipt.sourceCommit)||!/^[a-f0-9]{40,64}$/.test(receipt.projectGitHead))return null;
   const {manifest,manifestBytes}=validateArtifact(join(directory,'app'));
   if(digest(manifestBytes)!==receipt.manifestSha256||manifest.sourceCommit!==receipt.sourceCommit)return null;
   return receipt;
  }catch{return null;}
 }
 return {
  async eligibility({profile}){profileCheck(profile);const [major,minor,patch]=process.versions.node.split('.').map(Number);return (major>24||major===24&&(minor>22||minor===22&&patch>=1))?{eligible:true}:{eligible:false,reason:'node_runtime_unavailable'};},
  async apply({profile,effect}){
   effectCheck(profile,effect);privateRoot();const existing=inspect(effect.effect_id);
   if(existing){if(existing.material_fingerprint!==effect.material_fingerprint)fail();return;}
   if(existsSync(join(root,effect.effect_id)))fail();
   if(realpathSync(git(owner,['rev-parse','--show-toplevel']))!==realpathSync(owner))fail();
   if(git(owner,['status','--porcelain','--untracked-files=all']))fail();
   const sourceCommit=git(owner,['rev-parse','HEAD']),projectGitHead=git(projectRoot,['rev-parse','HEAD']);
   const tracked=execFileSync(gitExecutable,['-C',owner,'ls-files','-z','--','src','public','package.json'],{encoding:'utf8'}).split('\0').filter(Boolean);
   const expected=new Map(tracked.map(file=>[file,digest(execFileSync(gitExecutable,['-C',owner,'show',sourceCommit+':'+file]))]));
   const seen=new Set();
   function validateSource(path){const info=lstatSync(path);if(info.isSymbolicLink())fail();if(info.isDirectory()){for(const name of readdirSync(path))validateSource(join(path,name));return;}const file=path.slice(owner.length+1);if(!info.isFile()||!expected.has(file)||digest(readFileSync(path))!==expected.get(file))fail();seen.add(file);}
   for(const entry of ['src','public','package.json'])validateSource(join(owner,entry));
   if(seen.size!==expected.size)fail();
   const temporary=mkdtempSync(join(root,'.building-'));
   try{
    const result=build({output:join(temporary,'app'),sourceCommit,gitExecutable});
    if(result.manifest.formalSending!==false||Object.keys(result.manifest.files).length!==expected.size||Object.entries(result.manifest.files).some(([file,sha])=>expected.get(file)!==sha))fail();
    const receipt={schema_version:1,effect_id:effect.effect_id,material_fingerprint:effect.material_fingerprint,sourceCommit,projectGitHead,formalSending:false,manifestSha256:digest(readFileSync(join(temporary,'app/build-manifest.json')))};
    writeFileSync(join(temporary,'receipt.json'),JSON.stringify(receipt,null,2)+'\n',{mode:0o600});renameSync(temporary,join(root,effect.effect_id));
   }catch{rmSync(temporary,{recursive:true,force:true});fail();}
  },
  async readback({profile,effect}){effectCheck(profile,effect);const receipt=inspect(effect.effect_id);const valid=receipt?.material_fingerprint===effect.material_fingerprint;
   return {state:valid?'published':'missing',material_fingerprint:effect.material_fingerprint,readback_ref:valid?`local-dev:${receipt.manifestSha256}`:'local-dev:missing',receipt_refs:valid?[`local-dev:${receipt.manifestSha256}`]:[]};
  },
  async published({profile}){profileCheck(profile);if(!existsSync(root))return {releases:[]};return {releases:readdirSync(root).filter(id=>/^[a-f0-9-]{36}$/.test(id)).map(inspect).filter(Boolean).map(r=>({release_ref:`local-dev:${r.manifestSha256}`,effect_id:r.effect_id,project_git_head:r.projectGitHead,components:[{component_id:'app',head:r.sourceCommit}]}))};}
 };
}
