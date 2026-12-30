import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../src/server.mjs';
import {createWorkbenchAdapter} from '../public/core/adapter.js';

test('quota HTTP settings retain today’s calls and product isolation across conflicting saves and local midnight',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'reach-quota-'));
 let now=new Date('2026-12-16T15:59:00Z');
 const projectId='quota-http',app=createApp({projectId,dataPath:join(dir,'state.sqlite'),runControlOptions:{clock:()=>now}});
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 app.store.saveConfig({...app.store.config(),timezone:'Asia/Shanghai'});
 for(let i=0;i<3;i++)app.store.reserveCall('existing',now);
 await app.listen();
 const origin='http://127.0.0.1:'+app.server.address().port;
 const client=(id='default')=>createWorkbenchAdapter({
  location:{href:origin+'/?projectId='+projectId+'&productId='+id},storage:null,
  fetch:(path,options)=>fetch(origin+path,{...options,headers:{...options.headers,origin,connection:'close'}})
 });
 const editor=client(),other=client();
 await editor.refresh();await other.refresh();
 const before=editor.currentProject();
 const created=await fetch(origin+'/api/products/create',{method:'POST',headers:{
  origin,connection:'close','content-type':'application/json','x-csrf-token':editor.state.raw.csrf,'x-product-id':'default'
 },body:JSON.stringify({name:'Independent',siteUrl:'https://second.example/',domain:'Tools',audience:'Teams',signature:'Team',expectedVersion:1})});
 assert.equal(created.status,200);
 const second=client((await created.json()).product.id);await second.refresh();
 const saved=second.currentProject().config;
 await editor.saveProjectSettings({dailyCalls:200,runCalls:50});
 assert.deepEqual(editor.currentProject().config,{...before.config,dailyCalls:200,runCalls:50});
 assert.deepEqual(editor.currentProject().budget.daily,{used:3,remaining:197,limit:200});
 await assert.rejects(other.saveProjectSettings({dailyCalls:99}),{code:'CONFIG_CONFLICT'});
 await assert.rejects(editor.saveProjectSettings({runCalls:0}),{code:'CONFIG_INVALID'});
 await editor.refresh();
 assert.equal(editor.currentProject().config.runCalls,50);
 await editor.saveProjectSettings({dailyCalls:2});
 assert.deepEqual(editor.currentProject().budget.daily,{used:3,remaining:0,limit:2});
 await second.refresh();assert.deepEqual(second.currentProject().config,saved);
 assert.equal(second.currentProject().budget.daily.used,0);
 now=new Date('2026-12-16T16:00:00Z');await editor.refresh();
 assert.equal(editor.currentProject().budget.day,'2026-12-17');
 assert.deepEqual(editor.currentProject().budget.daily,{used:0,remaining:2,limit:2});
});
