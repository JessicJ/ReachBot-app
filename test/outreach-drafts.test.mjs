import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {OutreachDrafts} from '../src/outreach-drafts.mjs';
const critique=(issues=[])=>({issues,dimensions:Object.fromEntries(['headline','fit','value','specificity','tone'].map(k=>[k,{score:14,reason:'缺少具体读者问题',suggestion:'突出实际场景'}]))});
function fixture(t,generate){
 const dir=mkdtempSync(join(tmpdir(),'outreach-drafts-test-'));
 const store=new Store(join(dir,'state.sqlite'),{projectId:'fixture'});t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});
 const product={name:'Notebook',siteUrl:'https://notebook.example/',signature:'Notebook team',version:1};
 const candidate={id:'candidate',version:1,name:'Research notes magazine',market:'DE',title:'Research workflows for teams',sourceUrl:'https://magazine.example/article',quality:{url:'https://magazine.example/',text:'We cover research workflows for teams.',email:'editor@magazine.example'}};
 const state={site:{version:1,url:product.siteUrl},approved:{id:1,sourceVersion:1,content:{positioning:'Research notebook',features:'Group notes',audience:'Research teams',scenarios:'Research workflows',difference:'Not stated'}}};
 const live={state:()=>({candidates:[candidate]})},briefs={state:()=>state};
 const calls=[];
 const drafts=new OutreachDrafts({store,product:()=>product,live,briefs,generate:generate??(async(prompt,data,schema,options)=>{calls.push({prompt,data,schema,options});return {content:{subject:'Research notebook introduction',text:'Our notebook groups research notes for teams.',rationale:'渠道关注团队研究流程，因此介绍笔记整理功能。',issues:[],quote:'research workflows for teams'},model:'fixture'}}),clock:()=>new Date('2026-12-15T12:00:00Z')});
 return {drafts,store,product,candidate,state,calls,input:{candidateId:'candidate',expectedVersion:1,draftVersion:0,language:'auto'}};
}
test('prepares bound localized drafts, attaches local website and signature without consuming automated quota',async t=>{
 const f=fixture(t),draft=await f.drafts.prepare(f.input);assert.equal(draft.version,1);assert.equal(draft.to,'editor@magazine.example');assert.equal(draft.language,'de');assert.equal(draft.stale,false);assert.match(draft.text,/https:\/\/notebook.example\/\n\nNotebook team$/);assert.equal(f.store.db.prepare('SELECT count(*) n FROM calls').get().n,0);
 assert.equal(JSON.stringify(f.calls[0].data).includes('editor@'),false);assert.equal(JSON.stringify(f.calls[0].data).includes('Notebook team'),false);assert.equal(f.calls[0].options.timeoutMs,1200000);assert.equal(f.calls[0].schema.additionalProperties,false);assert.equal(f.drafts.list().length,1);
 const edited=f.drafts.edit({candidateId:'candidate',draftVersion:1,to:'review@magazine.example',subject:'Edited subject',text:'My manual text'});assert.equal(edited.version,2);assert.equal(f.store.db.prepare('SELECT count(*) n FROM outreach_drafts').get().n,2);assert.equal(f.drafts.get('candidate').text,'My manual text');
 assert.throws(()=>f.drafts.edit({candidateId:'candidate',draftVersion:1,to:'',subject:'Old edit',text:'Changed'}),{code:'DRAFT_CONFLICT'});
});
test('news titles without quality still support manual drafts and never invent a recipient',async t=>{
 const f=fixture(t);delete f.candidate.quality;f.candidate.title='We cover research workflows for teams';f.product.signature='Notebook team\nProduct outreach';
 const draft=await f.drafts.prepare({...f.input,draftVersion:undefined}).catch(()=>null);assert.equal(draft,null);
 const {draftVersion,...input}=f.input;const result=await f.drafts.prepare(input);assert.equal(result.to,'');assert.equal(result.sourceUrl,f.candidate.sourceUrl);
});
test('missing approvals and current website changes reject before AI',async t=>{
 const f=fixture(t);f.state.approved=null;await assert.rejects(f.drafts.prepare(f.input),{code:'DRAFT_CONFLICT'});assert.equal(f.calls.length,0);
 const g=fixture(t);g.state.site.version=2;await assert.rejects(g.drafts.prepare(g.input),{code:'DRAFT_CONFLICT'});assert.equal(g.calls.length,0);
});
test('candidate, product, approved and evidence revisions invalidate saved drafts',async t=>{
 for(const mutate of [f=>f.product.version++,f=>f.candidate.version++,f=>f.state.approved.id++,f=>f.state.site.version++,f=>f.candidate.quality.text+=' New facts']){
  const f=fixture(t);await f.drafts.prepare(f.input);mutate(f);assert.equal(f.drafts.get('candidate').stale,true);assert.throws(()=>f.drafts.edit({candidateId:'candidate',draftVersion:1,to:'',subject:'Edit',text:'Manual'}),{code:'DRAFT_CONFLICT'});
 }
});
test('late AI results and concurrent preparation never overwrite earlier versions',async t=>{
 let finish;const f=fixture(t,()=>new Promise(resolve=>finish=resolve));const pending=f.drafts.prepare(f.input);
 await assert.rejects(f.drafts.prepare(f.input),{code:'ACTION_BUSY'});f.product.version++;
 finish({content:{subject:'Hello',text:'Research notebook introduction',rationale:'渠道关注团队研究流程，因此介绍笔记整理功能。',issues:[],quote:'research workflows for teams'},model:'fixture'});await assert.rejects(pending,{code:'DRAFT_CONFLICT'});assert.equal(f.drafts.list().length,0);
});
test('invented evidence, links, recipients and malformed responses fail without saving',async t=>{
 for(const content of [{subject:'Hello',text:'Facts',quote:'invented'},{subject:'Hello',text:'Visit https://invented.example',rationale:'渠道关注团队研究流程，因此介绍笔记整理功能。',issues:[],quote:'research workflows for teams'},{subject:'Hello',text:'Email editor@invented.example',rationale:'渠道关注团队研究流程，因此介绍笔记整理功能。',issues:[],quote:'research workflows for teams'},{subject:'Hello',text:'Facts',rationale:'渠道关注团队研究流程，因此介绍笔记整理功能。',issues:[],quote:'research workflows for teams',to:'bad@example.test'}]){
 const f=fixture(t,async()=>({content,model:'fixture'}));await assert.rejects(f.drafts.prepare(f.input),{code:'DRAFT_INVALID'});assert.equal(f.drafts.list().length,0);
 }
 const f=fixture(t,async()=>{throw Error('private diagnostics')});await assert.rejects(f.drafts.prepare(f.input),e=>e.code==='AI_UNAVAILABLE'&&!e.message.includes('private'));assert.equal(f.drafts.running.size,0);
});
test('input and edit validation reject header injection and invalid addresses',async t=>{
 const f=fixture(t);await assert.rejects(f.drafts.prepare({...f.input,language:'not-a-language'}),{code:'DRAFT_INVALID'});await f.drafts.prepare(f.input);
 for(const patch of [{to:'editor@example.test\r\nBcc: bad'},{subject:'Hello\nBcc: bad'},{text:'\0bad'},{draftVersion:0}])assert.throws(()=>f.drafts.edit({candidateId:'candidate',draftVersion:1,to:'',subject:'Subject',text:'Text',...patch}),{code:'DRAFT_INVALID'});
});
test('news quote points to its source article, while public-page quote points to the channel page',async t=>{
 const f=fixture(t,async()=>({content:{subject:'Research notebook',text:'We organize notes by topic.',rationale:'渠道关注研究流程。',issues:[],quote:'Research workflows for teams'},model:'fixture'}));
 const row=await f.drafts.prepare(f.input);assert.equal(row.sourceUrl,f.candidate.sourceUrl);
 const g=fixture(t);const page=await g.drafts.prepare(g.input);assert.equal(page.sourceUrl,g.candidate.quality.url);
});
test('reopened draft service retains history; automated budget caps batch runs while manual clicks are uncapped',async t=>{
 const f=fixture(t);f.store.saveConfig({...f.store.config(),dailyCalls:1});
 const reserve=()=>f.store.reserveCall('batch-draft',f.drafts.clock());
 await f.drafts.prepare(f.input,{reserve,bindTask(){}});
 await assert.rejects(f.drafts.prepare({...f.input,draftVersion:1},{reserve,bindTask(){}}),{code:'BUDGET_EXHAUSTED'});assert.equal(f.calls.length,1);
 const manual=await f.drafts.prepare({...f.input,draftVersion:1,revisionRequest:'更简洁一点'});assert.equal(manual.version,2);assert.equal(f.calls.length,2);assert.equal(f.store.db.prepare('SELECT count(*) n FROM calls').get().n,1);
 const again=new OutreachDrafts({store:f.store,live:{state:()=>({candidates:[f.candidate]})},briefs:{state:()=>f.state},product:()=>f.product});assert.equal(again.list()[0].version,2);assert.equal(again.get('unknown'),null);
});

