import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {createApp} from '../src/server.mjs';
import {MahDispatch} from '../src/mah-dispatch.mjs';
import {planMarkets} from '../src/market-plan.mjs';
import {scoreChannels} from '../src/channel-score.mjs';
import {OutreachDrafts} from '../src/outreach-drafts.mjs';
const brief={positioning:'A research notebook',features:'Save notes',difference:'Not stated',audience:'Research teams',scenarios:'Research workflows',keywords:'research notes',evidence:'Save research notes',copies:['zh-CN','en','ja','de'].map(language=>({language,tagline:'Research notes',short:'Save research notes',long:'Save research notes by topic.'}))};
function fixture(t){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'mah-business-')));mkdirSync(join(root,'.mah-project'));writeFileSync(join(root,'.mah-project/project.json'),JSON.stringify({project_id:'integration'}));
 const jobs=new Map(),calls=[],answer={value:{}};
 const run=async(args,{cwd,timeout})=>{
  assert.equal(cwd,root);assert.ok(timeout>0&&timeout<=30000);assert.deepEqual(args.slice(-4),['--cwd',root,'--format','json']);calls.push(args);
  if(args[1]==='submit'){
   assert.ok(args.includes('--no-write'));const id=args[args.indexOf('--task-id')+1];const request=readFileSync(args[args.indexOf('--description-file')+1],'utf8');assert.match(request,/Read-only data transformation/);assert.match(request,/Schema:/);jobs.set(id,structuredClone(answer.value));return {ok:true,task_id:id};
  }
  const id=args[2];assert.ok(jobs.has(id));
  if(args[1]==='show')return {ok:true,task:{task_id:id,status:'completed'}};
  assert.equal(args[1],'replay');assert.ok(args.includes('--results-only'));
  return {ok:true,metadata:{task_id:id,status:'completed',last_request_id:'request'},project_identity:{canonical_root:root},streamMessages:[{message_type:'task_result',meta:{scoped_task_id:id},response:{request_id:'request',status:'completed',summary:JSON.stringify(jobs.get(id)),audit:{model_id:'fixture'}}}]};
 };
 const app=createApp({projectId:'integration',projectRoot:root,dataPath:join(root,'data.sqlite'),mahOptions:{run},libraryOptions:{lookup:async()=>[{address:'93.184.215.14',family:4}],request:(_url,_opts,callback)=>{const req=new EventEmitter();req.end=()=>{const res=Readable.from([Buffer.from('<body>Save research notes by topic.</body>')]);res.statusCode=200;res.headers={'content-type':'text/html'};res.on('close',()=>req.emit('close'));callback(res)};return req}}});
 const fixtureState={app,root,answer,calls,generate:app.dispatch.generate.bind(app.dispatch)};
 t.after(async()=>{await fixtureState.app.close();rmSync(root,{recursive:true,force:true})});
 return fixtureState;
}
test('all four business paths dispatch read-only MAH tasks and validate replay results',async t=>{
 const f=fixture(t);f.answer.value=brief;
 await f.app.library.collect(1);
 await f.app.briefs.generateDraft({expectedVersion:1,sourceVersion:1,revision:0,language:'en'});
 assert.equal(f.app.briefs.state().draft.content.positioning,brief.positioning);assert.equal(f.app.channelState().live.aiTasks[0].kind,'brief');assert.equal(f.app.restartIdle(),true);
 f.answer.value={rows:[{market:'US',query:'research notebook review',reason:'Research team workflows'}]};
 const market=await planMarkets({product:{positioning:brief.positioning},mode:'manual',markets:['US']},{generate:f.generate});assert.equal(market[0].market,'US');
 const candidate={id:'channel',name:'Research journal',market:'US',provider:'news',type:'',kind:'unknown',date:'',text:'Research workflows',title:'Research workflows',url:'https://journal.example/',sourceUrl:'https://journal.example/article',version:1};
 f.answer.value={rows:[{id:'channel',type:'tech',points:{product:0,audience:0,coverage:0,activity:0,access:0,market:0},reason:'Insufficient observed evidence',evidence:{product:'',audience:'',coverage:'',activity:'',access:'',market:''}}]};
 const scores=await scoreChannels({product:{positioning:brief.positioning},channels:[candidate],day:'2026-12-15',markets:['US']},{generate:f.generate});assert.equal(scores[0].score,0);
 f.answer.value={subject:'Research notebook introduction',text:'Our notebook saves notes by topic.',rationale:'渠道关注研究流程。',issues:[],quote:'Research workflows'};
 const drafts=new OutreachDrafts({store:f.app.store,live:{state:()=>({candidates:[candidate]})},briefs:{state:()=>({site:{version:1,url:'https://notebook.example/'},approved:{id:1,sourceVersion:1,content:brief}})},product:()=>({name:'Notebook',signature:'Notebook Team',siteUrl:'https://notebook.example/',version:1}),generate:f.generate});
 const draft=await drafts.prepare({candidateId:'channel',expectedVersion:1,language:'en'});assert.equal(draft.version,1);assert.equal(draft.to,'');assert.equal(draft.sourceUrl,candidate.sourceUrl);
 assert.deepEqual(f.app.dispatch.list().map(row=>row.kind).sort(),['brief','market','outreach','score']);assert.ok(f.app.dispatch.list().every(row=>row.status==='completed'));assert.equal(f.calls.filter(args=>args[1]==='submit').length,4);assert.equal(f.app.dispatch.active.size,0);
});
test('MAH calls block restart only while actively awaited and preserve incomplete planning state',async t=>{
 const f=fixture(t);f.app.dispatch.active.set('waiting',Promise.resolve());assert.equal(f.app.restartIdle(),false);f.app.dispatch.active.clear();assert.equal(f.app.restartIdle(),true);
 const {LiveDiscovery}=await import('../src/live.mjs');
 const pending=Object.assign(new Error('waiting for original task'),{code:'MAH_PENDING'});
 const live=new LiveDiscovery(f.app.store,{planner:async()=>{throw pending},search:async()=>assert.fail('planning not complete')});
 await live.action('search',{mode:'manual',markets:['US'],exclude:[],brief:'',expectedVersion:live.settings().version});
 assert.equal(live.settings().lastRun.status,'pending');assert.equal(live.settings().lastRun.error,'MAH_PENDING');
});
test('MAH score waiting keeps screening and the entire market run incomplete',async t=>{
 const f=fixture(t),{LiveDiscovery}=await import('../src/live.mjs');
 const live=new LiveDiscovery(f.app.store,{planner:async()=>[{market:'US',query:'research notes',reason:'Research'}],search:async()=>[{host:'journal.example',name:'Research journal',url:'https://journal.example/',title:'Research notes',sourceUrl:'https://journal.example/article'}],channelOptions:{sites:[],community:async()=>[],inspect:async url=>({url,title:'Research notes',text:'Research notes',entryUrl:'',kind:'unknown',fee:'unknown',login:'unknown'}),score:async()=>{throw Object.assign(new Error('waiting'),{code:'MAH_PENDING'})}}});
 await live.action('search',{mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]},expectedVersion:live.settings().version});
 const run=live.settings().lastRun;assert.equal(run.status,'pending');assert.equal(run.error,'MAH_PENDING');assert.equal(run.screen.status,'pending');
});

