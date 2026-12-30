// Conservative checks complement the model's factual review.
const numberToken=/(?<prefix>[$€£¥]\s*)?(?<num>\b\d+(?:[.,]\d+)?)(?<suffix>%|x|×|\+)?(?<after>\s*(?:teams?|users?|customers?|companies|clients?|founders?|hours?|minutes?|mins?|seconds?|days?|weeks?|months?|years?|downloads?|installs?|subscribers?|stars?|reviews?|awards?|countries|languages?|倍|分钟|小时|天|周|个月|万|家|名|位|个(?:团队|客户|用户)|团队|客户|用户|客戶|團隊|分|時間|社|名様|stunden|minuten|tagen|nutzern|kunden)\b)?/giu;
const placeholderPattern=/\[(?:your|editor|recipient|channel|media|publication|product|company|sender|name|link|url|date|insert|todo|placeholder)[^\]]{0,40}\]|\{\{[^}\n]{1,40}\}\}|<(?:name|editor|link|url|product|recipient)>/i;
const markdownPattern=/\*\*[^*\n]{1,120}\*\*|(?:^|\n)#{1,4}\s+\S|\[[^\]\n]{1,80}\]\(https?:\/\//m;

export function checkDraft(value,facts,reported=[]){
 const issues=[...reported];
 const text=value.subject+'\n'+value.text;
 const approved=Object.values(facts).join('\n');
 const approvedNumbers=new Set((approved.match(/\b\d+(?:[.,]\d+)?%?\b/g)??[]).map(n=>n.toLowerCase()));
 if(/\b(?:guaranteed|100% guaranteed|world.?s best|number one|garantiert)\b|保证收益|全球第一|绝对保证|必ず保証|世界一/i.test(text))issues.push('包含需要核实的保证或绝对化表述');
 if(/\b(?:discount|commission|sponsorship budget|we will pay|rabatt|provision)\b|折扣|返佣|赞助预算|割引|報酬/i.test(text))issues.push('包含需要单独授权的商业条件');
 if(placeholderPattern.test(text))issues.push('包含未替换的占位符');
 if(markdownPattern.test(text))issues.push('包含未清理的 Markdown 格式符号');
 for(const match of text.matchAll(numberToken)){
  const {prefix,num,suffix,after}=match.groups;
  const normalized=(num+(suffix==='%'?'%':'')).toLowerCase();
  if(approvedNumbers.has(normalized)||approvedNumbers.has(num.toLowerCase()))continue;
  const numeric=Number(num.replace(/,/g,''));
  const isBareYear=!prefix&&!suffix&&!after&&/^(?:19\d\d|20[0-3]\d)$/.test(num);
  if(isBareYear)continue;
  const before=text.slice(Math.max(0,match.index-4),match.index);
  const afterChar=text.slice(match.index+match[0].length,match.index+match[0].length+2);
  const isListMarker=!prefix&&!suffix&&!after&&numeric>=1&&numeric<=9&&/(?:^|\n)\s*$/.test(before)&&/^\.\s/.test(afterChar);
  if(isListMarker)continue;
  if(prefix||suffix||after||numeric>=10){
   issues.push('包含产品档案未确认的数字');
   break;
  }
 }
 return [...new Set(issues)].slice(0,20);
}
