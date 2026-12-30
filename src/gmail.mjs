import {createServer} from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdtempSync,chmodSync,rmSync,readFileSync,writeFileSync,mkdirSync,lstatSync,renameSync,existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fail} from './config.mjs';

const scopes=['https://www.googleapis.com/auth/gmail.send','https://www.googleapis.com/auth/gmail.readonly'];
const digest=value=>createHash('sha256').update(value).digest('hex');
const denied=()=>fail('GMAIL_AUTH_REQUIRED','请重新连接 Gmail 账号。',409);
const unavailable=()=>fail('GMAIL_UNAVAILABLE','暂时无法访问 Gmail，请稍后重试。',502);
// Return only a local, allowlisted reason. Provider bodies may contain account data.
const guidance={
 token_exchange:'无法换取 Google 令牌。请检查网络后重新连接。',
 client_rejected:'Google 拒绝了客户端配置。请重新导入当前项目的桌面应用 JSON。',
 grant_expired:'授权码已失效。请重新连接，只使用新打开的授权页。',
 scope_missing:'未获得完整权限。请重新连接，同时允许读取和发送 Gmail 邮件。',
 api_disabled:'请在创建该桌面客户端的 Google Cloud 项目中启用 Gmail API，再重新连接。',
 profile_denied:'Google 拒绝读取邮箱资料。请核对 Gmail 权限和账号访问限制。',
 profile_failed:'未能读取 Gmail 邮箱资料。请检查网络和 Gmail 服务后重试。',
 refresh_missing:'Google 未返回离线授权。请重新连接并确认授权。',
 keychain_failed:'未能保存授权。请允许本机钥匙串访问后重新连接。',
 save_failed:'未能保存连接状态。请检查本机数据目录后重新连接。'
};
async function rejectProvider(response,tokenRequest){
 const data=await response.json().catch(()=>null);
 let reason;
 if(tokenRequest){
  if(['invalid_client','unauthorized_client'].includes(data?.error))reason='client_rejected';
  if(data?.error==='invalid_grant')reason='grant_expired';
 }else if(response.status===401||response.status===403){
  const error=data?.error;
  const reasons=[error?.details,error?.errors].flatMap(items=>Array.isArray(items)?items.map(item=>item?.reason):[]);
  reason=reasons.some(r=>r==='SERVICE_DISABLED'||r==='accessNotConfigured')?'api_disabled':
   reasons.some(r=>r==='ACCESS_TOKEN_SCOPE_INSUFFICIENT'||r==='insufficientPermissions')?'scope_missing':'profile_denied';
 }
 try{denied()}catch(error){error.gmailReason=reason;throw error}
}
let helperPromise;
function processResult(command,args,input,max=131072){
 return new Promise((resolve,reject)=>{
  const process=spawn(command,args,{stdio:['pipe','pipe','ignore']});
  const chunks=[];let size=0;
  const timer=setTimeout(()=>{process.kill();reject(Error('timeout'))},120000);
  process.stdout.on('data',chunk=>{size+=chunk.length;if(size>max){process.kill();reject(Error('size'))}else chunks.push(chunk)});
  process.once('error',()=>{clearTimeout(timer);reject(Error('unavailable'))});
  process.once('close',code=>{clearTimeout(timer);if(code!==0)reject(Error('failed'));else resolve(Buffer.concat(chunks).toString('utf8'))});
  process.stdin.on('error',()=>{});process.stdin.end(input);
 });
}
const localErrors={
 GMAIL_HELPER_BUILD:'无法编译钥匙串助手，请检查 Apple 开发工具和本机缓存目录。',
 GMAIL_HELPER_EXEC:'钥匙串助手启动失败，请检查本机应用权限。',
 GMAIL_HELPER_TIMEOUT:'等待钥匙串操作超时。请留意系统确认窗口。',
 GMAIL_KEYCHAIN_CANCELLED:'已取消钥匙串访问，请重新连接并核对系统提示。',
 GMAIL_KEYCHAIN_LOCKED:'钥匙串不可用，请解锁登录钥匙串并允许交互。',
 GMAIL_KEYCHAIN_DENIED:'钥匙串拒绝访问，请核对系统权限。',
 GMAIL_KEYCHAIN_UNAVAILABLE:'无法读取或保存钥匙串项目，请检查系统钥匙串。',
 GMAIL_CALLBACK_UNAVAILABLE:'无法启动本机授权回调，请稍后重试。',
 GMAIL_BROWSER_UNAVAILABLE:'无法打开系统默认浏览器，请检查浏览器设置。',
 GMAIL_AUTH_REQUIRED:'找不到客户端配置，请重新导入桌面应用 JSON。'
};
function privateEntry(path,directory){
 const stat=lstatSync(path);
 if(stat.uid!==process.getuid()||(stat.mode&0o077)!==0||!(directory?stat.isDirectory():stat.isFile()))throw Error('unsafe helper location');
}
async function prepareHelper(){
 if(process.platform!=='darwin')throw Error('platform');
 const source=fileURLToPath(new URL('./keychain-helper.swift',import.meta.url));
 const root=join(homedir(),'Library','Caches','ReachBot-Gmail');
 mkdirSync(root,{recursive:true,mode:0o700});privateEntry(root,true);
 const target=join(root,process.arch+'-'+digest(readFileSync(source)));
 // Publish an entire private build atomically so concurrent services share one executable.
 if(!existsSync(target)){
  const work=mkdtempSync(join(root,'build-'));
  try{
   const ready=join(work,'ready');mkdirSync(ready,{mode:0o700});
   const binary=join(ready,'keychain-helper');
   await processResult('/usr/bin/xcrun',['swiftc',source,'-module-cache-path',join(work,'modules'),'-o',binary],'');
   chmodSync(binary,0o700);
   writeFileSync(join(ready,'sha256'),digest(readFileSync(binary)),{mode:0o600});
   try{renameSync(ready,target)}catch(error){if(!existsSync(target))throw error}
  }finally{rmSync(work,{recursive:true,force:true})}
 }
 privateEntry(target,true);
 const binary=join(target,'keychain-helper'),checksum=join(target,'sha256');
 privateEntry(binary,false);privateEntry(checksum,false);
 if(digest(readFileSync(binary))!==readFileSync(checksum,'utf8'))throw Error('helper changed');
 return binary;
}
async function native(request){
 let binary,response;
 try{binary=await (helperPromise??=prepareHelper())}
 catch{helperPromise=null;fail('GMAIL_HELPER_BUILD',localErrors.GMAIL_HELPER_BUILD,503)}
 try{response=JSON.parse(await processResult(binary,[],JSON.stringify(request)))}
 catch(error){
  helperPromise=null;
  const code=error.message==='timeout'?'GMAIL_HELPER_TIMEOUT':'GMAIL_HELPER_EXEC';
  fail(code,localErrors[code],503);
 }
 if(!response.ok){
  const code=['cancelled','locked','denied'].includes(response.reason)?'GMAIL_KEYCHAIN_'+response.reason.toUpperCase():'GMAIL_KEYCHAIN_UNAVAILABLE';
  fail(code,localErrors[code],503);
 }
 return response;
}
function keychain(account){return {
 read:async()=>{const response=await native({operation:'read',account});return response.missing?null:JSON.parse(response.value)},
 write:async value=>{await native({operation:'write',account,value:JSON.stringify(value)})},
 remove:async()=>{await native({operation:'remove',account})}
}}
export function initGmail(db){
 db.exec('CREATE TABLE IF NOT EXISTS gmail_connection(id INTEGER PRIMARY KEY CHECK(id=1),configured INTEGER NOT NULL,connected INTEGER NOT NULL,account_digest TEXT,account_email TEXT)');
 if(!db.prepare('PRAGMA table_info(gmail_connection)').all().some(col=>col.name==='account_email'))db.exec('ALTER TABLE gmail_connection ADD COLUMN account_email TEXT');
 db.exec('INSERT OR IGNORE INTO gmail_connection(id,configured,connected,account_digest,account_email) VALUES(1,0,0,NULL,NULL)');
}
function clientConfig(input){
 let value=input;
 try{if(typeof value==='string')value=JSON.parse(value)}catch{value=null}
 const c=value?.installed;
 if(!c||typeof c.client_id!=='string'||!c.client_id.endsWith('.apps.googleusercontent.com')||c.client_id.length>500||typeof c.client_secret!=='string'||!c.client_secret||c.client_secret.length>500||c.auth_uri!=='https://accounts.google.com/o/oauth2/auth'||c.token_uri!=='https://oauth2.googleapis.com/token')fail('GMAIL_CLIENT_INVALID','请选择 Google 下载的桌面应用 OAuth 客户端 JSON 文件。');
 return {clientId:c.client_id,clientSecret:c.client_secret};
}
export class Gmail {
 constructor(store,{fetch:fetcher=globalThis.fetch,vault,openBrowser,clock=()=>Date.now(),timeoutMs=180000}={}){
  this.store=store;this.db=store.db;this.fetch=fetcher;this.clock=clock;
  this.vault=vault??keychain(digest(store.projectId+'\0'+String(store.db.location())));
  this.openBrowser=openBrowser??(url=>native({operation:'open',url}));
  this.secretWrite=Promise.resolve();
  this.starting=false;this.timeoutMs=timeoutMs;this.pending=null;this.exchanging=false;this.error=null;this.access=null;this.credentialRead=null;this.keychainBlocked=null;this.generation=0;
 }
 state(){const row=this.db.prepare('SELECT configured,connected FROM gmail_connection WHERE id=1').get();return {configured:Boolean(row.configured),connected:Boolean(row.connected),authorizing:Boolean(this.starting||this.pending||this.exchanging),error:this.error}}
 connectedAccount(){
  const row=this.db.prepare('SELECT connected,account_email FROM gmail_connection WHERE id=1').get();
  if(!row?.connected)return null;
  return row.account_email||null;
 }
 retryKeychain(){this.keychainBlocked=null;if(/^GMAIL_(KEYCHAIN|HELPER)_/.test(this.error??''))this.error=null;}
 blockKeychain(error,generation){
  if(generation!==this.generation)return;
  this.keychainBlocked=error;this.error=error.code;this.access=null;
  this.onKeychainBlocked?.(error.code);
 }
 async saveCredentials(value,generation=this.generation){
  const work=this.secretWrite.catch(()=>{}).then(async()=>{
   if(generation!==this.generation)denied();
   try{await this.vault.write(value)}
   catch(error){if(/^GMAIL_(KEYCHAIN|HELPER)_/.test(error?.code??''))this.blockKeychain(error,generation);throw error}
   if(generation!==this.generation)denied();
  });
  this.secretWrite=work.catch(()=>{});
  await work;
 }
 async configure(input){
  const config=clientConfig(input);this.close();this.generation++;this.retryKeychain();
  await this.saveCredentials({config});this.access=null;this.credentialRead=null;this.keychainBlocked=null;this.error=null;
  this.db.prepare('UPDATE gmail_connection SET configured=1,connected=0,account_digest=NULL,account_email=NULL WHERE id=1').run();
  return this.state();
 }
 async credentials(){
  if(this.keychainBlocked)throw this.keychainBlocked;
  const generation=this.generation;
  if(this.credentialRead?.generation===generation)return this.credentialRead.work;
  const work=(async()=>{
   let value;
   try{
    await this.secretWrite;
    if(generation!==this.generation)denied();
    value=await this.vault.read();
   }catch(cause){
    if(generation!==this.generation)denied();
    let error=cause;
    if(!/^GMAIL_(KEYCHAIN|HELPER)_/.test(error?.code??'')){
     try{fail('GMAIL_KEYCHAIN_UNAVAILABLE',localErrors.GMAIL_KEYCHAIN_UNAVAILABLE,503)}catch(normalized){error=normalized}
    }
    this.blockKeychain(error,generation);throw error;
   }
   if(generation!==this.generation)denied();
   if(!value?.config){this.db.prepare('UPDATE gmail_connection SET configured=0,connected=0 WHERE id=1').run();denied()}
   return value;
  })();
  this.credentialRead={generation,work};
  try{return await work}finally{if(this.credentialRead?.work===work)this.credentialRead=null}
 }
 async response(url,options={}){
  let response;
  try{response=await this.fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)})}catch{unavailable()}
  if(!response.ok){if([401,403].includes(response.status)){this.access=null;this.db.prepare('UPDATE gmail_connection SET connected=0 WHERE id=1').run();await rejectProvider(response,false)}unavailable()}
  try{const text=await response.text();if(text.length>24_000_000)unavailable();return JSON.parse(text)}catch{unavailable()}
 }
 async token(value,grant){
  let response;
  try{response=await this.fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:value.config.clientId,client_secret:value.config.clientSecret,...grant})})}catch{unavailable()}
  if(!response.ok){if(response.status>=500||response.status===429)unavailable();this.access=null;this.db.prepare('UPDATE gmail_connection SET connected=0 WHERE id=1').run();await rejectProvider(response,true)}
  let result;try{result=JSON.parse(await response.text())}catch{unavailable()}
  if(typeof result.access_token!=='string'||!result.access_token||!Number.isFinite(Number(result.expires_in)))denied();
  return result;
 }
 async connect(){
  if(this.starting||this.pending||this.exchanging)fail('ACTION_BUSY','Gmail 授权正在进行，请在浏览器完成或稍后重试。',409);
  const generation=++this.generation;this.retryKeychain();
  this.starting=true;this.error=null;
  try{await this.startAuthorization(generation)}
  catch(error){
   if(generation===this.generation)this.error=Object.hasOwn(localErrors,error.code)?error.code:'GMAIL_KEYCHAIN_UNAVAILABLE';
   throw error;
  }finally{if(generation===this.generation)this.starting=false}
  return this.state();
 }
 async startAuthorization(generation){
  const value=await this.credentials();
  if(generation!==this.generation)denied();
  this.access=null;
  this.db.prepare('UPDATE gmail_connection SET connected=0 WHERE id=1').run();
  const verifier=randomBytes(32).toString('base64url'),state=randomBytes(32).toString('base64url');
  const listener=createServer(async(req,res)=>{
   const reply=(status,text)=>{res.writeHead(status,{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'; frame-ancestors 'none'",'referrer-policy':'no-referrer'});res.end(text)};
   const pending=this.pending;
   if(!pending||pending.server!==listener||req.method!=='GET'||req.headers.host!==`127.0.0.1:${listener.address()?.port}`||req.headers.origin){reply(403,'授权请求无效。');return}
   let params;try{const u=new URL(req.url,'http://127.0.0.1');if(u.pathname!=='/oauth/callback')throw Error();params=u.searchParams}catch{reply(404,'页面不存在。');return}
   if(params.get('state')!==state||params.getAll('state').length!==1){reply(403,'授权请求已失效。');return}
   clearTimeout(pending.timer);this.pending=null;listener.close();
   if(params.has('error')||!params.get('code')||params.getAll('code').length!==1){this.error='cancelled';reply(400,'Gmail 授权已取消，可返回工作台重新连接。');return}
   this.exchanging=true;
   let stage='token_exchange';
   try{
    const token=await this.token(value,{code:params.get('code'),code_verifier:verifier,redirect_uri:pending.redirectUri,grant_type:'authorization_code'});
    stage='scope_missing';
    if(token.scope!==undefined&&typeof token.scope!=='string')denied();
    if(token.scope!==undefined&&!scopes.every(scope=>token.scope.split(' ').includes(scope)))denied();
    stage='profile_failed';
    const profile=await this.response('https://gmail.googleapis.com/gmail/v1/users/me/profile',{headers:{authorization:'Bearer '+token.access_token}});
    if(typeof profile.emailAddress!=='string'||!profile.emailAddress.includes('@'))denied();
    if(generation!==this.generation)throw Error('stale');
    const refreshToken=token.refresh_token??(value.email===profile.emailAddress?value.refreshToken:null);
    stage='refresh_missing';
    if(!refreshToken)denied();
    stage='keychain_failed';
    await this.saveCredentials({config:value.config,refreshToken,email:profile.emailAddress},generation);
    if(generation!==this.generation){this.access=null;throw Error('stale')}
    stage='save_failed';
    this.access={token:token.access_token,expires:this.clock()+Number(token.expires_in)*1000,email:profile.emailAddress};

    this.db.prepare('UPDATE gmail_connection SET connected=1,account_digest=?,account_email=? WHERE id=1').run(digest(profile.emailAddress.toLowerCase()),profile.emailAddress);this.error=null;
    try{this.onConnected?.(profile.emailAddress)}catch{}
    reply(200,'Gmail 已连接。请返回工作台刷新状态，发送前仍需确认。');
   }catch(error){
    if(generation!==this.generation){reply(400,'本次授权已失效，请返回工作台。');return}
    this.error=Object.hasOwn(guidance,error?.gmailReason)?error.gmailReason:stage;
    reply(400,'Gmail 授权未完成。'+guidance[this.error]);
   }
   finally{if(generation===this.generation)this.exchanging=false}
  });
  try{await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve)})}catch{listener.close();fail('GMAIL_CALLBACK_UNAVAILABLE','无法启动本机授权，请稍后重试。',503)}
  if(generation!==this.generation){listener.close();denied()}
  const redirectUri=`http://127.0.0.1:${listener.address().port}/oauth/callback`;
  const timer=setTimeout(()=>{if(this.pending?.server===listener){this.pending=null;this.error='authorization_expired';listener.close()}},this.timeoutMs);timer.unref();
  this.pending={server:listener,timer,redirectUri};
  const query=new URLSearchParams({client_id:value.config.clientId,redirect_uri:redirectUri,response_type:'code',scope:scopes.join(' '),state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',access_type:'offline',prompt:'consent select_account'});
  try{await this.openBrowser('https://accounts.google.com/o/oauth2/v2/auth?'+query)}catch{if(generation===this.generation){this.close();this.error='GMAIL_BROWSER_UNAVAILABLE'}fail('GMAIL_BROWSER_UNAVAILABLE','无法打开授权浏览器，请确认系统默认浏览器可用。',503)}
  return this.state();
 }
 async authorized(){
  const generation=this.generation;
  if(this.authorizingAccess?.generation===generation)return this.authorizingAccess.work;
  const work=this.authorizedWork();
  this.authorizingAccess={generation,work};
  try{return await work}finally{if(this.authorizingAccess?.work===work)this.authorizingAccess=null}
 }
 async authorizedWork(){
  const generation=this.generation;
  if(this.keychainBlocked)throw this.keychainBlocked;
  if(!this.state().connected)denied();
  const expected=this.db.prepare('SELECT account_digest FROM gmail_connection WHERE id=1').get().account_digest;
  if(!this.access||this.access.expires<=this.clock()+30000){
   const value=await this.credentials();
   if(!value.refreshToken||typeof value.email!=='string'||expected!==digest(value.email.toLowerCase()))denied();
   const token=await this.token(value,{refresh_token:value.refreshToken,grant_type:'refresh_token'});
   if(generation!==this.generation||this.keychainBlocked||!this.state().connected)denied();
   this.access={token:token.access_token,expires:this.clock()+Number(token.expires_in)*1000,email:value.email};
  }
  const access=this.access;
  if(typeof access.email!=='string'||expected!==digest(access.email.toLowerCase()))denied();
  const profile=await this.response('https://gmail.googleapis.com/gmail/v1/users/me/profile',{headers:{authorization:'Bearer '+access.token}});
  if(generation!==this.generation||this.keychainBlocked||!this.state().connected)denied();
  if(profile.emailAddress?.toLowerCase()!==access.email.toLowerCase()){this.db.prepare('UPDATE gmail_connection SET connected=0,account_email=NULL WHERE id=1').run();this.access=null;denied()}
  this.db.prepare('UPDATE gmail_connection SET account_email=? WHERE id=1 AND (account_email IS NULL OR account_email!=?)').run(profile.emailAddress,profile.emailAddress);
  return {token:access.token,email:profile.emailAddress};
 }
 async profile(){return (await this.authorized()).email}
 async api(path,options={}){const {token}=await this.authorized();return this.response('https://gmail.googleapis.com/gmail/v1/users/me/'+path,{...options,headers:{authorization:'Bearer '+token,...options.headers}})}
 async send({raw,threadId,expectedAccount,beforeSend}){
  if(typeof raw!=='string'||raw.length>42_000_000||!/^[A-Za-z0-9_-]+$/.test(raw)||(threadId!==undefined&&!/^[A-Za-z0-9_-]{1,200}$/.test(threadId)))fail('GMAIL_MESSAGE_INVALID','邮件内容无法读取，请重新核对。');
  const generation=this.generation;
  const {token,email}=await this.authorized();
  if(generation!==this.generation||(expectedAccount&&email.toLowerCase()!==expectedAccount.toLowerCase()))denied();
  if(beforeSend)beforeSend();
  const result=await this.response('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({raw,...(threadId?{threadId}:{})})});
  if(typeof result.id!=='string'||typeof result.threadId!=='string')unavailable();return {id:result.id,threadId:result.threadId};
 }
 async thread(id){if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(id))fail('GMAIL_MESSAGE_INVALID','请选择已有邮件线程。');return this.api('threads/'+encodeURIComponent(id)+'?format=full')}
 async find(messageId){
  if(typeof messageId!=='string'||messageId.length>300||!/^<?[^<>\s]+@[^<>\s]+>?$/.test(messageId))fail('GMAIL_MESSAGE_INVALID','邮件标识无法读取。');
  const query=new URLSearchParams({q:'rfc822msgid:'+messageId.replace(/[<>]/g,''),labelIds:'SENT',maxResults:'100'});
  const result=await this.api('messages?'+query);if(result.nextPageToken)unavailable();
  return (result.messages??[]).filter(m=>typeof m.id==='string'&&typeof m.threadId==='string').map(({id,threadId})=>({id,threadId}));
 }
 async disconnect(){
  this.close();this.generation++;this.retryKeychain();this.access=null;this.credentialRead=null;this.keychainBlocked=null;
  this.db.prepare('UPDATE gmail_connection SET connected=0,account_email=NULL WHERE id=1').run();
  const value=await this.credentials();await this.saveCredentials({config:value.config});this.error=null;return this.state();
 }
 close(){this.generation++;this.starting=false;this.exchanging=false;if(this.pending){clearTimeout(this.pending.timer);this.pending.server.close();this.pending=null}}
}