test('after restart a pending score resumes the original MAH task and business run without searching again',async t=>{
 const f=fixture(t);
 const {LiveDiscovery}=await import('../src/live.mjs');
 const plan={mode:'manual',markets:['US'],exclude:[],brief:'',quality:{preference:'auto',types:[]}};
 let searches=0,plans=0,ready=false,channelId;
 const cli=f.app.dispatch.run;
 const run=async(args,options)=>{
  if(args[1]==='show'&&!ready)return {ok:true,task:{task_id:args[2],status:'waiting_for_user'}};
  return cli(args,options);
 };
 f.app.dispatch.run=run;
 const live=new LiveDiscovery(f.app.store,{
  planner:async()=>{plans++;return [{market:'US',query:'research notes',reason:'Research'}]},
  search:async()=>{searches++;return [{host:'journal.example',name:'Research journal',url:'https://journal.example/',title:'Research notes',sourceUrl:'https://journal.example/article'}]},
  channelOptions:{sites:[],community:async()=>[],inspect:async url=>({url,title:'Research notes',text:'Research notes',entryUrl:'',kind:'unknown',fee:'unknown',login:'unknown'}),
   score:async input=>{
    channelId=input.channels[0].id;
    f.answer.value={rows:[{id:channelId,type:'tech',points:{product:0,audience:0,coverage:0,activity:0,access:0,market:0},reason:'Insufficient evidence',evidence:{product:'',audience:'',coverage:'',activity:'',access:'',market:''}}]};
    return scoreChannels(input,{generate:f.generate});
   }}
 });
 await live.action('search',{...plan,expectedVersion:live.settings().version});
 const first=live.settings().lastRun;
 assert.equal(first.error,'MAH_PENDING');
 const task=f.calls[0];const id=task[task.indexOf('--task-id')+1];
 await f.app.close();ready=true;
 const app=createApp({projectId:'integration',projectRoot:f.root,dataPath:join(f.root,'data.sqlite'),mahOptions:{run},liveOptions:{
  planner:async()=>{plans++;throw Error('replanned')},search:async()=>{searches++;throw Error('searched again')}
 }});
 f.app=app;
 await app.live.action('search',{...plan,expectedVersion:app.live.settings().version});
 const last=app.live.settings().lastRun;
 assert.equal(last.id,first.id);assert.equal(last.screen.status,'completed');assert.equal(last.screen.scored,1);
 assert.deepEqual([plans,searches],[1,1]);
 assert.equal(f.calls.filter(c=>c[1]==='submit').length,1);
 assert.equal(f.calls.at(-1)[2],id);
 const review=app.store.db.prepare('SELECT body FROM channel_reviews WHERE run_id=? AND candidate_id=?').get(first.id,channelId);
 assert.equal(JSON.parse(review.body).score,0);
});

