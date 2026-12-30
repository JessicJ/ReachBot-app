// Reload only the current business document after rechecking its live context.
export function createPageReload({adapter, hasDraft, confirmDiscard, cancelConfirmation, confirmationOpen = () => true, documentProject = () => adapter.state.currentProjectId, documentProduct = () => adapter.state.raw?.productId ?? 'default', reload}) {
  let pending = null, approved = null;
  function revoke(){approved=null;}
  function consumeApproval(){
    const token=approved;
    revoke();
    return Boolean(token&&Date.now()<token.expires&&current(token)&&available());
  }
  const context = () => ({
    project: adapter.state.currentProjectId,
    epoch: adapter.state.projectEpoch,
    product: documentProduct(),
    view: adapter.state.currentView
  });
  const available = () => adapter.state.trusted && documentProject() === adapter.state.currentProjectId &&
    documentProduct()===(adapter.state.raw?.productId??'default') &&
    !adapter.state.loading && !adapter.state.saving && !adapter.state.reading && !adapter.state.entryBusy;
  const current = token => {
    const now = context();
    return token.project === now.project && token.epoch === now.epoch && token.view === now.view && token.product === now.product;
  };
  function sync() {
    if (pending && !confirmationOpen()) pending = null;
    if (pending && (!available() || !current(pending))) {
      pending = null;
      cancelConfirmation();
    }
  }
  function execute(token,discard=false) {
    if (!available() || !current(token)) return;
    adapter.persistUiState();
    // beforeunload must not prompt a second time after explicit consent.
    if(discard)approved={...token,expires:Date.now()+1500};
    try{reload()}catch(e){revoke();throw e}
  }
  function request() {
    revoke();
    if (pending && !confirmationOpen()) pending = null;
    if (!available() || pending) return;
    const token = context();
    if (!hasDraft(adapter)) {
      execute(token);
      return;
    }
    pending = token;
    confirmDiscard(() => {
      if (pending !== token) return;
      pending = null;
      execute(token,true);
    }, () => { pending = null; });
  }
  return {request, sync, available, consumeApproval, revoke};
}

// An update waits for the user's active work to settle and never discards a draft.
export function createAutomaticUpdate({adapter,hasDraft,blocked=()=>false,reload,onChange=()=>{},schedule=setTimeout,cancel=clearTimeout,interval=2000}){
 let pending=false,pendingContext=null,checking=false,stopped=false,timer=null,reloading=false;
 const context=()=>[adapter.state.currentProjectId,adapter.state.projectEpoch];
 const eligible=()=>adapter.state.trusted&&!adapter.state.loading&&!adapter.state.saving&&!adapter.state.reading&&!adapter.state.entryBusy&&!hasDraft(adapter)&&!blocked();
 async function check(){
  if(stopped||checking||reloading)return;
  checking=true;const token=context();
  if(pendingContext&&token.some((part,index)=>part!==pendingContext[index])){pending=false;pendingContext=null;onChange();}
  try{
   const changed=await adapter.readEntryUpdate();
   if(token.some((part,index)=>part!==context()[index]))return;
   if(changed&&!pending){pending=true;pendingContext=token;onChange();}
   if(!changed&&pending){pending=false;pendingContext=null;onChange();}
   if(pending&&eligible()){reloading=true;adapter.persistUiState();reload();}
  }catch{/* A restarting service is temporarily unavailable. Keep the document and retry. */}
  finally{checking=false;}
 }
 function start(){if(stopped||timer!==null||adapter.entryUpdatesAvailable?.()===false)return;const poll=async()=>{timer=null;await check();if(!stopped&&!reloading)timer=schedule(poll,interval);};timer=schedule(poll,interval);}
 function stop(){stopped=true;if(timer!==null)cancel(timer);timer=null;}
 return {check,start,stop,get pending(){return pending;}};
}
