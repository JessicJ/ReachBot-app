import {mkdirSync,writeFileSync,realpathSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
export function dailyFixture(root,projectId){
 root=realpathSync(root);
 mkdirSync(join(root,'.mah-project'),{recursive:true});writeFileSync(join(root,'.mah-project/project.json'),JSON.stringify({project_id:projectId}));
 const schedules=new Map(),calls=[];
 const run=async args=>{
  calls.push(args);const flag=k=>args[args.indexOf(k)+1],id=flag('--id');
  if(args[1]==='submit'&&args.includes('--schedule-json')){
   const id=flag('--task-id');schedules.set(id,{scheduled_task_id:id,registration_state:'registered',description:flag('--description'),title:flag('--title'),run_on:'one_machine',schedule:JSON.parse(flag('--schedule-json')),status:'waiting',next_fire_at:new Date(Date.now()+86400000).toISOString(),last_run:null});return {ok:true,task_id:id};
  }
  if(args[1]==='show'){const row=[...schedules.values()].find(s=>s.run?.scheduler_task_id===args[2]);return {ok:true,task:row?{task_id:args[2],root_dir:root,status:'completed',description:row.description,scheduled_run:{scheduled_task_id:row.scheduled_task_id,scheduled_run_id:row.run.run_id,scheduled_for:row.run.scheduled_for}}:null};}
  const row=schedules.get(id);
  if(args[2]==='list')return {ok:true,project_root:root,schedules:args.includes('--id')?(row?[row]:[]):[...schedules.values()]};
  if(args[2]==='runs')return {ok:true,project_root:root,scheduled_task_id:id,runs:row?.run?[row.run]:[]};
  if(args[2]==='pause')row.status='paused';
  else if(args[2]==='resume')row.status='waiting';
  else if(args[2]==='update')row.schedule=JSON.parse(flag('--patch-json')).schedule;
  else if(args[1]!=='schedule')throw Error('unexpected CLI '+args.slice(0,3).join(' '));
  return {ok:true};
 };
 return {projectRoot:root,mahOptions:{run},schedules,calls,start(id){const row=schedules.get(id);row.status='running';row.run={scheduler_task_id:randomUUID(),run_id:'fixture-run-'+id,status:'running',scheduled_for:new Date(Date.now()+1000).toISOString(),scheduled_task_id:id,project_root:root};}};
}
