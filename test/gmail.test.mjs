import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {Gmail,initGmail} from '../src/gmail.mjs';
const config={installed:{client_id:'isolated.apps.googleusercontent.com',client_secret:'fixture-only',auth_uri:'https://accounts.google.com/o/oauth2/auth',token_uri:'https://oauth2.googleapis.com/token'}};
function fixture(t,{clock=()=>1000,timeoutMs}={}){
 const db=new DatabaseSync(':memory:');initGmail(db);
 const requests=[];let stored=null,url,profileEmail='fixture@example.test';
 const json=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
 const gmail=new Gmail({db,projectId:'isolated-product'},{clock,timeoutMs,
  vault:{read:async()=>stored,write:async value=>{stored=structuredClone(value)},remove:async()=>{stored=null}},
  openBrowser:async value=>{url=new URL(value)},
  fetch:async(endpoint,options={})=>{
   requests.push({endpoint,options});
   if(endpoint==='https://oauth2.googleapis.com/token')return json({access_token:'fixture-access',refresh_token:'fixture-refresh',expires_in:3600,scope:'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly'});
   if(endpoint.endsWith('/profile'))return json({emailAddress:profileEmail});
   if(endpoint.endsWith('/messages/send'))return json({id:'sent1',threadId:'thread1'});
   if(endpoint.includes('/threads/'))return json({id:'thread1',messages:[{id:'sent1'}]});
   if(endpoint.includes('/messages?'))return json({messages:[{id:'sent1',threadId:'thread1'}]});
   throw Error('unexpected');
  }});
 t.after(()=>{gmail.close();db.close()});
 const callback=()=>{const target=new URL(url.searchParams.get('redirect_uri'));target.searchParams.set('state',url.searchParams.get('state'));return target};
 return {gmail,requests,db,stored:()=>stored,url:()=>url,callback,changeAccount:email=>{profileEmail=email}};
}
async function authorize(x){await x.gmail.configure(config);await x.gmail.connect();const callback=x.callback();callback.searchParams.set('code','fixture-code');assert.equal((await fetch(callback)).status,200)}
test('desktop config is validated before persistence and public state has no credentials',async t=>{
 const x=fixture(t);assert.deepEqual(x.gmail.state(),{configured:false,connected:false,authorizing:false,error:null});
 await assert.rejects(x.gmail.configure({web:config.installed}),{code:'GMAIL_CLIENT_INVALID'});
 assert.equal(x.stored(),null);await x.gmail.configure(config);
 assert.deepEqual(x.gmail.state(),{configured:true,connected:false,authorizing:false,error:null});
 assert.doesNotMatch(JSON.stringify(x.gmail.state()),/fixture|token|secret|client_id/);
});
test('OAuth requires matching state, uses PKCE, preserves callback single use and sends Gmail thread data',async t=>{
 const x=fixture(t);await x.gmail.configure(JSON.stringify(config));await x.gmail.connect();
 assert.equal(x.url().origin,'https://accounts.google.com');assert.equal(x.url().searchParams.get('code_challenge_method'),'S256');
 const bad=x.callback();bad.searchParams.set('state','wrong');bad.searchParams.set('code','fixture-code');assert.equal((await fetch(bad)).status,403);assert.equal(x.gmail.state().authorizing,true);
 const good=x.callback();good.searchParams.set('code','fixture-code');assert.equal((await fetch(good)).status,200);
 const exchange=x.requests.find(r=>r.endpoint==='https://oauth2.googleapis.com/token').options.body;
 assert.equal(createHash('sha256').update(exchange.get('code_verifier')).digest('base64url'),x.url().searchParams.get('code_challenge'));
 assert.equal(exchange.get('redirect_uri'),x.url().searchParams.get('redirect_uri'));
 assert.equal(await x.gmail.profile(),'fixture@example.test');
 const sent=await x.gmail.send({raw:Buffer.from('fixture').toString('base64url'),threadId:'thread1'});assert.deepEqual(sent,{id:'sent1',threadId:'thread1'});
 assert.deepEqual((await x.gmail.thread('thread1')).messages,[{id:'sent1'}]);
 assert.deepEqual(await x.gmail.find('<fixture@example.test>'),[{id:'sent1',threadId:'thread1'}]);
 const stored=x.stored();assert.equal(stored.refreshToken,'fixture-refresh');assert.equal(stored.email,'fixture@example.test');
 assert.doesNotMatch(JSON.stringify(x.gmail.state()),/fixture|token|secret|client_id/);
 await x.gmail.disconnect();assert.equal(x.gmail.state().connected,false);assert.equal(x.stored().refreshToken,undefined);
 await assert.rejects(x.gmail.send({raw:'Zml4dHVyZQ'}),{code:'GMAIL_AUTH_REQUIRED'});
});
test('cancelled authorization does not save credentials and a different account cannot use prior connection',async t=>{
 const x=fixture(t);await x.gmail.configure(config);await x.gmail.connect();const cancel=x.callback();cancel.searchParams.set('error','access_denied');assert.equal((await fetch(cancel)).status,400);
 assert.equal(x.gmail.state().connected,false);assert.equal(x.gmail.state().error,'cancelled');assert.equal(x.stored().refreshToken,undefined);
 await authorize(x);x.changeAccount('different@example.test');
 await assert.rejects(x.gmail.send({raw:'Zml4dHVyZQ'}),{code:'GMAIL_AUTH_REQUIRED'});
 assert.equal(x.requests.filter(r=>r.endpoint.endsWith('/messages/send')).length,0);assert.equal(x.gmail.state().connected,false);
});
test('refresh after restart verifies account identity and rejects invalid identifiers',async t=>{
 const x=fixture(t);await authorize(x);
 const value=x.stored();const calls=[];
 const restarted=new Gmail({db:x.db,projectId:'isolated-product'},{vault:{read:async()=>value},fetch:async(endpoint,options)=>{calls.push(endpoint);if(endpoint.endsWith('/token'))return new Response(JSON.stringify({access_token:'new-fixture',expires_in:3600}));return new Response(JSON.stringify({emailAddress:'fixture@example.test'}))}});
 t.after(()=>restarted.close());assert.equal(await restarted.profile(),'fixture@example.test');assert.ok(calls.some(url=>url.endsWith('/token')));
 await assert.rejects(restarted.thread('../../escape'),{code:'GMAIL_MESSAGE_INVALID'});await assert.rejects(restarted.find('invalid search query'),{code:'GMAIL_MESSAGE_INVALID'});
});
test('send checks the confirmed account and final stop gate immediately before transport',async t=>{
 const x=fixture(t);await authorize(x);
 let checked=0;
 await assert.rejects(x.gmail.send({raw:'Zml4dHVyZQ',expectedAccount:'wrong@example.test',beforeSend:()=>checked++}),{code:'GMAIL_AUTH_REQUIRED'});
 assert.equal(checked,0);
 const stop=Object.assign(Error('stopped'),{code:'MAIL_STOPPED'});
 await assert.rejects(x.gmail.send({raw:'Zml4dHVyZQ',expectedAccount:'fixture@example.test',beforeSend:()=>{checked++;throw stop}}),{code:'MAIL_STOPPED'});
 assert.equal(checked,1);assert.equal(x.requests.filter(r=>r.endpoint.endsWith('/messages/send')).length,0);
 await x.gmail.send({raw:'Zml4dHVyZQ',expectedAccount:'fixture@example.test',beforeSend:()=>{checked++;assert.equal(x.requests.at(-1).endpoint.endsWith('/profile'),true)}});
 assert.equal(checked,2);
});
test('authorization stays in progress throughout the token exchange',async t=>{
 const x=fixture(t);await x.gmail.configure(config);
 const transport=x.gmail.fetch;let complete;
 x.gmail.fetch=(endpoint,options)=>endpoint==='https://oauth2.googleapis.com/token'?new Promise(resolve=>{complete=()=>resolve(new Response(JSON.stringify({access_token:'fixture-access',refresh_token:'fixture-refresh',expires_in:3600})))}):transport(endpoint,options);
 await x.gmail.connect();const callback=x.callback();callback.searchParams.set('code','fixture-code');
 const pending=fetch(callback);
 for(let i=0;i<50&&!complete;i++)await new Promise(resolve=>setTimeout(resolve,2));
 assert.equal(typeof complete,'function');assert.equal(x.gmail.state().authorizing,true);
 await assert.rejects(x.gmail.connect(),{code:'ACTION_BUSY'});complete();assert.equal((await pending).status,200);assert.equal(x.gmail.state().authorizing,false);
});

