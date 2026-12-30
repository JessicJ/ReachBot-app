import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewedCopy,appendReviewedText} from '../public/views/tasks-view.js';
const content={copies:[{language:'en',tagline:'One line',short:'Short reviewed copy',long:'Long reviewed copy'},{language:'ja',tagline:'日本語',short:'確認済みの紹介文',long:'確認済みの詳しい紹介文'}]};
const approved={id:'reviewed-version',sourceVersion:4,content};

test('distribution uses only the explicitly approved version and exact selected language',()=>{
 assert.equal(reviewedCopy({library:{draft:{...approved,id:'draft'}}},'en','short'),null);
 const project={library:{approved,draft:{id:'new-draft',sourceVersion:5,content:{copies:[{language:'en',short:'Unreviewed change'}]}}}};
 assert.deepEqual(reviewedCopy(project,'en','short'),{text:'Short reviewed copy',id:'reviewed-version',sourceVersion:4});
 assert.deepEqual(reviewedCopy(project,'ja','long'),{text:'確認済みの詳しい紹介文',id:'reviewed-version',sourceVersion:4});
 assert.equal(reviewedCopy(project,'de','short'),null);
 assert.equal(reviewedCopy(project,'en','unsupported'),null);
 assert.equal(reviewedCopy({library:{approved:{...approved,id:null}}},'en','short'),null);
});

test('explicit reuse retains the existing manual draft and declines over-limit content without truncation',()=>{
 const original='Manual introduction with channel-specific details';
 const result=appendReviewedText(original,'Reviewed wording',200);
 assert.equal(result,original+'\n\nReviewed wording');
 assert.equal(appendReviewedText(original,'Reviewed wording',original.length+1),null);
 assert.equal(original,'Manual introduction with channel-specific details');
 assert.equal(appendReviewedText('','Reviewed wording',16),'Reviewed wording');
 assert.equal(appendReviewedText('','Reviewed wording',15),null);
});

test('reviewed copy matches regional language and script while missing language never falls back',()=>{
 const project={library:{approved:{id:'approved',sourceVersion:2,content:{copies:[
  {language:'en',short:'Reviewed English'},{language:'zh-CN',short:'简体'},{language:'zh-TW',short:'繁體'}
 ]}}}};
 assert.equal(reviewedCopy(project,'en-AU','short').text,'Reviewed English');
 assert.equal(reviewedCopy(project,'fr','short'),null);
 assert.equal(reviewedCopy(project,'zh-HK','short').text,'繁體');
 assert.equal(reviewedCopy(project,'zh-CN','short').text,'简体');
});
