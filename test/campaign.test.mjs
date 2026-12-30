import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/server.mjs';
import {setLang} from '../public/core/i18n.js';
import {createWorkbenchAdapter} from '../public/core/adapter.js';
const drain=async campaign=>{
 while(campaign.active.size)await Promise.all([...campaign.active.values()].map(x=>x.task));
};
function fixture(t,generateTranslation=async(_prompt,data)=>({content:data.target?{subject:'产品',text:'译文'}:{subject:'Product',text:'Notes'}})){
 const dir=mkdtempSync(join(tmpdir(),'domore-campaign-'));
 const options={projectId:'campaign-test',dataPath:join(dir,'data.sqlite'),mailOptions:{generateTranslation}};
 let app;
 function open(){
  app=createApp(options);
  app.briefs.state=()=>({site:{version:1},approved:{id:7,sourceVersion:1,content:{positioning:'Notebook'}}});
  return app;
 }
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 return {app:open(),open,options};
}
test('review preferences persist independently and reject removed style inputs',async t=>{
 const {app}=fixture(t);
 app.campaign.action('preferences',{version:0,mode:'individual'});
 assert.deepEqual(app.campaign.preferences(),{version:1,mode:'individual'});
 assert.throws(()=>app.campaign.action('preferences',{version:1,mode:'smart',tone:'direct'}),{code:'BODY_INVALID'});
 assert.throws(()=>app.campaign.action('preview',{profileId:7,version:1,language:'en'}),{code:'BODY_INVALID'});
 assert.equal(app.campaign.rows().length,0);
});
test('late translation cannot be reused after editing a draft',async t=>{
 let release;
 const {app}=fixture(t,()=>new Promise(resolve=>{release=resolve}));
 const draft={candidateId:'a',version:1,subject:'Team',text:'Notes',stale:false};
 app.drafts.get=()=>draft;app.drafts.list=()=>[draft];
 const body={candidateId:'a',version:1};
 app.campaign.action('translate',body);
 await Promise.resolve();
 assert.throws(()=>app.campaign.action('translate',body),{code:'ACTION_BUSY'});
 draft.version=2;
 release({content:{subject:'过期',text:'旧稿'}});await drain(app.campaign);
 assert.deepEqual(app.campaign.state().translations,[]);
 assert.equal(app.campaign.translation(body).status,'failed');
 assert.equal(app.campaign.translation({...body,version:2}).status,'failed');
});
test('upgrading an older store initializes campaign tables exactly once',async t=>{
 const {app,open}=fixture(t);
 const tables=['campaign_preferences','campaign_schedule','campaign_sources','campaign_work','outreach_review_calls'];
 for(const table of tables)app.store.db.exec('DROP TABLE '+table);
 await app.close();
 const second=open();
 const schema=a=>a.store.db.prepare('SELECT name,sql FROM sqlite_master ORDER BY name').all();
 const baseline=schema(second);
 assert.ok(tables.every(name=>baseline.some(row=>row.name===name)));
 await second.close();const third=open();assert.deepEqual(schema(third),baseline);
});
test('legacy connected mailbox needs no credentials for startup, refresh, polling or restart',async t=>{
 let reads=0,network=0;
 const {app,open,options}=fixture(t);
 options.gmailOptions={vault:{read:async()=>{reads++;throw Error('unexpected read')}},fetch:async()=>{network++;throw Error('unexpected request')}};
 app.store.db.prepare('UPDATE gmail_connection SET configured=1,connected=1,account_digest=?,account_email=NULL').run('a'.repeat(64));
 await app.close();
 for(let i=0;i<2;i++){
  const current=open(),origin='http://127.0.0.1:'+(await current.listen()).port;
  for(let n=0;n<3;n++){
   const state=await (await fetch(origin+'/api/channel-state',{signal:AbortSignal.timeout(3000)})).json();
   assert.equal(state.gmail.connected,true);assert.equal(state.mail.account,null);
   assert.equal(state.mail.enabled,false);assert.equal(state.mail.outreach.campaign.preferences.mode,'smart');
   const headers={'x-csrf-token':state.csrf,'x-product-id':state.productId,origin};
   for(const path of ['/api/state','/api/live/progress','/api/workbench/progress']){
    const response=await fetch(origin+path,{headers});assert.equal(response.status,200);await response.json();
   }
  }
  await current.tick();
  assert.equal(reads,0);assert.equal(network,0);
  if(i===0)await current.close();
 }
});
test('confirmed profiles do not queue samples, and upgrade retires pending samples',async t=>{
 let calls=0;
 const {app,open}=fixture(t,async()=>{calls++;throw Error('unexpected generation')});
 app.campaign.insert('preview','legacy',{profileId:7,language:'en'});
 app.store.db.prepare('INSERT INTO mah_tasks VALUES(?,?,?,?,?)').run('old-translation','translate','old-digest','submitted',new Date().toISOString());
 app.store.db.prepare('INSERT INTO mah_tasks VALUES(?,?,?,?,?)').run('real-translation','translate','real-digest','submitted',new Date().toISOString());
 app.campaign.insert('translate','legacy-translate',{previewId:'legacy',taskId:'old-translation'});
 app.store.db.prepare('INSERT OR REPLACE INTO campaign_preferences VALUES(1,?)').run(JSON.stringify({version:3,mode:'individual',tone:'direct',length:'short',focus:'value'}));
 await app.close();const reopened=open();
 reopened.campaign.wake();await drain(reopened.campaign);
 assert.equal(reopened.campaign.rows().length,0);assert.equal(calls,0);
 assert.equal(reopened.store.db.prepare('SELECT status FROM mah_tasks WHERE id=?').get('old-translation').status,'failed');
 assert.equal(reopened.store.db.prepare('SELECT status FROM mah_tasks WHERE id=?').get('real-translation').status,'submitted');
 assert.deepEqual(reopened.campaign.preferences(),{version:3,mode:'individual'});
 assert.equal(reopened.drafts.list().length,0);assert.equal(reopened.queue.list().length,0);
});