test('OAuth callback distinguishes setup failures without exposing provider responses',async t=>{
 for(const [expected,token,profile] of [
  ['client_rejected',Response.json({error:'invalid_client',error_description:'private-detail'},{status:401})],
  ['grant_expired',Response.json({error:'invalid_grant'},{status:400})],
  ['token_exchange',Response.json({error:'private-detail'},{status:503})],
  ['scope_missing',Response.json({access_token:'private-detail',expires_in:3600,scope:'https://www.googleapis.com/auth/gmail.send'})],
  ['api_disabled',null,Response.json({error:{details:[{reason:'SERVICE_DISABLED'}],message:'private-detail'}},{status:403})],
  ['profile_denied',null,Response.json({error:{}},{status:403})],
  ['profile_failed',null,Response.json({},{status:503})],
  ['refresh_missing',Response.json({access_token:'private-detail',expires_in:3600})],
  ['keychain_failed']
 ]){
  const x=fixture(t);await x.gmail.configure(config);await x.gmail.connect();
  const transport=x.gmail.fetch;
  x.gmail.fetch=(url,options)=>(url.endsWith('/token')?token:profile)??transport(url,options);
  if(expected==='keychain_failed')x.gmail.vault.write=async()=>{throw Error('private-detail')};
  const callback=x.callback();callback.searchParams.set('code','private-detail');
  const result=await fetch(callback);assert.equal(result.status,400);
  assert.equal(x.gmail.state().error,expected);assert.equal(x.gmail.state().connected,false);
  assert.doesNotMatch(await result.text()+JSON.stringify(x.gmail.state()),/private-detail|fixture-access|fixture-refresh/);
 }
});

