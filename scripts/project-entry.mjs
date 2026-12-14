import {mkdirSync,readFileSync,writeFileSync,renameSync,readdirSync,lstatSync,realpathSync,existsSync,statSync,openSync,closeSync} from 'node:fs';
import {resolve,dirname,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {homedir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import {execFileSync,spawn} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {publicAssets} from '../src/config.mjs';

const componentRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const hostScript=resolve(componentRoot,'scripts/project-entry-host.mjs');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=code=>{const error=new Error(code);error.code=code;throw error};
export const publicPaths=Object.freeze(publicAssets.map(asset=>asset.path));
export function sourceDigest(root=componentRoot){
 const hashes=[];
 function scan(path){for(const name of readdirSync(path).sort()){const file=resolve(path,name),info=lstatSync(file);if(info.isSymbolicLink())fail('SOURCE_INVALID');if(info.isDirectory())scan(file);else if(info.isFile())hashes.push([relative(root,file),hash(readFileSync(file))]);else fail('SOURCE_INVALID')}}
 for(const name of ['src','public'])scan(resolve(root,name));
 for(const name of ['package.json','scripts/project-entry.mjs','scripts/project-entry-host.mjs'])hashes.push([name,hash(readFileSync(resolve(root,name)))]);
 return hash(JSON.stringify(hashes));
}
export function entryConfig(argv){
 const values={};for(let i=0;i<argv.length;i+=2){if(!['--project-root','--state-root','--port'].includes(argv[i])||!argv[i+1]||Object.hasOwn(values,argv[i]))fail('ARGUMENT_INVALID');values[argv[i]]=argv[i+1]}
 if(!values['--project-root'])fail('PROJECT_REQUIRED');
 const projectRoot=realpathSync(values['--project-root']);
 const descriptor=JSON.parse(readFileSync(resolve(projectRoot,'.mah-project/project.json'),'utf8'));
 const projectId=descriptor.project_id,app=descriptor.components?.filter(x=>x.component_id==='app');
 if(typeof projectId!=='string'||!/^[-a-zA-Z0-9_]{1,200}$/.test(projectId)||app?.length!==1||typeof app[0].path!=='string'||realpathSync(resolve(projectRoot,app[0].path))!==componentRoot)fail('PROJECT_INVALID');
 const defaultPort=4400+Number.parseInt(hash(projectId).slice(0,8),16)%10000;
 const port=values['--port']?Number(values['--port']):defaultPort;if(!Number.isInteger(port)||port<1024||port>65535)fail('PORT_INVALID');
 const stateRoot=resolve(values['--state-root']??resolve(homedir(),'.domore-submission/project-services')),stateDir=resolve(stateRoot,projectId);
 // 运行资料不得写入仓库或跟随链接私有目录。
 let nearest=stateDir;while(!existsSync(nearest))nearest=dirname(nearest);
 let ancestor=realpathSync(nearest);while(true){if(existsSync(resolve(ancestor,'.git'))||ancestor===projectRoot||ancestor===componentRoot)fail('STATE_LOCATION');const parent=dirname(ancestor);if(parent===ancestor)break;ancestor=parent}
 mkdirSync(stateDir,{recursive:true,mode:0o700});
 if(lstatSync(stateDir).isSymbolicLink()||realpathSync(stateDir)!==stateDir||(statSync(stateDir).mode&0o077)!==0)fail('STATE_LOCATION');
 for(const file of ['coordination.sqlite','service.json','service.log','state.sqlite'])if(existsSync(resolve(stateDir,file))&&(!lstatSync(resolve(stateDir,file)).isFile()||lstatSync(resolve(stateDir,file)).isSymbolicLink()))fail('STATE_LOCATION');
 return {projectRoot,projectId,componentRoot,stateDir,port,sourceDigest:sourceDigest(),url:`http://127.0.0.1:${port}/?${new URLSearchParams({projectId})}`};
}
export function writeRegistry(config,record){const target=resolve(config.stateDir,'service.json'),temp=target+'.'+randomUUID();writeFileSync(temp,JSON.stringify(record)+'\n',{mode:0o600,flag:'wx'});renameSync(temp,target)}
export function readRegistry(config){try{return JSON.parse(readFileSync(resolve(config.stateDir,'service.json'),'utf8'))}catch(error){if(error.code==='ENOENT')return null;fail('STATE_INVALID')}}
const alive=pid=>{if(!Number.isSafeInteger(pid)||pid<=0)return false;try{process.kill(pid,0);return true}catch(error){return error.code!=='ESRCH'}};
async function get(url){return fetch(url,{signal:AbortSignal.timeout(1500),redirect:'error'})}
async function serviceIdentity(config,record){
 let response;try{response=await get(`http://127.0.0.1:${config.port}/__project-entry`)}catch{return null}
 if(!response.ok)fail('PORT_CONFLICT');let identity;try{identity=await response.json()}catch{fail('PORT_CONFLICT')}
 if(!identity||typeof identity!=='object'||!record||typeof record!=='object'||record.schemaVersion!==1||record.port!==config.port)fail('SERVICE_MISMATCH');
 if(typeof identity.instanceId!=='string'||!identity.instanceId||identity.instanceId!==record.instanceId||!Number.isSafeInteger(identity.pid)||identity.pid<=0||identity.pid!==record.pid)fail('SERVICE_MISMATCH');
 for(const key of ['projectId','projectRoot'])if(identity[key]!==config[key]||record[key]!==config[key])fail('SERVICE_MISMATCH');
 if(typeof identity.sourceDigest!=='string'||!/^[0-9a-f]{64}$/.test(identity.sourceDigest)||identity.sourceDigest!==record.sourceDigest)fail('SERVICE_MISMATCH');
 return identity;
}

// HTTP 身份可以被仿造。只有系统也确认是本项目持有原库的监听进程，才允许发信号。
function verifyOwner(config,pid){
 const lsof=process.platform==='darwin'?'/usr/sbin/lsof':'/usr/bin/lsof';
 const run=(file,args)=>execFileSync(file,args,{encoding:'utf8',timeout:1500,stdio:['ignore','pipe','ignore']}).trim();
 try{
  const id=String(pid);
  const command=run('/bin/ps',['-ww','-p',id,'-o','uid=,command=']);
  const listener=run(lsof,['-nP','-a','-p',id,'-iTCP:'+config.port,'-sTCP:LISTEN','-Fn']);
  const database=run(lsof,['-nP','-a','-p',id,'-Fp',resolve(config.stateDir,'state.sqlite')]);
  if(command!==process.getuid()+' '+process.execPath+' '+hostScript||
     !listener.split('\n').includes('n127.0.0.1:'+config.port)||
     !database.split('\n').includes('p'+id))fail('OWNER_UNVERIFIED');
 }catch{fail('OWNER_UNVERIFIED')}
}

async function channelState(config){
 const response=await get(`http://127.0.0.1:${config.port}/api/channel-state`);
 const data=await response.json();
 if(!response.ok||data.projectId!==config.projectId||data.formalEnabled!==false)fail('SERVICE_MISMATCH');
 return data;
}

async function stopOutdated(config,record){
 verifyOwner(config,record.pid);
 const state=await channelState(config);
 if(state.runControl?.executionOwned!==false)fail('OWNER_UNVERIFIED');
 const current=readRegistry(config);
 if(!current||current.instanceId!==record.instanceId||current.pid!==record.pid||
    current.sourceDigest!==record.sourceDigest)fail('SERVICE_MISMATCH');
 if(!await serviceIdentity(config,current))fail('OWNER_UNVERIFIED');
 if(sourceDigest()!==config.sourceDigest)fail('SOURCE_CHANGED');
 verifyOwner(config,current.pid);
 try{process.kill(current.pid,'SIGTERM')}catch{fail('OWNER_UNVERIFIED')}
 const deadline=Date.now()+5000;
 while(alive(current.pid)){
  if(Date.now()>=deadline)fail('OWNER_UNVERIFIED');
  await new Promise(done=>setTimeout(done,50));
 }
 await new Promise((done,reject)=>{
  const probe=createServer();
  probe.once('error',()=>reject(Object.assign(new Error('PORT_CONFLICT'),{code:'PORT_CONFLICT'})));
  probe.listen(config.port,'127.0.0.1',()=>probe.close(done));
 });
}

export async function inspectService(config,record){
 const identity=await serviceIdentity(config,record);
 if(!identity)return null;
 if(identity.sourceDigest!==config.sourceDigest)fail('SERVICE_MISMATCH');
 return checkReady(config,identity);
}

async function checkReady(config,identity){
 for(const {path,file} of publicAssets){const resource=await get(`http://127.0.0.1:${config.port}${path}`);if(!resource.ok||!resource.headers.get('content-security-policy')?.includes("frame-ancestors 'none'")||hash(Buffer.from(await resource.arrayBuffer()))!==hash(readFileSync(resolve(componentRoot,'public',file))))fail('RESOURCE_NOT_READY')}
 await channelState(config);
 if(sourceDigest()!==config.sourceDigest)fail('SOURCE_CHANGED');
 return {instanceId:identity.instanceId,pid:identity.pid,projectId:config.projectId,projectRoot:config.projectRoot,sourceDigest:config.sourceDigest,port:config.port,url:config.url};
}
export async function prepare(config){
 const lock=new DatabaseSync(resolve(config.stateDir,'coordination.sqlite'));lock.exec('PRAGMA busy_timeout=25000');
 try{
  lock.exec('BEGIN EXCLUSIVE');
  if(sourceDigest()!==config.sourceDigest)fail('SOURCE_CHANGED');
  const previous=readRegistry(config);
  const identity=await serviceIdentity(config,previous);
  if(identity){
   if(identity.sourceDigest===config.sourceDigest)return {...await checkReady(config,identity),state:'reused'};
   await stopOutdated(config,previous);
   if(sourceDigest()!==config.sourceDigest)fail('SOURCE_CHANGED');
  }
  // 即使超时，也不移除或终止仍存活而未核实的持有者。
  if(previous&&alive(previous.pid))fail('OWNER_UNVERIFIED');
  const record={schemaVersion:1,projectId:config.projectId,projectRoot:config.projectRoot,sourceDigest:config.sourceDigest,port:config.port,instanceId:randomUUID(),pid:null};
  const log=openSync(resolve(config.stateDir,'service.log'),'a',0o600);
  let child;try{child=spawn(process.execPath,[hostScript],{detached:true,stdio:['ignore',log,log],env:{PATH:process.env.PATH,HOME:homedir(),DOMORE_ENTRY_CONFIG:JSON.stringify({...config,...record})}})}finally{closeSync(log)}
  let spawnError=false;child.on('error',()=>{spawnError=true});record.pid=child.pid??null;
  writeRegistry(config,record);child.unref();
  const deadline=Date.now()+12000;
  while(Date.now()<deadline){if(spawnError||child.exitCode!==null||child.signalCode!==null)fail('START_FAILED');const started=await inspectService(config,record);if(started)return {...started,state:'started'};await new Promise(r=>setTimeout(r,100))}
  fail('START_TIMEOUT');
 }finally{if(lock.isTransaction)lock.exec('ROLLBACK');lock.close()}
}
if(import.meta.main){try{console.log(JSON.stringify(await prepare(entryConfig(process.argv.slice(2)))))}catch(error){console.error(JSON.stringify({code:error.code??'PREPARE_FAILED',message:'渠道运营暂时无法准备。请核实本机服务与项目环境后重试。'}));process.exitCode=1}}
