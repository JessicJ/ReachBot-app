import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {Library} from '../src/library.mjs';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9XsAAAAASUVORK5CYII=','base64');
const publicLookup=async()=>[{address:'93.184.215.14',family:4}];
function responses(pages,seen=[]){return (url,opts,cb)=>{
 seen.push({url:url.href,opts});const req=new EventEmitter();req.destroy=e=>{req.emit('error',e);req.emit('close')};
 req.end=()=>queueMicrotask(()=>{const page=pages.shift();assert.ok(page,'unexpected request');const res=new EventEmitter();res.statusCode=page.status??200;res.headers=page.headers??{'content-type':'text/html'};res.destroy=e=>{if(e)res.emit('error',e);req.emit('close')};cb(res);if(res.statusCode===200)queueMicrotask(()=>{res.emit('data',Buffer.from(page.body));res.emit('end');req.emit('close')})});return req;
};}
function fixture(t,options={}){const dir=mkdtempSync(join(tmpdir(),'reach-sources-')),path=join(dir,'state.sqlite');const product={id:'default',siteUrl:'https://example.org/',version:1};let store;const open=()=>{store?.close();store=new Store(path,{projectId:'source-tests'});return new Library(store,()=>product,options)};const library=open();t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});return {library,product,open,db:()=>store.db};}
const page='<title>Tool</title><body><p>Useful product.</p><img src="https://cdn.example.org/logo.png"><video src="/demo.mp4"></video><script><img src="https://bad.example.org/no.png"></script></body>';
test('sources retain versions and inert media references, identical visible facts avoid duplicate versions',async t=>{
 const {library,open,db}=fixture(t,{lookup:publicLookup,request:responses([{body:page},{body:page.replace('</body>','<script>time=2</script></body>')},{body:page.replace('Useful','Better')}])});
 await library.collect(1);const one=library.state();assert.equal(one.history.length,1);assert.equal(one.media.length,2);assert.equal(one.media[0].type,'image');assert.equal(library.siteVersion(1).rawDigest.length,64);
 assert.equal(db().prepare('SELECT html FROM website_details').get().html,page);
 await library.collect(1);assert.equal(library.state().history.length,1);
 await library.collect(1);assert.equal(library.state().history.length,2);assert.equal(library.siteVersion(1).text,'Useful product.');assert.equal(open().state().site.text,'Better product.');
});
test('monitor settings persist and reports preserve collected facts',async t=>{
 const seen=[];const {library,open,product}=fixture(t,{lookup:publicLookup,request:responses([{body:page}],seen)});
 library.monitor(true,1);await library.collect(1);library.recordMonitor();
 const restarted=open();assert.equal(restarted.monitorState().enabled,true);assert.ok(restarted.monitorState().lastCheck);
 restarted.recordMonitor('WEBSITE_FETCH_FAILED');assert.equal(restarted.state().site.text,'Useful product.');
 assert.equal(restarted.monitorState().error,'WEBSITE_FETCH_FAILED');
 product.siteUrl='https://different.example.org/';product.version++;assert.equal(restarted.monitorState().enabled,false);
 assert.throws(()=>restarted.monitor(true,1),{code:'PRODUCT_CONFLICT'});
});
test('referenced media import validates DNS, bytes and provenance and rejects made-up or stale references',async t=>{
 const seen=[];const {library,product,db}=fixture(t,{lookup:publicLookup,request:responses([{body:page},{headers:{'content-type':'image/png'},body:png}],seen)});await library.collect(1);const candidate=library.state().media[0];
 await assert.rejects(library.importMedia('made-up',1,1),{code:'ASSET_NOT_FOUND'});const asset=await library.importMedia(candidate.id,1,1);assert.deepEqual(library.file(asset.id).bytes,png);assert.equal(db().prepare('SELECT source_version,url FROM product_asset_sources').get().url,candidate.url);
 seen[1].opts.lookup('cdn.example.org',{},(e,address)=>{assert.equal(e,null);assert.equal(address,'93.184.215.14')});product.version++;await assert.rejects(library.importMedia(candidate.id,1,1),{code:'PRODUCT_CONFLICT'});assert.equal(seen.length,2);
});
test('media DNS rebinding, cross-host redirects and false file types cannot enter asset library',async t=>{
 for(const scenario of ['private','redirect','type']){
  let calls=0;const {library}=fixture(t,{lookup:async()=>{calls++;return scenario==='private'&&calls>1?[{address:'10.0.0.1',family:4}]:publicLookup()},request:responses([{body:page},scenario==='redirect'?{status:302,headers:{location:'https://unrelated.example.org/file.png'}}:{headers:{'content-type':'image/png'},body:'<script>no</script>'}])});
  await library.collect(1);await assert.rejects(library.importMedia(library.state().media[0].id,1,1),{code:'ASSET_INVALID'});assert.equal(library.assets().length,0);
 }
});
test('media result arriving after product changes cannot write any asset',async t=>{
 let complete;let call=0;const {library,product}=fixture(t,{lookup:async()=>{if(++call>1)await new Promise(r=>complete=r);return publicLookup()},request:responses([{body:page},{headers:{'content-type':'image/png'},body:png}])});
 await library.collect(1);const work=library.importMedia(library.state().media[0].id,1,1);product.version++;complete();await assert.rejects(work,{code:'PRODUCT_CONFLICT'});assert.equal(library.assets().length,0);
});

