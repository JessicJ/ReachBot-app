import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const project=new URL('../../../',import.meta.url);
const definitions=[
 ['foundation','基础工程','foundation','foundation','配置、持久存储和默认关闭出口已完成受控验证。'],
 ['official-facts','官网资料','official-materials','official-facts','五类官网资料、逐条来源及历史版本已验证；未知素材属性保留未知。'],
 ['media-discovery','媒体发现','media-discovery','media-discovery','当地关键词、入口依据、预算与中断续搜已验证；较早的可见说明遗漏已更正并复核。'],
 ['editorial-ledger','去重与市场进度','editorial-ledger','editorial-ledger','同编辑部归并、首次唯一投稿、两轮补查及五类市场状态已验证。'],
 ['local-writing','投稿写作','local-writing','local-writing','事实、语言、固定署名、格式及单媒体缺图已验证；早期稿件绑定和状态问题已更正。'],
 ['submission','发信与表单','submission','submission','已审稿件、一次提交、受控凭据和超时只核实已验证；实际邮箱仍未连接。'],
 ['reply-followup','回信与一次跟进','reply-followup','reply-followup','回信分计、分页恢复、接手拒联及一次跟进已验证；早期模拟输入、未知消息恢复及旧数据检查问题已更正。'],
 ['run-control','启停与预算','run-control','run-control','停止、重开、恢复屏障、共享调用上限和两类成本已验证；较早的重复计数和时间说明已更正。'],
 ['daily-report','日报与进度','daily-report','daily-report','范围、查收覆盖、待办、额度和不可变快照已验证；早期跨日及凭据判断缺口已更正。'],
 ['controlled-acceptance','统一受控验收','controlled-acceptance','controlled-acceptance','九项业务场景、关闭和恢复保护已受控验证；旧失败及纠正记录保留。'],
 ['released-runtime','版本化运行证据',null,null,'开发版 0.9.0 的历史隔离运行已验证；该结果不转授当前三页、入口或整体验收。']
];
const sources=[];
// 下列用户结果由负责 Agent 对原记录逐项审读；日期缺失时不补造。
const historyEvents={
 foundation:[['failed','更早的基础建设尝试未完成；原失败记录保留，不作为当前成功依据。','保留旧失败历史'],['corrected','基础建设随后完成；后续又补齐构建完整性及验证范围核对，原验收记录未改写。','历史完整性整改']],
 'media-discovery':[['failed','较早交付未通过：页面中的验证范围和结果说明不够完整。','最终拒绝指出的八项可见范围及摘要'],['corrected','八项说明已改为搜索、保存、中断后继续及模拟限制，并重新检查页面。','将其改为用户可理解的搜索、保存、中断后继续和模拟限制']],
 'editorial-ledger':[['failed','早期核对与失败来源保留；不能以早期结果代替后来的逐项检查。','保留初查与失败来源']],
 'local-writing':[['failed','早期稿件绑定和状态核对存在问题。','专项审查发现的绑定与状态问题已补齐'],['corrected','现已逐稿核对事实与全文，来源变更、缺图和拒联都会重新检查。','拒联后重新核对阻止旧就绪结果继续使用']],
 'reply-followup':[['failed','较早模拟输入有误，且发现未明确含义消息的恢复核对缺口和旧数据检查失败。','保留初次夹具摘要错误、最终审查发现的未知语义恢复缺口和旧迁移版本断言失败及其更正'],['corrected','已更正后重新验证；未知消息继续待核实，接手、拒联及一次跟进保护保留。','本次九项已在受控邮箱、独立进程及实际隔离界面中逐项观察'],['failed','额外一次精确构建页面检查因电脑连接故障未执行；未将缺失观察记为通过。','额外精确构建GUI因CUA连接故障未执行']],
 'run-control':[['failed','早期观察存在同编辑部重复计数和时间来源错误。','早期别名重复计数及时间来源错误'],['corrected','已更正计数和时间说明，停止重开后原消耗仍保持。','停止重开不变']],
 'daily-report':[['failed','较早审查发现跨日新增、累计额度、查收覆盖和投递凭据等判断缺口。','终审补充反例已覆盖发现阶段四类跳过原因'],['corrected','已补齐判断并重新对账，缺失凭据与未完整查收不再当作已发送或零回复。','缺失受理凭据和不可靠线程不得计为发送或零回复']],
 'controlled-acceptance':[['corrected','旧失败及纠正过程保留；后续九项业务链路和保护均重新验证。','旧成功失败保留']]
};
function read(path){const bytes=readFileSync(new URL(path,project));sources.push({path,sha256:createHash('sha256').update(bytes).digest('hex')});return bytes.toString('utf8');}
const originalDesign=read('docs/architecture/domore-editorial-submission.md');
const entries=definitions.map(([id,title,doc,evidence,summary],index)=>{
 const path='.mah-project/evolution/plans/step-states/d038c0be-eadf-8910-b5fb-000100000001/'+id+'.json',state=JSON.parse(read(path));
 const records=[];const append=(s)=>{if(!s)return;const record={at:s.decided_at??null,status:s.status,sourceRationale:s.rationale??'',evidenceRefs:s.evidence_refs??[]};if(!records.some(x=>JSON.stringify(x)===JSON.stringify(record)))records.push(record);};
 append(state.plan_migration_source?.written?.state);append(state.state);
 const documentation=doc?read('components/app/docs/'+doc+'.md'):null;
 const knownSource=JSON.stringify(state)+'\n'+(documentation??'')+'\n'+originalDesign;
 for(const [status,summary,sourceQuote] of historyEvents[id]??[]){if(!knownSource.includes(sourceQuote))throw Error('历史引用不属于原始来源：'+id);records.push({at:null,status,summary,sourceQuote});}
 return {id,number:index+1,title,summary,status:state.state.status,at:state.state.decided_at??null,scope:'仅历史受控结果；正式发送关闭，选择记录只读。',records,documentation,evidence:evidence?JSON.parse(read('components/app/src/'+evidence+'-evidence.json')):null};
});
const value={schemaVersion:1,description:'由原十一项交付状态、组件长期说明及逐项证据生成的只读档案；来源记录不独立编辑。',sources,entries};
writeFileSync(new URL('../src/channel-history.json',import.meta.url),JSON.stringify(value,null,2)+'\n');
console.log(JSON.stringify({entries:entries.length,sources:sources.length}));
