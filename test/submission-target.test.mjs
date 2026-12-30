import {test} from 'node:test';
import assert from 'node:assert/strict';
import {submissionTarget} from '../public/core/submission.js';
test('only verified submission kinds or manual entries become usable form targets',()=>{
 const entryUrl='https://directory.example/submit';
 assert.deepEqual(submissionTarget({quality:{kind:'form',entryUrl,email:'editor@directory.example'}}),{kind:'form',url:entryUrl,verified:true});
 assert.equal(submissionTarget({quality:{kind:'contact',entryUrl}}).kind,'unknown');
 assert.equal(submissionTarget({quality:{kind:'listing',linkedEntry:entryUrl}}).verified,false);
 assert.equal(submissionTarget({entryUrl}).kind,'form');
 assert.equal(submissionTarget({quality:{kind:'form',entryUrl,unreachable:true}}).kind,'unknown');
 assert.equal(submissionTarget({quality:{kind:'form',entryUrl:'javascript:alert(1)'}}).kind,'unknown');
});
test('known YourHack submission page supports older successful inspections without a detected HTML form',()=>{
 const c={name:'YourHack AI',sourceUrl:'https://yourhack.ai/submit-your-tool',quality:{provider:'platform',url:'https://yourhack.ai/submit-your-tool',title:'List Your Tool or Project | yourhack.ai',kind:'unknown',entryUrl:''}};
 assert.deepEqual(submissionTarget(c),{kind:'form',url:c.sourceUrl,verified:false});
 for(const mutate of [x=>x.quality.url='https://yourhack.ai/',x=>x.sourceUrl='https://yourhack.ai/',x=>x.quality.provider='news',x=>x.name='Different platform',x=>x.quality.unreachable=true]){const copy=structuredClone(c);mutate(copy);assert.equal(submissionTarget(copy).kind,'unknown')}
});
test('submission links and ordinary contact pages do not establish a verified form',()=>{
 const entryUrl='https://press.example/tip';
 for(const kind of ['submit','listing']){
  const quality={kind,entryUrl,url:'https://press.example/'};
  assert.deepEqual(submissionTarget({quality}),{kind:'unknown',url:entryUrl,verified:false});
  assert.equal(submissionTarget({quality:{...quality,email:'editor@press.example'}}).kind,'email');
  assert.equal(submissionTarget({quality:{...quality,url:entryUrl}}).verified,false);
 }
 const quality={kind:'contact',entryUrl};
 assert.equal(submissionTarget({quality,entryUrl}).kind,'unknown');
 assert.equal(submissionTarget({quality,entryUrl:'https://press.example/form'}).kind,'form');
});
