import test from 'node:test';
import {dailyFixture} from './daily-fixture.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {generateBrief} from '../src/product-brief.mjs';
import {createApp} from '../src/server.mjs';
import {createWorkbenchAdapter} from '../public/core/adapter.js';

function sample(){
 return {positioning:'Notebook',features:'Save files',difference:'Mixed notes',audience:'Writers',
  scenarios:'Research',evidence:'Save files',keywords:'notes, research',
  copies:['zh-CN','en','ja','de'].map(language=>({language,tagline:'Notes',short:'Save files',long:'Save files for research.'}))};
}
async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'reviewed-product-'));
 const data={text:'Save files for research.',generate:async()=>sample()};
 const scheduler=dailyFixture(dir,'check');
 const options={...scheduler,projectId:'check',dataPath:join(dir,'store.sqlite'),libraryOptions:{
  lookup:async()=>[{address:'93.184.215.14',family:4}],
  request:(_url,_opts,callback)=>{
   const req=new EventEmitter();
   req.end=()=>{const res=Readable.from([Buffer.from('<body>'+data.text+'</body>')]);
    res.statusCode=200;res.headers={'content-type':'text/html'};res.on('close',()=>req.emit('close'));callback(res)};
   return req;
  },generateBrief:async(...args)=>({content:await data.generate(...args),model:'test-model'})
 }};
 let app,origin;
 data.open=async()=>{
  if(app){options.port=app.server.address().port;await app.close();}
  app=createApp(options);origin='http://127.0.0.1:'+(await app.listen()).port;
  return data.connect();
 };
 data.externalUpdate=body=>app.products.save('default',body);
 data.connect=async(id='default')=>{
  const adapter=createWorkbenchAdapter({storage:null,location:{href:origin+'/?projectId=check&productId='+id},
   fetch:(path,o)=>fetch(origin+path,{...o,headers:{...o.headers,origin,connection:'close'}})});
  await adapter.refresh();return adapter;
 };
 t.after(async()=>{await app?.close();rmSync(dir,{recursive:true,force:true})});
 data.adapter=await data.open();
 return data;
}
function base(a){
 const {product,library}=a.state.raw;
 return {sourceVersion:library.site.version,revision:library.revision,expectedVersion:product.version};
}
test('AI proposals require explicit approval, survive restart, and cannot overwrite earlier approvals',async t=>{
 const f=await fixture(t),a=f.adapter;
 await a.collectWebsite();await a.generateLibrary('zh-CN');
 assert.equal(a.state.raw.library.approved,null);
 const stale=base(a),edit={...sample(),positioning:'Edited'};
 await a.saveLibrary(edit,false,stale);
 assert.equal(a.state.raw.library.approved,null);
 await assert.rejects(a.saveLibrary(sample(),true,stale),{code:'BRIEF_CONFLICT'});
 await a.saveLibrary(edit,true,base(a));
 assert.equal(a.state.raw.mail.outreach.campaign.previews,undefined);
 assert.equal(a.state.raw.mail.outreach.campaign.writing,false);
 assert.deepEqual(a.state.raw.mail.outreach.campaign.tasks,[]);
 assert.deepEqual(a.state.raw.mail.outreach.drafts,[]);
 const b=await f.open();
 assert.deepEqual(b.state.raw.library.approved.content,edit);
 assert.equal(b.state.raw.library.draft,null);
 f.text='Save files and record audio.';
 await b.collectWebsite();
 assert.equal(b.state.raw.library.site.version,2);
 assert.equal(b.state.raw.library.approved.sourceVersion,1);
 await assert.rejects(b.saveLibrary(sample(),true,base(b)),{code:'BRIEF_CONFLICT'});
 await b.generateLibrary('en');
 assert.equal(b.state.raw.library.draft.sourceVersion,2);
 assert.equal(b.state.raw.library.approved.content.positioning,'Edited');
 assert.equal(b.state.raw.formalEnabled,false);
});
test('website changes and product switches isolate late replies and existing approvals',async t=>{
 const f=await fixture(t),a=f.adapter,b=await f.connect();
 await a.collectWebsite();await b.refresh();
 const started=Promise.withResolvers(),finish=Promise.withResolvers();
 f.generate=()=>{started.resolve();return finish.promise};
 const generation=a.generateLibrary('en');await started.promise;
 await assert.rejects(b.generateLibrary('en'),{code:'ACTION_BUSY'});
 await assert.rejects(b.collectWebsite(),{code:'ACTION_BUSY'});
 const change={name:'Updated Notebook',siteUrl:'https://app.domore.bot/',domain:'Notes',audience:'Writers',signature:'Team',expectedVersion:b.state.raw.product.version};
 await assert.rejects(b.updateProduct(change),{code:'ACTION_BUSY'});
 f.externalUpdate(change); // Even an out-of-band revision must invalidate the old result.
 finish.resolve(sample());
 await assert.rejects(generation,{code:'BRIEF_CONFLICT'});
 assert.equal(a.state.raw.library.draft,null);
 await a.reloadBaseline();
 f.generate=async()=>sample();await a.generateLibrary('en');await a.saveLibrary(sample(),true,base(a));
 const product={name:'Second',domain:'Office',audience:'Teams',signature:'Team',siteUrl:'https://app.domore.bot/',expectedVersion:a.state.raw.product.version};
 await a.createProject(product);
 const second=await f.connect(a.state.raw.products.find(p=>p.name==='Second').id);
 assert.equal(second.state.raw.library.approved,null);assert.equal(second.state.raw.library.site,null);
 await a.updateProduct({...product,siteUrl:'https://different.example.org/',expectedVersion:a.state.raw.product.version});
 assert.equal(a.state.raw.library.approved,null);assert.equal(a.state.raw.library.draft,null);
});
test('bad evidence, duplicate languages or missing AI do not replace a valid draft',async t=>{
 const f=await fixture(t),a=f.adapter;
 await a.collectWebsite();await a.generateLibrary('ja');
 const first=a.state.raw.library.draft;
 const broken=sample();broken.copies[1].language='ja';
 for(const content of [broken,{...sample(),evidence:'invented'}, {...sample(),features:' '},{...sample(),unexpected:'extra'}]){
  f.generate=async()=>content;
  await assert.rejects(a.generateLibrary('de'),{code:'BRIEF_INVALID'});
 }
 f.generate=async()=>{throw Error('private diagnostics')};
 await assert.rejects(a.generateLibrary('de'),{code:'BRIEF_UNAVAILABLE'});
 assert.deepEqual(a.state.raw.library.draft,first);
 assert.equal(a.state.raw.library.approved,null);
 await a.monitorLibrary(true);assert.equal(a.state.raw.library.monitor.enabled,true);
 await a.monitorLibrary(false);assert.equal(a.state.raw.library.monitor.enabled,false);
});

