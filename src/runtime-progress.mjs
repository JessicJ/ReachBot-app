import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const scenarios=['mail-report','duplicate-entry','missing-image','timeout-stop-reply','restart-day-budget','mail-recovery','market-budget','contact-wishes','zero-submission','schedule-persistence-ui'];
const checks=['schedule-natural','service-restart','trigger-competition','default-closed','page-report-reconciliation'];
const fields=['sourceCommit','productVersion','releaseRef','artifactSha256'];
const present=value=>typeof value==='string'&&value.trim().length>0;
const same=(a,b)=>fields.every(key=>present(a?.[key])&&a[key]===b?.[key]);
const complete=(rows,key,ids)=>Array.isArray(rows)&&rows.length===ids.length&&new Set(rows.map(row=>row?.[key])).size===ids.length&&ids.every(id=>rows.some(row=>row?.[key]===id));

// 仅检验原Agent验收的结构和绑定，不推断业务结果或代替语义裁决。
export function validateRuntimeEvidence(record){
 if(!record||record.schemaVersion!==1||record.itemId!=='R-01'||record.scope!=='roadmap-slice:T1-1:released-runtime'||record.rowId!=='T1-1'||record.sliceId!=='released-runtime'||record.environment!=='development')return false;
 if(!present(record.deliveryId)||record.decisionRef!==`evidence-decisions/${record.deliveryId}.json`||!/^[a-f0-9]{64}$/.test(record.statementSha256))return false;
 const identity=record.identity,readback=record.canonicalReadback,agent=record.agentAcceptance;
 if(!identity||!/^[a-f0-9]{40}$/.test(identity.sourceCommit)||!/^[a-f0-9]{64}$/.test(identity.artifactSha256)||identity.releaseRef!==`local-dev:${identity.artifactSha256}`||!present(identity.productVersion))return false;
 if(readback?.context?.decisionId!==record.deliveryId||readback.context.state!=='delivered'||!/^[a-f0-9]{40}$/.test(readback.context.projectHead)||!['contractSha256','stateSha256'].every(key=>/^[a-f0-9]{64}$/.test(readback.context[key])))return false;
 if(readback?.evidenceState!=='verified'||readback.deliveryVerified!==true||readback.published?.state!=='published'||!same(identity,readback.published))return false;
 if(agent?.accept!==true||!['rationale','agentId','modelId','identitySource','decidedAt'].every(key=>present(agent[key]))||!Array.isArray(agent.evidenceRefs)||!agent.evidenceRefs.length||!Array.isArray(record.notDone)||record.notDone.length)return false;
 if(![`slice-delivery:${record.deliveryId}`,`commit:${identity.sourceCommit}`,record.scope].every(ref=>agent.evidenceRefs.includes(ref)))return false;
 if(!complete(record.scenarios,'scenarioId',scenarios)||!complete(record.checks,'checkId',checks))return false;
 return record.scenarios.every(row=>row.status==='passed'&&same(identity,row.identity)&&present(row.result)&&present(row.verifiedBy)&&JSON.stringify(row.acceptanceIds)===JSON.stringify(row.scenarioId==='schedule-persistence-ui'?['submission.schedule','submission.persistence','submission.report-ui','submission.default-off']:[`submission.${row.scenarioId}`]))&&record.checks.every(row=>row.status==='passed'&&row.scenarioId==='schedule-persistence-ui'&&present(row.evidenceRef)&&same(identity,row.identity));
}

export function viewedRuntimeIdentity(){
 try{const bytes=readFileSync(new URL('../build-manifest.json',import.meta.url)),manifest=JSON.parse(bytes),pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url)));const artifactSha256=createHash('sha256').update(bytes).digest('hex');return {sourceCommit:manifest.sourceCommit,productVersion:pkg.version,artifactSha256,releaseRef:`local-dev:${artifactSha256}`};}catch{return null;}
}

export function runtimeProgress(record,viewedIdentity){
 const verified=validateRuntimeEvidence(record);
 // 本地清单只是查看身份的声明，未做完整产物核验，不能把它升级为运行验收。
 return {evidenceState:verified?'verified':record?'conflict':'missing',historicalVerified:verified,identity:verified?record.identity:null,viewedIdentity:viewedIdentity??null,currentVersionState:viewedIdentity?'unverified':'unknown',
  summary:verified?`开发版 ${record.identity.productVersion} 的发布后隔离运行已验证；九项业务场景及定时、重启、竞争、默认关闭和页面对账通过。`:'发布后运行证据尚未完整确认，请补齐有效验收依据。',
  currentVersionSummary:viewedIdentity?'当前查看版本尚未完成发布后运行核验；已验证历史保留。':'当前查看版本身份未知，尚不能确认其发布后运行结果；已验证历史保留。',
  nextAction:'如需使用当前版本，请先完成该版本的发布后运行核验；八项用户事项仍待完成。'};
}