test('monitor uses the same canonical website with a fragment across restarts',async t=>{
 const seen=[];
 const {library,product,open}=fixture(t,{lookup:publicLookup,request:responses([{body:page}],seen)});
 product.siteUrl='https://example.org/#features';
 assert.equal(library.monitor(true,1).enabled,true);
 const resumed=open();await resumed.collect(1);resumed.recordMonitor();
 assert.deepEqual(seen.map(x=>x.url),['https://example.org/']);
 assert.equal(resumed.state().monitor.enabled,true);
 assert.ok(resumed.state().monitor.lastCheck);
});

test('a transient failed GET rechecks DNS once and never retries a refused address',async t=>{
 let count=0;
 const {library}=fixture(t,{lookup:async()=>{
  count++;if(count===1)throw Object.assign(Error('network'),{code:'EAI_AGAIN'});
  return count===2?publicLookup():[{address:'127.0.0.1',family:4}];
 },request:responses([{body:page}])});
 await library.collect(1);assert.equal(count,2);
 await assert.rejects(library.collect(1),{code:'WEBSITE_INVALID'});assert.equal(count,3);
 assert.equal(library.state().history.length,1);
});

test('discoverMedia skips favicons and store badges and importSiteMedia auto-imports same-site screenshots',async t=>{
 const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
 const html='<head><link rel="icon" href="/favicon-32x32.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta property="og:image" content="https://example.org/og-card.png"></head><body><p>Product page.</p><img src="/google-play.png"><img src="/shot-1.gif"><img src="https://cdn.thirdparty.org/banner.png"></body>';
 const seen=[];
 const {library}=fixture(t,{lookup:publicLookup,request:responses([
  {body:html},
  {headers:{'content-type':'image/png'},body:png},
  {headers:{'content-type':'image/gif'},body:gif},
  {headers:{'content-type':'image/gif'},body:gif}
 ],seen)});
 await library.collect(1);
 assert.deepEqual(library.state().media.map(m=>m.name),['og-card.png','shot-1.gif','banner.png']);
 const imported=await library.importSiteMedia(1,1);
 assert.equal(imported.length,2);
 assert.deepEqual(library.assets().map(a=>a.name).sort(),['og-card.png','shot-1.gif']);
 const shot=imported.find(a=>a.name==='shot-1.gif');
 library.remove(shot.id);
 assert.deepEqual(await library.importSiteMedia(1,1),[]);
 assert.equal(library.assets().length,1);
 assert.equal(seen.length,3);
 await library.importMedia(library.state().media.find(m=>m.name===shot.name).id,1,1);
 assert.equal(library.assets().length,2);
 assert.equal(seen.length,4);
});

test('a late automatic download cannot restore a deleted source, even after restart',async t=>{
 const image={headers:{'content-type':'image/png'},body:png};
 const seen=[],request=responses([{body:page},image,image],seen);
 let onDownload;
 const {library,open}=fixture(t,{lookup:publicLookup,request:(...args)=>{
  const req=request(...args);
  if(onDownload)onDownload();
  return req;
 }});
 await library.collect(1);
 const id=library.state().media[0].id;
 const file=await library.importMedia(id,1,1);
 onDownload=()=>library.remove(file.id);
 assert.equal(await library.importMedia(id,1,1,{automatic:true}),null);
 assert.deepEqual(library.assets(),[]);
 const restarted=open();
 assert.deepEqual(restarted.assets(),[]);
 assert.deepEqual(restarted.db.prepare('SELECT url FROM removed_site_media').all().map(row=>row.url),['https://cdn.example.org/logo.png']);
 assert.equal(seen.length,3);
});