test('outreach generation requires MAH injection and pending results preserve the original receipt',async t=>{
 const f=fixture(t);f.drafts.generate=undefined;await assert.rejects(f.drafts.prepare(f.input),{code:'AI_UNAVAILABLE'});assert.equal(f.store.db.prepare('SELECT count(*) n FROM calls').get().n,0);
 const pending=Object.assign(new Error('pending'),{code:'MAH_PENDING'});f.drafts.generate=async()=>{throw pending};await assert.rejects(f.drafts.prepare(f.input),error=>error===pending);assert.equal(f.drafts.list().length,0);
});

test('automatic outreach language follows the target edition without English fallback',async t=>{
 for(const [market,language] of [['TW','zh-TW'],['HK','zh-HK'],['FR','fr'],['ES','es'],['BR','pt-BR'],['PT','pt-PT'],['KR','ko'],['AT','de-AT']]){
  const f=fixture(t);f.candidate.market=market;
  const draft=await f.drafts.prepare(f.input);
  assert.equal(draft.language,language);assert.equal(draft.market,market);
  assert.equal(f.calls[0].data.channel.market,market);assert.equal(f.calls[0].data.language,language);
 }
 const f=fixture(t);f.candidate.market='AQ';
 await assert.rejects(f.drafts.prepare(f.input),{code:'DRAFT_LANGUAGE_REQUIRED'});assert.equal(f.calls.length,0);
 const explicit=await f.drafts.prepare({...f.input,language:'fr'});assert.equal(explicit.language,'fr');
});

