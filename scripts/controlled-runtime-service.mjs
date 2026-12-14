import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [targetRoot, dataPath, serviceOrigin, now, interruption] = process.argv.slice(2);
const {createApp} = await import(pathToFileURL(resolve(targetRoot, 'src/server.mjs')).href);
const clock = () => new Date(now);
const authorization = () => ({kind: 'controlled-reference', permissions: ['read', 'send']});
const app = createApp({
 projectId: 'isolated-controlled-runtime',
 dataPath,
 submissionOptions: {
  mode: 'controlled', serviceOrigin, authorization, clock,
  ...(interruption === 'after-intent' ? {hooks: {afterIntent: () => process.exit(42)}} : {})
 },
 runControlOptions: {clock}
});
const address = await app.listen();
process.send({port: address.port});
process.once('disconnect', async () => {
 await app.close();
});
