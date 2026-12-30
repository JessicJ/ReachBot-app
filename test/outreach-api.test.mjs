import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {createApp} from '../src/server.mjs';
import {createWorkbenchAdapter} from '../public/core/adapter.js';

test('独立产品从官网采集到图片视频投稿，OAuth 回调后同步关联回复并停止跟进',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'reach-outreach-'));
 let credentials,auth,mime;
 const options={projectId:'outreach',dataPath:join(dir,'data.sqlite'),
  liveOptions:{search:async()=>[{name:'Publisher',host:'publisher.example',url:'https://publisher.example',sourceUrl:'https://news.google.com/articles/test',title:'Product coverage'}]},
  libraryOptions:{lookup:async()=>[{address:'93.184.215.14',family:4}],request:(url,opts,callback)=>{
   const req=new EventEmitter();
   req.end=()=>{const res=Readable.from([Buffer.from('<title>Product</title><body>Product facts</body>')]);res.statusCode=200;res.headers={'content-type':'text/html'};res.on('close',()=>req.emit('close'));callback(res)};
   return req;
  }},
  gmailOptions:{vault:{read:async()=>credentials,write:async v=>{credentials=v},remove:async()=>{credentials=null}},
   openBrowser:async url=>{auth=new URL(url)},fetch:async(url,opts)=>{
    if(url.endsWith('/token'))return Response.json({access_token:'fixture-access',refresh_token:'fixture-refresh',expires_in:3600,scope:'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly'});
    if(url.endsWith('/profile'))return Response.json({emailAddress:'sender@example.test'});
    if(url.endsWith('/messages/send')){mime=Buffer.from(JSON.parse(opts.body).raw,'base64url').toString();return Response.json({id:'sent',threadId:'abc'})}
    if(url.includes('/threads/'))return Response.json({id:'abc',messages:[{id:'sent',payload:{headers:[{name:'Message-ID',value:mime.match(/Message-ID: (.+)/)[1]}]}},{id:'reply',snippet:'Reply received'}]});
    throw Error('Unexpected provider call');
   }}};
 let app=createApp(options),origin;
 const start=async()=>{origin='http://127.0.0.1:'+(await app.listen()).port};
 await start();t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 const adapterFor=async id=>{
  const adapter=createWorkbenchAdapter({storage:null,location:{href:origin+'/?projectId=outreach&productId='+id},fetch:(path,o)=>fetch(origin+path,{...o,headers:{...o.headers,origin}})});
  await adapter.refresh();return adapter;
 };
 const first=await adapterFor('default');
 await first.createProject({name:'Example',siteUrl:'https://example.org/',domain:'Tools',audience:'Teams',signature:'Example team',expectedVersion:1});
 const id=first.state.raw.products.find(p=>p.name==='Example').id;
 const a=await adapterFor(id);
 await a.collectWebsite();assert.equal((await a.libraryRead('version',1)).text,'Product facts');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9XsAAAAASUVORK5CYII=','base64');
 await a.addAsset(new File([png],'截图.png',{type:'image/png'}));
 const imageId=a.currentProject().library.assets[0].id;
 assert.deepEqual(Buffer.from(await (await a.libraryRead('file',imageId)).arrayBuffer()),png);
 assert.equal((await fetch(origin+'/api/library/file/'+imageId,{headers:{'x-product-id':id,'x-csrf-token':first.state.raw.csrf}})).status,403);
 const mp4=Buffer.alloc(24);mp4.writeUInt32BE(24);mp4.write('ftyp',4);mp4.write('isom',8);mp4.write('isommp41',16);
 await a.addAsset(new File([mp4],'video.mp4',{type:'video/mp4'}));
 await a.configureGmail(new File([JSON.stringify({installed:{client_id:'isolated.apps.googleusercontent.com',client_secret:'fixture-only',auth_uri:'https://accounts.google.com/o/oauth2/auth',token_uri:'https://oauth2.googleapis.com/token'}})],'client.json'));
 await a.gmailAction('connect');
 const callback=new URL(auth.searchParams.get('redirect_uri'));callback.searchParams.set('state',auth.searchParams.get('state'));callback.searchParams.set('code','test');
 assert.equal((await fetch(callback)).status,200);
 await a.refresh();assert.equal(a.currentProject().gmail.connected,true);
 await a.mailAction('enable');
 await a.liveAction('search',{query:'productivity',market:'GB',expectedVersion:1});
 const c=a.currentProject().live.candidates[0];
 assert.equal(a.state.raw.formalEnabled,true);
 await a.mailAction('send',{expectedSender:'sender@example.test',candidateId:c.id,expectedVersion:c.version,to:'editor@example.test',subject:'Example',text:'Product facts',assetIds:a.currentProject().library.assets.map(f=>f.id),confirmed:true,followupText:'Checking back',reason:'Requested by editor'});
 assert.match(mime,/image\/png/);assert.match(mime,/video\/mp4/);
 assert.equal(a.currentProject().mail.threads[0].followupStatus,'waiting');
 await a.mailAction('poll');
 const thread=a.currentProject().mail.threads[0];assert.equal(thread.followupStatus,'stopped');assert.equal(thread.replies[0].text,'Reply received');
 await first.refresh();assert.equal(first.currentProject().mail.threads.length,0);assert.equal(first.currentProject().library.assets.length,0);assert.equal(first.currentProject().gmail.connected,false);
 await app.close();app=createApp(options);await start();
 const reopened=await adapterFor(id);assert.equal(reopened.currentProject().mail.enabled,false);assert.equal(reopened.currentProject().mail.threads[0].followupStatus,'stopped');assert.equal(reopened.currentProject().library.assets.length,2);
 await reopened.deleteAsset(imageId);assert.equal(reopened.currentProject().library.assets.length,1);
});
