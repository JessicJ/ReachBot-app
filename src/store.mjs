import {initDaily} from './mah-daily.mjs';
import {initDistributionTasks} from './distribution-tasks.mjs';
import {initAutomation} from './automation.mjs';
import {initCampaign} from './campaign.mjs';
import {initMah} from './mah-dispatch.mjs';
import {initBriefs} from './product-brief.mjs';
import {initMail} from './mail.mjs';
import {initGmail} from './gmail.mjs';
import {initLibrary} from './library.mjs';
import {initProducts} from './products.mjs';
import {initLive} from './live.mjs';
import {validateMaterials} from './materials.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,chmodSync,realpathSync,lstatSync,existsSync,statSync} from 'node:fs';
import {resolve,dirname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {defaults,validateConfig,fail,localDay} from './config.mjs';
const sourceRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export class Store {
 constructor(path,{projectId}={}){
  if(projectId!==undefined&&(typeof projectId!=='string'||!projectId.trim()||projectId.length>200))fail('PROJECT_REQUIRED','请提供明确的当前项目身份。');
  this.projectId=projectId;
  if(typeof path!=='string'||!path.startsWith('/')) fail('DATA_LOCATION','请选择仓库外的私有数据目录。');
  const directory=dirname(resolve(path));
  // 创建目录前先检查最近的既有父目录。
  let nearest=directory;while(!existsSync(nearest))nearest=dirname(nearest);
  let ancestor=realpathSync(nearest);while(true){if(existsSync(resolve(ancestor,'.git')))fail('DATA_LOCATION','请选择仓库外的私有数据目录。');const parent=dirname(ancestor);if(parent===ancestor)break;ancestor=parent;}
  if(existsSync(path)&&lstatSync(path).isSymbolicLink())fail('DATA_LOCATION','请选择仓库外的私有数据目录。');
  mkdirSync(directory,{recursive:true,mode:0o700});
  const real=realpathSync(directory);
  if(real===sourceRoot||real.startsWith(sourceRoot+sep)||lstatSync(directory).isSymbolicLink()||(statSync(real).mode&0o077)!==0)fail('DATA_LOCATION','请选择仓库外的私有数据目录。');
  this.db=new DatabaseSync(resolve(real,resolve(path).split(sep).at(-1))); chmodSync(resolve(path),0o600); this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL;');
  try{this.transaction(()=>{
   const version=this.db.prepare('PRAGMA user_version').get().user_version;
   if(![0,1,2,3,4,5,6,7,8,9,10].includes(version))fail('SCHEMA_UNKNOWN','数据版本暂不支持，请使用匹配版本。');
   if(projectId!==undefined){
    const bindingTable=this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='project_binding'").get();
    if(bindingTable){if(this.db.prepare('SELECT project_id FROM project_binding WHERE id=1').get()?.project_id!==projectId)fail('PROJECT_MISMATCH','无法确认此数据属于当前项目，请检查项目数据绑定。',409);}
    else {
     const tables=this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='settings'").all();
     const setting=version?this.db.prepare('SELECT * FROM settings WHERE id=1').get():null;
     const nonempty=tables.some(t=>this.db.prepare('SELECT 1 FROM "'+t.name.replaceAll('"','""')+'" LIMIT 1').get())||(setting&&(setting.enabled||setting.controlled_enabled||setting.config!==JSON.stringify(defaults())));
     if(nonempty)fail('PROJECT_UNBOUND','已有数据尚无可确认的项目归属，请先核实原项目的数据绑定。',409);
     this.db.exec('CREATE TABLE project_binding(id INTEGER PRIMARY KEY CHECK(id=1),project_id TEXT NOT NULL)');
     this.db.prepare('INSERT INTO project_binding VALUES(1,?)').run(projectId);
    }
   }
   if(version===0){this.db.exec('CREATE TABLE settings(id INTEGER PRIMARY KEY CHECK(id=1), config TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0);');this.db.prepare('INSERT INTO settings VALUES(1,?,0)').run(JSON.stringify(defaults()));}
   this.db.exec('CREATE TABLE IF NOT EXISTS calls(id INTEGER PRIMARY KEY, run_id TEXT NOT NULL, day TEXT NOT NULL); CREATE TABLE IF NOT EXISTS triggers(schedule_key TEXT NOT NULL,day TEXT NOT NULL,PRIMARY KEY(schedule_key,day)); PRAGMA user_version=6;');
   this.db.exec(`CREATE TABLE IF NOT EXISTS material_versions(version INTEGER PRIMARY KEY AUTOINCREMENT,parent_version INTEGER,created_at TEXT NOT NULL,digest TEXT NOT NULL,body TEXT NOT NULL,FOREIGN KEY(parent_version) REFERENCES material_versions(version));
   CREATE TRIGGER IF NOT EXISTS materials_no_update BEFORE UPDATE ON material_versions BEGIN SELECT RAISE(ABORT,'immutable'); END;
   CREATE TRIGGER IF NOT EXISTS materials_no_delete BEFORE DELETE ON material_versions BEGIN SELECT RAISE(ABORT,'immutable'); END;`);
   this.db.exec(`CREATE TABLE IF NOT EXISTS discovery_runs(id TEXT PRIMARY KEY,body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS discovery_requests(id TEXT PRIMARY KEY,run_id TEXT NOT NULL,body TEXT NOT NULL,FOREIGN KEY(run_id) REFERENCES discovery_runs(id));
   CREATE TABLE IF NOT EXISTS discovery_records(run_id TEXT NOT NULL,record_id TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(run_id,record_id),FOREIGN KEY(run_id) REFERENCES discovery_runs(id));`);
   this.db.exec(`CREATE TABLE IF NOT EXISTS editorial_markets(market TEXT NOT NULL,topic_id TEXT NOT NULL,run_id TEXT NOT NULL UNIQUE,PRIMARY KEY(market,topic_id));
   CREATE TABLE IF NOT EXISTS editorial_topics(id TEXT PRIMARY KEY,body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS editorial_identities(id TEXT PRIMARY KEY,canonical_id TEXT NOT NULL,body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS editorial_entries(record_id TEXT PRIMARY KEY,editorial_id TEXT NOT NULL,body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS editorial_history(id TEXT PRIMARY KEY,editorial_id TEXT,topic_id TEXT,kind TEXT NOT NULL,body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS editorial_dispositions(editorial_id TEXT NOT NULL,topic_id TEXT NOT NULL,run_id TEXT NOT NULL,status TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(editorial_id,topic_id,run_id));
   CREATE TABLE IF NOT EXISTS editorial_intents(id TEXT PRIMARY KEY,editorial_id TEXT NOT NULL,topic_id TEXT NOT NULL,status TEXT NOT NULL,body TEXT NOT NULL,UNIQUE(editorial_id,topic_id));
   CREATE TRIGGER IF NOT EXISTS editorial_history_immutable_update BEFORE UPDATE ON editorial_history BEGIN SELECT RAISE(ABORT,'immutable'); END;
   CREATE TRIGGER IF NOT EXISTS editorial_history_immutable_delete BEFORE DELETE ON editorial_history BEGIN SELECT RAISE(ABORT,'immutable'); END;`);
   this.db.exec(`CREATE TABLE IF NOT EXISTS writing_inputs(id TEXT PRIMARY KEY,digest TEXT NOT NULL,body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS writing_drafts(id TEXT PRIMARY KEY,input_id TEXT NOT NULL,parent_id TEXT,body TEXT NOT NULL,FOREIGN KEY(input_id) REFERENCES writing_inputs(id),FOREIGN KEY(parent_id) REFERENCES writing_drafts(id));
   CREATE TABLE IF NOT EXISTS writing_reviews(id TEXT PRIMARY KEY,draft_id TEXT NOT NULL,body TEXT NOT NULL,FOREIGN KEY(draft_id) REFERENCES writing_drafts(id));
   CREATE TABLE IF NOT EXISTS writing_checks(id TEXT PRIMARY KEY,draft_id TEXT NOT NULL,body TEXT NOT NULL,FOREIGN KEY(draft_id) REFERENCES writing_drafts(id));
   CREATE TABLE IF NOT EXISTS writing_calls(id TEXT PRIMARY KEY,input_id TEXT NOT NULL,body TEXT NOT NULL,FOREIGN KEY(input_id) REFERENCES writing_inputs(id));`);
   for(const table of ['writing_inputs','writing_drafts','writing_reviews','writing_checks','writing_calls'])for(const action of ['UPDATE','DELETE'])this.db.exec('CREATE TRIGGER IF NOT EXISTS '+table+'_no_'+action.toLowerCase()+' BEFORE '+action+' ON '+table+" BEGIN SELECT RAISE(ABORT,'immutable'); END;");
   if(!this.db.prepare('PRAGMA table_info(settings)').all().some(x=>x.name==='controlled_enabled'))this.db.exec('ALTER TABLE settings ADD COLUMN controlled_enabled INTEGER NOT NULL DEFAULT 0');
   this.db.exec('CREATE TABLE IF NOT EXISTS delivery_reservations(intent_id TEXT PRIMARY KEY,day TEXT NOT NULL,FOREIGN KEY(intent_id) REFERENCES editorial_intents(id));');
   if(!this.db.prepare('PRAGMA table_info(delivery_reservations)').all().some(x=>x.name==='kind'))this.db.exec(`ALTER TABLE delivery_reservations RENAME TO delivery_reservations_v6;
   CREATE TABLE delivery_reservations(intent_id TEXT NOT NULL,day TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('initial','followup')),PRIMARY KEY(intent_id,kind),FOREIGN KEY(intent_id) REFERENCES editorial_intents(id));
   INSERT INTO delivery_reservations SELECT intent_id,day,'initial' FROM delivery_reservations_v6; DROP TABLE delivery_reservations_v6;`);
   this.db.exec(`CREATE TABLE IF NOT EXISTS reply_sync(intent_id TEXT PRIMARY KEY,body TEXT NOT NULL,FOREIGN KEY(intent_id) REFERENCES editorial_intents(id));
   CREATE TABLE IF NOT EXISTS reply_messages(message_id TEXT PRIMARY KEY,intent_id TEXT NOT NULL,body TEXT NOT NULL,FOREIGN KEY(intent_id) REFERENCES editorial_intents(id));
   CREATE TABLE IF NOT EXISTS reply_pending_messages(message_id TEXT PRIMARY KEY,intent_id TEXT NOT NULL,body TEXT NOT NULL,FOREIGN KEY(intent_id) REFERENCES editorial_intents(id));
   CREATE TABLE IF NOT EXISTS reply_reviews(id TEXT PRIMARY KEY,message_id TEXT NOT NULL,body TEXT NOT NULL,FOREIGN KEY(message_id) REFERENCES reply_messages(message_id));
   CREATE TABLE IF NOT EXISTS reply_followup_reviews(id TEXT PRIMARY KEY,intent_id TEXT NOT NULL,body TEXT NOT NULL,FOREIGN KEY(intent_id) REFERENCES editorial_intents(id));
   CREATE TABLE IF NOT EXISTS reply_condition_sources(id TEXT PRIMARY KEY,intent_id TEXT NOT NULL,body TEXT NOT NULL,FOREIGN KEY(intent_id) REFERENCES editorial_intents(id));
   PRAGMA user_version=7;`);
   for(const table of ['reply_messages','reply_reviews','reply_followup_reviews','reply_condition_sources'])for(const action of ['UPDATE','DELETE'])this.db.exec('CREATE TRIGGER IF NOT EXISTS '+table+'_no_'+action.toLowerCase()+' BEFORE '+action+' ON '+table+" BEGIN SELECT RAISE(ABORT,'immutable'); END;");
   this.db.exec(`CREATE TABLE IF NOT EXISTS business_control(id INTEGER PRIMARY KEY CHECK(id=1),body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS call_details(call_id INTEGER PRIMARY KEY,body TEXT NOT NULL,FOREIGN KEY(call_id) REFERENCES calls(id));
   CREATE TABLE IF NOT EXISTS cost_completions(domain TEXT NOT NULL,object_id TEXT NOT NULL,run_id TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(domain,object_id));
   CREATE TABLE IF NOT EXISTS cost_blocks(id INTEGER PRIMARY KEY,run_id TEXT NOT NULL,domain TEXT NOT NULL,object_id TEXT NOT NULL,at TEXT NOT NULL);
   PRAGMA user_version=8;`);
   this.db.exec(`CREATE TABLE IF NOT EXISTS daily_report_attempts(id TEXT PRIMARY KEY,date TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS daily_reports(id TEXT PRIMARY KEY,body TEXT NOT NULL,FOREIGN KEY(id) REFERENCES daily_report_attempts(id));
   CREATE TRIGGER IF NOT EXISTS daily_reports_no_update BEFORE UPDATE ON daily_reports BEGIN SELECT RAISE(ABORT,'immutable'); END;
   CREATE TRIGGER IF NOT EXISTS daily_reports_no_delete BEFORE DELETE ON daily_reports BEGIN SELECT RAISE(ABORT,'immutable'); END;
   PRAGMA user_version=10;`);
   if(!this.db.prepare('PRAGMA table_info(settings)').all().some(x=>x.name==='config_revision'))this.db.exec('ALTER TABLE settings ADD COLUMN config_revision INTEGER NOT NULL DEFAULT 1');
   this.db.exec(`CREATE TRIGGER IF NOT EXISTS settings_config_revision_guard BEFORE UPDATE OF config,config_revision ON settings WHEN typeof(NEW.config_revision)!='integer' OR NEW.config_revision IS NOT OLD.config_revision+1 BEGIN SELECT RAISE(ABORT,'配置更新必须恰好递增一次保存版本'); END;`);
   if(version<2)this.db.exec('UPDATE settings SET enabled=0');
   initProducts(this.db);
   initMail(this.db);
   initGmail(this.db);
   initLibrary(this.db);
   initBriefs(this.db);
   initLive(this.db,this.config().time);
   initMah(this.db);
   initDaily(this.db);
   initCampaign(this.db);
   initAutomation(this.db);
   initDistributionTasks(this.db);
   this.db.exec(`CREATE TABLE IF NOT EXISTS outreach_drafts(candidate_id TEXT NOT NULL,version INTEGER NOT NULL,body TEXT NOT NULL,binding TEXT NOT NULL,PRIMARY KEY(candidate_id,version));
   CREATE TABLE IF NOT EXISTS outreach_results(
   candidate_id TEXT PRIMARY KEY,status TEXT NOT NULL CHECK(status IN ('published','rejected','bounced','pending')),
   url TEXT NOT NULL,at TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),stopped INTEGER NOT NULL CHECK(stopped IN (0,1)));
   CREATE TABLE IF NOT EXISTS outreach_result_history(
   id INTEGER PRIMARY KEY AUTOINCREMENT,candidate_id TEXT NOT NULL,version INTEGER NOT NULL,
   previous_status TEXT NOT NULL,previous_url TEXT NOT NULL,status TEXT NOT NULL,url TEXT NOT NULL,at TEXT NOT NULL,
   source TEXT NOT NULL CHECK(source='manual'),UNIQUE(candidate_id,version));
   CREATE TABLE IF NOT EXISTS outreach_jobs(
   id TEXT PRIMARY KEY,candidate_id TEXT NOT NULL REFERENCES news_candidates(id),version INTEGER NOT NULL,
   mode TEXT NOT NULL,at TEXT NOT NULL,due TEXT NOT NULL,expires TEXT NOT NULL,
   sender TEXT NOT NULL,digest TEXT NOT NULL,session TEXT NOT NULL,activation INTEGER NOT NULL,status TEXT NOT NULL,
   UNIQUE(candidate_id,version));`);
  });
  this.config();}catch(error){this.db.close();throw error}
 }
 transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r}catch(e){this.db.exec('ROLLBACK');if(e.closeControl)this.stop();if(e.budgetBlock){const b=e.budgetBlock;this.transaction(()=>this.db.prepare('INSERT INTO cost_blocks(run_id,domain,object_id,at) VALUES(?,?,?,?)').run(b.runId,b.domain,b.objectId,b.at));}throw e}}
 config(){let value;try{value=JSON.parse(this.db.prepare('SELECT config FROM settings WHERE id=1').get().config)}catch{fail('CONFIG_INVALID','保存的配置无法读取，请先核实配置。')}return validateConfig(value)}
 configVersion(){return this.db.prepare('SELECT config_revision FROM settings WHERE id=1').get().config_revision}
 assertProject(){if(this.projectId!==undefined&&this.db.prepare('SELECT project_id FROM project_binding WHERE id=1').get()?.project_id!==this.projectId)fail('PROJECT_MISMATCH','无法确认此数据属于当前项目，请检查项目数据绑定。',409);}
 readTransaction(fn){if(this.db.isTransaction)return fn();this.db.exec('BEGIN');try{this.assertProject();const value=fn();this.db.exec('COMMIT');return value}catch(error){this.db.exec('ROLLBACK');throw error}}
 saveConfig(value,expectedVersion){return this.saveConfigState(value,expectedVersion).config}
 saveConfigState(value,expectedVersion){return this.transaction(()=>{
  this.assertProject();
  const setting=this.db.prepare('SELECT controlled_enabled,enabled,config_revision FROM settings WHERE id=1').get(),row=this.db.prepare('SELECT body FROM business_control WHERE id=1').get(),run=row?JSON.parse(row.body):null;
  if(setting.controlled_enabled||setting.enabled||(run&&['ready','recovering'].includes(run.status)&&run.owner))fail('CONFIG_RUNNING','请先停止运行，再修改配置。',409);
  if(expectedVersion!==undefined&&(!Number.isSafeInteger(expectedVersion)||expectedVersion!==setting.config_revision))fail('CONFIG_CONFLICT','另一窗口已保存配置，请重读最新基线并重新核对。',409);
  const cfg=validateConfig(value);
  this.db.prepare('UPDATE settings SET config=?,config_revision=config_revision+1,enabled=0,controlled_enabled=0 WHERE id=1').run(JSON.stringify(cfg));
  this.invalidateControlInTransaction('配置已改变，请重新确认后显式开启。');return {config:cfg,configVersion:setting.config_revision+1};
 })}

 enabled(){return this.db.prepare('SELECT enabled FROM settings WHERE id=1').get().enabled===1 && this.config().confirmed}
 stop(){const action=()=>{this.db.exec('UPDATE settings SET enabled=0,controlled_enabled=0 WHERE id=1');this.invalidateControlInTransaction('已停止，已保存进度与历史用量。');};if(this.db.isTransaction)action();else this.transaction(action);return false}
 invalidateControlInTransaction(reason){const row=this.db.prepare('SELECT body FROM business_control WHERE id=1').get();if(!row)return;const r=JSON.parse(row.body);r.generation++;r.owner=null;r.status='stopped';r.reason=reason;r.updatedAt=(this.control?.clock()??new Date()).toISOString();this.db.prepare('UPDATE business_control SET body=? WHERE id=1').run(JSON.stringify(r));}
 controlledEnabled(){return this.db.prepare('SELECT controlled_enabled FROM settings WHERE id=1').get().controlled_enabled===1&&this.config().confirmed}
 reserveCall(runId,now=new Date()){
  return this.transaction(()=>this.reserveCallInTransaction(runId,now));
 }
 reserveCallInTransaction(runId,now=new Date(),limits=this.config()){
  if(!this.db.isTransaction)fail('TRANSACTION_REQUIRED','调用额度必须在事务中预留。');
  if(typeof runId!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(runId)||!Number.isFinite(+now)) fail('CALL_INVALID','调用记录不正确。');
  const cfg=this.config(),day=localDay(now,cfg.timezone);const run=this.db.prepare('SELECT count(*) n FROM calls WHERE run_id=?').get(runId).n;const daily=this.db.prepare('SELECT count(*) n FROM calls WHERE day=?').get(day).n;
  if(run>=Math.min(cfg.runCalls,limits.runCalls)||daily>=Math.min(cfg.dailyCalls,limits.dailyCalls)) fail('BUDGET_EXHAUSTED','调用额度已用完。');const inserted=this.db.prepare('INSERT INTO calls(run_id,day) VALUES(?,?)').run(runId,day);return {callId:Number(inserted.lastInsertRowid),runCalls:run+1,dailyCalls:daily+1,actualTokens:null,mode:'calls'};
 }
 claimTrigger(key,day){return this.transaction(()=>this.db.prepare('INSERT OR IGNORE INTO triggers VALUES(?,?)').run(key,day).changes===1)}
 materials(version){const row=version===undefined?this.db.prepare('SELECT * FROM material_versions ORDER BY version DESC LIMIT 1').get():this.db.prepare('SELECT * FROM material_versions WHERE version=?').get(version);return row?{version:row.version,parentVersion:row.parent_version,createdAt:row.created_at,...JSON.parse(row.body)}:null}
 materialHistory(){return this.db.prepare('SELECT version,parent_version AS parentVersion,created_at AS createdAt FROM material_versions ORDER BY version DESC').all()}
 importMaterials(input,parentVersion){const value=validateMaterials(input);return this.transaction(()=>{const latest=this.materials();if(parentVersion!==(latest?.version??null))fail('MATERIALS_CONFLICT','资料已更新，请刷新后核实最新版本。',409);const row=this.db.prepare('INSERT INTO material_versions(parent_version,created_at,digest,body) VALUES(?,?,?,?)').run(parentVersion,new Date().toISOString(),value.review.packageDigest,JSON.stringify(value));return this.materials(Number(row.lastInsertRowid))})}
 close(){this.control?.release();this.db.close()}
}
