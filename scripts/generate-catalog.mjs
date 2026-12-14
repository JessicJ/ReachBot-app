import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {validateRuntimeEvidence} from '../src/runtime-progress.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const source='docs/architecture/domore-editorial-submission.md';
export function generateCatalog(text){
 const blocks=[...text.matchAll(/```json submission-runtime-evidence\n([\s\S]*?)\n```/g)];
 if(blocks.length>1)throw Error('运行证据只能有一个权威结构化块。');
 const runtimeEvidence=blocks.length?JSON.parse(blocks[0][1]):null;
 const items=[];
 for(const line of text.split('\n')){if(!/^\| (?:\d\d-\d\d|H-\d\d|R-\d\d) \|/.test(line))continue;const c=line.split('|').slice(1,-1).map(x=>x.trim());const user=c[0].startsWith('H');items.push({id:c[0],title:c[1],status:c[0]==='R-01'?(validateRuntimeEvidence(runtimeEvidence)?c[2]:'未开始'):c[2],dependencies:user?[]:c[3]==='无'?[]:c[3].split('、'),standard:c[user?3:4],evidenceRequirement:c[user?4:5],evidence:[],verificationScope:c[2]==='已验证'?'交付前本项标准已验证，详见关联证据':'尚未验证'});}
 if(items.length!==95||new Set(items.map(i=>i.id)).size!==95||items.filter(i=>i.id.startsWith('H')).length!==8)throw Error('目录条目不完整');
 const runtime=items.find(item=>item.id==='R-01');if(validateRuntimeEvidence(runtimeEvidence)){runtime.evidence=[runtimeEvidence];runtime.verificationScope=`开发版 ${runtimeEvidence.identity.productVersion} 的发布后隔离运行已验证；真实授权与正式开启仍待用户完成。`;}else runtime.verificationScope='发布后运行结果待验证。';
 return {canonicalSource:source,generated:true,runtimeEvidence,items};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const text=readFileSync(resolve(root,'../..',source),'utf8');writeFileSync(resolve(root,'src/catalog.json'),JSON.stringify(generateCatalog(text),null,2)+'\n');}