test('merged channel allows target-market and language overrides while retaining prior drafts',async t=>{
 const f=fixture(t);f.candidate.markets=['DE','FR','CA'];
 await assert.rejects(f.drafts.prepare({...f.input,market:'ES'}),{code:'DRAFT_INVALID'});
 const first=await f.drafts.prepare({...f.input,market:'FR'});
 assert.equal(first.language,'fr');assert.equal(first.market,'FR');
 const second=await f.drafts.prepare({...f.input,draftVersion:1,market:'CA',language:'fr-CA'});
 assert.equal(second.language,'fr-CA');assert.equal(second.market,'CA');
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM outreach_drafts').get().n,2);
});
test('channel evidence is supplied and manual changes require review of the new version',async t=>{
 const f=fixture(t);f.drafts.preferences=()=>({version:3,tone:'direct',length:'short',focus:'value',mode:'smart'});
 f.drafts.generate=async(_prompt,data)=>({content:data.draft?critique():{subject:'Research notebook',text:'Our notebook groups research notes.',rationale:'渠道关注团队研究流程，因此介绍笔记整理功能。',issues:[],quote:'research workflows for teams',issues:[]}});
 const d=await f.drafts.prepare(f.input);
 assert.equal(d.preferences,undefined);assert.deepEqual(d.review.issues,[]);assert.equal(d.review.checked,false);
 const edited=f.drafts.edit({candidateId:'candidate',draftVersion:1,to:d.to,subject:d.subject,text:d.text});
 assert.equal(edited.review.checked,false);assert.ok(edited.review.issues.length);
 const checked=await f.drafts.recheck({candidateId:'candidate',draftVersion:2});
 assert.equal(checked.version,3);assert.deepEqual(checked.review.issues,[]);assert.equal(checked.text,d.text);
 await assert.rejects(f.drafts.recheck({candidateId:'candidate',draftVersion:2}),{code:'DRAFT_CONFLICT'});
});
test('unsupported quantities and model issues remain blocked even when manually copied',async t=>{
 const f=fixture(t);f.drafts.preferences=()=>({version:1});
 f.drafts.generate=async()=>({content:{subject:'Research notebook',text:'Used by 50000 teams.',rationale:'渠道关注团队研究流程，因此介绍笔记整理功能。',issues:[],quote:'research workflows for teams',issues:['产品功能需要核实']}});
 const d=await f.drafts.prepare(f.input);assert.ok(d.review.issues.includes('产品功能需要核实'));assert.ok(d.review.issues.includes('包含产品档案未确认的数字'));
 f.drafts.generate=async()=>({content:critique()});
 const reviewed=await f.drafts.recheck({candidateId:'candidate',draftVersion:1});assert.ok(reviewed.review.issues.length);
});
test('pending automated checks reuse one budget reservation and reject late results after another edit',async t=>{
 const f=fixture(t);await f.drafts.prepare(f.input);
 let attempts=0;
 f.drafts.generate=async()=>{if(++attempts===1)throw Object.assign(Error('pending'),{code:'MAH_PENDING'});return {content:critique()}};
 await assert.rejects(f.drafts.recheck({candidateId:'candidate',draftVersion:1},{reserve:true}),{code:'MAH_PENDING'});
 await f.drafts.recheck({candidateId:'candidate',draftVersion:1},{reserve:true});
 assert.equal(f.store.db.prepare('SELECT count(*) n FROM calls').get().n,1);
 let finish;f.drafts.generate=()=>new Promise(resolve=>finish=resolve);
 const pending=f.drafts.recheck({candidateId:'candidate',draftVersion:2});
 f.drafts.edit({candidateId:'candidate',draftVersion:2,to:'',subject:'Manual',text:'Updated'});
 finish({content:critique()});await assert.rejects(pending,{code:'DRAFT_CONFLICT'});
 assert.equal(f.drafts.get('candidate').review.checked,false);
});