test('cold keychain read errors keep the configuration and indicate the exact local step',async t=>{
 const x=fixture(t);await x.gmail.configure(config);
 const {adapterErrorText,adapterText}=await import('../public/core/adapter.js');
 for(const code of ['GMAIL_HELPER_BUILD','GMAIL_HELPER_EXEC','GMAIL_HELPER_TIMEOUT','GMAIL_KEYCHAIN_CANCELLED','GMAIL_KEYCHAIN_LOCKED','GMAIL_KEYCHAIN_DENIED','GMAIL_KEYCHAIN_UNAVAILABLE']){
  x.gmail.vault.read=async()=>{throw Object.assign(Error('private detail'),{code})};
  await assert.rejects(x.gmail.connect(),{code});
  assert.deepEqual(x.gmail.state(),{configured:true,connected:false,authorizing:false,error:code});
  assert.notEqual(adapterErrorText({code}),adapterText('failed'));
  assert.notEqual(adapterErrorText({code}),adapterText('mail_setup'));
 }
 assert.equal(x.requests.length,0);assert.equal(x.url(),undefined);
});
test('a pending Keychain prompt blocks duplicate authorization and closing prevents a late browser launch',async t=>{
 const x=fixture(t);await x.gmail.configure(config);
 let release;x.gmail.vault.read=()=>new Promise(resolve=>{release=resolve});
 const connection=x.gmail.connect();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(x.gmail.state().authorizing,true);
 await assert.rejects(x.gmail.connect(),{code:'ACTION_BUSY'});
 x.gmail.close();release(x.stored());await assert.rejects(connection,{code:'GMAIL_AUTH_REQUIRED'});
 assert.equal(x.url(),undefined);assert.equal(x.gmail.state().error,null);
});
test('connectedAccount exposes verified mailbox address across restarts and clears on disconnect',async t=>{
 const x=fixture(t);assert.equal(x.gmail.connectedAccount(),null);
 await authorize(x);assert.equal(x.gmail.connectedAccount(),'fixture@example.test');
 x.db.prepare('UPDATE gmail_connection SET account_email=NULL WHERE id=1').run();
 const value=x.stored();
 let reads=0;
 const restarted=new Gmail({db:x.db,projectId:'isolated-product'},{vault:{read:async()=>{reads++;return value}},fetch:x.gmail.fetch});
 t.after(()=>restarted.close());
 for(let i=0;i<4;i++){assert.equal(restarted.connectedAccount(),null);assert.equal(restarted.state().connected,true)}
 assert.equal(reads,0);
 assert.equal(await restarted.profile(),'fixture@example.test');
 assert.equal(reads,1);
 assert.equal(restarted.connectedAccount(),'fixture@example.test');
 const next=new Gmail({db:x.db,projectId:'isolated-product'},{vault:{read:async()=>{throw Error('unexpected vault read')}}});
 t.after(()=>next.close());
 assert.equal(next.connectedAccount(),'fixture@example.test');
 await restarted.profile();assert.equal(reads,1);
 await x.gmail.disconnect();assert.equal(x.gmail.connectedAccount(),null);
});


