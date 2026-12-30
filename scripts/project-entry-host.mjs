// 源码专用宿主；发布仍沿用 src/server.mjs 合同。
import {createApp,frozenAssetHashes} from '../src/server.mjs';
import {sourceDigest} from './project-entry.mjs';
import {dirname,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {watch} from 'node:fs';

// Read only the launcher's existing manifest scope. Two equal samples coalesce multi-file saves.
function watchSource(config,idle){
 let candidate,launching=false,retryAt=0,delay=3000;
 // Filesystem events are hints. Periodic rechecks also cover atomic directory replacements.
 let dirty=true,nextAudit=0;
 const watchers=[];
 for(const name of ['src','public','scripts','package.json']){
  try{
   const handle=watch(resolve(config.componentRoot,name),{recursive:name!=='package.json',persistent:false},()=>{dirty=true});
   handle.on('error',()=>{dirty=true;handle.close()});
   watchers.push(handle);
  }catch{dirty=true}
 }
 const timer=setInterval(()=>{
  if(launching||(!dirty&&candidate===config.sourceDigest&&Date.now()<nextAudit))return;
  dirty=false;nextAudit=Date.now()+30000;
  try{
   const digest=sourceDigest();
   if(candidate!==digest){candidate=digest;retryAt=0;delay=3000;return}
   if(digest===config.sourceDigest||Date.now()<retryAt||!idle())return;
   const child=spawn(process.execPath,[
    resolve(config.componentRoot,'scripts/project-entry.mjs'),'--project-root',config.projectRoot,
    '--state-root',dirname(config.stateDir),'--port',String(config.port)
   ],{stdio:'ignore',detached:true,env:{PATH:process.env.PATH,HOME:process.env.HOME,
    DOMORE_AUTO_UPDATE:JSON.stringify({instanceId:config.instanceId,digest})}});
   launching=true;
   child.on('error',()=>{}); // close also fires after a failed spawn
   child.once('close',()=>{
    launching=false;retryAt=Date.now()+delay;delay=Math.min(60000,delay*2);
   });
   child.unref();
  }catch{candidate=undefined} // incomplete checkout, retry once files are stable
 },2000);
 timer.unref();
 return ()=>{clearInterval(timer);for(const handle of watchers)handle.close()};
}

let app;
try{
 const config=JSON.parse(process.env.DOMORE_ENTRY_CONFIG);delete process.env.DOMORE_ENTRY_CONFIG;
 if(config.sourceDigest!==sourceDigest())throw Error('SOURCE_CHANGED');
 app=createApp({dataPath:resolve(config.stateDir,'state.sqlite'),projectId:config.projectId,projectRoot:config.projectRoot,port:config.port,entryInstanceId:config.instanceId});
 let active=0,holdUntil=0,stopping=false,replacementDigest;
 const workflows=new Map();
 function idle(){
  if(stopping||active||Date.now()<holdUntil)return false;
  for(const [id,until] of workflows){
   if(until<=Date.now())workflows.delete(id);
  }
  return !workflows.size&&app.restartIdle();
 }
 app.server.removeListener('request',app.handle);
 app.server.on('request',async(req,res)=>{
  if(stopping){res.writeHead(503,{'connection':'close'});res.end();return}
  if(req.url!=='/__project-entry'){
   const write=req.method==='POST';
   if(req.url.split('?')[0]==='/')res.setHeader('server-timing',`entry;desc="${config.instanceId}"`);
   active++;
   try{
    // Await the handler even if the client disconnects while a write is still executing.
    await app.handle(req,res);
   }finally{
    if(write)holdUntil=Date.now()+5000;
    active--;
   }
   return;
  }
  const origin=`http://127.0.0.1:${config.port}`;
  res.setHeader('content-security-policy',"default-src 'none'; frame-ancestors 'none'");res.setHeader('x-content-type-options','nosniff');res.setHeader('cache-control','no-store');
  if(req.method!=='GET'||req.headers.host!==new URL(origin).host||(req.headers.origin&&req.headers.origin!==origin)){res.writeHead(403);res.end();return}
  // One lease spans preflight, capture, readback, generation and final readback.
  // Version polls renew it. Expiry only releases abandoned browser operations.
  const operation=req.headers['x-entry-operation'],write=req.headers['x-entry-write']==='1';
  if(write)holdUntil=Date.now()+5000;
  if(req.headers['x-entry-finished'])workflows.delete(req.headers['x-entry-finished']);
  if(typeof operation==='string'&&/^[a-f0-9-]{36}$/.test(operation)&&(write||workflows.has(operation))){
   workflows.set(operation,Date.now()+120000);
  }
  const identity={instanceId:config.instanceId,pid:process.pid,projectId:config.projectId,projectRoot:config.projectRoot,sourceDigest:config.sourceDigest};
  // A foreground probe must never arm a shutdown. Only replacement requests do that.
  const replace=req.headers['x-entry-replace']===config.instanceId;
  if(replace||req.headers['x-entry-check']===config.instanceId){
   try{identity.replacementReady=idle()}catch{res.writeHead(503);res.end();return}
   identity.assets=frozenAssetHashes;
   if(replace&&identity.replacementReady)replacementDigest=req.headers['x-entry-digest'];
  }
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(identity));
 });
 await Promise.race([app.listen(),new Promise((_,reject)=>app.server.once('error',reject))]);
 const stopWatching=watchSource(config,idle);
 function shutdown(){
  if(stopping)return;
  if(replacementDigest){
   const digest=replacementDigest;
   replacementDigest=undefined;
   try{if(digest!==sourceDigest()||!idle())return}catch{return}
  }
  stopping=true;
  stopWatching();
  void app.close().then(()=>process.exit(0));
 }
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,shutdown);
}catch{console.error('渠道运营服务未能启动，请核实本机服务与私有数据目录。');if(app){try{app.store.close()}catch{}}process.exitCode=1}