test('new drafts use verified channel type and observed requirements without guessing unknown types',async t=>{
 for(const type of ['tech','directory','review','launch','vertical','community','newsletter','blog','resource','other','invented',undefined]){
  const f=fixture(t);f.candidate.quality.type=type;
  f.candidate.quality.requirements='Introduce the practical research workflow for our readership.';
  await f.drafts.prepare(f.input);
  const {data,prompt}=f.calls[0];
  assert.equal(data.channel.type,['invented',undefined].includes(type)?'unknown':type);
  assert.ok(data.channel.excerpts.includes(f.candidate.quality.requirements));
  assert.match(prompt,/observed positioning, audience and submission requirements/);
  assert.match(prompt,/avoid assumptions/);
  assert.match(prompt,/Use only supplied approved product facts/);
  assert.equal(data.language,'de');
 }
});

test('single draft rewrite uses current channel evidence and requires both rationale and review',async t=>{
 const f=fixture(t);const first=await f.drafts.prepare(f.input);
 await f.drafts.prepare({...f.input,draftVersion:first.version,revisionRequest:'开头更直接'});
 assert.equal(f.calls[1].data.revisionRequest,'开头更直接');
 assert.equal(f.calls[1].data.preferences,undefined);
 assert.ok(f.drafts.get('candidate').rationale);
 f.drafts.generate=async()=>({content:{subject:'Notes',text:'Research notes',quote:'research workflows for teams',rationale:'相关主题'}});
 await assert.rejects(f.drafts.prepare({...f.input,draftVersion:2}),{code:'DRAFT_INVALID'});
 assert.equal(f.drafts.get('candidate').version,2);
});