test('upgrade invalidates previously submitted style work without reissuing it',async t=>{
 let calls=0;const {app,open}=fixture(t,async()=>{calls++;throw Error('unexpected generation')});
 const db=app.store.db;
 db.exec('CREATE TABLE outreach_preferences(task_id TEXT PRIMARY KEY,body TEXT NOT NULL)');
 db.prepare('INSERT INTO mah_tasks VALUES(?,?,?,?,?)').run('legacy','outreach','digest','submitted',new Date().toISOString());
 db.prepare('INSERT INTO outreach_preferences VALUES(?,?)').run('legacy',JSON.stringify({tone:'direct'}));
 app.campaign.insert('draft','candidate',{candidateId:'candidate',taskId:'legacy',reserved:true,preferences:{tone:'direct'}});
 await app.close();const reopened=open();reopened.campaign.wake();await drain(reopened.campaign);
 assert.equal(calls,0);assert.equal(reopened.campaign.rows()[0].status,'failed');
 assert.equal(reopened.store.db.prepare('SELECT status FROM mah_tasks WHERE id=?').get('legacy').status,'failed');
 assert.equal(reopened.store.db.prepare("SELECT 1 FROM sqlite_master WHERE name='outreach_preferences'").get(),undefined);
});

test('user-requested Chinese translation does not consume or block on automated daily quota',async t=>{
 const {app}=fixture(t);
 app.store.saveConfig({...app.store.config(),dailyCalls:1});
 app.store.reserveCall('existing-auto',app.drafts.clock());
 const draft={candidateId:'a',version:1,subject:'Team',text:'Notes',stale:false};
 app.drafts.get=()=>draft;app.drafts.list=()=>[draft];
 app.campaign.action('translate',{candidateId:'a',version:1});
 await drain(app.campaign);
 assert.deepEqual(app.campaign.translation({candidateId:'a',version:1}),{status:'done',subject:'产品',text:'译文'});
 assert.equal(app.store.db.prepare('SELECT count(*) n FROM calls').get().n,1);
});
