// Reload only the current business document after rechecking its live context.
export function createPageReload({adapter, hasDraft, confirmDiscard, cancelConfirmation, confirmationOpen = () => true, documentProject = () => adapter.state.currentProjectId, reload}) {
  let pending = null;
  const context = () => ({
    project: adapter.state.currentProjectId,
    epoch: adapter.state.projectEpoch,
    view: adapter.state.currentView
  });
  const available = () => adapter.state.trusted && documentProject() === adapter.state.currentProjectId && !adapter.state.loading && !adapter.state.saving;
  const current = token => {
    const now = context();
    return token.project === now.project && token.epoch === now.epoch && token.view === now.view;
  };
  function sync() {
    if (pending && !confirmationOpen()) pending = null;
    if (pending && (!available() || !current(pending))) {
      pending = null;
      cancelConfirmation();
    }
  }
  function execute(token) {
    if (!available() || !current(token)) return;
    adapter.persistUiState();
    reload();
  }
  function request() {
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
      execute(token);
    }, () => { pending = null; });
  }
  return {request, sync, available};
}
