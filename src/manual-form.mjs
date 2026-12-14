import {createHash} from 'node:crypto';
import {fail} from './config.mjs';
import {officialUrl,digest} from './materials.mjs';
const text=v=>typeof v==='string'&&v.length>0;
export function safeSubmissionUrl(value){try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null}catch{return null}}
export function submissionFields(c){return {title:c.title,body:typeof c.body==='string'?c.body+'\n\nDoMore Team':undefined,displayName:c.displayName,signature:c.signature,language:c.language,...(typeof c.fields?.productUrl==='string'?{productUrl:c.fields.productUrl}:{}),attachments:c.attachments};}
// 只投影不可变意图中的实际填写值，不读取当前草稿或推定缺失值。
export function manualFormPackage(intent){
 const c=intent?.snapshot?.content,input=intent?.snapshot?.input;
 const fields=[],values=c?submissionFields(c):{};
 for(const key of ['title','body','displayName','signature'])if(text(c?.[key]))fields.push({key,value:values[key]});
 // 现有写作合同只支持 productUrl；不公开未知属性或凭据。
 if(text(c?.fields?.productUrl)){const url=safeSubmissionUrl(c.fields.productUrl);if(url)fields.push({key:'productUrl',value:c.fields.productUrl});}
 const attachments=(Array.isArray(c?.attachments)?c.attachments:[]).filter(a=>a&&text(a.id)).map(a=>({id:a.id,title:text(a.purpose)?a.purpose:a.id,downloadAvailable:Boolean(boundAsset(intent,a.id))}));
 return {fields,attachments,submitUrl:safeSubmissionUrl(input?.entry?.address)};
}
export function boundAsset(intent,id){
 if(intent?.status!=='pending_form'||intent?.binding?.method!=='form'||intent?.snapshot?.content?.method!=='form')return null;
 const attached=intent?.snapshot?.content?.attachments,images=intent?.snapshot?.input?.materialPackage?.screenshots;
 if(!Array.isArray(attached)||!Array.isArray(images))return null;
 const a=attached.find(a=>a?.id===id),s=images.find(s=>s?.id===id);
 if(!a||!s||a.origin==='controlled_test'||s.origin==='controlled_test'||!['png','jpeg','webp','gif','avif'].includes(s.format)||!Number.isSafeInteger(s.width)||s.width<1||!Number.isSafeInteger(s.height)||s.height<1||!text(s.verification)||!/^[a-f0-9]{64}$/.test(s.fileDigest))return null;
 if(['url','purpose','format','width','height','fileDigest','verification'].some(k=>a[k]!==s[k]))return null;
 if(!Array.isArray(s.sources)||!s.sources.length||!Array.isArray(a.sources)||digest(a.sources)!==digest(s.sources))return null;
 try{officialUrl(s.url)}catch{return null}return s;
}
const types={png:'image/png',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',avif:'image/avif'};
function signature(b,f){return f==='png'?b.length>=24&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a':f==='jpeg'?b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255:f==='gif'?['GIF87a','GIF89a'].includes(b.subarray(0,6).toString()):f==='webp'?b.length>=12&&b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP':b.length>=16&&b.subarray(4,8).toString()==='ftyp'&&['avif','avis'].includes(b.subarray(8,12).toString())}
export async function downloadBoundAsset(intent,id,{fetchImpl=fetch,timeoutMs=5000,maxBytes=5242880}={}){
 const a=boundAsset(intent,id);if(!a)fail('ASSET_UNAVAILABLE','该附件暂无可核验的下载来源。',404);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{
  const response=await fetchImpl(a.url,{method:'GET',redirect:'manual',credentials:'omit',signal:controller.signal,headers:{accept:types[a.format]}});
  if(!response.ok||response.status>=300||response.redirected||(response.url&&response.url!==a.url)||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==types[a.format]||Number(response.headers.get('content-length'))>maxBytes)fail('ASSET_DOWNLOAD_FAILED','附件来源核验失败，请稍后重试。',502);
  const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>maxBytes){controller.abort();fail('ASSET_DOWNLOAD_FAILED','附件大小超过限制。',502)}chunks.push(chunk)}
  const bytes=Buffer.concat(chunks);if(!signature(bytes,a.format)||(a.format==='png'&&(bytes.subarray(12,16).toString()!=='IHDR'||bytes.readUInt32BE(16)!==a.width||bytes.readUInt32BE(20)!==a.height))||createHash('sha256').update(bytes).digest('hex')!==a.fileDigest)fail('ASSET_DOWNLOAD_FAILED','附件内容核验失败，请稍后重试。',502);
  return {bytes,type:types[a.format],filename:`domore-${id.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80)||'asset'}.${a.format==='jpeg'?'jpg':a.format}`};
 }catch(e){if(e?.code==='ASSET_DOWNLOAD_FAILED')throw e;fail('ASSET_DOWNLOAD_FAILED','附件暂时无法下载，请稍后重试。',502)}finally{clearTimeout(timer)}
}
