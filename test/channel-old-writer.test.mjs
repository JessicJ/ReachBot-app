import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.mjs';

const originalCommit='1735ba3fca455d34e4c1d6c1d1144bf2df04725f';
const originalSha256='4ac8e79a4a17c60da565a20cf51c4bdb96654b204ad2c64800fcb4558b8d2c1c';
function temporary(t){const root=mkdtempSync(join(tmpdir(),'domore-old-writer-'));t.after(()=>rmSync(root,{recursive:true,force:true}));return root;}
function snapshot(store){return JSON.stringify(store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,store.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()]));}
function facts(store){return {config:store.config(),version:store.configVersion(),schemaVersion:store.db.prepare('PRAGMA user_version').get().user_version,calls:store.db.prepare('SELECT run_id,day FROM calls ORDER BY id').all(),deliveryReservations:store.db.prepare('SELECT intent_id,day,kind FROM delivery_reservations ORDER BY intent_id,kind').all(),fingerprint:createHash('sha256').update(snapshot(store)).digest('hex')};}
function record(t,data){if(process.env.DOMORE_CHANNEL_EVIDENCE_PATH)appendFileSync(process.env.DOMORE_CHANNEL_EVIDENCE_PATH,JSON.stringify({test:t.name,...data})+'\n');}

test('升级前已打开的独立旧Store不能跨升级无版本保存；全库保留且新CAS仍可保存',async t=>{
 const root=temporary(t),dataPath=join(root,'state.sqlite'),legacyRoot=join(root,'legacy','src');mkdirSync(legacyRoot,{recursive:true});
 const original=execFileSync('git',['show',originalCommit+':src/store.mjs'],{cwd:new URL('..',import.meta.url),encoding:'utf8'});assert.equal(createHash('sha256').update(original).digest('hex'),originalSha256);
 const legacy=original.replace("from './materials.mjs'",'from '+JSON.stringify(new URL('../src/materials.mjs',import.meta.url).href)).replace("from './config.mjs'",'from '+JSON.stringify(new URL('../src/config.mjs',import.meta.url).href));
 const oldPath=join(legacyRoot,'store.mjs');writeFileSync(oldPath,legacy);
 const code=`import {Store} from ${JSON.stringify(pathToFileURL(oldPath).href)};const s=new Store(process.argv[1]);s.saveConfig({...s.config(),confirmed:true,timezone:'UTC'});s.reserveCall('legacy-consumption',new Date('2026-11-28T12:00:00Z'));process.send({ready:true,schemaVersion:s.db.prepare('PRAGMA user_version').get().user_version});process.on('message',action=>{if(action==='write'){try{s.saveConfig({...s.config(),time:'01:23'});process.send({unexpectedWrite:true});}catch(e){process.send({blocked:true,code:e.code,message:e.message});}}if(action==='close'){s.close();process.disconnect();}});`;
 const child=spawn(process.execPath,['--input-type=module','-e',code,dataPath],{stdio:['ignore','ignore','pipe','ipc']});let childErrors='';child.stderr.on('data',chunk=>childErrors+=chunk);
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill('SIGTERM');await exited;}});
 const [ready]=await once(child,'message',{signal:AbortSignal.timeout(10000)});assert.deepEqual(ready,{ready:true,schemaVersion:9});
 // 夹具由本测试创建，归属明确；真实未绑定旧库仍由生产入口拒绝。
 const binding=new DatabaseSync(dataPath);binding.exec('CREATE TABLE project_binding(id INTEGER PRIMARY KEY CHECK(id=1),project_id TEXT NOT NULL)');binding.prepare('INSERT INTO project_binding VALUES(1,?)').run('known-legacy-project');const oldConfig=binding.prepare('SELECT config FROM settings').get().config,oldCalls=binding.prepare('SELECT * FROM calls').all();binding.close();
 const store=new Store(dataPath,{projectId:'known-legacy-project'});t.after(()=>store.close());assert.equal(JSON.stringify(store.config()),oldConfig);assert.deepEqual(store.db.prepare('SELECT * FROM calls').all(),oldCalls);const before=facts(store),bytes=snapshot(store);
 const attempted=once(child,'message',{signal:AbortSignal.timeout(10000)});child.send('write');const [blocked]=await attempted;assert.equal(blocked.blocked,true,childErrors);assert.equal(blocked.code,'ERR_SQLITE_ERROR');assert.match(blocked.message,/配置更新必须恰好递增一次保存版本/);assert.equal(snapshot(store),bytes);const afterBlocked=facts(store);assert.deepEqual(afterBlocked,before);
 const saved=store.saveConfigState({...store.config(),time:'12:34'},before.version);assert.equal(saved.configVersion,before.version+1);assert.equal(store.config().time,'12:34');assert.deepEqual(store.db.prepare('SELECT * FROM calls').all(),oldCalls);assert.throws(()=>store.saveConfigState({...store.config(),time:'12:35'},before.version),{code:'CONFIG_CONFLICT'});
 record(t,{originalCommit,originalSha256,oldProcess:ready,before,oldWriteResult:blocked,afterBlocked,afterNewCas:facts(store)});
 const exited=once(child,'exit');child.send('close');const [exitCode]=await exited;assert.equal(exitCode,0,childErrors);
});

test('配置版本触发器拒绝不递增、跳步、回退和非整数，启停更新不被误拦截',t=>{
 const path=join(temporary(t),'state.sqlite'),store=new Store(path,{projectId:'version-guard-project'});t.after(()=>store.close());const before=snapshot(store),config=JSON.stringify({...store.config(),time:'11:45'});
 const statements=[['UPDATE settings SET config=?',[config]],['UPDATE settings SET config=?,config_revision=config_revision+2',[config]],['UPDATE settings SET config=?,config_revision=config_revision-1',[config]],['UPDATE settings SET config=?,config_revision=1.5',[config]],['UPDATE settings SET config=?,config_revision=?',[config,'not-a-version']]];
 for(const [sql,values] of statements){assert.throws(()=>store.db.prepare(sql).run(...values),/配置更新必须恰好递增一次保存版本/);assert.equal(snapshot(store),before);}
 const initial=facts(store);store.stop();assert.equal(store.configVersion(),initial.version);const saved=store.saveConfigState({...store.config(),time:'11:46'},initial.version);assert.equal(saved.configVersion,initial.version+1);assert.equal(store.config().time,'11:46');record(t,{initial,rejectedStatements:statements.length,after:facts(store)});
});
