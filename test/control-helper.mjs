import assert from 'node:assert/strict';
import {RunControl} from '../src/run-control.mjs';
export const controlledTestAuthorization=()=>({kind:'controlled-reference',permissions:['read','send']});
// 测试必须像用户动作一样显式取得模拟运行权；此helper没有生产门禁旁路。
export async function activateControl(store,{clock=()=>new Date(),mode='controlled',serviceOrigin='http://127.0.0.1:4318',authorization=controlledTestAuthorization,...modules}={}){
 const control=store.control??new RunControl({store,clock,mode,serviceOrigin,authorization});
 control.attach(modules);control.enable({explicit:true});await control.recover();return control;
}

export const controlledAppOptions={submissionOptions:{mode:'controlled',serviceOrigin:'http://127.0.0.1:4318',authorization:controlledTestAuthorization}};
export async function activateApp(app,config={}){const current=app.store.config(),next={...current,confirmed:true,...config};if(JSON.stringify(current)!==JSON.stringify(next))reconfigureStopped(app.store,next);return activateControl(app.store,{submission:app.submission,replies:app.replies,discovery:app.discovery,writing:app.writing});}

export async function activateSubmission(submission,{recover=true}={}){const control=submission.store.control; if(control.mode!==submission.mode||control.serviceOrigin!==submission.origin||control.authorization!==submission.authorization){control.stop();control.mode=submission.mode;control.serviceOrigin=submission.origin;control.authorization=submission.authorization;}control.clock=()=>submission.clock();control.attach({submission,writing:submission.writing,replies:submission.replies});control.enable({explicit:true});if(recover)await control.recover();return control;}

// 旧回归的配置调整显式走“拒绝活动保存、停止、再保存”的用户路径。
export function reconfigureStopped(store,config){
 const run=store.control?.read(),active=store.controlledEnabled()||store.enabled()||Boolean(run?.owner&&['ready','recovering'].includes(run.status));
 if(active){
  const snapshot=()=>JSON.stringify(['settings','business_control','calls','delivery_reservations','editorial_intents','daily_reports'].map(table=>store.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));
  const before=snapshot();assert.throws(()=>store.saveConfig(config),{code:'CONFIG_RUNNING'});assert.equal(snapshot(),before);store.stop();
 }
 return store.saveConfig(config);
}