test('rewrite uses the selected saved text with contacts and signature removed',async t=>{
 const f=fixture(t);await f.drafts.prepare(f.input);
 assert.equal(f.calls[0].data.previousDraft,undefined);
 const edited=f.drafts.edit({candidateId:'candidate',draftVersion:1,to:'private@recipient.example',subject:'Edited opening',text:'Keep this second paragraph.\n\nVisit https://private.example/path or private.example and contact private@recipient.example\nNotebook team'});
 await assert.rejects(f.drafts.prepare({...f.input,draftVersion:1,revisionRequest:'Keep second paragraph'}),{code:'DRAFT_CONFLICT'});
 await f.drafts.prepare({...f.input,draftVersion:edited.version,revisionRequest:'Keep second paragraph, remove https://private.example and private@recipient.example. Notebook team'});
 const input=f.calls[1].data;
 assert.equal(input.previousDraft.version,2);assert.equal(input.previousDraft.subject,'Edited opening');
 assert.match(input.previousDraft.text,/Keep this second paragraph/);
 assert.doesNotMatch(JSON.stringify(input),/private@|private.example|Notebook team/);
 assert.match(f.calls[1].prompt,/revise that exact saved version/);
});

test('plain regeneration excludes the prior text and stale rewrite cannot expose it',async t=>{
 const f=fixture(t);await f.drafts.prepare(f.input);
 await f.drafts.prepare({...f.input,draftVersion:1});
 assert.equal(f.calls[1].data.previousDraft,undefined);
 f.product.signature='New team';f.product.version++;
 await assert.rejects(f.drafts.prepare({...f.input,draftVersion:2,revisionRequest:'Keep the opening'}),{code:'DRAFT_CONFLICT'});
 assert.equal(f.calls.length,2);
 await f.drafts.prepare({...f.input,draftVersion:2});
 assert.equal(f.calls[2].data.previousDraft,undefined);
 assert.doesNotMatch(JSON.stringify(f.calls[2].data),/Notebook team/);
});
test('global listing forms default to English and produce form copy without email addressing',async t=>{
 const f=fixture(t);f.candidate.market='GLOBAL';f.candidate.quality.kind='form';f.candidate.quality.entryUrl='https://magazine.example/submit';
 const draft=await f.drafts.prepare(f.input);
 assert.equal(draft.language,'en');assert.equal(draft.kind,'form');assert.equal(draft.to,'');assert.equal(draft.text.includes('Notebook team'),false);
 assert.equal(f.calls[0].data.format,'product listing form');assert.match(f.calls[0].prompt,/Use subject for the product title/);
});
test('stored YourHack page without HTML form produces editable and reviewable form content',async t=>{
 const f=fixture(t);Object.assign(f.candidate,{name:'YourHack AI',market:'GLOBAL',sourceUrl:'https://yourhack.ai/submit-your-tool',quality:{provider:'platform',url:'https://yourhack.ai/submit-your-tool',title:'List Your Tool or Project | yourhack.ai',text:'research workflows for teams',kind:'unknown',entryUrl:''}});
 const draft=await f.drafts.prepare({...f.input,market:'GLOBAL',language:'auto'});assert.equal(draft.kind,'form');assert.equal(draft.language,'en');assert.equal(draft.to,'');
 const edit=f.drafts.edit({candidateId:'candidate',draftVersion:1,to:'',subject:draft.subject,text:draft.text});assert.equal(edit.kind,'form');
 f.drafts.generate=async prompt=>{assert.match(prompt,/independent channel editor/);return {content:critique()}};
 const checked=await f.drafts.recheck({candidateId:'candidate',draftVersion:2});assert.equal(checked.to,'');assert.equal(checked.kind,'form');assert.equal(checked.review.checked,true);assert.equal(checked.version,3);
});
test('an old email receipt cannot become a form after upgrading, and a fresh form can resume',async t=>{
 const f=fixture(t),db=f.store.db;
 Object.assign(f.candidate.quality,{kind:'form',entryUrl:'https://magazine.example/submit'});
 const {createHash}=await import('node:crypto');
 const sort=v=>v&&typeof v==='object'?Array.isArray(v)?v.map(sort):Object.fromEntries(Object.keys(v).sort().map(k=>[k,sort(v[k])])):v;
 const c=f.candidate;
 const old=createHash('sha256').update(JSON.stringify(sort({candidateId:c.id,candidateVersion:c.version,product:f.product,approved:f.state.approved,site:f.state.site,evidence:{title:c.title,sourceUrl:c.sourceUrl,entryUrl:c.entryUrl,quality:c.quality}}))).digest('hex');
 const add=id=>{
  db.prepare("INSERT INTO mah_tasks VALUES(?,'outreach',?,'ready','today')").run(id,id);
  db.prepare("INSERT INTO mah_candidates VALUES(?,'candidate')").run(id);
 };
 add('legacy');
 db.prepare("INSERT INTO mah_outreach_context VALUES('legacy','de',?,0)").run(old);
 db.exec("INSERT INTO outreach_task_requests VALUES('legacy','')");
 await assert.rejects(f.drafts.prepare(f.input),{code:'DRAFT_CONFLICT'});
 assert.equal(f.calls.length,0);assert.equal(f.drafts.get(c.id),null);
 const generate=f.drafts.generate;
 f.drafts.generate=async(...args)=>{
  add('form');args[3].bindTask('form');throw Object.assign(Error(),{code:'MAH_PENDING'});
 };
 await assert.rejects(f.drafts.prepare(f.input),{code:'MAH_PENDING'});
 f.drafts.generate=generate;
 const draft=await f.drafts.prepare(f.input);
 assert.equal(f.calls[0].options.resumeId,'form');assert.equal(draft.kind,'form');assert.equal(draft.to,'');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM calls').get().n,0);
});

