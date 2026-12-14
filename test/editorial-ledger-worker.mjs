import {activateControl} from './control-helper.mjs';
import {Store} from '../src/store.mjs';
import {Discovery} from '../src/discovery.mjs';
import {EditorialLedger,controlledLedgerAdapter} from '../src/editorial-ledger.mjs';
import {LocalWriting} from '../src/local-writing.mjs';
import {Submission} from '../src/submission.mjs';
import {ReplyFollowup} from '../src/reply-followup.mjs';
import {controlledAuthorization} from './submission-worker.mjs';
const [path,id,editorialId,mode,url,draftId]=process.argv.slice(2),store=new Store(path),ledger=new EditorialLedger({store,discovery:new Discovery({store,adapter:controlledLedgerAdapter,onReserved:mode==='search-crash'?()=>process.exit(31):undefined})});
try{if(['submit','crash','after-response'].includes(mode)){const writing=new LocalWriting({store,ledger}),draft=writing.get(draftId);let responses=0;const submission=new Submission({store,ledger,writing,mode:'controlled',serviceOrigin:url,authorization:controlledAuthorization,hooks:{afterIntent:()=>{if(mode==='crash')process.exit(29)},afterResponse:()=>{if(mode==='after-response'&&++responses===(draft.content.method==='form'?2:1))process.exit(33)}}});new ReplyFollowup({store,ledger,submission});}if(!['read','create'].includes(mode))await activateControl(store);console.log(JSON.stringify(mode==='create'?ledger.create({market:'DE'}):mode==='read'?ledger.get(id):mode==='search-crash'?await ledger.step(id):mode==='resume-search'?(ledger.recover(id),await ledger.step(id)):await ledger.submit(id,editorialId,draftId)));}catch(e){console.log(JSON.stringify({code:e.code}));}finally{store.close();}
