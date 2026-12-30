import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.mjs';
import {Library} from '../src/library.mjs';
import {createOperations} from '../public/core/operations.js';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9XsAAAAASUVORK5CYII=','base64');
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'asset-manage-'));let store;
 const open=()=>{store?.close();store=new Store(join(dir,'data.sqlite'),{projectId:'asset-tests'});return new Library(store,()=>({siteUrl:'https://example.org',version:1}))};
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});
 return {library:open(),open,get store(){return store}};
}
test('asset metadata persists, sorts preferred first and rejects stale batches atomically',t=>{
 const x=fixture(t),l=x.library;
 const a=l.upload('first.png','image/png',png);
 const bytes=Buffer.from(png);bytes[bytes.length-1]^=1;
 const b=l.upload('second.png','image/png',bytes);
 const item=id=>({id,snapshotVersion:null,revision:0});
 l.manageAssets([item(a.id)],{role:'cover',preferred:true});
 assert.equal(l.assets()[0].id,a.id);
 assert.throws(()=>l.manageAssets([item(b.id),item(a.id)],{remove:true}),{code:'ASSET_CONFLICT'});
 assert.equal(l.assets().length,2);assert.equal(l.assetPreference(b.id,null).revision,0);
 const restarted=x.open();
 assert.deepEqual(restarted.assetPreference(a.id,null),{role:'cover',preferred:true,revision:1});
 restarted.manageAssets([{...item(a.id),revision:1},item(b.id)],{role:'screenshot'});
 assert.deepEqual(restarted.assetPreference(a.id,null),{role:'screenshot',preferred:true,revision:2});
 assert.throws(()=>restarted.manageAssets([item(b.id)],{preferred:'yes'}),{code:'ASSET_INVALID'});
 assert.throws(()=>restarted.manageAssets([{...item(b.id),revision:1},{...item(b.id),revision:1}],{remove:true}),{code:'ASSET_INVALID'});
 assert.equal(restarted.assets().length,2);
});
test('snapshot and local assets share atomic management without rewriting reviewed history',t=>{
 const x=fixture(t),l=x.library;
 const body={package:{screenshots:[{id:'reviewed'}]}};
 x.store.db.prepare('INSERT INTO material_versions(parent_version,created_at,digest,body) VALUES(NULL,?,?,?)').run('2026-01-01','fixture',JSON.stringify(body));
 const a=l.upload('local.png','image/png',png),snapshot={id:'reviewed',snapshotVersion:1,revision:0},local={id:a.id,snapshotVersion:null,revision:0};
 l.manageAssets([snapshot,local],{preferred:true,role:'cover'});
 assert.deepEqual(l.snapshotPreferences(1).reviewed,{preferred:true,role:'cover',revision:1});
 assert.throws(()=>l.manageAssets([{...snapshot,revision:1},{...local,revision:0}],{remove:true}),{code:'ASSET_CONFLICT'});
 assert.equal(l.assets().length,1);assert.deepEqual(l.removedSnapshotAssets(1),[]);
 l.manageAssets([{...snapshot,revision:1},{...local,revision:1}],{remove:true});
 assert.equal(l.assets().length,0);assert.deepEqual(l.removedSnapshotAssets(1),['reviewed']);
 assert.deepEqual(x.store.materials().package,body.package);
});
test('batch changes conflict with sending the same attachment while other assets remain independent',()=>{
 const operations=createOperations(),release=operations.acquire('/api/mail/send',{candidateId:'c',assetIds:['a']});
 const manage=id=>operations.busy('/api/library/manage',{items:[{id,snapshotVersion:null,revision:0}]});
 assert.equal(manage('a'),true);assert.equal(manage('b'),false);release();assert.equal(manage('a'),false);
});

test('authenticated API and adapter persist metadata and reject a stale partial batch',async t=>{
 const {createApp}=await import('../src/server.mjs');
 const {createWorkbenchAdapter}=await import('../public/core/adapter.js');
 const dir=mkdtempSync(join(tmpdir(),'asset-http-'));
 const app=createApp({projectId:'asset-api',dataPath:join(dir,'state.sqlite')});
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 const origin='http://127.0.0.1:'+(await app.listen()).port;
 const adapter=createWorkbenchAdapter({storage:null,location:{href:origin+'/?projectId=asset-api'},
  fetch:(path,options)=>fetch(origin+path,{...options,headers:{...options.headers,origin}})});
 await adapter.refresh();
 await adapter.addAsset(new File([png],'first.png',{type:'image/png'}));
 const asset=adapter.currentProject().library.assets[0];
 const item={id:asset.id,snapshotVersion:null,revision:0};
 await adapter.manageAssets([item],{preferred:true,role:'cover'});
 const saved=adapter.currentProject().library.assets[0];
 assert.equal(saved.revision,1);assert.equal(saved.preferred,true);assert.equal(saved.role,'cover');
 await assert.rejects(adapter.manageAssets([item],{remove:true}),{code:'ASSET_CONFLICT'});
 await adapter.refresh();assert.equal(adapter.currentProject().library.assets.length,1);
 await adapter.manageAssets([{...item,revision:1}],{remove:true});
 assert.equal(adapter.currentProject().library.assets.length,0);
});
