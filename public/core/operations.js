// One instance per product. Readers of the same version may proceed together.
// Keep only resource keys in memory, never file bytes, message text or credentials.
function resources(path,body={}){
 const read=[],write=[];
 const [, ,group,action]=path.split('/');
 const candidate=id=>'candidate:'+id;
 const asset=id=>'asset:'+id;
 if(group==='products')write.push('product');
 else if(group==='library'){
  if(['sync','collect','generate','review'].includes(action)){
   read.push('product');write.push('brief');
  }else if(action==='remove')write.push(asset(body?.id));
  else if(action==='manage'){
   read.push('product');
   if(Array.isArray(body?.items))for(const item of body.items)write.push(item?.snapshotVersion==null?asset(item?.id):'snapshot:'+item.snapshotVersion+':'+item.id);
  }
  else if(action==='remove-snapshot'){read.push('product');write.push('snapshot:'+body?.version+':'+body?.id)}
  else if(action==='import-media'){
   read.push('product');write.push('media:'+body?.id);
  }else if(action==='upload')write.push('upload');
  else if(action==='monitor'){read.push('product');write.push('monitor')}
 }else if(group==='live'){
  if(action==='save')write.push(candidate(body?.id));
  else if(action==='search'||action==='strategy'){read.push('product');write.push('discovery')}
  else if(action==='schedule')write.push('discovery','schedule');
  else if(action==='pause')write.push('schedule');
 }else if(group==='automation'){read.push('product','account');write.push('automation','schedule','monitor','activation');
 }else if(group==='tasks'){
  if(action==='create'){read.push('product');write.push('tasks');}
  else write.push('task:'+body?.id);
 }else if(group==='forms'){
  write.push('form:'+body?.targetKind+':'+body?.targetId);
  if(body?.targetKind==='candidate')write.push(candidate(body?.targetId));
 }else if(group==='gmail')write.push('account');
 else if(group==='mail'){
  if(action==='translate')write.push('translation:'+body.candidateId);
  if(action==='recheck-draft')write.push(candidate(body.candidateId));
  if(['prepare','recheck-draft','edit-draft','send','authorize'].includes(action))read.push('product');
  if(['enable','send','authorize','verify','poll'].includes(action))read.push('account');
  if(action==='enable')write.push('activation');
  if(['prepare','edit-draft','send','verify'].includes(action))write.push(candidate(body?.candidateId));
  if(action==='send'&&Array.isArray(body?.assetIds))read.push(...body.assetIds.map(asset));
  if(action==='authorize'&&Array.isArray(body?.items))write.push(...body.items.map(item=>candidate(item?.candidateId)));
  if(['outcome','block','cancel'].includes(action))write.push(action+':'+body?.candidateId);
  if(action==='revoke')write.push('revoke:'+body?.id);
 }else if(group==='config'||group==='schedule'||group==='run-control'&&action!=='stop')write.push('control');
 else if(group==='local-writing')write.push('draft:'+body?.draftId);
 else if(group==='editorial-ledger')write.push('editorial:'+body?.roundId+':'+body?.editorialId);
 if(!write.length)write.push(path);
 return {read,write};
}
export function createOperations(){
 const pending=new Set();
 function conflicts(next){
  for(const held of pending){
   if(held.write.some(key=>next.write.includes(key)||next.read.includes(key))||
      held.read.some(key=>next.write.includes(key)))return true;
  }
  return false;
 }
 return {
  get size(){return pending.size},
  busy:(path,body)=>conflicts(resources(path,body)),
  acquire(path,body){
   const keys=resources(path,body);
   if(conflicts(keys))return null;
   pending.add(keys);
   return ()=>pending.delete(keys);
  }
 };
}