test('concurrent credential denial is shared and prevents repeated background access until explicit retry',async t=>{
 const x=fixture(t);await authorize(x);x.gmail.access=null;
 let reads=0,notices=0,release;
 x.gmail.onKeychainBlocked=()=>notices++;
 x.gmail.vault.read=()=>{reads++;return new Promise((_resolve,reject)=>{release=reject})};
 const pending=Promise.allSettled([x.gmail.profile(),x.gmail.profile()]);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(reads,1);
 release(Object.assign(Error('private'),{code:'GMAIL_KEYCHAIN_DENIED'}));
 const results=await pending;
 assert.ok(results.every(r=>r.status==='rejected'&&r.reason.code==='GMAIL_KEYCHAIN_DENIED'));
 await assert.rejects(x.gmail.profile(),{code:'GMAIL_KEYCHAIN_DENIED'});
 assert.equal(reads,1);assert.equal(notices,1);assert.equal(x.gmail.state().connected,true);
 x.gmail.retryKeychain();
 x.gmail.vault.read=async()=>{reads++;return x.stored()};
 assert.equal(await x.gmail.profile(),'fixture@example.test');assert.equal(reads,2);
});
test('late credentials after close cannot refresh tokens or change persisted mailbox',async t=>{
 const x=fixture(t);await authorize(x);x.gmail.access=null;
 let release;x.gmail.vault.read=()=>new Promise(resolve=>{release=resolve});
 const pending=x.gmail.profile();const rejected=assert.rejects(pending,{code:'GMAIL_AUTH_REQUIRED'});
 await new Promise(resolve=>setImmediate(resolve));const before=x.requests.length;
 x.gmail.close();release(x.stored());await rejected;
 assert.equal(x.requests.length,before);assert.equal(x.gmail.connectedAccount(),'fixture@example.test');
});

test('concurrent mailbox access refreshes credentials and token once while still checking Google identity',async t=>{
 const x=fixture(t);await authorize(x);x.gmail.access=null;
 let reads=0;const before=x.requests.length;
 x.gmail.vault.read=async()=>{reads++;return x.stored()};
 assert.deepEqual(await Promise.all([x.gmail.profile(),x.gmail.profile()]),['fixture@example.test','fixture@example.test']);
 assert.equal(reads,1);
 const recent=x.requests.slice(before);
 assert.equal(recent.filter(r=>r.endpoint.endsWith('/token')).length,1);
 assert.equal(recent.filter(r=>r.endpoint.endsWith('/profile')).length,1);
 await x.gmail.profile();
 assert.equal(reads,1);
 assert.equal(x.requests.filter(r=>r.endpoint.endsWith('/profile')).length,recent.filter(r=>r.endpoint.endsWith('/profile')).length+2);
});
