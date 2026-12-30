import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/server.mjs';
import {createWorkbenchAdapter} from '../public/core/adapter.js';

test('progress polling recovers after a service restart without replacing the active form state',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'progress-session-'));
 const opts={projectId:'poll-test',dataPath:join(dir,'state.sqlite')};
 let app=createApp(opts),origin='http://127.0.0.1:'+(await app.listen()).port;
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 const adapter=createWorkbenchAdapter({storage:null,location:{href:origin+'/?projectId=poll-test'},
  fetch:(path,options)=>fetch(origin+path,{...options,headers:{...options.headers,origin}})});
 await adapter.refresh();
 const raw=adapter.state.raw,old=raw.csrf;
 await app.close();app=createApp(opts);origin='http://127.0.0.1:'+(await app.listen()).port;
 const stale=await fetch(origin+'/api/live/progress',{headers:{'x-product-id':'default','x-csrf-token':old}});
 assert.equal(stale.status,403);assert.equal((await stale.json()).code,'CSRF_DENIED');
 await Promise.all([adapter.liveProgress(),adapter.libraryProgress()]);
 assert.equal(raw,adapter.state.raw);assert.notEqual(raw.csrf,old);
 const badOrigin=await fetch(origin+'/api/live/progress',{headers:{origin:'https://other.invalid','x-product-id':'default','x-csrf-token':raw.csrf}});
 assert.equal(badOrigin.status,403);
});

function sessionFixture(){
 const location={href:'http://localhost/?projectId=poll-test&productId=p1'};
 const calls=[],raw={projectId:'poll-test',productId:'p1',config:{},configVersion:1,csrf:'old'};
 const adapter=createWorkbenchAdapter({storage:{getItem:()=>JSON.stringify({inboxFilter:'system'})},location,
  fetch:async(path,options)=>{
   calls.push({path,options});
   if(path==='/api/channel-state')return Response.json(await fixture.session());
   if(options.headers['x-csrf-token']==='old'||fixture.deny)return Response.json({code:'CSRF_DENIED'},{status:403});
   return Response.json({projectId:'poll-test',productId:'p1'});
  }});
 const fixture={adapter,calls,location,session:()=>raw};
 return fixture;
}
test('an empty receipts tab remains selectable but does not become the default inbox',async()=>{
 const x=sessionFixture();x.adapter.restoreUiState();assert.equal(x.adapter.state.inboxFilter,'replies');
 await x.adapter.refresh();x.adapter.setInboxFilter('system');x.adapter.setView('inbox');
 assert.equal(x.adapter.state.inboxFilter,'system');
 x.adapter.setView('tasks');x.adapter.setView('inbox');
 assert.equal(x.adapter.state.inboxFilter,'replies');
});
test('two progress reads share one renewal, preserve form state and never retry writes',async()=>{
 const x=sessionFixture();
 await x.adapter.refresh();const original=x.adapter.state.raw;
 x.session=()=>({...original,csrf:'new',configVersion:2});
 await Promise.all([x.adapter.liveProgress(),x.adapter.libraryProgress()]);
 assert.equal(x.calls.filter(c=>c.path==='/api/channel-state').length,2);
 assert.equal(x.calls.length,6);
 assert.equal(x.adapter.state.raw,original);assert.equal(original.configVersion,1);
 for(const {options} of x.calls){assert.equal(options.headers['x-product-id'],'p1');assert.equal(options.method??'GET','GET')}
});
test('a persistent denial stops after one retry and a mismatched product cannot provide a token',async()=>{
 const x=sessionFixture();await x.adapter.refresh();x.deny=true;
 x.session=()=>({...x.adapter.state.raw,csrf:'new'});
 await assert.rejects(x.adapter.liveProgress(),{code:'READ_FAILED'});assert.equal(x.calls.length,4);
 x.session=()=>({...x.adapter.state.raw,productId:'p2',csrf:'wrong'});
 await assert.rejects(x.adapter.libraryProgress(),{code:'READ_FAILED'});
 assert.equal(x.adapter.state.raw.csrf,'new');assert.equal(x.calls.length,6);
});
test('a late session response cannot renew a different product',async()=>{
 const x=sessionFixture();await x.adapter.refresh();
 const gate=Promise.withResolvers(),started=Promise.withResolvers();
 x.session=()=>{started.resolve();return gate.promise};
 const pending=x.adapter.liveProgress();await started.promise;
 x.location.href='http://localhost/?projectId=poll-test&productId=p2';
 gate.resolve({...x.adapter.state.raw,csrf:'late'});
 await assert.rejects(pending,{code:'PROJECT_CHANGED'});
 assert.equal(x.adapter.state.raw,null);assert.equal(x.calls.length,3);
});
