import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPageReload} from '../public/components/page-reload.js';
import {I18N} from '../public/core/i18n.js';

function fixture(dirty = false) {
  const state={currentProjectId:'isolated',projectEpoch:1,currentView:'tasks',trusted:true,loading:false,saving:false};
  const calls=[];
  let confirm, cancel, open=false, documentProject='isolated';
  const controller=createPageReload({
    adapter:{state,persistUiState(){calls.push('persist');}},
    hasDraft:()=>dirty,
    documentProject:()=>documentProject,
    confirmDiscard(yes,no){open=true;confirm=yes;cancel=no;},
    confirmationOpen:()=>open,
    cancelConfirmation(){open=false;calls.push('cancel');},
    reload(){calls.push('reload');}
  });
  return {state,calls,controller,setDocumentProject:value=>{documentProject=value;},confirm:()=>confirm(),confirmCallback:()=>confirm,cancel:()=>{cancel();open=false;},close:()=>{open=false;}};
}

test('clean reload persists UI before reloading the same document',()=>{
  const x=fixture();x.controller.request();assert.deepEqual(x.calls,['persist','reload']);
});

test('hidden settings draft requires confirmation and cancellation preserves it',()=>{
  const x=fixture(true);x.controller.request();assert.deepEqual(x.calls,[]);
  x.cancel();assert.deepEqual(x.calls,[]);
  x.controller.request();x.confirm();assert.deepEqual(x.calls,['persist','reload']);
  x.confirm();assert.deepEqual(x.calls,['persist','reload']);
});

test('Escape or close permits a new confirmation and invalidates the old callback',()=>{
  const x=fixture(true);x.controller.request();const old=x.confirmCallback();
  x.close();x.controller.request();
  // A fresh dialog is allowed and still requires explicit confirmation.
  assert.deepEqual(x.calls,[]);old();assert.deepEqual(x.calls,[]);x.confirm();assert.deepEqual(x.calls,['persist','reload']);
});

test('in-flight writes and readback block initial requests and stale confirmations',()=>{
  for(const key of ['saving','loading']) {
    const x=fixture();x.state[key]=true;x.controller.request();assert.deepEqual(x.calls,[]);
    const y=fixture(true);y.controller.request();y.state[key]=true;y.confirm();assert.deepEqual(y.calls,[]);
  }
});

test('project, epoch, view and trust changes invalidate confirmation',()=>{
  for(const [key,value] of [['currentProjectId','other'],['projectEpoch',2],['currentView','settings'],['trusted',false]]) {
    const x=fixture(true);x.controller.request();x.state[key]=value;x.controller.sync();x.confirm();
    assert.deepEqual(x.calls,['cancel']);
  }
});

test('four languages provide distinct page reload and draft protection labels',()=>{
  for(const copy of Object.values(I18N)) {
    for(const key of ['reload_page','reload_draft_warning','reload_discard'])assert.ok(copy[key]?.length>4,key);
    assert.notEqual(copy.reload_page,copy.refresh);
  }
});

test('URL project identity change blocks both a new request and an existing confirmation',()=>{
  const x=fixture();x.setDocumentProject('other');x.controller.request();assert.deepEqual(x.calls,[]);
  const y=fixture(true);y.controller.request();y.setDocumentProject('other');y.confirm();assert.deepEqual(y.calls,[]);
});