test('pending market planning preserves its original date, history and MAH reference',async t=>{
 const f=fixture(t),cli=f.app.dispatch.run;
 let ready=false;
 f.app.dispatch.run=async(args,options)=>args[1]==='show'&&!ready?{ok:true,task:{task_id:args[2],status:'waiting_for_user'}}:cli(args,options);
 f.answer.value={rows:[{market:'US',query:'research notebook review',reason:'Research team workflows'}]};
 const live=f.app.live;
 live.search=async()=>[];
 live.clock=()=>new Date('2026-12-15T05:00:00Z');
 const search=()=>live.action('search',{mode:'manual',markets:['US'],exclude:[],brief:'',expectedVersion:live.settings().version});
 await search();
 const first=live.settings().lastRun;
 assert.equal(first.error,'MAH_PENDING');
 assert.equal(first.planningInput,undefined);
 ready=true;
 live.clock=()=>new Date('2026-12-16T05:00:00Z');
 await search();
 assert.equal(live.settings().lastRun.id,first.id);
 assert.equal(live.settings().lastRun.status,'completed');
 assert.equal(f.calls.filter(c=>c[1]==='submit').length,1);
});

test('an outreach result is retrieved in the original language after returning with auto selected',async t=>{
 const f=fixture(t),cli=f.app.dispatch.run;
 const candidate={id:'lead',version:1,name:'Journal',market:'US',markets:['US','FR'],title:'Research workflows',sourceUrl:'https://journal.example/article'};
 const options={store:f.app.store,live:{state:()=>({candidates:[candidate]})},briefs:{state:()=>({site:{version:1},approved:{id:1,sourceVersion:1,content:brief}})},product:()=>({name:'Notebook',siteUrl:'https://notebook.example/',version:1}),generate:f.generate};
 f.answer.value={subject:'ノート紹介',text:'研究ノートを整理できます。',rationale:'渠道关注研究流程。',issues:[],quote:'Research workflows'};
 const drafts=new OutreachDrafts(options),binding=drafts.check('lead',1).binding;
 drafts.append({candidateId:'lead',candidateVersion:1,subject:'Saved title',text:'Keep the second paragraph.',language:'ja'},binding,0);
 const inputs=[];options.generate=(prompt,data,...args)=>{inputs.push(data);return f.generate(prompt,data,...args)};
 const body={candidateId:'lead',expectedVersion:1,draftVersion:1,language:'ja',market:'FR',revisionRequest:'开头直接说明用途'};
 f.app.dispatch.run=async(args,opts)=>args[1]==='show'?{ok:true,task:{status:'waiting_for_user',task_id:args[2]}}:cli(args,opts);
 await assert.rejects(new OutreachDrafts(options).prepare(body),{code:'MAH_PENDING'});
 f.app.dispatch.run=cli;await f.app.dispatch.observe();
 assert.equal(f.app.dispatch.list()[0].status,'ready');
 assert.equal(f.app.dispatch.list()[0].language,'ja');assert.equal(f.app.dispatch.list()[0].market,'FR');
 await assert.rejects(new OutreachDrafts(options).prepare({...body,language:'auto',revisionRequest:'改成另一种意见'}),{code:'DRAFT_CONFLICT'});
 const draft=await new OutreachDrafts(options).prepare({...body,language:'auto',revisionRequest:''});
 assert.deepEqual(inputs[0].previousDraft,{version:1,subject:'Saved title',text:'Keep the second paragraph.'});
 assert.deepEqual(inputs.at(-1),inputs[0]);
 assert.equal(draft.revisionRequest,undefined);
 assert.equal(f.app.dispatch.list()[0].revisionRequest,undefined);
 assert.equal(draft.language,'ja');assert.equal(draft.market,'FR');
 assert.equal(f.calls.filter(c=>c[1]==='submit').length,1);
 assert.equal(f.calls.at(-1)[2],f.calls[0][f.calls[0].indexOf('--task-id')+1]);
 assert.equal(f.app.store.db.prepare('SELECT count(*) n FROM calls').get().n,0);
});

test('campaign recovers a finished real-draft translation without a second task or charge',async t=>{
 const f=fixture(t),{campaign,store,drafts}=f.app;
 const draft={candidateId:'translation-test',version:1,stale:false,subject:'Team notebook',text:'Save notes by topic.'};
 drafts.get=()=>draft;drafts.list=()=>[draft];
 f.answer.value={subject:'团队笔记',text:'按主题保存笔记。'};
 campaign.insert('translate','real-draft',{candidateId:draft.candidateId,version:1});
 const work=campaign.rows()[0];
 await campaign.execute(work);
 assert.equal(campaign.rows()[0].status,'pending');
 campaign.wake();await Promise.all([...campaign.active.values()].map(x=>x.task));
 assert.equal(campaign.state().translations[0].text,'按主题保存笔记。');
 assert.equal(f.calls.filter(x=>x[1]==='submit').length,1);
 assert.equal(store.db.prepare('SELECT count(*) n FROM calls').get().n,0);
 assert.deepEqual(f.app.queue.list(),[]);
});
