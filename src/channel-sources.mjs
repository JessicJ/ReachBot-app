import {isIP} from 'node:net';
import {collectWebsite} from './library.mjs';

import {platforms} from '../public/core/submission.js';
export {platforms};
function link(value,base){
 try{const u=new URL(value,base);if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.port||!u.hostname.includes('.')||u.hostname.endsWith('.')||isIP(u.hostname.replace(/^\[|\]$/g,''))||/\.(localhost|local|internal|test|invalid|example|onion|home|arpa)$/i.test(u.hostname))return null;u.hash='';return u}catch{return null}
}
function decoded(value){return value.replace(/&(?:amp|quot|apos|lt|gt|nbsp|#\d+|#x[\da-f]+);/gi,match=>{const key=match.slice(1,-1).toLowerCase();if(key[0]==='#'){const n=key[1]==='x'?parseInt(key.slice(2),16):Number(key.slice(1));return n>0&&n<=0x10ffff?String.fromCodePoint(n):''}return {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '}[key]??''})}
const text=value=>decoded(value.replace(/<[^>]*>/g,' ')).replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim();
const cleaned=value=>value.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
const attributes=value=>Object.fromEntries([...value.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)].map(m=>[m[1].toLowerCase(),decoded(m[2]??m[3]??m[4])]));
const editorial=/\b(editorial|editor|newsroom|press|tips|pitches|pitch|submissions?|submit|redaktion|rédaction|toimitus|toimetus|uutisvinkki|redactie|redacción|redazione|redação|redakcja|redakce|lehdistö|presse)\b|投稿|编辑|編輯|寄稿|제보|편집/i;
const nonEditorial=/^(?:ads?|advertising|sales|sponsor(?:ship)?|marketing|support|help|billing|privacy|legal|dmca|copyright|abuse|careers?|jobs?|hr|noreply|no-reply|donotreply|webmaster|admin|security)$/i;
export function readCommunity(data){
 if(!data||!Array.isArray(data.hits))throw Error('community response');
 const result=new Map();
 for(const hit of data.hits){
  if(typeof hit?.url!=='string'||typeof hit.title!=='string'||!/^[0-9]{1,20}$/.test(String(hit.objectID??'')))continue;
  const site=link(hit.url),title=text(hit.title).slice(0,500);if(!site||site.protocol!=='https:'||!title||site.hostname==='news.ycombinator.com'||/\.(exe|dmg|zip|rar|pdf)$/i.test(site.pathname))continue;
  const host=site.hostname.replace(/^www\./,'');
  if(!result.has(host))result.set(host,{host,name:host,url:site.origin,sourceUrl:'https://news.ycombinator.com/item?id='+hit.objectID,title});
 }
 return [...result.values()].slice(0,30);
}
export async function searchCommunity(query,signal){
 if(typeof query!=='string'||!query.trim()||query.length>500)throw Error('community query');
 const params=new URLSearchParams({query:query.trim(),tags:'story',hitsPerPage:'40'});
 const timeout=AbortSignal.timeout(12000),bounded=signal?AbortSignal.any([signal,timeout]):timeout;
 const response=await fetch('https://hn.algolia.com/api/v1/search?'+params,{signal:bounded,redirect:'error'});
 if(!response.ok){await response.body?.cancel();throw Object.assign(Error('community search'),{status:response.status})}
 let size=0;const chunks=[];
 for await(const chunk of response.body){size+=chunk.length;if(size>2_000_000){await response.body.cancel().catch(()=>{});throw Error('community response size')}chunks.push(chunk)}
 return readCommunity(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}
function publicationDate(html){
 html=html.replace(/<!--[\s\S]*?-->/g,' ');const visible=cleaned(html);
 const dates=[];
 const add=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2}))?$/.test(value))return;
  const parsed=Date.parse(value);if(!Number.isFinite(parsed))return;
  const [year,month,day]=value.slice(0,10).split('-').map(Number),calendar=new Date(Date.UTC(year,month-1,day));
  if(calendar.getUTCFullYear()!==year||calendar.getUTCMonth()+1!==month||calendar.getUTCDate()!==day)return;
  dates.push(value.length===10?value:new Date(parsed).toISOString());
 };
 for(const match of visible.matchAll(/<meta\b([^>]*)>/gi)){const attrs=attributes(match[1]);if(attrs.property==='article:published_time'||attrs.itemprop==='datePublished')add(attrs.content)}
 for(const match of visible.matchAll(/<time\b([^>]*)>/gi)){const attrs=attributes(match[1]);if(attrs.itemprop==='datePublished'||/\bpubdate(?:\s|=|$)/i.test(match[1]))add(attrs.datetime)}
 for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(attributes(match[1]).type!=='application/ld+json'||match[2].length>65536)continue;
  try{const root=JSON.parse(match[2]),items=Array.isArray(root)?root:[root,...(Array.isArray(root?.['@graph'])?root['@graph']:[])];for(const item of items){const types=Array.isArray(item?.['@type'])?item['@type']:[item?.['@type']];if(types.some(type=>['Article','NewsArticle','BlogPosting'].includes(type)))add(item.datePublished)}}catch{}
 }
 const unique=[...new Set(dates)];return unique.length===1?unique[0]:'';
}
// Only use a publisher's own same-site structured address. A place mentioned
// in an article, an event venue or conflicting office locations is not enough.
function publisherLocation(html,base){
 const places=new Map();
 function inspect(org){
  const address=org?.address;
  if(!address||!['Organization','NewsMediaOrganization','Corporation','LocalBusiness'].includes(org['@type']))return;
  if(typeof org.url!=='string'||link(org.url,base)?.hostname.replace(/^www\./,'')!==base.hostname.replace(/^www\./,''))return;
  for(const a of Array.isArray(address)?address:[address]){
   const city=a?.addressLocality,country=a?.addressCountry?.identifier??a?.addressCountry?.name??a?.addressCountry;
   if(typeof city!=='string'||!city.trim()||city.length>90||typeof country!=='string')continue;
   const code=({'United States':'US','United States of America':'US',USA:'US',Canada:'CA',Australia:'AU',Brazil:'BR',Mexico:'MX',Russia:'RU',Indonesia:'ID',Spain:'ES',Portugal:'PT'})[country]??country.toUpperCase();
   if(!/^[A-Z]{2}$/.test(code))continue;
   places.set(code+'|'+city.trim().toLowerCase(),{country:code,city:city.trim()});
  }
 }
 for(const match of html.replace(/<!--[\s\S]*?-->/g,' ').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(attributes(match[1]).type!=='application/ld+json'||match[2].length>65536)continue;
  try{
   const root=JSON.parse(match[2]);
   for(const item of Array.isArray(root)?root:[root,...(Array.isArray(root?.['@graph'])?root['@graph']:[])]){
    inspect(item);inspect(item?.publisher);
   }
  }catch{}
 }
 return places.size===1?[...places.values()][0]:null;
}
// This projection reports literal page evidence. Product relevance is decided separately.
export function inspectSnapshot(page){
 const base=link(page.url);if(!base)throw Error('channel URL');
 const html=cleaned(String(page.html??'')),plain=String(page.text??'').slice(0,20000),sentences=plain.split(/(?<=[.!?。！？])\s+/);
 const bodyHtml=html.replace(/<(?:nav|footer|aside)\b[^>]*>[\s\S]*?<\/(?:nav|footer|aside)\s*>/gi,' ');
 const mainMatch=bodyHtml.match(/<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)\s*>/i)?.[1];
 const cleanBody=text(mainMatch??bodyHtml);
 const excerptText=(cleanBody.length>=80?cleanBody:plain).slice(0,1800);
 const result={url:base.href,title:String(page.title??'').slice(0,300),text:excerptText,entryUrl:'',kind:'unknown',email:'',fee:'unknown',login:'unknown',requirements:'',feeQuote:'',loginQuote:'',date:publicationDate(String(page.html??''))};
 const location=publisherLocation(String(page.html??''),base);
 if(location)result.location=location;
 const candidates=[];
 const labels=[['submit',/^(?:submit|submit a link|submit startup|submit tool|send a tip|got a tip|lähetä uutisvinkki|uutisvinkki|skicka tips|tipsa oss|tip de redactie|proposer un article|enviar noticia|segnala)\??$|\b(submit (?:your |a |an )?(?:product|startup|app|story|article|pitch)|pitch (?:us|a story)|send (?:a |us )?pitch)\b|投稿する|投稿入口|提交(?:产品|產品|应用|應用|稿件)|寄稿|投稿する|記事を投稿|제보/i],['listing',/\b(add (?:a |an |your )?(?:app|application|product|listing)|list your (?:product|business)|suggest (?:an |a )?(?:app|resource))\b|アプリを追加|添加(?:应用|應用|产品|產品)|产品收录|產品收錄/i],['contact',/^(?:contact(?: us)?|get in touch|kontakt|yhteystiedot|ota yhteyttä|contacto|contatti|contato|nous contacter|contactez-nous|联系我们|聯絡我們|お問い合わせ|문의)$/i]];
 for(const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)){
  const attrs=attributes(match[1]),label=text(match[2]);if(!attrs.href||!label)continue;
  if(/^mailto:/i.test(attrs.href)){
   const address=attrs.href.slice(7).split('?')[0].trim();
   const local=address.split('@')[0]??'';
   if(/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(address)&&!nonEditorial.test(local)&&(editorial.test(label)||editorial.test(local))&&!result.email)result.email=address;
   continue;
  }
  const url=link(attrs.href,base);if(!url||url.origin!==base.origin||url.href===base.href)continue;
  for(const [kind,pattern]of labels)if(pattern.test(label)){candidates.push({entryUrl:url.href,kind});break}
 }
 const direct=candidates.find(item=>item.kind!=='contact')??candidates[0];
 if(direct)Object.assign(result,direct);
 // Forms count only on an explicitly named submission/listing page and with a same-origin action.
 const heading=text(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i)?.[1]??'');
 if(labels.slice(0,2).some(([,pattern])=>pattern.test(heading))){
  for(const form of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form\s*>/gi)){
   const attrs=attributes(form[1]),action=link(attrs.action||base.href,base);
   const isSearch=attrs.role==='search'||/<input\b[^>]*(?:type=["']?search|name=["']?(?:q|query|search)\b)/i.test(form[2]);
   if(action?.origin===base.origin&&!isSearch&&/<(?:input|textarea|select)\b/i.test(form[2])){result.kind='form';result.entryUrl=base.href;break}
  }
 }
 if(!result.entryUrl&&result.email)result.kind='email';
 // Exact statements only; product prices, cookie banners and isolated "free" are not submission terms.
 const relevant=sentences.map(s=>s.trim()).filter(s=>editorial.test(s)||/\b(listing|list your|add your (?:app|product))\b|收录|收錄/.test(s));
 if(!result.email){
  const host=base.hostname.toLowerCase().replace(/^www\./,'');
  for(const sentence of relevant){
   for(const match of sentence.matchAll(/\b([A-Z0-9.!#$%&'*+/=?^_`{|}~-]+)@([A-Z0-9.-]+\.[A-Z]{2,})\b/gi)){
    const local=match[1],domain=match[2].toLowerCase().replace(/^www\./,'');
    if(domain===host&&editorial.test(local)&&!nonEditorial.test(local)){result.email=match[0];break}
   }
   if(result.email)break;
  }
  if(!result.entryUrl&&result.email)result.kind='email';
 }
 const quote=pattern=>relevant.find(s=>s.length<=500&&pattern.test(s))??'';
 const free=quote(/(?:\b(?:submi(?:t|ssion)|listing|pitch)[^.]{0,100}\b(?:is free|are free|for free|free of charge|no (?:submission |listing )?fee)|\bfree (?:submission|listing)s?\b|免费(?:投稿|收录)|免費(?:投稿|收錄))/i);
 const paid=quote(/(?:\b(?:submission|listing|pitch)[^.]{0,100}\b(?:fee (?:is |of )?[$€£]?\d|costs? [$€£]?\d|requires? payment|paid)|\bpaid (?:submission|listing)s?\b|(?:投稿|收录|收錄)(?:费用|費用|收费|收費))/i);
 const pricing=quote(/\b(?:submission|listing)[^.]{0,100}\b(?:request (?:a )?quote|contact us for pricing|price on request)\b/i);
 const conditional=/\b(?:not|never|no longer|no free|only|unless|except|if|invited|invitation|limited|discontinued|unavailable|temporarily|closed|cannot|no more)\b|n['’]t\b|不再|不接受|暂停|暫停|仅限|僅限|有条件|仅对|仅向|不提供|需邀请|須邀請/i;
 const qualified=relevant.find(s=>s.length<=500&&conditional.test(s)&&/\b(?:free|paid|fee|price|pricing)\b|免费|免費|收费|收費/i.test(s));
 if(qualified)result.feeQuote=qualified;
 else if([paid,pricing,free].filter(Boolean).length>1){result.feeQuote=[paid,pricing,free].filter(Boolean).join('\n').slice(0,1000)}else if(paid){result.fee='paid';result.feeQuote=paid}else if(pricing){result.fee='quote';result.feeQuote=pricing}else if(free){result.fee='free';result.feeQuote=free}
 const noLogin=quote(/\bno (?:account|registration|login|sign[ -]?in) (?:is )?(?:required|needed)\b|无需(?:登录|注册)|無需(?:登入|註冊)/i),yesLogin=quote(/\b(?:must|need to|required to) (?:log in|sign in|register|create an account)|\b(?:log in|sign in|registration|an? account) (?:is )?required\b|\b(?:sign in|log in) to submit\b|(?:投稿|提交)[^。]{0,50}(?:需要|须|必須)(?:登录|注册|登入|註冊)/i);
 if(conditional.test(noLogin||yesLogin))result.loginQuote=noLogin||yesLogin;
 else if(noLogin&&yesLogin){result.loginQuote=noLogin+'\n'+yesLogin}else if(noLogin){result.login='no';result.loginQuote=noLogin}else if(yesLogin){result.login='yes';result.loginQuote=yesLogin}
 result.closed=Boolean(quote(/\b(?:do not|don['’]t|no longer|not currently)\s+(?:accept|accepting|consider)\s+(?:unsolicited |new )?(?:submissions|pitches|guest posts|listings)|\bsubmissions (?:are )?(?:closed|paused)|不接受投稿|暂停投稿|暫停投稿/i));
 result.requirements=relevant.filter(s=>s.length<=500&&(conditional.test(s)||/\b(?:must|required|requires?|criteria|only accept|do not accept)\b|必须|必須|须提供|需提供|条件|條件/i.test(s))).slice(0,4).join('\n').slice(0,1500);
 return result;
}
export async function inspectChannel(url,{timeoutMs=12000,beforeRequest}={}){
 if(!link(url))throw Error('channel URL');
 const page=await collectWebsite(url,{timeoutMs:Math.max(1,Math.min(15000,Number(timeoutMs)||12000)),beforeRequest});
 return inspectSnapshot(page);
}
