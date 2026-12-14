// 源码专用宿主；发布仍沿用 src/server.mjs 合同。
import {createApp} from '../src/server.mjs';
import {sourceDigest} from './project-entry.mjs';
import {resolve} from 'node:path';

let app;
try{
 const config=JSON.parse(process.env.DOMORE_ENTRY_CONFIG);delete process.env.DOMORE_ENTRY_CONFIG;
 if(config.sourceDigest!==sourceDigest())throw Error('SOURCE_CHANGED');
 app=createApp({dataPath:resolve(config.stateDir,'state.sqlite'),projectId:config.projectId,port:config.port});
 const handlers=app.server.listeners('request');app.server.removeAllListeners('request');
 app.server.on('request',(req,res)=>{
  if(req.url!=='/__project-entry'){for(const handler of handlers)handler.call(app.server,req,res);return}
  const origin=`http://127.0.0.1:${config.port}`;
  res.setHeader('content-security-policy',"default-src 'none'; frame-ancestors 'none'");res.setHeader('x-content-type-options','nosniff');res.setHeader('cache-control','no-store');
  if(req.method!=='GET'||req.headers.host!==new URL(origin).host||(req.headers.origin&&req.headers.origin!==origin)){res.writeHead(403);res.end();return}
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({instanceId:config.instanceId,pid:process.pid,projectId:config.projectId,projectRoot:config.projectRoot,sourceDigest:config.sourceDigest}));
 });
 await Promise.race([app.listen(),new Promise((_,reject)=>app.server.once('error',reject))]);
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close().then(()=>process.exit(0)));
}catch{console.error('渠道运营服务未能启动，请核实本机服务与私有数据目录。');if(app){try{app.store.close()}catch{}}process.exitCode=1}
