import {createHash} from 'node:crypto';
import {fail} from './config.mjs';
export const officialRoot='https://app.domore.bot/';
const reject=()=>fail('MATERIALS_INVALID','资料不完整或审查不匹配，请由负责 Agent 核实后重新导入。');
export const canonical=value=>JSON.stringify(value&&typeof value==='object'?Array.isArray(value)?value.map(v=>JSON.parse(canonical(v))):Object.fromEntries(Object.keys(value).sort().map(k=>[k,JSON.parse(canonical(value[k]))])):value);
export const digest=value=>createHash('sha256').update(canonical(value)).digest('hex');
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
const keys=(x,allowed)=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!allowed.split(' ').includes(k)))reject()};
const instant=x=>nonempty(x)&&Number.isFinite(Date.parse(x));
export function officialUrl(value){let u;try{u=new URL(value)}catch{reject()}if(u.protocol!=='https:'||u.hostname!=='app.domore.bot'||u.port||u.username||u.password||u.hash||u.href!==value||/^https:\/\/[^/]*:/.test(value))reject();return u.href;}
export function validateMaterials(input){
 const value=structuredClone(input),p=value?.package,r=value?.review;
 keys(value,'package review');keys(p,'schemaVersion pages capabilities scenarios localizations screenshots');keys(r,'packageDigest agent model reviewedAt rationale limitations obligations items');if(p.schemaVersion!==1)reject();
 const groups=['pages','capabilities','scenarios','localizations','screenshots'];
 if(groups.some(k=>!Array.isArray(p[k])||!p[k].length))reject();
 const all=groups.flatMap(k=>p[k]),ids=new Set();for(const item of all){if(!nonempty(item.id)||ids.has(item.id))reject();ids.add(item.id)}
 const schemas={pages:'id url title language fetchedAt contentDigest excerpt links authorization',capabilities:'id text sources',scenarios:'id text capabilityIds sources',localizations:'id pageLanguage interfaceLanguage interfaceLanguageReason sources',screenshots:'id url purpose format width height fileDigest verification unknownReason sources'};for(const group of groups)for(const item of p[group])keys(item,schemas[group]);
 const pages=new Map(p.pages.map(x=>[x.id,x]));
 for(const page of p.pages){officialUrl(page.url);if(!nonempty(page.title)||!nonempty(page.language)||!instant(page.fetchedAt)||!/^[a-f0-9]{64}$/.test(page.contentDigest)||!nonempty(page.excerpt)||!Array.isArray(page.links))reject();for(const link of page.links){try{new URL(link)}catch{reject()}}
  if(page.url===officialRoot){if(page.authorization!==null)reject()}else{const a=page.authorization;keys(a,'parentPageId parentContentDigest linkUrl purpose');const parent=pages.get(a?.parentPageId);if(!parent||parent.id===page.id||a.parentContentDigest!==parent.contentDigest||a.linkUrl!==page.url||!parent.links.includes(page.url)||!nonempty(a.purpose))reject();}
 }
 // 每条来源授权链必须回到固定官网入口，禁止循环。
 for(const page of p.pages){const seen=new Set();let current=page;while(current.url!==officialRoot){if(seen.has(current.id))reject();seen.add(current.id);current=pages.get(current.authorization?.parentPageId);if(!current)reject()}}
 function sources(item){if(!Array.isArray(item.sources)||!item.sources.length)reject();for(const s of item.sources){keys(s,'pageId excerpt');const page=pages.get(s.pageId);if(!page||!nonempty(s.excerpt)||!page.excerpt.includes(s.excerpt))reject()}}
 for(const item of p.capabilities){if(!nonempty(item.text))reject();sources(item)}
 const facts=new Set(p.capabilities.map(x=>x.id));for(const item of p.scenarios){if(!nonempty(item.text)||!Array.isArray(item.capabilityIds)||!item.capabilityIds.length||item.capabilityIds.some(id=>!facts.has(id)))reject();sources(item)}
 for(const item of p.localizations){sources(item);if(!nonempty(item.pageLanguage)||item.sources.some(s=>pages.get(s.pageId).language!==item.pageLanguage)||item.interfaceLanguage!==null||!nonempty(item.interfaceLanguageReason))reject()}
 for(const item of p.screenshots){officialUrl(item.url);sources(item);if(!nonempty(item.purpose)||!item.sources.some(s=>pages.get(s.pageId).links.includes(item.url)))reject();const known=item.format!==null&&item.width!==null&&item.height!==null;if(known){if(!['png','jpeg','webp','gif','avif'].includes(item.format)||!Number.isInteger(item.width)||item.width<1||!Number.isInteger(item.height)||item.height<1||!/^[a-f0-9]{64}$/.test(item.fileDigest)||!nonempty(item.verification))reject()}else if(item.format!==null||item.width!==null||item.height!==null||!nonempty(item.unknownReason))reject();}
 if(r.packageDigest!==digest(p)||!nonempty(r.agent)||!nonempty(r.model)||!instant(r.reviewedAt)||!nonempty(r.rationale)||!Array.isArray(r.limitations)||!r.limitations.length||!Array.isArray(r.obligations)||!r.obligations.length||r.limitations.some(x=>!nonempty(x))||r.obligations.some(x=>!nonempty(x))||!Array.isArray(r.items)||r.items.length!==ids.size)reject();
 const reviewed=new Set();for(const item of r.items){keys(item,'id decision rationale evidenceRefs');if(!ids.has(item.id)||reviewed.has(item.id)||item.decision!=='accepted'||!nonempty(item.rationale)||!Array.isArray(item.evidenceRefs)||!item.evidenceRefs.length||item.evidenceRefs.some(id=>!pages.has(id)))reject();reviewed.add(item.id)}
 return value;
}
// 官网读取独立于投稿出口。调用方须显式提供已审查资料包；
// 启动、查看和导入均不调用此读取端口。
export async function collectOfficialPage(url,{materials,fetchImpl=fetch,timeoutMs=5000,maxBytes=262144}={}){
 const validated=validateMaterials(materials);officialUrl(url);
 if(!validated.package.pages.some(p=>p.url===url))fail('SOURCE_DENIED','该页面尚未获得官方来源授权。',403);
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{const response=await fetchImpl(url,{method:'GET',redirect:'manual',signal:controller.signal,headers:{accept:'text/html, text/plain'}});if(response.url&&response.url!==url)fail('SOURCE_DENIED','官网资料响应地址不一致。');if(response.status>=300&&response.status<400)fail('REDIRECT_DENIED','官网资料采集不接受重定向。');if(!response.ok||!['text/html','text/plain'].includes((response.headers.get('content-type')??'').split(';')[0].trim().toLowerCase()))fail('SOURCE_DENIED','官网资料类型或响应不受支持。');if(Number(response.headers.get('content-length'))>maxBytes)fail('SOURCE_TOO_LARGE','官网资料过大，请缩小采集范围。');const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>maxBytes){controller.abort();fail('SOURCE_TOO_LARGE','官网资料过大，请缩小采集范围。')}chunks.push(chunk)}const bytes=Buffer.concat(chunks);return {url,fetchedAt:new Date().toISOString(),contentDigest:createHash('sha256').update(bytes).digest('hex'),text:bytes.toString('utf8')};}finally{clearTimeout(timer)}
}
