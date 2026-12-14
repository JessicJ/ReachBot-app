import {CHANNEL_DEFS} from '../core/adapter.js';
import {t,cadenceLabel,marketName,channelName,channelDesc} from '../core/i18n.js';
import {openModal} from '../components/modal.js';
import {preserveView,uiKey,renderDailySnapshot,renderAllowance,createCountryTag} from '../components/ui.js';
const expanded=new Set();let expandedOwner=null;
let feedback=null,feedbackEpoch=null;
async function taskAction(ctx,operation){const epoch=ctx.adapter.state.projectEpoch;try{const pending=operation();ctx.onRenderAll();await pending;if(epoch===ctx.adapter.state.projectEpoch)feedback={key:'action_ok'};}catch(reason){if(epoch===ctx.adapter.state.projectEpoch)feedback=reason;}feedbackEpoch=epoch;ctx.onRenderAll();if(epoch===ctx.adapter.state.projectEpoch&&ctx.adapter.state.currentView==='tasks')document.getElementById('tasks-feedback')?.focus();}
export function openTaskModal(){openModal(t('task_config'),body=>{const note=document.createElement('p');note.textContent=t('phase2');body.append(note)})}
function action(ctx,operation,success='action_ok'){return ctx.runAction(operation,{success:()=>t(success)});}
export function renderTasksView(ctx){return preserveView(ctx,'tasks',()=>renderTasks(ctx))}
function renderTasks(ctx){
  const {adapter,onNavigate}=ctx,project=adapter.currentProject();
  const owner=JSON.stringify([adapter.state.currentProjectId,adapter.state.projectEpoch]);
  if(expandedOwner!==owner){expanded.clear();expandedOwner=owner;}
  const prereq=document.getElementById('tasks-prereq-bar');
  prereq.hidden=project.siteSynced;
  document.getElementById('tasks-prereq-text').textContent=t('task_prereq');
  document.getElementById('btn-tasks-sync').textContent=t('snapshot_import');
  document.getElementById('btn-tasks-sync').disabled=!adapter.canWrite();

  const list=document.getElementById('tasks-list');
  list.replaceChildren();

  for(const task of project.tasks){
    const capability=task.capabilities||{state:'unknown',actions:{}};
    const running=capability.state==='ready'&&task.effectiveEnabled;
    const card=document.createElement('article');
    card.className='task-card'+(running?' is-running':'');

    const head=document.createElement('div');
    head.className='task-card-head';
    const titleRow=document.createElement('div');
    titleRow.className='task-card-title-row';
    const title=document.createElement('h2');
    title.textContent=channelName(task.channel);
    const status=document.createElement('span');
    status.className='mah-bind-note'+(running?' is-on':'');
    status.textContent=task.statusLabel||'';
    titleRow.append(title,status);

    const headLinks=document.createElement('div');
    headLinks.className='task-head-links';
    const settings=document.createElement('button');
    settings.type='button';settings.className='btn-text';
    uiKey(settings,'task:'+task.id+':settings');
    settings.textContent=adapter.text('settings_action');
    settings.onclick=()=>onNavigate('settings',{focus:true});
    const refresh=document.createElement('button');
    refresh.type='button';refresh.className='btn-text';
    uiKey(refresh,'task:'+task.id+':refresh');
    refresh.textContent=adapter.text('refresh');
    refresh.disabled=adapter.state.saving||adapter.state.loading;
    refresh.onclick=()=>taskAction(ctx,()=>adapter.refresh());
    headLinks.append(settings,refresh);
    head.append(titleRow,headLinks);

    const stateText=adapter.text(capability.state==='ready'?'permission_unverified':capability.state);
    const confirmText=adapter.text(typeof capability.configConfirmed==='boolean'?(capability.configConfirmed?'saved_confirmed':'saved_unconfirmed'):'saved_confirmation_unknown');
    const description=document.createElement('p');
    description.id='task-state-'+task.id;
    description.className='task-state-summary';
    description.textContent=stateText&&stateText!==task.statusLabel?`${stateText} · ${confirmText}`:confirmText;
    description.setAttribute('role','status');

    const controls=document.createElement('div');
    controls.className='task-card-controls';
    const actionRow=document.createElement('div');
    actionRow.className='task-action-row';
    const reasonsBox=document.createElement('div');
    reasonsBox.className='task-action-reasons';
    const reasonIds=new Map();

    const add=(name,label,operation,primary=false)=>{
      const rule=capability.actions?.[name]??{available:false,reason:'unknown'};
      const button=document.createElement('button');
      button.type='button';
      button.className=primary&&rule.available?'btn-primary':'btn-secondary';
      button.id='task-'+name;
      button.textContent=adapter.text(label);
      button.disabled=!adapter.canWrite()||!rule.available;
      if(!rule.available){
        const reasonKey=adapter.state.readFailed?'read_failed':rule.reason;
        const reasonText=adapter.text(reasonKey);
        let reasonId=reasonIds.get(reasonText);
        if(!reasonId){
          reasonId='task-'+name+'-reason';
          reasonIds.set(reasonText,reasonId);
          const why=document.createElement('small');
          why.id=reasonId;
          why.textContent=reasonText;
          reasonsBox.append(why);
        }
        button.setAttribute('aria-describedby',reasonId);
      }
      button.onclick=()=>taskAction(ctx,operation);
      actionRow.append(button);
    };

    if(capability.state==='recovering')add('recover','recover_task',()=>adapter.recoverTask(task.id),true);
    else if(capability.state==='reopen_required')add('reopen','reopen_task',()=>adapter.reopenTask(task.id),true);
    else add('enable','enable_task',()=>adapter.toggleTask(task.id,true),true);
    add('stop','stop_action',()=>adapter.toggleTask(task.id,false));
    add('bind','bind_schedule',()=>adapter.bindSchedule());
    add('tick','check_schedule',()=>adapter.dryRunTask(task.id));
    controls.append(actionRow);
    if(reasonsBox.children.length)controls.append(reasonsBox);

    const meta=document.createElement('div');
    meta.className='task-meta-inline';
    for(const code of task.markets){meta.append(createCountryTag(marketName(code)));}
    const addMetaItem=text=>{
      if(meta.children.length){
        const sep=document.createElement('span');
        sep.className='task-meta-sep';
        sep.textContent='·';
        meta.append(sep);
      }
      const item=document.createElement('span');
      item.textContent=text;
      meta.append(item);
    };
    addMetaItem(cadenceLabel(task.cadence)+' '+task.runTime);
    addMetaItem(t('task_cap',{n:task.dailyLimit}));
    addMetaItem(task.bindingStatus==='bound'?t('schedule_bound'):task.bindingStatus==='unbound'?t('schedule_unbound'):adapter.text('schedule_unknown'));

    const foot=document.createElement('div');
    foot.className='task-card-foot';
    const recent=document.createElement('span');
    recent.textContent=t('task_recent',{text:task.lastRun});
    const actions=document.createElement('div');
    actions.className='task-foot-actions';
    const prog=document.createElement('button');
    prog.type='button';
    prog.id='task-progress-'+task.id;
    prog.className='task-progress-toggle';
    prog.textContent=expanded.has(task.id)?t('task_prog_hide'):t('task_prog_show');
    prog.setAttribute('aria-expanded',String(expanded.has(task.id)));
    const progressEpoch=adapter.state.projectEpoch;
    prog.onclick=()=>{
      if(progressEpoch!==adapter.state.projectEpoch||adapter.state.currentView!=='tasks')return;
      expanded.has(task.id)?expanded.delete(task.id):expanded.add(task.id);
      renderTasksView(ctx);
      if(progressEpoch===adapter.state.projectEpoch&&adapter.state.currentView==='tasks')document.getElementById('task-progress-'+task.id)?.focus();
    };
    const output=document.createElement('button');
    output.type='button';
    output.className='btn-text-accent';
    uiKey(output,'task:'+task.id+':output');
    output.textContent=t('task_view_out');
    output.onclick=()=>{adapter.setChannelFilter(task.channel);onNavigate('inbox',{focus:true});};
    actions.append(prog,output);
    foot.append(recent,actions);

    card.append(head,description,meta,controls,foot);
    if(expanded.has(task.id)){
      const rows=document.createElement('div');
      rows.className='task-markets';
      for(const progress of task.marketProgress||[]){
        const row=document.createElement('div');
        row.className='task-market-row';
        const mStatus=document.createElement('span');
        mStatus.className='task-market-state';
        mStatus.textContent=progress.state;
        const mDesc=document.createElement('span');
        mDesc.textContent=progress.desc;
        row.append(createCountryTag(progress.country),mStatus,mDesc);
        rows.append(row);
      }
      card.append(rows);
    }
    list.append(card);
  }

  if(!project.tasks.length){
    const box=document.createElement('div');
    box.className='tasks-empty-box';
    const title=document.createElement('h2');
    title.textContent=adapter.state.trusted?t('task_empty_h'):t('unknown');
    const note=document.createElement('p');
    note.textContent=t('task_empty_p');
    box.append(title,note);
    list.append(box);
  }

  if(feedbackEpoch!==adapter.state.projectEpoch)feedback=null;
  const result=document.createElement('p');
  result.id='tasks-feedback';
  result.className='tasks-feedback';
  result.tabIndex=-1;
  result.setAttribute('role',feedback?.code&&!['not_due','already_processed'].includes(feedback.key)?'alert':'status');
  result.textContent=feedback?(feedback.key==='action_ok'?t('action_ok'):adapter.errorText(feedback)):'';
  list.append(result);

  if(project.today){
    renderDailySnapshot(list,project.today,{current:true,extraAllowance:project.budget?.run?{label:'report_run_allowance',value:project.budget.run}:null});
  }else if(project.budget?.run){
    renderAllowance(list,'report_run_allowance',project.budget.run);
  }

  const channels=new Set(project.tasks.map(task=>task.channel));
  const available=document.getElementById('tasks-available-list');
  available.replaceChildren();
  for(const channel of CHANNEL_DEFS.filter(channel=>!channels.has(channel.id))){
    const card=document.createElement('div');
    card.className='available-card';
    const info=document.createElement('div');
    info.className='available-card-info';
    const title=document.createElement('strong');
    title.textContent=channelName(channel.id);
    const note=document.createElement('span');
    note.textContent=channelDesc(channel.id);
    info.append(title,note);
    const button=document.createElement('button');
    button.type='button';
    button.className='btn-secondary';
    button.textContent=t('tasks_new');
    uiKey(button,'task:add:'+channel.id);
    button.onclick=openTaskModal;
    card.append(info,button);
    available.append(card);
  }
  document.getElementById('tasks-available-section').hidden=!available.children.length;
}
export function bindTasksEvents(ctx){document.getElementById('btn-new-task').addEventListener('click',openTaskModal);document.getElementById('btn-tasks-sync').addEventListener('click',()=>action(ctx,()=>ctx.adapter.syncWebsite(),'snapshot_saved'))}
