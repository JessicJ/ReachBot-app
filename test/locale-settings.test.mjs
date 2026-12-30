import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {I18N,lt,resolveLanguage,languagePreference,applyLanguageToDom,profileLanguage,getLang,setLang,t,words} from '../public/core/i18n.js';
import {createWorkbenchAdapter,adapterText} from '../public/core/adapter.js';
import {locales,messageLocales} from '../public/core/locales.js';
import {taskLocales} from '../public/core/task-locales.js';
import {assetLocales} from '../public/core/asset-locales.js';
import {phrases} from '../public/core/phrases.js';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const languages=['zh-CN','zh-TW','en','ja','ko','de','fr','es','pt','it','ru','ar','hi','id','th','vi'];
test('settings expose system mode and 16 languages without a user time-zone control',()=>{
 const select=html.match(/<select id="pref-language"[^>]*>([\s\S]*?)<\/select>/)[1];
 assert.deepEqual([...select.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]),['system',...languages]);
 assert.doesNotMatch(html,/pref-(?:custom-)?timezone|默认运行时区/);
 assert.deepEqual(Object.keys(I18N).sort(),[...languages].sort());
 for(const [code,pack]of Object.entries(locales)){
  for(const [key,value]of Object.entries(I18N.en)){
   assert.ok(pack[key],code+' '+key);
   assert.deepEqual(pack[key].match(/\{\w+\}/g)?.sort()??[],value.match(/\{\w+\}/g)?.sort()??[],code+' '+key);
  }
  for(const [,key]of html.matchAll(/data-i18n="([^"]+)"/g))assert.ok(pack[key],code+' '+key);
 }
 for(const table of [taskLocales,assetLocales,phrases,messageLocales])for(const [key,row]of Object.entries(table)){
  assert.equal(row.length,12,key);assert.ok(row.every(v=>typeof v==='string'&&v.trim()),key);
 }
});
test('system preference is preserved and re-resolves locale variants, including script and RTL',tst=>{
 for(const [tag,expected]of [['zh-HK','zh-TW'],['zh-Hant','zh-TW'],['zh-SG','zh-CN'],['es-MX','es'],['fr-CA','fr'],['ar-EG','ar'],['pt-BR','pt'],['ko-KR','ko'],['vi-VN','vi']]){
  assert.equal(resolveLanguage(['bad_tag',tag]),expected);
 }
 assert.equal(resolveLanguage(['xx']),'en');
 const navigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 const prior=globalThis.document;
 tst.after(()=>{Object.defineProperty(globalThis,'navigator',navigator);globalThis.document=prior;setLang('zh-CN')});
 const prefs=new Map(),storage={getItem:key=>prefs.get(key),setItem:(k,v)=>prefs.set(k,v)};
 const open=()=>createWorkbenchAdapter({location:{href:'http://localhost/?projectId=language',hash:''},storage,history:{replaceState(){}}});
 Object.defineProperty(globalThis,'navigator',{value:{languages:['ar-SA']},configurable:true});
 globalThis.document={documentElement:{},querySelectorAll:()=>[],querySelector:()=>null,getElementById:()=>null};
 open().setLanguage('system');assert.equal(getLang(),'ar');
 applyLanguageToDom('Test');assert.equal(document.documentElement.dir,'rtl');
 globalThis.navigator.languages=['fr-FR'];open().restoreUiState();
 assert.equal(languagePreference(),'system');assert.equal(getLang(),'fr');
 applyLanguageToDom('Test');assert.equal(document.documentElement.dir,'ltr');
 assert.equal(profileLanguage('fr'),'en');assert.equal(profileLanguage('zh-TW'),'zh-CN');
});
test('UI localization includes actions, time semantics and saved data is not translated',()=>{
 try{
  for(const lang of Object.keys(locales)){
   setLang(lang);assert.notEqual(t('nav_inbox'),I18N.en.nav_inbox,lang);
   assert.notEqual(words('立即发现','Discover now'),'Discover now',lang);
   assert.notEqual(words('按各目标市场当地时间执行','Runs at each market’s local time'),'Runs at each market’s local time',lang);
   assert.equal(lt('Original message 原文'),'Original message 原文');
   assert.ok(adapterText('read_failed').length>4,lang);
  }
 }finally{setLang('zh-CN')}
});