test('website update retains edited draft for copying but forbids approving stale material',async t=>{
 const f=await fixture(t),a=f.adapter;
 await a.collectWebsite();await a.generateLibrary('zh-CN');
 const draft={...sample(),positioning:'My edits'};
 await a.saveLibrary(draft,false,base(a));
 f.text='Save files in a new way.';await a.collectWebsite();
 const b=await f.open();
 assert.equal(b.state.raw.library.site.version,2);
 assert.equal(b.state.raw.library.draft.sourceVersion,1);
 assert.deepEqual(b.state.raw.library.draft.content,draft);
 await assert.rejects(b.saveLibrary(draft,true,base(b)),{code:'BRIEF_CONFLICT'});
 assert.equal(b.state.raw.library.approved,null);
});

test('brief generation uses injected MAH and validates exact source evidence',async()=>{
 const site={title:'Notebook',description:'Research',text:'Save files for research.'};
 const result=await generateBrief(site,'en',{generate:async(_prompt,data,schema,options)=>{assert.equal(data.text,site.text);assert.equal(options.kind,'brief');assert.equal(options.timeoutMs,1200000);assert.equal(schema.additionalProperties,false);return {content:sample(),model:'MAH fixture'}}});assert.deepEqual(result.content,sample());
 await assert.rejects(generateBrief(site,'en'),{code:'BRIEF_UNAVAILABLE'});
 await assert.rejects(generateBrief(site,'en',{generate:async()=>({content:{...sample(),evidence:'invented'},model:'fixture'})}),{code:'BRIEF_INVALID'});
 const pending=Object.assign(new Error('pending'),{code:'MAH_PENDING'});await assert.rejects(generateBrief(site,'en',{generate:async()=>{throw pending}}),error=>error===pending);
});

test('returning to an active combined sync shows progress, preserves approval and rejects a second client',async t=>{
 const f=await fixture(t),first=f.adapter;
 await first.syncLibrary('en');
 await first.saveLibrary(sample(),true,base(first));
 const approved=first.state.raw.library.approved.id;
 const started=Promise.withResolvers(),finished=Promise.withResolvers();
 f.text='Save files in a new workspace.';
 f.generate=()=>{started.resolve();return finished.promise};
 const operation=first.syncLibrary('en');
 await started.promise;
 try{
  const returning=await f.connect();
  assert.equal(returning.state.raw.library.generating,true);
  const progress=await returning.libraryProgress();
  assert.equal(progress.sourceVersion,2);
  assert.equal(progress.revision,approved);
  assert.equal(progress.generating,true);
  await assert.rejects(returning.syncLibrary('ja'),{code:'ACTION_BUSY'});
 }finally{finished.resolve(sample());await operation}
 const last=await f.connect();
 assert.equal(last.state.raw.library.generating,false);
 assert.equal(last.state.raw.library.draft.sourceVersion,2);
 assert.equal(last.state.raw.library.approved.id,approved);
 assert.equal(last.state.raw.library.approved.sourceVersion,1);
});