test('independent editor scores exact saved content and edits discard all scores',async t=>{
 const f=fixture(t);const d=await f.drafts.prepare(f.input);
 assert.equal(d.review.checked,false);assert.equal(d.review.editorial,undefined);
 f.drafts.generate=async(prompt,data)=>{
  assert.match(prompt,/independent channel editor/);assert.equal(data.draft.subject,d.subject);
  assert.equal(data.rationale,undefined);
  return {content:critique(['产品声明需要核实'])};
 };
 const scored=await f.drafts.recheck({candidateId:'candidate',draftVersion:1});
 assert.equal(scored.review.editorial.score,70);assert.deepEqual(scored.review.issues,['产品声明需要核实']);
 const edited=f.drafts.edit({candidateId:'candidate',draftVersion:2,to:d.to,subject:'New headline',text:d.text});
 assert.equal(edited.review.checked,false);assert.equal(edited.review.editorial,undefined);
});

test('title-only rewriting preserves manual text and recipient and requires new review',async t=>{
 const f=fixture(t);const d=await f.drafts.prepare(f.input);
 const edited=f.drafts.edit({candidateId:'candidate',draftVersion:1,to:'chosen@example.org',subject:d.subject,text:'Exact manual paragraph.\nKeep spacing.'});
 const next=await f.drafts.prepare({...f.input,draftVersion:2,revisionRequest:'只改标题，正文保持不变。'});
 assert.equal(next.text,edited.text);assert.equal(next.to,edited.to);assert.equal(next.review.checked,false);
});

