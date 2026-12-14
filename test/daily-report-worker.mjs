import {reconfigureStopped} from './control-helper.mjs';
import {pathToFileURL} from 'node:url';
import {Store} from '../src/store.mjs';
import {DailyReport} from '../src/daily-report.mjs';
import {setupReply} from './reply-followup-worker.mjs';
import {Submission} from '../src/submission.mjs';
import {startControlledService,controlledAuthorization} from './submission-worker.mjs';
import {createApp} from '../src/server.mjs';
export async function dailyFixture(options={}){
 const x=await setupReply({now:'2026-11-28T12:00:00Z',scenario:'mixed',...options});
 return {...x,report:new DailyReport({store:x.store,clock:x.clock})};
}

async function prepareMatrix(x){
 const extras=[],ledger=x.writing.ledger;x.service.state.scenario='empty';reconfigureStopped(x.store,{...x.store.config(),runCalls:100,dailyCalls:100,searchRequests:100,dailyDeliveries:2});x.submission.control.enable({explicit:true});await x.submission.control.recover();
 const original=ledger.list().find(r=>r.market==='GB');await ledger.step(original.id);if(ledger.get(original.id).pauseReason==='time')ledger.resume(original.id);await x.writing.demo({variant:'images'});
 const topic=JSON.parse(x.store.db.prepare('SELECT body FROM editorial_topics LIMIT 1').get().body),create=state=>{const id='controlled-daily-'+state;ledger.createTopic({...topic,id,name:'受控日报状态：'+state});return ledger.create({market:'DE',topicId:id});};
 create('searching');reconfigureStopped(x.store,{...x.store.config(),searchRequests:1});x.submission.control.enable({explicit:true});await x.submission.control.recover();const paused=create('budget-paused');await ledger.step(paused.id);await ledger.step(paused.id);
 reconfigureStopped(x.store,{...x.store.config(),searchRequests:100});x.submission.control.enable({explicit:true});await x.submission.control.recover();
 for(const state of ['pending','ended','waiting']){const run=create(state);for(let n=0;n<20&&!ledger.get(run.id).searchComplete;n++)await ledger.step(run.id);if(!ledger.get(run.id).searchComplete)throw Error('受控市场未完成');if(state!=='pending')for(const e of ledger.get(run.id).editorials)if(!['submitted','do_not_contact','purpose_skipped','round_unsuitable','conditional_recontact'].includes(e.status))ledger.action(run.id,'round_unsuitable',e.id);if(state==='waiting')ledger.action(run.id,'wait');}
 const form=await x.writing.demo({variant:'de'}),mail=await x.writing.demoMail('de');
 for(const [draft,options] of [[form,{preflight:{formAvailable:false,reason:'受控表单需要人工操作。'}}],[mail,{behavior:'malformed'}]]){const service=await startControlledService(options);extras.push(service);const submission=new Submission({store:x.store,writing:x.writing,ledger,control:x.submission.control,clock:x.clock,mode:'controlled',serviceOrigin:service.origin,authorization:controlledAuthorization});await submission.submit({draftId:draft.id});}
 x.service.state.scenario=['ack','editor','bounce','takeover'];await x.replies.poll(x.intent.id);x.service.state.failPage=0;await x.replies.poll(x.intent.id);return extras;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [operation,path,date='2026-11-28',point='']=process.argv.slice(2);
 if(operation==='serve-existing'){const app=createApp({projectId:'isolated-test-project',dataPath:path,runControlOptions:{clock:()=>new Date(date+'T12:00:00Z')}}),address=await app.listen();process.stdout.write(JSON.stringify({origin:`http://127.0.0.1:${address.port}`,date,existing:true})+'\n');for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await app.close();process.exit(0);});
 }else if(operation==='serve'){
  const x=await dailyFixture({dataPath:path,scenario:point==='empty'?'empty':['ack','editor','bounce','takeover']});
  const extras=point==='matrix'?await prepareMatrix(x):[];
  if(point==='mixed'){const chosen=x.service.state.scenario;x.service.state.scenario='empty';await x.submission.control.recover();const run=x.writing.ledger.list().find(r=>r.market==='GB');await x.writing.ledger.step(run.id);if(x.writing.ledger.get(run.id).pauseReason==='time')x.writing.ledger.resume(run.id);await x.writing.demo({variant:'images'});x.service.state.scenario=chosen;}
  if(point!=='matrix')await x.replies.poll(x.intent.id);if(point==='failure'){x.service.state.failPage=0;await x.replies.poll(x.intent.id);}
  x.store.stop();x.report.generate({date});const app=createApp({projectId:'isolated-test-project',dataPath:path,runControlOptions:{clock:x.clock}}),address=await app.listen();
  process.stdout.write(JSON.stringify({origin:`http://127.0.0.1:${address.port}`,date,scenario:point||'mixed'})+'\n');
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await app.close();for(const service of extras)await service.close();await x.cleanup();process.exit(0);});
 }else{
  const store=new Store(path),report=new DailyReport({store,clock:()=>new Date('2026-11-28T12:00:00Z'),hooks:point?{[point]:()=>process.exit(43)}:{}});
  try{if(operation==='mutate'){store.transaction(()=>{for(let n=0;n<2;n++){const call=store.db.prepare('INSERT INTO calls(run_id,day) VALUES(?,?)').run('concurrent_mutation',date),id=Number(call.lastInsertRowid);store.db.prepare('INSERT INTO call_details VALUES(?,?)').run(id,JSON.stringify({callId:id,domain:'writing',runId:'concurrent_mutation',status:'succeeded',actualTokens:null}));}});process.stdout.write(JSON.stringify({updated:true}));}else{const value=operation==='inspect'?report.view():report.generate({date});process.stdout.write(JSON.stringify(value));}}catch(e){process.stdout.write(JSON.stringify({code:e.code}));process.exitCode=1;}finally{store.close();}
 }
}
