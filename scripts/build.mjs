import {cpSync,mkdirSync,readFileSync,writeFileSync,readdirSync,lstatSync,existsSync,unlinkSync,rmdirSync} from 'node:fs';
import {resolve,dirname,relative,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const invalid=()=>{throw Error('构建产物含未登记、缺失、已修改内容或无效清单，请先核实后重试。')};
export function validateArtifact(target){
 target=resolve(target);
 if(!lstatSync(target).isDirectory()||lstatSync(target).isSymbolicLink())invalid();
 const manifestPath=resolve(target,'build-manifest.json'),info=lstatSync(manifestPath);
 if(!info.isFile()||info.isSymbolicLink())invalid();
 const manifestBytes=readFileSync(manifestPath);let manifest;
 try{manifest=JSON.parse(manifestBytes)}catch{invalid()}
 if(!manifest||manifest.schemaVersion!==1||!/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(manifest.sourceCommit)||manifest.sourceState!=='working-tree'||manifest.runtime!=='Node >=24.22.1 (node:sqlite)'||manifest.entry!=='src/server.mjs'||manifest.formalSending!==false||!manifest.files||typeof manifest.files!=='object'||Array.isArray(manifest.files))invalid();
 const files=Object.keys(manifest.files),expected=new Set(files),directories=new Set();
 if(!expected.has(manifest.entry)||!expected.has('package.json'))invalid();
 for(const file of files){
  if(isAbsolute(file)||file.includes('\\')||file.split('/').some(part=>!part||part==='.'||part==='..'||part==='build-manifest.json')||!(file==='package.json'||file.startsWith('src/')||file.startsWith('public/'))||typeof manifest.files[file]!=='string'||!/^[a-f0-9]{64}$/.test(manifest.files[file]))invalid();
  let parent=dirname(file);while(parent!=='.'){directories.add(parent);parent=dirname(parent);}
 }
 const seen=new Set();
 function verify(dir){for(const name of readdirSync(dir)){
  const path=resolve(dir,name),file=relative(target,path),entry=lstatSync(path);
  if(entry.isSymbolicLink())invalid();
  if(entry.isDirectory()){if(!directories.has(file))invalid();verify(path)}
  else if(!entry.isFile())invalid();
  else if(file!=='build-manifest.json'){
   if(!expected.has(file)||digest(readFileSync(path))!==manifest.files[file])invalid();seen.add(file);
  }
 }}
 verify(target);if(seen.size!==expected.size)invalid();
 return {manifest,manifestBytes,files,directories:[...directories]};
}
export function build({output,sourceCommit,gitExecutable=process.env.MAH_GIT_EXECUTABLE??'git'}={}){
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');const target=resolve(output??resolve(root,'dist'));
 if(target===root||root.startsWith(target+'/'))throw Error('构建输出目录不正确。');
 const commit=sourceCommit??execFileSync(gitExecutable,['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
 if(existsSync(target)&&lstatSync(target).isSymbolicLink())throw Error('构建输出目录不能是符号链接。');
 mkdirSync(target,{recursive:true});
 if(readdirSync(target).length){
  if(output!==undefined)throw Error('构建输出目录必须为空，请选择新的专用目录。');
  const {files:expected,directories}=validateArtifact(target);
  for(const file of expected)unlinkSync(resolve(target,file));unlinkSync(resolve(target,'build-manifest.json'));
  for(const directory of [...directories].sort((a,b)=>b.length-a.length))rmdirSync(resolve(target,directory));
 }
 for(const name of ['src','public']){cpSync(resolve(root,name),resolve(target,name),{recursive:true})}cpSync(resolve(root,'package.json'),resolve(target,'package.json'));
 const files={};function scan(dir){for(const name of readdirSync(dir)){const path=resolve(dir,name),entry=lstatSync(path);if(entry.isSymbolicLink())invalid();if(entry.isDirectory())scan(path);else if(!entry.isFile()||name==='build-manifest.json')invalid();else files[relative(target,path)]=digest(readFileSync(path))}}scan(target);
 const manifest={schemaVersion:1,sourceCommit:commit,sourceState:'working-tree',runtime:'Node >=24.22.1 (node:sqlite)',entry:'src/server.mjs',formalSending:false,files};writeFileSync(resolve(target,'build-manifest.json'),JSON.stringify(manifest,null,2)+'\n');validateArtifact(target);return {output:target,manifest};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const result=build({output:process.argv[2]});console.log(JSON.stringify(result.manifest));}
