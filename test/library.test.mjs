import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {Library,initLibrary,publicAddress,collectWebsite,extractPage} from '../src/library.mjs';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9XsAAAAASUVORK5CYII=','base64');
function responseRequest(pages,seen=[]){
 return (url,options,callback)=>{
  seen.push({url:url.href,options});
  const req=new EventEmitter();req.end=()=>queueMicrotask(()=>{
   const page=pages.shift();const res=new EventEmitter();res.statusCode=page.status??200;res.headers=page.headers??{'content-type':'text/html'};
   res.resume=()=>assert.fail('redirect body must not be drained');res.destroy=error=>{if(error)res.emit('error',error);req.emit('close')};
   callback(res);
   if(res.statusCode===200)queueMicrotask(()=>{res.emit('data',Buffer.from(page.body??'<title>Product</title><body>Product facts</body>'));res.emit('end');req.emit('close')});
   else req.emit('close');
  });req.destroy=error=>{req.emit('error',error);req.emit('close')};return req;
 };
}
const lookup=async()=>[{address:'93.184.215.14',family:4}];
function fixture(t,options={}){
 const dir=mkdtempSync(join(tmpdir(),'reach-library-')),path=join(dir,'state.sqlite');
 let store;const product={id:'default',siteUrl:'https://example.org/',version:1};
 const open=()=>{store?.close();store=new Store(path,{projectId:'library'});store.transaction(()=>initLibrary(store.db));return new Library(store,()=>product,options)};
 const library=open();t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});return {library,open,product};
}
test('public network policy rejects IP literals and private DNS on every redirect',async()=>{
 for(const value of ['127.0.0.1','10.0.0.1','172.20.0.1','192.168.1.1','169.254.169.254','100.100.1.1','0.0.0.0','198.18.1.1','192.0.2.1','192.88.99.2','198.51.100.2','203.0.113.2','::1','::ffff:8.8.8.8','2001:db8::1','2001::2','fc00::1','fe80::1','3fff::1','2001:0db8::1','2001:0000:0:0:0:0:0:1','2001:0010::1','2002:0808:0808::1','3fff:0fff::1'])assert.equal(publicAddress(value),false,value);
 for(const value of ['8.8.8.8','93.184.215.14','2606:4700:4700::1111'])assert.equal(publicAddress(value),true,value);
 for(const value of ['http://127.0.0.1','http://[::1]/','file:///tmp/test','https://user:pass@example.org','https://example.org:444/'])await assert.rejects(collectWebsite(value),{code:'WEBSITE_INVALID'});
 await assert.rejects(collectWebsite('https://example.org',{lookup:async()=>[{address:'10.1.1.1',family:4}],request:()=>assert.fail('private request')}),{code:'WEBSITE_INVALID'});
 await assert.rejects(collectWebsite('https://example.org',{lookup,request:responseRequest([{status:302,headers:{location:'https://other.example.org'}}])}),{code:'WEBSITE_INVALID'});
 let calls=0;
 await assert.rejects(collectWebsite('https://example.org',{lookup:async()=>[{address:++calls===1?'93.184.215.14':'127.0.0.1',family:4}],request:responseRequest([{status:301,headers:{location:'/redirect'}}])}),{code:'WEBSITE_INVALID'});
});
test('actual connection uses the verified DNS result and extracts inert text',async()=>{
 const seen=[];
 const result=await collectWebsite('https://example.org/',{lookup,request:responseRequest([{body:'<title>Example &amp; Product</title><meta name="description" content="Helpful &amp; clear"><body><script>steal()</script><style>bad</style><h1>Useful product</h1><p>For teams</p></body>'}],seen)});
 assert.equal(result.title,'Example & Product');assert.equal(result.description,'Helpful & clear');assert.equal(result.text,'Useful product For teams');
 seen[0].options.lookup('example.org',{},(err,address,family)=>{assert.equal(err,null);assert.equal(address,'93.184.215.14');assert.equal(family,4)});
 seen[0].options.lookup('example.org',{all:true},(err,addresses)=>{assert.equal(err,null);assert.deepEqual(addresses,[{address:'93.184.215.14',family:4}])});
 assert.equal(extractPage('<body>'+('A'.repeat(30000))+'</body>').text.length,20000);
});
test('collection version checks prevent late website results and preserve history on failure',async t=>{
 const {library,product,open}=fixture(t,{lookup,request:responseRequest([{body:'<title>First</title><body>First facts</body>'},{status:500}])});
 await library.collect(1);assert.equal(library.state().site.title,'First');assert.equal(library.state().history.length,1);
 await assert.rejects(library.collect(1),{code:'WEBSITE_FETCH_FAILED'});assert.equal(library.state().site.text,'First facts');
 product.siteUrl='https://different.org/';product.version++;
 assert.equal(library.state().site,null);assert.equal(library.siteVersion(1).text,'First facts');
 await assert.rejects(library.collect(1),{code:'PRODUCT_CONFLICT'});
 assert.equal(open().state().history.length,1);
});
test('upload validates signatures and persists product-local bytes across restart',t=>{
 const {library,open}=fixture(t);
 const asset=library.upload('screenshot.png','image/png',png);
 assert.equal(library.upload('duplicate.png','image/png',png).id,asset.id);
 assert.deepEqual(library.file(asset.id).bytes,png);
 for(const [name,type,bytes]of [['../secret.png','image/png',png],['bad.jpg','image/jpeg',png],['script.svg','image/svg+xml',Buffer.from('<svg/>')],['huge.png','image/png',Buffer.alloc(20*1024*1024+1)],['truncated.png','image/png',png.subarray(0,10)]])assert.throws(()=>library.upload(name,type,bytes),{code:'ASSET_INVALID'});
 const mp4=Buffer.alloc(24);mp4.writeUInt32BE(24,0);mp4.write('ftyp',4);mp4.write('isom',8);mp4.write('isommp41',16);
 assert.equal(library.upload('demo.mp4','video/mp4',mp4).type,'video/mp4');
 const next=open();assert.deepEqual(next.file(asset.id).bytes,png);assert.equal(next.state().assets.length,2);
 next.remove(asset.id);assert.throws(()=>next.file(asset.id),{code:'ASSET_NOT_FOUND'});
 assert.equal(next.state().assets.length,1);
});
test('product change during an in-flight collection prevents saved facts',async t=>{
 let finish;
 const {library,product}=fixture(t,{lookup:async()=>{await new Promise(resolve=>finish=resolve);return lookup()},request:responseRequest([{}])});
 const work=library.collect(1);product.version=2;finish();await assert.rejects(work,{code:'PRODUCT_CONFLICT'});assert.equal(library.state().history.length,0);
});

