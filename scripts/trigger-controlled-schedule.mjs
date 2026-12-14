import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function triggerControlledSchedule(value, scheduledFor) {
 const url = new URL(value);
 if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
     url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
  throw Error('请提供带明确端口的本机受控服务地址。');
 }
 const origin = url.origin;
 const settings = {redirect: 'error', signal: AbortSignal.timeout(15000)};
 const stateResponse = await fetch(origin + '/api/state', settings);
 if (!stateResponse.ok) throw Error('无法回读本机受控服务。');
 const state = await stateResponse.json();
 if (state.formalEnabled !== false || typeof state.csrf !== 'string' || !state.csrf) {
  throw Error('本机服务没有返回受控运行状态。');
 }
 const tick = await fetch(origin + '/api/schedule/tick', {
  ...settings, method: 'POST', body: JSON.stringify(scheduledFor===undefined?{}:{scheduledFor}),
  headers: {origin, 'content-type': 'application/json', 'x-csrf-token': state.csrf}
 });
 if (!tick.ok) throw Error('受控服务拒绝计划触发。');
 const result = await tick.json();
 if (typeof result.triggered !== 'boolean' || result.schedule?.formalEnabled !== false) {
  throw Error('本机服务没有返回可核对的计划结果。');
 }
 return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
 try {
  const result = await triggerControlledSchedule(process.argv[2], process.argv[3]);
  console.log(JSON.stringify({pid: process.pid, result}));
 } catch {
  console.error('受控计划未执行，请核实本机服务地址、运行状态和计划配置。');
  process.exitCode = 1;
 }
}
