import {words} from '../core/i18n.js';

// Only uncertain delivery results warrant a cross-page notice.
export function nextStep(project,view){
 const {mail}=project;
 if(!mail||!['inbox','tasks','assets'].includes(view))return null;
 const threads=mail?.threads??[],jobs=mail?.outreach?.jobs??[];
 const attention=threads.find(t=>t.status==='unknown'||t.followupStatus==='unknown');
 if(attention)return {kind:'verify',id:attention.candidateId};
 const uncertain=jobs.find(j=>j.status==='unknown');
 if(uncertain)return {kind:'queue',id:uncertain.candidateId};
 return null;
}

function describe(){
 return [
   words('有邮件的投递结果待核实','A delivery needs verification','送信結果の確認が必要です','Versandstatus unklar'),
   words('请先核对结果，避免重复发送。','Check the result before sending again.','重複送信を避けるため、先に結果を確認してください。','Prüfen Sie das Ergebnis, um Doppelversand zu vermeiden.'),
   words('查看投递记录','View delivery','送信記録を見る','Versand prüfen')];
}

export function renderNextStep(ctx,project){
 const {adapter}=ctx,{currentView:view,projectEpoch:epoch,trusted,readFailed}=adapter.state;
 const panel=document.getElementById(view+'-guide');
 if(!panel)return;
 const step=trusted&&!readFailed?nextStep(project,view):null;
 panel.hidden=!step;
 if(!step){panel.replaceChildren();return}
 const [title,description,label]=describe();
 const text=document.createElement('div'),heading=document.createElement('strong'),note=document.createElement('p');
 const channel=project.live?.candidates?.find(c=>c.id===step.id)?.name;
 heading.textContent=channel?channel+' · '+title:title;
 note.textContent=description;text.append(heading,note);
 panel.className='workbench-guide needs-attention';
 const go=document.createElement('button');go.type='button';go.className='btn-primary';go.textContent=label;
 go.onclick=()=>{
  const current=adapter.currentProject(),now=nextStep(current,view);
  if(go.disabled||!adapter.state.trusted||adapter.state.readFailed||adapter.state.currentView!==view||
    adapter.state.projectEpoch!==epoch||current.productId!==project.productId||now?.kind!==step.kind||now.id!==step.id)return;
  ctx.openStep(step);
 };
 panel.replaceChildren(text,go);
}