test('Fake-IP uses only fixed public DoH then pins the validated destination',async()=>{
 const resolverCalls=[],pageCalls=[];
 const result=await collectWebsite('https://example.org/',{
  lookup:async()=>[{address:'198.18.1.9',family:4}],
  dohRequest:responseRequest([{headers:{'content-type':'application/dns-json'},body:JSON.stringify({Status:0,Answer:[{type:1,data:'93.184.215.14'}]})}],resolverCalls),
  request:responseRequest([{}],pageCalls)
 });
 assert.equal(result.title,'Product');
 assert.equal(resolverCalls[0].url,'https://cloudflare-dns.com/dns-query?name=example.org&type=A');
 resolverCalls[0].options.lookup('cloudflare-dns.com',{},(error,address)=>{assert.equal(error,null);assert.equal(address,'1.1.1.1')});
 pageCalls[0].options.lookup('example.org',{},(error,address)=>{assert.equal(error,null);assert.equal(address,'93.184.215.14')});
 await assert.rejects(collectWebsite('https://example.org/',{
  lookup:async()=>[{address:'198.19.1.1',family:4}],
  dohRequest:responseRequest([{headers:{'content-type':'application/dns-json'},body:JSON.stringify({Status:0,Answer:[{type:1,data:'127.0.0.1'}]})}]),
  request:()=>assert.fail('unverified address must not connect')
 }));
 await assert.rejects(collectWebsite('https://example.org/',{
  lookup:async()=>[{address:'198.18.1.1',family:4},{address:'10.0.0.1',family:4}],
  dohRequest:()=>assert.fail('mixed private answers must not use fallback'),
  request:()=>assert.fail('private connection')
 }),{code:'WEBSITE_INVALID'});
});
