import {Store} from '../src/store.mjs';
const store=new Store(process.argv[2]);let accepted=0;for(let i=0;i<10;i++){try{store.reserveCall(process.argv[3],new Date('2026-11-27T12:00:00Z'));accepted++}catch(e){if(e.code!=='BUDGET_EXHAUSTED')throw e}}store.close();process.stdout.write(String(accepted));
