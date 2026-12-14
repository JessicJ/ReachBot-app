import {activateControl} from './control-helper.mjs';
import {Store} from '../src/store.mjs';
import {Discovery,controlledAdapter} from '../src/discovery.mjs';
const [path,id,action]=process.argv.slice(2),store=new Store(path);
const discovery=new Discovery({store,onReserved:action==='interrupt'?()=>process.exit(23):undefined});
if(action!=='read')await activateControl(store);
if(action==='interrupt')await discovery.step(id);
else if(action==='resume'){discovery.recover(id);console.log(JSON.stringify(await discovery.step(id)));}
else if(action==='page'||action==='resume-page'){let recoveredCursor;const resumed=new Discovery({store,adapter:async options=>{recoveredCursor=options.cursor;return controlledAdapter({...options,keywordIndex:2,cursor:null})}});if(action==='resume-page')resumed.resume(id);console.log(JSON.stringify({...await resumed.step(id),recoveredCursor}));}
else console.log(JSON.stringify(discovery.get(id)));
store.close();
