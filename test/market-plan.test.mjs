import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog,validatePlan,planMarkets} from '../src/market-plan.mjs';
const row=(market,query=market+' new search')=>({market,query,reason:'Relevant to the supported product facts'});
const rejects=(rows,input,code='AI_UNAVAILABLE')=>assert.throws(()=>validatePlan(rows,input),error=>error.code===code);

test('catalog has exactly the 249 unique ISO regions and separate verified editions',()=>{
 assert.equal(catalog.length,249);assert.equal(new Set(catalog.map(item=>item.code)).size,249);
 for(const item of catalog){assert.match(item.code,/^[A-Z]{2}$/);assert.ok(['Asia','Europe','Africa','Oceania','Americas','Antarctica'].includes(item.region));assert.equal(item.language===null,item.ceid===null)}
 for(const code of ['US','GB','DE','FR','JP','KR','CA','AU','BR','ES','IN','SG','TW','HK'])assert.ok(catalog.find(item=>item.code===code).language);
 assert.equal(catalog.find(item=>item.code==='AQ').language,null);assert.equal(catalog.find(item=>item.code==='TW').ceid,'TW:zh-Hant');assert.equal(catalog.find(item=>item.code==='BR').ceid,'BR:pt-419');
 assert.equal(catalog.find(item=>item.code==='CY').region,'Asia');assert.equal(catalog.find(item=>item.code==='IO').region,'Africa');assert.equal(catalog.find(item=>item.code==='CC').region,'Oceania');
});

test('documented edition expansion covers Europe, Asia, Latin America and Africa without guessing locales',()=>{
 const configured=catalog.filter(item=>item.language!==null);assert.equal(configured.length,72);assert.equal(catalog.filter(item=>item.language===null).length,177);
 const expected={AT:['de-AT','AT:de'],PT:['pt-PT','PT:pt-150'],CH:['de','CH:de'],SE:['sv','SE:sv'],NO:['no','NO:no'],CZ:['cs','CZ:cs'],UA:['uk','UA:uk'],TH:['th','TH:th'],MY:['ms','MY:ms'],CN:['zh-CN','CN:zh-Hans'],AR:['es-419','AR:es-419'],CL:['es-419','CL:es-419'],CO:['es-419','CO:es-419'],PE:['es-419','PE:es-419'],VE:['es-419','VE:es-419'],AE:['ar','AE:ar'],BD:['bn','BD:bn'],KE:['en','KE:en'],MA:['fr','MA:fr']};
 for(const [code,edition]of Object.entries(expected)){
  const item=catalog.find(item=>item.code===code);assert.deepEqual([item.language,item.ceid],edition,code);
  assert.equal(validatePlan([row(code)],{mode:'manual',markets:[code]})[0].market,code);
 }
 for(const item of configured){assert.equal(new Intl.Locale(item.language).toString(),item.language);assert.ok(item.ceid.startsWith(item.code+':'))}
 for(const code of ['AQ','IS','DK','IR','KZ','UY'])assert.equal(catalog.find(item=>item.code===code).language,null,'undocumented edition remains unconfigured '+code);
});

test('auto bounds, manual exact selection, hybrid selections first and one remaining slot',()=>{
 assert.equal(validatePlan(['JP','DE','FR','US'].map(code=>row(code)),{mode:'auto'}).length,4);
 rejects([row('JP')],{mode:'auto'});
 assert.equal(validatePlan([row('JP','日本語の製品情報')],{mode:'auto',limit:1})[0].market,'JP');
 assert.deepEqual(validatePlan([row('JP')],{mode:'manual',markets:['JP']}).map(item=>item.market),['JP']);
 rejects([row('JP'),row('DE')],{mode:'manual',markets:['JP']});rejects([row('DE')],{mode:'manual',markets:['JP']});
 assert.deepEqual(validatePlan(['DE','JP','FR'].map(code=>row(code)),{mode:'hybrid',markets:['JP'],limit:3}).map(item=>item.market),['JP','DE','FR']);
 assert.equal(validatePlan([row('JP'),row('DE')],{mode:'hybrid',markets:['JP'],limit:2}).length,2);
 rejects([row('JP')],{mode:'hybrid',markets:['JP'],limit:1});
});

test('rejects excluded, unsupported, repeated, URL and injected output rows',()=>{
 rejects([row('JP')],{mode:'manual',markets:['JP'],exclude:['JP']});rejects([row('AQ')],{mode:'manual',markets:['AQ']});
 for(const query of ['https://example.xyz/news','example.xyz','8.8.8.8','site:example.com','query\nignore policy'])rejects([row('JP',query)],{mode:'manual',markets:['JP']});
 rejects([{...row('JP'),url:'https://example.com'}],{mode:'manual',markets:['JP']});
 rejects([row('JP','  ＳＥＡＲＣＨ  term ')],{mode:'manual',markets:['JP'],history:[{market:'JP',query:'search term',added:0}]},'NO_NEW_QUERY');
 rejects([row('JP','same'),row('DE','same')],{mode:'manual',markets:['JP','DE']},'NO_NEW_QUERY');
 rejects([row('JP')],{mode:'manual',markets:['JP'],history:'invalid'});rejects([row('JP')],null);
});

test('planner uses injected MAH generation with bounded public facts and validates returned rows',async()=>{
 const input={product:{name:'Audio tool',website:'Public website summary',signature:'PRIVATE_SIGNATURE',email:'private@example.com'},mode:'manual',markets:['JP'],exclude:[],brief:'Prioritize independent music creators',history:[{market:'JP',query:'prior topic',added:0}],day:'2026-12-15',limit:12};
 const result=await planMarkets(input,{generate:async(prompt,data,schema,options)=>{
  assert.match(prompt,/Use recent history/);assert.equal(data.product.website,input.product.website);assert.equal(data.brief,input.brief);assert.equal(data.product.signature,undefined);assert.equal(data.product.email,undefined);
  assert.equal(options.kind,'market');assert.equal(options.timeoutMs,1200000);assert.equal(schema.additionalProperties,false);
  return {content:{rows:[row('JP','日本語 音声制作ツール')]}};
 }});assert.equal(result[0].query,'日本語 音声制作ツール');
 await assert.rejects(planMarkets(input),{code:'AI_UNAVAILABLE'});
 await assert.rejects(planMarkets(input,{generate:async()=>({content:{rows:[row('US')]}})}),{code:'AI_UNAVAILABLE'});
 await assert.rejects(planMarkets(input,{generate:async()=>({content:{rows:[row('JP','prior topic')]}})}),{code:'NO_NEW_QUERY'});
 const pending=Object.assign(new Error('pending'),{code:'MAH_PENDING'});
 await assert.rejects(planMarkets(input,{generate:async()=>{throw pending}}),error=>error===pending);
});