test('review rejects malformed scores, preserves drafts when automated budget is exhausted, and allows manual review',async t=>{
 const f=fixture(t);await f.drafts.prepare(f.input);
 f.store.saveConfig({...f.store.config(),dailyCalls:1});f.store.reserveCall('other-auto',f.drafts.clock());
 await assert.rejects(f.drafts.recheck({candidateId:'candidate',draftVersion:1},{reserve:true}),{code:'BUDGET_EXHAUSTED'});
 assert.equal(f.drafts.get('candidate').version,1);assert.equal(f.drafts.get('candidate').review.checked,false);
 for(const mutate of [v=>v.dimensions.headline.score=21,v=>delete v.dimensions.fit,v=>v.dimensions.tone.score=2.5,v=>delete v.dimensions.value.reason]){
  const v=critique();mutate(v);f.drafts.generate=async()=>({content:v});
  await assert.rejects(f.drafts.recheck({candidateId:'candidate',draftVersion:1}),{code:'DRAFT_INVALID'});
 }
 assert.equal(f.drafts.get('candidate').version,1);
 f.drafts.generate=async()=>({content:critique()});
 const manualReviewed=await f.drafts.recheck({candidateId:'candidate',draftVersion:1});
 assert.equal(manualReviewed.review.checked,true);assert.equal(f.store.db.prepare('SELECT count(*) n FROM calls').get().n,1);
});

test('automated review recovery keeps one reservation across instances, failed tasks receive a new reservation',async t=>{
 const f=fixture(t);await f.drafts.prepare(f.input);
 f.drafts.generate=async(_p,_d,_s,options)=>{
  f.store.db.prepare("INSERT OR IGNORE INTO mah_tasks VALUES('check-task','check','check-digest','waiting','today')").run();
  options.bindTask('check-task');
  throw Object.assign(Error(),{code:'MAH_PENDING'});
 };
 await assert.rejects(f.drafts.recheck({candidateId:'candidate',draftVersion:1},{reserve:true}),{code:'MAH_PENDING'});
 const restored=new OutreachDrafts({store:f.store,live:{state:()=>({candidates:[f.candidate]})},briefs:{state:()=>f.state},product:()=>f.product,clock:()=>new Date('2026-12-15T12:00:00Z'),generate:async()=>({content:critique()})});
 await restored.recheck({candidateId:'candidate',draftVersion:1},{reserve:true});
 assert.equal(f.store.db.prepare('SELECT count(*) n FROM calls').get().n,1);
 const g=fixture(t);await g.drafts.prepare(g.input);
 g.drafts.generate=async(_p,_d,_s,o)=>{
  g.store.db.exec("INSERT INTO mah_tasks VALUES('failed-check','check','failed-digest','failed','today')");
  o.bindTask('failed-check');throw Error('failed');
 };
 await assert.rejects(g.drafts.recheck({candidateId:'candidate',draftVersion:1},{reserve:true}));
 g.drafts.generate=async()=>({content:critique()});
 await g.drafts.recheck({candidateId:'candidate',draftVersion:1},{reserve:true});
 assert.equal(g.store.db.prepare('SELECT count(*) n FROM calls').get().n,2);
});

test('active grants and changed sources reject review without altering authorization',async t=>{
 const f=fixture(t);await f.drafts.prepare(f.input);f.drafts.hasActiveGrant=()=>true;
 await assert.rejects(f.drafts.recheck({candidateId:'candidate',draftVersion:1},{reserve:true}),{code:'DRAFT_CONFLICT'});
 assert.equal(f.store.db.prepare('SELECT count(*) n FROM calls').get().n,0);
 f.drafts.hasActiveGrant=()=>false;
 let finish;f.drafts.generate=()=>new Promise(r=>finish=r);
 const pending=f.drafts.recheck({candidateId:'candidate',draftVersion:1});
 f.product.version++;
 finish({content:critique()});await assert.rejects(pending,{code:'DRAFT_CONFLICT'});
 assert.equal(f.drafts.get('candidate').version,1);
});

 test('a changed channel never carries a previous email address onto a form',async t=>{
 const f=fixture(t),email=await f.drafts.prepare(f.input);
 assert.ok(email.to);
 f.candidate.entryUrl='https://magazine.example/submit';
 f.candidate.version++;
 const form=await f.drafts.prepare({...f.input,draftVersion:1,expectedVersion:2});
 assert.equal(form.kind,'form');assert.equal(form.to,'');
});

