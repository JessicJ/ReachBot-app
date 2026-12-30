import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.mjs';
import {initMail} from '../src/mail.mjs';
import {OutreachResults,outreachStopped} from '../src/outreach-results.mjs';
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'outreach-results-')),path=join(dir,'state.sqlite'),store=new Store(path,{projectId:'workspace-product'});initMail(store.db);
 const x={dir,path,store,results:new OutreachResults({store,clock:()=>new Date('2026-02-15T10:00:00Z')})};
 t.after(()=>{x.store.close();rmSync(dir,{recursive:true,force:true})});
 x.candidate=(id,status='shortlisted')=>x.store.db.prepare('INSERT INTO news_candidates(id,host,status,at,version) VALUES(?,?,?,?,1)').run(id,id+'.example.org',status,'2026-01-01T00:00:00Z');
 x.delivery=(id,status='sent',followupStatus='waiting')=>x.store.db.prepare('INSERT INTO gmail_deliveries VALUES(?,?,?)').run(id,id+'@example.org',JSON.stringify({candidateId:id,status,followupStatus,at:'2026-01-01T00:00:00Z',replies:[]}));
 return x;
}
const body=(candidateId,status='pending',url='',expectedVersion=0)=>({candidateId,status,url,expectedVersion});

test('sent receipts and manual submissions receive independent versioned results with audit history',t=>{
 const x=fixture(t);x.candidate('sent');x.delivery('sent');x.candidate('manual','submitted');
 assert.equal(x.results.state([]).outcomes.length,2);assert.ok(x.results.state([]).outcomes.every(row=>row.status==='pending'&&row.version===0));
 const result=x.results.save(body('sent','published','https://publication.example.org/review'));assert.equal(result.version,1);assert.equal(result.status,'published');assert.equal(outreachStopped(x.store.db,'sent'),true);
 assert.throws(()=>x.results.save(body('sent','rejected')),e=>e.code==='OUTREACH_CONFLICT');
 x.results.save(body('sent','pending','',1));assert.equal(outreachStopped(x.store.db,'sent'),true);assert.equal(JSON.parse(x.store.db.prepare('SELECT body FROM gmail_deliveries WHERE candidate_id=?').get('sent').body).followupStatus,'stopped');
 x.results.save(body('manual','rejected'));assert.equal(outreachStopped(x.store.db,'manual'),true);
 const history=x.store.db.prepare('SELECT * FROM outreach_result_history ORDER BY id').all();assert.equal(history.length,3);assert.equal(history[1].previous_status,'published');assert.equal(history[1].status,'pending');assert.ok(history.every(row=>row.source==='manual'));
 x.store.close();x.store=new Store(x.path,{projectId:'workspace-product'});x.results=new OutreachResults({store:x.store});assert.equal(x.results.state([]).outcomes.find(row=>row.candidateId==='sent').version,2);assert.equal(outreachStopped(x.store.db,'sent'),true);
});

test('refusal and bounce stop follow-up while existing recipient blocks cannot be removed',t=>{
 const x=fixture(t);for(const id of ['rejected','bounced']){x.candidate(id);x.delivery(id,'sent','blocked');x.store.db.prepare('INSERT INTO gmail_blocked_recipients VALUES(?,?)').run(id+'@example.org','2026-01-01');x.results.save(body(id,id));x.results.save(body(id,'pending','',1));assert.equal(outreachStopped(x.store.db,id),true);assert.equal(JSON.parse(x.store.db.prepare('SELECT body FROM gmail_deliveries WHERE candidate_id=?').get(id).body).followupStatus,'blocked')}
 assert.equal(x.store.db.prepare('SELECT count(*) n FROM gmail_blocked_recipients').get().n,2);
});

test('unsent and unknown receipts, foreign candidates, invalid URLs and extra fields are refused without writes',t=>{
 const x=fixture(t);x.candidate('unsent');x.candidate('unknown');x.delivery('unknown','unknown');x.candidate('sent');x.delivery('sent');
 for(const id of ['unsent','unknown','foreign'])assert.throws(()=>x.results.save(body(id,'rejected')),e=>e.code==='OUTREACH_NOT_ELIGIBLE');
 for(const url of ['', 'http://publication.example.org/','https://127.0.0.1/','https://user:pass@publication.example.org/','https://private.local/'])assert.throws(()=>x.results.save(body('sent','published',url)),e=>e.code==='OUTREACH_INVALID');
 for(const value of [{...body('sent'),unexpected:true},{...body('sent'),status:'sent'},{...body('sent'),expectedVersion:-1},body('sent','rejected','https://publication.example.org/')])assert.throws(()=>x.results.save(value),e=>e.code==='OUTREACH_INVALID');
 assert.equal(x.store.db.prepare('SELECT count(*) n FROM outreach_result_history').get().n,0);
 x.store.db.prepare("UPDATE project_binding SET project_id='other-product'").run();assert.throws(()=>x.results.save(body('sent')),e=>e.code==='PROJECT_MISMATCH');assert.throws(()=>x.results.state([]),e=>e.code==='PROJECT_MISMATCH');
});

test('statistics count persisted send receipts and replied threads, never infer bounce or rejection from mail text',t=>{
 const x=fixture(t);for(const id of ['a','b','c','d'])x.candidate(id);x.delivery('a');x.delivery('b');x.delivery('c','unknown');x.delivery('d','failed');
 const recorded=JSON.parse(x.store.db.prepare('SELECT body FROM gmail_deliveries WHERE candidate_id=?').get('a').body);recorded.replies=[{text:'A saved received message'}];x.store.db.prepare('UPDATE gmail_deliveries SET body=? WHERE candidate_id=?').run(JSON.stringify(recorded),'a');
 const state=x.results.state([{candidateId:'a',replies:[{text:'Rejected and bounced?'}]},{candidateId:'a',replies:[{text:'Duplicate view'}]},{candidateId:'b',replies:[]},{candidateId:'foreign',replies:[{}]}]);
 assert.deepEqual(state.stats,{sent:2,unknown:1,replied:1,published:0,rejected:0,bounced:0});assert.equal(state.outcomes.length,2);
 x.results.save(body('b','bounced'));assert.equal(x.results.state([]).stats.bounced,1);
});

test('uninitialized outcome table is compatible and separate product databases do not share results',t=>{
 const a=fixture(t),b=fixture(t);for(const x of [a,b]){x.candidate('same');x.delivery('same')}
 a.results.save(body('same','rejected'));assert.equal(outreachStopped(a.store.db,'same'),true);assert.equal(outreachStopped(b.store.db,'same'),false);
 b.store.db.exec('DROP TABLE outreach_results');assert.equal(outreachStopped(b.store.db,'same'),false);
});
