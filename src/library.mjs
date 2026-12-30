import {lookup as dnsLookup} from 'node:dns/promises';
import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {isIP} from 'node:net';
import {createHash,randomUUID} from 'node:crypto';
import {fail,PublicError} from './config.mjs';
const maxUpload=20*1024*1024;
const maxPage=2*1024*1024;
const badSite=()=>fail('WEBSITE_INVALID','请填写可访问的公开官网地址。');
const badAsset=()=>fail('ASSET_INVALID','请选择不超过 20 MB 的 PNG、JPEG、GIF、WebP、MP4 或 WebM 文件。');

export function publicAddress(address){
 if(isIP(address)===4){
  const [a,b,c]=address.split('.').map(Number);
  return !(a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||
   (a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&(b===168||b===0||b===2||b===88&&c===99))||
   (a===198&&(b===18||b===19||b===51&&c===100))||(a===203&&b===0&&c===113));
 }
 if(isIP(address)===6){
  if(address.includes('.')||address.includes('%'))return false;
  const parts=address.toLowerCase().split('::');
  const left=parts[0]?parts[0].split(':'):[],right=parts[1]?parts[1].split(':'):[];
  const groups=parts.length===1?left:[...left,...Array(8-left.length-right.length).fill('0'),...right];
  const value=groups.reduce((n,group)=>(n<<16n)+BigInt(parseInt(group,16)),0n);
  const prefix=(start,bits)=>value>>BigInt(128-bits)===start>>BigInt(128-bits);
  return prefix(0x20000000000000000000000000000000n,3)&&
   !prefix(0x20010000000000000000000000000000n,23)&&
   !prefix(0x20010db8000000000000000000000000n,32)&&
   !prefix(0x20020000000000000000000000000000n,16)&&
   !prefix(0x3fff0000000000000000000000000000n,20);
 }
 return false;
}
function website(value){
 let url;try{url=new URL(value)}catch{badSite()}
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port||
  !url.hostname.includes('.')||url.hostname.endsWith('.')||isIP(url.hostname.replace(/^\[|\]$/g,''))||
  /\.(localhost|local|internal|test|invalid)$/i.test(url.hostname))badSite();
 url.hash='';return url;
}
function entities(text){
 const names={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
 return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(_,key)=>{
  if(key[0]!=='#')return names[key.toLowerCase()];
  const n=key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
  return Number.isInteger(n)&&n>0&&n<=0x10ffff?String.fromCodePoint(n):'';
 }).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'');
}
function plain(html){return entities(html.replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim()}
const sha=value=>createHash('sha256').update(value).digest('hex');
const uiIconPattern=/^(?:favicon|apple-touch-icon|android-chrome|mstile|mask-icon|safari-pinned-tab|google-play|app-store|play-store|download-on-the-app-store|get-it-on-google-play)(?:[-_.\d]|$)/i;
function discoverMedia(html,base){
 const found=new Map(),clean=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
 for(const tag of clean.matchAll(/<(img|video|source|meta)\b[^>]*>/gi)){
  const name=tag[1].toLowerCase(),attrs={};for(const m of tag[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))attrs[m[1].toLowerCase()]=entities(m[2]??m[3]??m[4]);
  let ref,type;
  if(name==='img'){ref=attrs.src;type='image'}
  else if(name==='video'){ref=attrs.src;type='video'}
  else if(name==='source'&&/^(image|video)\//.test(attrs.type??'')){ref=attrs.src;type=attrs.type.split('/')[0]}
  else if(name==='meta'&&/^og:(image|video)(:url)?$/.test(attrs.property??'')){ref=attrs.content;type=attrs.property.split(':')[1]}
  if(!ref)continue;
  try{const url=website(new URL(ref,base).href);if(new URL(base).protocol==='https:'&&url.protocol!=='https:')continue;
   if(/\.(?:svgz?|ico|avif|bmp|tiff?|mov|mkv)$/i.test(url.pathname))continue;
   const filename=decodeURIComponent(url.pathname.split('/').at(-1)||'website-media').replace(/[\x00-\x1f/\\]/g,'').slice(0,160)||'website-media';
   if(uiIconPattern.test(filename))continue;
   found.set(url.href,{id:sha(url.href),url:url.href,name:filename,type});
  }catch{}
  if(found.size>=40)break;
 }
 return [...found.values()];
}
export function extractPage(html){
 const cleaned=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
 const title=plain(cleaned.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1]??'').slice(0,300);
 let description='';
 for(const tag of cleaned.match(/<meta\b[^>]*>/gi)??[]){
  const attrs={};for(const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))attrs[m[1].toLowerCase()]=m[2]??m[3]??m[4];
  if((attrs.name??attrs.property??'').toLowerCase()==='description'||attrs.property==='og:description'){description=entities(attrs.content??'').slice(0,2000);if(attrs.name==='description')break;}
 }
 const body=cleaned.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i)?.[1]??cleaned;
 const text=plain(body).slice(0,20000);
 if(!text)fail('WEBSITE_FETCH_FAILED','官网暂时没有可提取的文字，请稍后重试。',502);
 return {title,description,text};
}
async function readPage(url,addresses,{deadline,request}={}){
 const address=addresses.find(value=>value.family===4)??addresses[0];
 return new Promise((resolve,reject)=>{
  const client=request??(url.protocol==='https:'?httpsRequest:httpRequest);
  const req=client(url,{method:'GET',agent:false,headers:{accept:'text/html,application/xhtml+xml','accept-encoding':'identity','user-agent':'ReachBot/1.0 website-collection'},lookup:(_host,options,callback)=>{
   if(options?.all)callback(null,[address]);else callback(null,address.address,address.family);
  }},res=>{
   if(res.statusCode>=300&&res.statusCode<400){res.destroy();resolve({redirect:res.headers.location});return;}
   if(res.statusCode!==200||res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'||!/^text\/html\b|^application\/xhtml\+xml\b/i.test(res.headers['content-type']??'')||Number(res.headers['content-length'])>maxPage){res.destroy();reject(Error('response'));return;}
   let size=0,ended=false;const chunks=[];
   res.on('data',chunk=>{size+=chunk.length;if(size>maxPage)res.destroy(Error('size'));else chunks.push(chunk)});
   res.on('aborted',()=>reject(Error('aborted')));
   res.on('close',()=>{if(!ended)reject(Error('incomplete'))});
   res.on('error',reject);res.on('end',()=>{ended=true;resolve({html:Buffer.concat(chunks).toString('utf8')})});
  });
  const timer=setTimeout(()=>req.destroy(Error('timeout')),Math.max(1,deadline-Date.now()));
  req.once('close',()=>clearTimeout(timer));req.once('error',reject);req.end();
 });
}
// A known Fake-IP DNS response can be replaced through one fixed public resolver.
// Every returned address still passes the same public-network policy before use.
function fakeAddress(value){
 if(isIP(value)!==4)return false;
 const [a,b]=value.split('.').map(Number);return a===198&&(b===18||b===19);
}
async function publicDNS(hostname,deadline,request=httpsRequest){
 const url=new URL('https://cloudflare-dns.com/dns-query');
 url.search=new URLSearchParams({name:hostname,type:'A'}).toString();
 return new Promise((resolve,reject)=>{
  const req=request(url,{method:'GET',agent:false,headers:{accept:'application/dns-json'},lookup:(_host,options,callback)=>{
   if(options?.all)callback(null,[{address:'1.1.1.1',family:4}]);else callback(null,'1.1.1.1',4);
  }},res=>{
   if(res.statusCode!==200||!/^application\/(dns-json|json)\b/i.test(res.headers['content-type']??'')){res.destroy();reject(Error('resolver'));return;}
   let size=0,ended=false;const chunks=[];
   res.on('data',chunk=>{size+=chunk.length;if(size>16384)res.destroy(Error('resolver size'));else chunks.push(chunk)});
   res.on('error',reject);res.on('aborted',()=>reject(Error('resolver aborted')));
   res.on('close',()=>{if(!ended)reject(Error('resolver incomplete'))});
   res.on('end',()=>{
    ended=true;
    try{
     const answer=JSON.parse(Buffer.concat(chunks).toString('utf8'));
     const values=answer.Status===0?(answer.Answer??[]).filter(row=>row.type===1).map(row=>row.data):[];
     if(!values.length||values.length>16||values.some(value=>!publicAddress(value)||isIP(value)!==4))throw Error('resolver address');
     resolve([...new Set(values)].map(address=>({address,family:4})));
    }catch(error){reject(error)}
   });
  });
  const timer=setTimeout(()=>req.destroy(Error('resolver timeout')),Math.max(1,deadline-Date.now()));
  req.once('error',reject);req.once('close',()=>clearTimeout(timer));req.end();
 });
}
// Retry only transport failures on public GETs. Each attempt revalidates DNS
// and redirects, and both attempts share the original time budget.
async function readPublic(fetchResource,value,options){
 const budget=Math.min(15000,options.timeoutMs??15000),deadline=Date.now()+budget;
 try{return await fetchResource(value,{...options,timeoutMs:budget})}
 catch(error){
  const remaining=deadline-Date.now();
  if(remaining<500||!['ECONNRESET','EAI_AGAIN','ETIMEDOUT','EPIPE'].includes(error.code))throw error;
  return fetchResource(value,{...options,timeoutMs:remaining});
 }
}
export function collectWebsite(value,options={}){return readPublic(fetchPage,value,options)}
async function fetchPage(value,{lookup=dnsLookup,request,dohRequest,timeoutMs=15000,beforeRequest}={}){
 const initial=website(value),deadline=Date.now()+Math.min(15000,timeoutMs);
 let url=initial;
 for(let count=0;count<4;count++){
  if(Date.now()>=deadline)throw Error('timeout');
  const remaining=Math.max(1,deadline-Date.now());
  let timer;
  let addresses=await Promise.race([lookup(url.hostname,{all:true,verbatim:true}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),remaining)})]).finally(()=>clearTimeout(timer));
  if(addresses.length&&addresses.every(value=>fakeAddress(value.address)))addresses=await publicDNS(url.hostname,deadline,dohRequest);
  if(!addresses.length||addresses.some(a=>!publicAddress(a.address)))badSite();
  beforeRequest?.();
  const response=await readPage(url,addresses,{deadline,request});
  if(response.html!==undefined){const page=extractPage(response.html);return {url:url.href,...page,rawDigest:sha(response.html),contentDigest:sha(JSON.stringify(page)),media:discoverMedia(response.html,url.href),html:response.html};}
  if(!response.redirect)throw Error('redirect');
  const next=website(new URL(response.redirect,url).href);
  if(next.hostname.replace(/^www\./,'')!==initial.hostname.replace(/^www\./,'')||url.protocol==='https:'&&next.protocol!=='https:')badSite();
  url=next;
 }
 throw Error('redirects');
}
async function downloadMedia(value,{lookup=dnsLookup,request,dohRequest,timeoutMs=15000}={}){
 let url=website(value);const initial=url,deadline=Date.now()+Math.min(15000,timeoutMs);
 for(let count=0;count<4;count++){
  let timer;const addresses=await Promise.race([lookup(url.hostname,{all:true,verbatim:true}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),Math.max(1,deadline-Date.now()))})]).finally(()=>clearTimeout(timer));
  const verified=addresses.length&&addresses.every(a=>fakeAddress(a.address))?await publicDNS(url.hostname,deadline,dohRequest):addresses;
  if(!verified.length||verified.some(a=>!publicAddress(a.address)))badAsset();
  const address=verified.find(a=>a.family===4)??verified[0];
  const result=await new Promise((resolve,reject)=>{
   const client=request??(url.protocol==='https:'?httpsRequest:httpRequest);
   const req=client(url,{method:'GET',agent:false,headers:{accept:'image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm','accept-encoding':'identity'},lookup:(_host,opts,cb)=>opts?.all?cb(null,[address]):cb(null,address.address,address.family)},res=>{
    if(res.statusCode>=300&&res.statusCode<400){res.destroy();resolve({redirect:res.headers.location});return;}
    const type=(res.headers['content-type']??'').split(';')[0].toLowerCase();
    if(res.statusCode!==200||!['image/png','image/jpeg','image/gif','image/webp','video/mp4','video/webm'].includes(type)||res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'||Number(res.headers['content-length'])>maxUpload){res.destroy();reject(Error('response'));return;}
    let size=0,ended=false;const chunks=[];res.on('data',chunk=>{size+=chunk.length;if(size>maxUpload)res.destroy(Error('size'));else chunks.push(chunk)});
    res.on('error',reject);res.on('aborted',()=>reject(Error('aborted')));res.on('close',()=>{if(!ended)reject(Error('incomplete'))});res.on('end',()=>{ended=true;resolve({type,bytes:Buffer.concat(chunks)})});
   });
   const timer=setTimeout(()=>req.destroy(Error('timeout')),Math.max(1,deadline-Date.now()));req.once('close',()=>clearTimeout(timer));req.once('error',reject);req.end();
  });
  if(result.bytes)return result;
  if(!result.redirect)badAsset();const next=website(new URL(result.redirect,url).href);
  if(next.hostname!==initial.hostname||url.protocol==='https:'&&next.protocol!=='https:')badAsset();url=next;
 }
 badAsset();
}
export function initLibrary(db){
 db.exec(`CREATE TABLE IF NOT EXISTS website_versions(version INTEGER PRIMARY KEY AUTOINCREMENT, source_url TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,text TEXT NOT NULL,at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS website_details(version INTEGER PRIMARY KEY,raw_digest TEXT NOT NULL,content_digest TEXT NOT NULL,html TEXT NOT NULL,media TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS asset_preferences(asset_id TEXT NOT NULL,snapshot_version INTEGER NOT NULL,role TEXT NOT NULL DEFAULT 'general',preferred INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(asset_id,snapshot_version));
 CREATE TABLE IF NOT EXISTS removed_site_media(url TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS removed_snapshot_assets(version INTEGER NOT NULL REFERENCES material_versions(version),asset_id TEXT NOT NULL,PRIMARY KEY(version,asset_id));
 CREATE TABLE IF NOT EXISTS product_asset_sources(asset_id TEXT NOT NULL,source_version INTEGER NOT NULL,url TEXT NOT NULL,at TEXT NOT NULL,PRIMARY KEY(asset_id,source_version,url));
 CREATE TABLE IF NOT EXISTS website_monitor(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL DEFAULT 0,source_url TEXT NOT NULL DEFAULT '',next_check INTEGER NOT NULL DEFAULT 0,last_check TEXT,error TEXT,lease_until INTEGER NOT NULL DEFAULT 0);
 INSERT OR IGNORE INTO website_monitor(id) VALUES(1);
 CREATE TABLE IF NOT EXISTS product_assets(id TEXT PRIMARY KEY,name TEXT NOT NULL,type TEXT NOT NULL,size INTEGER NOT NULL,at TEXT NOT NULL,digest TEXT UNIQUE NOT NULL,bytes BLOB NOT NULL);`);
}
function actualType(bytes){
 if(bytes.length>=33&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.toString('ascii',12,16)==='IHDR'&&bytes.readUInt32BE(16)>0&&bytes.readUInt32BE(20)>0)return 'image/png';
 if(bytes.length>=16&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes.at(-2)===255&&bytes.at(-1)===217)return 'image/jpeg';
 if(bytes.length>=14&&/^GIF8[79]a$/.test(bytes.toString('ascii',0,6))&&bytes.readUInt16LE(6)>0&&bytes.readUInt16LE(8)>0&&bytes.at(-1)===59)return 'image/gif';
 if(bytes.length>=20&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'&&bytes.readUInt32LE(4)+8===bytes.length)return 'image/webp';
 if(bytes.length>=24&&bytes.toString('ascii',4,8)==='ftyp'&&bytes.readUInt32BE(0)>=16&&bytes.readUInt32BE(0)<=bytes.length&&/^(isom|iso[2-9]|mp4[12]|avc1|M4V )$/.test(bytes.toString('ascii',8,12)))return 'video/mp4';
 if(bytes.length>=20&&bytes.subarray(0,4).equals(Buffer.from([26,69,223,163]))&&bytes.subarray(4,Math.min(bytes.length,1024)).includes(Buffer.from('webm')))return 'video/webm';
 return null;
}
export class Library{
 constructor(store,getProduct,options={}){this.store=store;this.db=store.db;this.getProduct=getProduct;this.options=options;this.clock=options.clock??(()=>new Date());this.collecting=false;}
 progress(){
  let source;
  try{source=website(this.getProduct().siteUrl).href}catch{return {sourceVersion:null,revision:0}}
  return this.db.prepare(`SELECT
   (SELECT max(version) FROM website_versions WHERE source_url=?) AS sourceVersion,
   COALESCE((SELECT max(b.id) FROM product_briefs b JOIN website_versions v ON v.version=b.source_version WHERE v.source_url=?),0) AS revision`).get(source,source);
 }
 state(){return this.store.readTransaction(()=>{
  const product=this.getProduct();let source;try{source=website(product.siteUrl).href}catch{return {site:null,monitor:this.monitorState(),media:[],history:this.db.prepare('SELECT url,title,at,version FROM website_versions ORDER BY version DESC').all(),assets:this.assets()}}
  const site=this.db.prepare('SELECT url,title,description,text,at,version FROM website_versions WHERE source_url=? ORDER BY version DESC LIMIT 1').get(source)??null;
  return {site,monitor:this.monitorState(),media:site?this.media(site.version):[],history:this.db.prepare('SELECT url,title,at,version FROM website_versions ORDER BY version DESC').all(),assets:this.assets()};
 })}
 siteVersion(version){
  this.store.assertProject();
  if(!Number.isSafeInteger(version)||version<1)fail('WEBSITE_NOT_FOUND','官网资料版本不存在。',404);
  const value=this.db.prepare('SELECT url,title,description,text,at,version FROM website_versions WHERE version=?').get(version);
  if(!value)fail('WEBSITE_NOT_FOUND','官网资料版本不存在。',404);const details=this.db.prepare('SELECT raw_digest,content_digest FROM website_details WHERE version=?').get(version);return {...value,media:this.media(version),...(details?{rawDigest:details.raw_digest,contentDigest:details.content_digest}:{})};
 }
 assets(){return this.db.prepare('SELECT id,name,type,size,at FROM product_assets ORDER BY rowid DESC').all().map(asset=>{const source=this.db.prepare('SELECT source_version AS sourceVersion,url AS sourceUrl FROM product_asset_sources WHERE asset_id=? ORDER BY rowid DESC LIMIT 1').get(asset.id);return {...asset,...source,...this.assetPreference(asset.id,null)}}).sort((a,b)=>Number(b.preferred)-Number(a.preferred))}
 media(version){const row=this.db.prepare('SELECT media FROM website_details WHERE version=?').get(version);return row?JSON.parse(row.media):[];}
 monitorState(){
  const row=this.db.prepare('SELECT * FROM website_monitor WHERE id=1').get();
  let source;try{source=website(this.getProduct().siteUrl).href}catch{}
  if(row.source_url!==source)return {enabled:false,lastCheck:null,error:null};
  return {enabled:Boolean(row.enabled),lastCheck:row.last_check,error:row.error};
 }
 monitor(enabled,expectedVersion){
  if(typeof enabled!=='boolean')fail('BODY_INVALID','请检查官网检查设置。');
  return this.store.transaction(()=>{this.store.assertProject();const product=this.getProduct();if(product.version!==expectedVersion)fail('PRODUCT_CONFLICT','产品资料已变化，请刷新后重试。',409);const source=website(product.siteUrl).href;
   this.db.prepare('UPDATE website_monitor SET enabled=?,source_url=?,next_check=?,lease_until=0,error=NULL WHERE id=1').run(Number(enabled),source,this.clock().getTime());return this.monitorState();});
 }
 recordMonitor(error=null){
  this.store.transaction(()=>{this.store.assertProject();this.db.prepare('UPDATE website_monitor SET last_check=?,error=?,lease_until=0 WHERE id=1').run(this.clock().toISOString(),error);});
 }
 async collect(expectedVersion){
  if(this.collecting)fail('ACTION_BUSY','官网资料正在采集，请稍后查看。',409);
  const product=this.getProduct();if(!Number.isSafeInteger(expectedVersion)||expectedVersion!==product.version)fail('PRODUCT_CONFLICT','产品资料已变化，请刷新后重新采集。',409);
  const source=website(product.siteUrl).href;this.collecting=true;
  try{
   let result;try{result=await collectWebsite(source,this.options)}catch(e){if(e instanceof PublicError)throw e;fail('WEBSITE_FETCH_FAILED','官网暂时无法采集，原有资料已保留，请稍后重试。',502)}
   this.store.transaction(()=>{
    this.store.assertProject();const current=this.getProduct();
    if(current.version!==expectedVersion||website(current.siteUrl).href!==source)fail('PRODUCT_CONFLICT','产品资料已变化，请刷新后重新采集。',409);
    const prior=this.db.prepare('SELECT * FROM website_versions WHERE source_url=? ORDER BY version DESC LIMIT 1').get(source);
    const same=prior&&prior.url===result.url&&prior.title===result.title&&prior.description===result.description&&prior.text===result.text&&JSON.stringify(this.media(prior.version))===JSON.stringify(result.media);
    const version=same?prior.version:Number(this.db.prepare('INSERT INTO website_versions(source_url,url,title,description,text,at) VALUES(?,?,?,?,?,?)').run(source,result.url,result.title,result.description,result.text,this.clock().toISOString()).lastInsertRowid);
    this.db.prepare('INSERT OR IGNORE INTO website_details VALUES(?,?,?,?,?)').run(version,result.rawDigest,result.contentDigest,result.html,JSON.stringify(result.media));
   });return this.state();
  }finally{this.collecting=false}
 }
 async importSiteMedia(sourceVersion,expectedVersion){
  const site=this.state().site;
  if(!site||site.version!==sourceVersion)return [];
  let siteHost='';try{siteHost=new URL(site.url).hostname.replace(/^www\./,'')}catch{return []}
  const existingUrls=new Set(this.assets().map(asset=>asset.sourceUrl).filter(Boolean));
  for(const row of this.db.prepare('SELECT url FROM removed_site_media').all())existingUrls.add(row.url);
  const candidates=[...this.media(sourceVersion)]
   .filter(item=>{
    if(existingUrls.has(item.url)||uiIconPattern.test(item.name??''))return false;
    try{return new URL(item.url).hostname.replace(/^www\./,'')===siteHost}catch{return false}
   })
   .sort((a,b)=>Number(b.type?.startsWith('video'))-Number(a.type?.startsWith('video')))
   .slice(0,12);
  const imported=[];
  for(const item of candidates){
   try{
    const asset=await this.importMedia(item.id,sourceVersion,expectedVersion,{automatic:true});
    if(asset)imported.push(asset);
   }
   catch(error){if(error?.code==='PRODUCT_CONFLICT')break}
  }
  return imported;
 }
 async importMedia(id,sourceVersion,expectedVersion,{automatic=false}={}){
  const product=this.getProduct(),site=this.state().site;
  const check=()=>{this.store.assertProject();const current=this.getProduct();if(current.version!==expectedVersion||current.siteUrl!==product.siteUrl||this.state().site?.version!==sourceVersion)fail('PRODUCT_CONFLICT','官网资料已变化，请刷新后重新选择素材。',409);};
  if(typeof id!=='string'||!Number.isSafeInteger(sourceVersion)||!site||site.version!==sourceVersion)fail('PRODUCT_CONFLICT','官网资料已变化，请刷新后重新选择素材。',409);
  check();const media=this.media(sourceVersion).find(item=>item.id===id);if(!media)fail('ASSET_NOT_FOUND','官网素材已不存在，请刷新后选择。',404);
  let data;try{data=await readPublic(downloadMedia,media.url,this.options)}catch(e){if(e instanceof PublicError)throw e;badAsset()}
  return this.store.transaction(()=>{
   check();
   // A user can delete this file while the download is in flight.
   if(automatic&&this.db.prepare('SELECT 1 FROM removed_site_media WHERE url=?').get(media.url))return null;
   const asset=this.insertAsset(media.name,data.type,data.bytes);
   if(!automatic)this.db.prepare('DELETE FROM removed_site_media WHERE url=?').run(media.url);
   this.db.prepare('INSERT OR IGNORE INTO product_asset_sources VALUES(?,?,?,?)').run(asset.id,sourceVersion,media.url,this.clock().toISOString());
   return asset;
  });
 }
 upload(name,type,bytes){return this.store.transaction(()=>this.insertAsset(name,type,bytes))}
 insertAsset(name,type,bytes){
  if(typeof name!=='string'||!name.trim()||name.length>200||/[\x00-\x1f/\\]/.test(name)||!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>maxUpload)badAsset();
  const actual=actualType(bytes);if(!actual||type!==actual)badAsset();
  const digest=createHash('sha256').update(bytes).digest('hex');
  this.store.assertProject();const existing=this.db.prepare('SELECT id,name,type,size,at FROM product_assets WHERE digest=?').get(digest);if(existing)return existing;
   const value={id:randomUUID(),name:name.trim(),type:actual,size:bytes.length,at:this.clock().toISOString()};
   this.db.prepare('INSERT INTO product_assets VALUES(?,?,?,?,?,?,?)').run(value.id,value.name,value.type,value.size,value.at,digest,bytes);return value;
 }
 file(id){
  this.store.assertProject();if(typeof id!=='string'||id.length>100)fail('ASSET_NOT_FOUND','素材已不存在，请刷新后选择。',404);
  const row=this.db.prepare('SELECT id,name,type,size,at,bytes FROM product_assets WHERE id=?').get(id);
  if(!row)fail('ASSET_NOT_FOUND','素材已不存在，请刷新后选择。',404);return {...row,bytes:Buffer.from(row.bytes)};
 }
 assetPreference(id,version){
  const row=this.db.prepare('SELECT role,preferred,revision FROM asset_preferences WHERE asset_id=? AND snapshot_version=?').get(id,version??0);
  return row?{...row,preferred:Boolean(row.preferred)}:{role:'general',preferred:false,revision:0};
 }
 snapshotPreferences(version){
  return Object.fromEntries((this.store.materials(version)?.package.screenshots??[]).map(item=>[item.id,this.assetPreference(item.id,version)]));
 }
 manageAssets(items,changes){
  if(!Array.isArray(items)||!items.length||items.length>100||!changes||typeof changes!=='object'||Array.isArray(changes))badAsset();
  const keys=Object.keys(changes);
  const removing=changes.remove===true;
  if(!keys.length||keys.some(k=>!['role','preferred','remove'].includes(k))||('remove' in changes&&(!removing||keys.length!==1))||
    ('role' in changes&&!['general','cover','screenshot','other'].includes(changes.role))||
    ('preferred' in changes&&typeof changes.preferred!=='boolean'))badAsset();
  return this.store.transaction(()=>{
   this.store.assertProject();const seen=new Set();
   for(const item of items){
    if(!item||Object.keys(item).sort().join(' ')!=='id revision snapshotVersion'||typeof item.id!=='string'||!item.id||item.id.length>100||
      !(item.snapshotVersion===null||Number.isSafeInteger(item.snapshotVersion)&&item.snapshotVersion>0)||!Number.isSafeInteger(item.revision)||item.revision<0)badAsset();
    const key=JSON.stringify([item.snapshotVersion,item.id]);if(seen.has(key))badAsset();seen.add(key);
    if(item.snapshotVersion===null){
     if(!this.db.prepare('SELECT 1 FROM product_assets WHERE id=?').get(item.id))fail('ASSET_NOT_FOUND','素材已不存在，请刷新后选择。',404);
    }
    else{
     const snapshot=this.store.materials();
     if(!snapshot||snapshot.version!==item.snapshotVersion||!snapshot.package.screenshots.some(a=>a.id===item.id)||
       this.removedSnapshotAssets(item.snapshotVersion).includes(item.id))fail('MATERIALS_CONFLICT','资料已更新，请刷新后核实。',409);
    }
    if(this.assetPreference(item.id,item.snapshotVersion).revision!==item.revision)fail('ASSET_CONFLICT','素材已更新，请刷新后重试。',409);
   }
   for(const item of items){
    if(removing){
     if(item.snapshotVersion===null)this.deleteLocalAsset(item.id);
     else this.db.prepare('INSERT OR IGNORE INTO removed_snapshot_assets VALUES(?,?)').run(item.snapshotVersion,item.id);
    }else{
     const prior=this.assetPreference(item.id,item.snapshotVersion);
     this.db.prepare('INSERT INTO asset_preferences VALUES(?,?,?,?,?) ON CONFLICT(asset_id,snapshot_version) DO UPDATE SET role=excluded.role,preferred=excluded.preferred,revision=excluded.revision')
      .run(item.id,item.snapshotVersion??0,changes.role??prior.role,Number(changes.preferred??prior.preferred),prior.revision+1);
    }
   }
  });
 }
 removedSnapshotAssets(version){
  return this.db.prepare('SELECT asset_id FROM removed_snapshot_assets WHERE version=?').all(version).map(row=>row.asset_id);
 }
 removeSnapshotAsset(id,version){
  this.store.transaction(()=>{
   this.store.assertProject();
   const current=this.store.materials();
   if(!current||current.version!==version||!current.package.screenshots.some(item=>item.id===id))
    fail('MATERIALS_CONFLICT','资料已更新，请刷新后核实。',409);
   this.db.prepare('INSERT OR IGNORE INTO removed_snapshot_assets VALUES(?,?)').run(version,id);
  });
 }
 deleteLocalAsset(id){
  this.db.prepare('DELETE FROM asset_preferences WHERE asset_id=? AND snapshot_version=0').run(id);
  this.db.prepare('INSERT OR IGNORE INTO removed_site_media SELECT url FROM product_asset_sources WHERE asset_id=?').run(id);
  this.db.prepare('DELETE FROM product_asset_sources WHERE asset_id=?').run(id);
  this.db.prepare('DELETE FROM product_assets WHERE id=?').run(id);
 }
 remove(id){return this.store.transaction(()=>{
  this.file(id);this.deleteLocalAsset(id);
  return this.state();
 })}
}
