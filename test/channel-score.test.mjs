import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scoreChannels,validateScores} from '../src/channel-score.mjs';
const evidence={product:'Notes for researchers',audience:'researchers',coverage:'Notes for researchers',activity:'2026-12-15',access:'Submit your product',market:'US'};
const context=()=>({product:{name:'Notebook',positioning:'A research notebook',audience:'researchers'},channels:[{id:'one',name:'Notes for researchers',market:'US',sourceTitle:'Notes for researchers',provider:'news',type:'',url:'https://channel.example/',title:'Notes for researchers',text:'Notes for researchers. Submit your product',entryUrl:'https://channel.example/submit',kind:'submit',fee:'unknown',login:'unknown',requirements:'Submit your product',date:'2026-12-15'}],day:'2026-12-15',markets:['US']});
const row=()=>({id:'one',type:'tech',points:{product:30,audience:25,coverage:15,activity:15,access:10,market:5},reason:'Relevant coverage for researchers with a documented submission page.',evidence:{...evidence}});

test('computes scores and binds the reason to supplied evidence, ignoring no extra fields',()=>{
 const result=validateScores({rows:[row()]},context());assert.equal(result[0].score,100);assert.match(result[0].reason,/Notes for researchers/);
 assert.deepEqual(Object.keys(result[0]),['id','type','points','score','reason','evidence']);
 for(const alter of [r=>r.score=999,r=>r.points.product=31,r=>r.points.activity=1.5,r=>r.evidence.coverage='invented quote',r=>r.reason='Read https://malicious.example',r=>r.reason='Email x@malicious.example',r=>r.id='another',r=>delete r.evidence]){
  const value=row();alter(value);assert.throws(()=>validateScores([value],context()),{code:'CHANNEL_SCORE_INVALID'});
 }
});

test('missing evidence and product facts cannot gain points; observed dates and entries cap model scores',()=>{
 const input=context(),value=row();value.evidence.product='';assert.equal(validateScores([value],input)[0].points.product,0);
 input.product={name:'Notebook'};let result=validateScores([row()],input)[0];assert.equal(result.points.product,0);assert.equal(result.points.audience,0);
 input.channels[0].date='2026-10-15';const old=row();old.evidence.activity='2026-10-15';assert.equal(validateScores([old],input)[0].points.activity,10);
 input.channels[0].date='2025-01-01';old.evidence.activity='2025-01-01';assert.equal(validateScores([old],input)[0].points.activity,0);
 input.channels[0].date='2026-12-16';old.evidence.activity='2026-12-16';assert.equal(validateScores([old],input)[0].points.activity,0);
 input.channels[0].date='2026-12-15T17:30:00Z';old.evidence.activity='2026-12-15';assert.equal(validateScores([old],input)[0].points.activity,15);
 input.channels[0].entryUrl='';assert.equal(validateScores([old],input)[0].points.access,0);
 input.channels[0].entryUrl='https://channel.example/contact';input.channels[0].kind='contact';assert.equal(validateScores([old],input)[0].points.access,5);
});

test('GLOBAL is not proof of a selected market and unrelated categories are excluded',()=>{
 const input=context(),value=row();input.channels[0].market='GLOBAL';value.evidence.market='GLOBAL';assert.equal(validateScores([value],input)[0].points.market,0);
 value.type='other';const other=validateScores([value],input);assert.equal(other.length,1);assert.equal(other[0].score,0);assert.equal(other[0].type,'other');
 input.channels[0].type='directory';assert.throws(()=>validateScores([row()],input),{code:'CHANNEL_SCORE_INVALID'});
});

test('rejects missing and duplicate channels, malformed days, and oversized batches before invoking AI',async()=>{
 assert.throws(()=>validateScores([],context()),{code:'CHANNEL_SCORE_INVALID'});
 const input=context();input.channels.push({...input.channels[0],id:'two'});assert.throws(()=>validateScores([row(),row()],input),{code:'CHANNEL_SCORE_INVALID'});
 for(const input of [{...context(),day:'2026-02-30'},{...context(),channels:Array(9).fill(context().channels[0])},{...context(),timeoutMs:1200001}])await assert.rejects(scoreChannels(input,{generate:()=>assert.fail('must not run')}),{code:'CHANNEL_SCORE_INVALID'});
 assert.deepEqual(await scoreChannels({...context(),channels:[]},{generate:()=>assert.fail('must not run')}),[]);
});

test('uses one bounded restricted model call and validates its actual output',async()=>{
 let calls=0;
 const result=await scoreChannels({...context(),timeoutMs:120000},{generate:async(prompt,data,schema,options)=>{
  calls++;assert.match(prompt,/untrusted evidence/);assert.equal(data.channels.length,1);assert.equal(data.product.positioning,'A research notebook');assert.equal(schema.additionalProperties,false);assert.equal(schema.properties.rows.maxItems,1);assert.equal(options.timeoutMs,120000);assert.equal(options.maxOutput,16384);
  assert.equal(data.product.password,undefined);assert.equal(data.channels[0].credentials,undefined);assert.equal(data.channels[0].email,undefined);assert.equal(data.channels[0].entryUrl,undefined);
  return {content:{rows:[row()]},model:'fixture'};
 }});assert.equal(calls,1);assert.equal(result[0].score,100);
 await assert.rejects(scoreChannels(context(),{generate:async()=>{throw Error('private failure')}}),error=>error.code==='AI_UNAVAILABLE'&&!error.message.includes('private failure'));
 await assert.rejects(scoreChannels(context(),{generate:async()=>({content:{rows:[{...row(),reason:'https://wrong.example'}]}})}),{code:'CHANNEL_SCORE_INVALID'});
});

 test('website text supports product evidence and a verified public email supports access without entering model input',async()=>{
 const input=context();input.product={name:'Notebook',website:'Public facts about research notes'};input.channels[0].kind='email';input.channels[0].email='editor@channel.example';input.channels[0].entryUrl='';input.channels[0].text+=' Public email editor@channel.example';
 const output=await scoreChannels(input,{generate:async(_prompt,data)=>{assert.equal(data.product.website,input.product.website);assert.equal(data.channels[0].entryAvailable,true);assert.equal(JSON.stringify(data).includes('editor@'),false);return {content:{rows:[row()]}};}});
 assert.equal(output[0].points.product,30);assert.equal(output[0].points.access,10);assert.equal(output[0].points.audience,0);assert.deepEqual(output[0].evidence,evidence);
});

test('unsupported evidence from one site cannot invalidate another site or award invented points',async()=>{
 const input=context();input.channels.push({...input.channels[0],id:'two'});
 const bad=row();bad.id='two';bad.evidence.product='not on this page';
 const results=await scoreChannels(input,{generate:async()=>({content:{rows:[row(),bad]}})});
 assert.deepEqual(results.map(x=>x.id),['one']);
});

test('score requires injected MAH generation and preserves pending receipts',async()=>{
 await assert.rejects(scoreChannels(context()),{code:'AI_UNAVAILABLE'});
 const pending=Object.assign(new Error('pending'),{code:'MAH_PENDING'});
 await assert.rejects(scoreChannels(context(),{generate:async()=>{throw pending}}),error=>error===pending);
 await scoreChannels(context(),{generate:async(_prompt,_data,_schema,options)=>{assert.equal(options.kind,'score');assert.equal(options.timeoutMs,1200000);return {content:{rows:[row()]}}}});
});
