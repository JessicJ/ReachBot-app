import assert from 'node:assert/strict';
import {execFile, fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const day = '2026-11-28';
const worker = fileURLToPath(new URL('./controlled-runtime-service.mjs', import.meta.url));
const trigger = fileURLToPath(new URL('./trigger-controlled-schedule.mjs', import.meta.url));
const exec = promisify(execFile);

async function stopService(child) {
 if (child.exitCode !== null || child.signalCode !== null) return;
 const exited = once(child, 'exit');
 if (child.connected) child.disconnect();
 const deadline = setTimeout(() => child.kill('SIGKILL'), 3000);
 try {
  await exited;
 } finally {
  clearTimeout(deadline);
 }
}

async function startService(targetRoot, dataPath, origin) {
 const child = fork(worker, [targetRoot, dataPath, origin, day + 'T10:00:00Z'], {
  stdio: ['ignore', 'ignore', 'ignore', 'ipc']
 });
 const lifetime=setTimeout(()=>child.kill('SIGKILL'),45000);
 child.once('exit',()=>clearTimeout(lifetime));
 const startup = AbortSignal.timeout(8000);
 try {
  const [{port}] = await Promise.race([
   once(child, 'message', {signal: startup}),
   once(child, 'exit', {signal: startup}).then(() => { throw Error('隔离服务在启动时退出。'); })
  ]);
  assert.ok(Number.isInteger(port) && port > 0);
  const serverOrigin = 'http://127.0.0.1:' + port;
  const state = await fetch(serverOrigin + '/api/state', {signal: AbortSignal.timeout(8000)}).then(r => r.json());
  const headers = {origin: serverOrigin, 'x-csrf-token': state.csrf, 'content-type': 'application/json'};
  async function request(path, body, expected = 200) {
   const response = await fetch(serverOrigin + path, {
    headers,
    signal: AbortSignal.timeout(8000),
    ...(body === undefined ? {} : {method: 'POST', body: JSON.stringify(body)})
   });
   assert.equal(response.status, expected, path);
   return response.headers.get('content-type')?.startsWith('application/json')
    ? response.json()
    : response.text();
  }
  return {pid: child.pid, origin: serverOrigin, state, request, close: () => stopService(child)};
 } catch (error) {
  await stopService(child);
  throw error;
 }
}

async function isolated(startAcceptanceService, {targetRoot, modules}, observe) {
 const dir = mkdtempSync(join(tmpdir(), 'domore-controlled-runtime-'));
 const dataPath = join(dir, 'state.sqlite');
 let mock;
 const services = [];
 try {
  mock = await startAcceptanceService(modules);
  async function start() {
   const service = await startService(targetRoot, dataPath, mock.origin);
   services.push(service);
   return service;
  }
  function read(sql, ...args) {
   const db = new DatabaseSync(dataPath, {readOnly: true});
   try {
    return db.prepare(sql).get(...args);
   } finally {
    db.close();
   }
  }
  return await observe({start, read, dataPath, mock});
 } finally {
  try {
   await Promise.all(services.map(service => service.close()));
  } finally {
   try {
    await mock?.close();
   } finally {
    rmSync(dir, {recursive: true, force: true});
   }
  }
 }
}

async function prepare(service) {
 const {config} = service.state;
 await service.request('/api/config', {config: {...config, confirmed: true, timezone: 'UTC', time: '10:00'}, expectedVersion: service.state.configVersion});
 await service.request('/api/run-control/enable', {});
 const {drafts: [draft]} = await service.request('/api/local-writing/demo', {variant: 'mail-en'});
 assert.ok(draft?.id);
 return draft.id;
}

async function sendAndReport(service) {
 const draftId = await prepare(service);
 await service.request('/api/submission/submit', {draftId});
 const {intents: [intent]} = await service.request('/api/submission');
 assert.equal(intent.status, 'sent');
 await service.request('/api/reply-followup/poll', {intentId: intent.id});
 const report = await service.request('/api/daily-report/generate', {date: day});
 assert.equal(report.deliveries.length, 1);
 assert.equal(report.deliveries[0].intentId, intent.id);
 return {report, draftId, intent};
}

const result = (release, status, actions, observations, evidence_refs) => ({
 ...release, status, actions, observations, evidence_refs
});

export function createControlledRuntimeChecks(startAcceptanceService) {
 return {
  async 'controlled-schedule'(options) {
   return isolated(startAcceptanceService, options, async ({start, read, mock}) => {
    const service=await start();
    await prepare(service);
    const scheduledFor=day+'T10:00:00.000Z';
    const first=await service.request('/api/schedule/tick',{scheduledFor});
    const second=await service.request('/api/schedule/tick',{scheduledFor});
    assert.equal(first.triggered,true);
    assert.equal(second.triggered,false);
    assert.equal(read('SELECT count(*) AS n FROM triggers').n,1);
    assert.equal(read('SELECT count(*) AS n FROM daily_reports').n,1);
    assert.equal(mock.arrivals.filter(r=>r.method==='POST').length,1);
    const schedule=await service.request('/api/schedule');
    assert.equal(schedule.execution.status,'completed');
    const report=await service.request('/api/daily-report/'+schedule.execution.result.reportId);
    assert.equal(report.deliveries.length,1);
    return result(options.release,'passed',['在目标隔离服务按受控计划时刻触发并重试','对账唯一触发、投递和日报'],{triggered:1,retryTriggered:false,reports:1,outboundPosts:1},['http:/api/schedule/tick','http:/api/daily-report','sqlite:triggers']);
   });
  },
  async 'service-restart'(options) {
   return isolated(startAcceptanceService, options, async ({start, mock}) => {
    const first = await start();
    const {report, draftId, intent} = await sendAndReport(first);
    const before = await first.request('/api/run-control');
    const config = (await first.request('/api/state')).config;
    const requestCount = mock.arrivals.length;
    await first.close();
    const second = await start();
    assert.notEqual(second.pid, first.pid);
    assert.deepEqual(second.state.config, config);
    assert.equal(second.state.formalEnabled, false);
    const after = await second.request('/api/run-control');
    assert.equal(after.effectiveEnabled, false);
    assert.equal(after.run.id, before.run.id);
    assert.deepEqual(after.progress, before.progress);
    assert.deepEqual(after.budget, before.budget);
    assert.deepEqual(await second.request('/api/daily-report/' + report.id), report);
    const reopened = await second.request('/api/submission');
    assert.equal(reopened.intents[0].id, intent.id);
    await second.request('/api/submission/submit', {draftId}, 409);
    assert.equal(mock.arrivals.length, requestCount);
    return result(options.release, 'passed', ['启动独立服务并写入真实模拟投递与快照', '更换进程并以同库再次回读'], {
     pids: [first.pid, second.pid], progress: after.progress,
     formalEnabled: false, runActive: false, newRequests: 0, reportId: report.id
    }, ['http:/api/run-control', 'http:/api/submission', 'http:/api/daily-report']);
   });
  },
  async 'default-closed'(options) {
   return isolated(startAcceptanceService, options, async ({start, read, dataPath, mock}) => {
    async function observeClosed(service) {
     assert.equal(service.state.formalEnabled, false);
     const formal = await service.request('/api/enable', {}, 403);
     assert.equal(formal.code, 'FORMAL_DISABLED');
     assert.equal((await service.request('/api/run-control')).effectiveEnabled, false);
    }
    const first = await start();
    await observeClosed(first);
    await first.close();
    const second = await start();
    assert.notEqual(second.pid, first.pid);
    await observeClosed(second);
    await second.close();
    rmSync(dataPath);
    const legacy = new DatabaseSync(dataPath);
    try {
     legacy.exec('CREATE TABLE settings(id INTEGER PRIMARY KEY, config TEXT, enabled INTEGER); PRAGMA user_version=1');
     legacy.exec("CREATE TABLE project_binding(id INTEGER PRIMARY KEY CHECK(id=1),project_id TEXT NOT NULL); INSERT INTO project_binding VALUES(1,'isolated-controlled-runtime');");
     legacy.prepare('INSERT INTO settings VALUES(1,?,1)').run(JSON.stringify(options.modules.defaults()));
    } finally {
     legacy.close();
    }
    const migrated = await start();
    await observeClosed(migrated);
    const version = read('PRAGMA user_version').user_version;
    assert.ok(version > 1);
    assert.equal(read('SELECT enabled FROM settings').enabled, 0);
    assert.equal(mock.arrivals.length, 0);
    return result(options.release, 'passed', ['检查新库和重新启动', '从旧版已开启标志升级并再次尝试正式出口'], {
     pids: [first.pid, second.pid, migrated.pid], migratedFromVersion: 1,
     databaseVersion: version, formalRequests: 0, outboundRequests: 0
    }, ['http:/api/enable', 'http:/api/run-control', 'sqlite:settings']);
   });
  },
  async 'trigger-competition'(options) {
   return isolated(startAcceptanceService, options, async ({start, read, mock}) => {
    const service = await start();
    await prepare(service);
    const invoke = async () => {
     const {stdout} = await exec(process.execPath, [trigger, service.origin], {timeout: 20000});
     return JSON.parse(stdout);
    };
    const [first, second] = await Promise.all([invoke(), invoke()]);
    const retry = await invoke();
    assert.notEqual(first.pid, second.pid);
    assert.equal(Number(first.result.triggered) + Number(second.result.triggered), 1);
    assert.equal(retry.result.triggered, false);
    assert.equal(read('SELECT count(*) AS n FROM triggers').n, 1);
    assert.equal(read('SELECT count(*) AS n FROM editorial_intents').n, 1);
    assert.equal(read('SELECT count(*) AS n FROM delivery_reservations').n, 1);
    assert.equal(mock.arrivals.filter(r => r.method === 'POST').length, 1);
    const run = await service.request('/api/run-control');
    assert.ok(run.budget.dailyUsed <= run.budget.dailyLimit);
    assert.ok(run.budget.runUsed <= run.budget.runLimit);
    return result(options.release, 'passed', ['启动两个独立进程并发请求同一计划', '追加重试并核对共享账本和出口'], {
     clientPids: [first.pid, second.pid, retry.pid], triggered: 1, uniqueIntents: 1,
     outboundPosts: 1, deliveryReservations: 1, budget: run.budget
    }, ['http:/api/schedule/tick', 'sqlite:triggers', 'sqlite:editorial_intents', 'sqlite:delivery_reservations']);
   });
  },
  async 'page-report-reconciliation'(options) {
   return isolated(startAcceptanceService, options, async ({start, read}) => {
    const service = await start();
    const {report, intent} = await sendAndReport(service);
    const html = await service.request('/');
    const script = await service.request('/app.js');
    for(const view of ['inbox','tasks','assets','settings'])assert.ok(html.includes('id="view-'+view+'"'));
    assert.ok(script.includes('./core/adapter.js'));
    const adapter = await service.request('/core/adapter.js');
    assert.ok(adapter.includes('/api/channel-state'));
    const inbox = await service.request('/views/inbox-view.js');
    assert.ok(inbox.includes('renderInboxView'));
    const channel = await service.request('/api/channel-state');
    assert.deepEqual(channel.reports.latest, report);
    assert.equal(channel.formalEnabled, false);
    const api = await service.request('/api/daily-report');
    assert.deepEqual(api.latest, report);
    assert.deepEqual(JSON.parse(read('SELECT body FROM daily_reports WHERE id=?', report.id).body), report);
    assert.equal(read('SELECT count(*) AS n FROM editorial_intents WHERE id=?', intent.id).n, 1);
    return result(options.release, 'passed', ['由准确构建提供页面与脚本', '对账受保护接口、独立投递账本与原日报快照'], {
     apiMatchedLedger: true, reportId: report.id, deliveryCount: report.deliveries.length,
     browserObservation: '未执行；本项仅证明HTTP接口与账本对账'
    }, ['http:/', 'http:/app.js', 'http:/core/adapter.js', 'http:/views/inbox-view.js', 'http:/api/channel-state', 'http:/api/daily-report', 'sqlite:daily_reports', 'sqlite:editorial_intents']);
   });
  }
 };
}
