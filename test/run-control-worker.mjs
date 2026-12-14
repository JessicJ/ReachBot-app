import {DailyReport} from '../src/daily-report.mjs';
import {ReplyFollowup} from '../src/reply-followup.mjs';
import {Store} from '../src/store.mjs';
import {RunControl} from '../src/run-control.mjs';
import {LocalWriting} from '../src/local-writing.mjs';
import {Submission} from '../src/submission.mjs';
import {Discovery} from '../src/discovery.mjs';
const [path,operation,origin,id,point='']=process.argv.slice(2),store=new Store(path),clock=()=>new Date('2026-11-27T08:00:00Z'),authorization=()=>({kind:'controlled-reference',permissions:['read','send']}),control=new RunControl({store,clock,mode:'controlled',serviceOrigin:origin,authorization}),writing=new LocalWriting({store,clock}),submission=new Submission({store,clock,control,ledger:writing.ledger,writing,mode:'controlled',serviceOrigin:origin,authorization,hooks:point?{[point]:()=>process.exit(42)}:{}});
const replies=new ReplyFollowup({store,ledger:writing.ledger,submission,clock,hooks:point?{[point]:()=>process.exit(42)}:{}});
const send=value=>process.send(value);
try{if(operation==='inspect'){send({view:control.view(),schedule:control.read()?.schedule??null});}else if(operation==='stop'){control.stop();send({stopped:true});}else{send({ready:true});await new Promise(r=>process.once('message',r));if(operation==='reportPending')new DailyReport({store,clock,hooks:{afterPending:()=>process.exit(42)}}).generate({date:'2026-11-27'});else if(['step','poll'].includes(operation))send({result:await replies[operation](id)});else{control.enable({explicit:true});if(operation==='claim'){send({acquired:true,runId:control.read().id,generation:control.read().generation});await new Promise(r=>process.once('message',r));}else if(operation==='submit')send({result:await submission.submit({draftId:id})});else if(operation==='discovery'){const discovery=new Discovery({store,clock,onReserved:point==='reserved'?()=>process.exit(42):undefined,onBeforeRequest:point==='beforeRequest'?()=>process.exit(42):undefined});send({result:await discovery.step(id)});}}}}catch(e){send({code:e.code??'FAILED'});}finally{store.close();process.disconnect();}