test('strips trailing email sign-offs, feeds structured requirements and localized reference, and allows technical dotted names',async t=>{
 const f=fixture(t,async(prompt,data,schema,options)=>{
  f.calls.push({prompt,data,schema,options});
  return {content:{
   subject:'Structuring research notes for Node.js teams',
   text:'Research teams often lose context across voice memos and PDFs, e.g. after sprint reviews.\n\nOur notebook groups research notes for teams.\n\nWould a concise look fit your 2026 tools roundup?\n\nBest regards,',
   rationale:'结合渠道投稿要求与技术受众定制开篇场景。',
   issues:[],
   quote:'research workflows for teams'
  },model:'fixture'};
 });
 f.candidate.quality.requirements='Keep pitches under 150 words and mention one concrete workflow.';
 f.candidate.quality.reason='Covers developer research tools';
 f.state.approved.content.copies=[
  {language:'de',tagline:'Forschungsnotizen sauber strukturieren',short:'Gruppiert Notizen und Aufnahmen für Forschungsteams.'},
  {language:'en',tagline:'Structure team research notes',short:'Groups notes and recordings for research teams.'}
 ];
 const draft=await f.drafts.prepare(f.input);
 // Trailing "Best regards," stripped so URL never lands between sign-off and signature
 assert.doesNotMatch(draft.text,/Best regards/i);
 assert.match(draft.text,/2026 tools roundup\?\n\nhttps:\/\/notebook\.example\/\n\nNotebook team$/);
 // Harmless year "2026" and technical terms "Node.js" / "e.g." do not trigger false blocks
 assert.deepEqual(draft.review.issues,[]);
 // Structured fields passed to writer
 assert.equal(f.calls[0].data.channel.submissionRequirements,'Keep pitches under 150 words and mention one concrete workflow.');
 assert.equal(f.calls[0].data.channel.editorialSummary,'Covers developer research tools');
 assert.equal(f.calls[0].data.product.localizedReference.tagline,'Forschungsnotizen sauber strukturieren');
 // Reviewer input strips appended website & signature cleanly with zero trailing blank-line artifacts
 let reviewInput;
 f.drafts.generate=async(_prompt,data)=>{reviewInput=data;return {content:critique()}};
 await f.drafts.recheck({candidateId:'candidate',draftVersion:draft.version});
 assert.equal(reviewInput.draft.text.endsWith('\n'),false);
 assert.doesNotMatch(reviewInput.draft.text,/\n{3,}/);
 assert.equal(reviewInput.channel.submissionRequirements,'Keep pitches under 150 words and mention one concrete workflow.');
});

test('local draft checks catch placeholders, markdown leakage, and exact unapproved quantities without substring leaks',async()=>{
 const {checkDraft}=await import('../src/draft-checks.mjs');
 const facts={positioning:'Supports 100 note topics',features:'Organizes notes',difference:'Background agent',audience:'Teams',scenarios:'Meetings'};
 // Harmless calendar year and list markers pass
 assert.deepEqual(checkDraft({subject:'Workflow pitch for 2026',text:'1. Captures voice notes.\n2. Groups them into topics.'},facts),[]);
 // Substring "10" inside approved "100" must NOT pass when used as an unapproved metric
 assert.ok(checkDraft({subject:'Pitch',text:'Saves teams 10 hours each week.'},facts).includes('包含产品档案未确认的数字'));
 // Placeholders and Markdown leakage are blocked
 assert.ok(checkDraft({subject:'Hi [Editor Name]',text:'Here is a **bold** claim.'},facts).includes('包含未替换的占位符'));
 assert.ok(checkDraft({subject:'Pitch',text:'Here is a **bold** claim.'},facts).includes('包含未清理的 Markdown 格式符号'));
});
