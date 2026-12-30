import test from 'node:test';
import assert from 'node:assert/strict';
import {platforms,readCommunity,searchCommunity,inspectSnapshot,inspectChannel} from '../src/channel-sources.mjs';
const page=(html,text='Public editorial information.')=>({url:'https://press.example.org/',title:'Editorial',html,text});

test('public platforms cover nine declared types with real HTTPS starting points',()=>{
 assert.deepEqual(new Set(platforms.map(item=>item.type)),new Set(['tech','directory','review','launch','vertical','community','newsletter','blog','resource']));
 for(const platform of platforms){assert.equal(new URL(platform.url).protocol,'https:');assert.ok(platform.name)}
 assert.ok(platforms.some(item=>item.url==='https://yourhack.ai/submit-your-tool'));assert.ok(platforms.some(item=>item.url==='https://techcrunch.com/got-a-tip/'));
});

test('HN evidence keeps discussion URLs, deduplicates external sites and rejects invalid or download links',()=>{
 const rows=readCommunity({hits:[{objectID:'123',title:'Audio &amp; creators',url:'https://maker.example.org/product'},{objectID:'124',title:'Same host',url:'https://maker.example.org/other'},{objectID:'125',title:'Private',url:'http://127.0.0.1/'},{objectID:'126',title:'IP',url:'https://8.8.8.8/'},{objectID:'127',title:'Local',url:'https://service.local/'},{objectID:'128',title:'Download',url:'https://maker.example.net/file.zip'},{objectID:'oops',title:'Invalid',url:'https://maker.example.net/'}]});
 assert.deepEqual(rows,[{host:'maker.example.org',name:'maker.example.org',url:'https://maker.example.org',sourceUrl:'https://news.ycombinator.com/item?id=123',title:'Audio & creators'}]);assert.throws(()=>readCommunity({}));
});

test('HN search bounds response, passes abort signal and makes one real-source request',async()=>{
 const prior=globalThis.fetch,controller=new AbortController();let count=0;
 globalThis.fetch=async(url,options)=>{count++;const u=new URL(url);assert.equal(u.origin,'https://hn.algolia.com');assert.equal(u.searchParams.get('query'),'音声制作');assert.equal(u.searchParams.get('tags'),'story');assert.equal(options.redirect,'error');assert.ok(options.signal);return new Response(JSON.stringify({hits:[{objectID:'77',title:'Story',url:'https://audio.example.org/'}]}),{headers:{'content-type':'application/json'}})};
 try{assert.equal((await searchCommunity('音声制作',controller.signal)).length,1);assert.equal(count,1)}finally{globalThis.fetch=prior}
});

test('inspection extracts literal same-origin entries and editorial mail, ignoring script links and external forms',()=>{
 const result=inspectSnapshot(page('<script><a href="/fake">Submit your product</a></script><a href="https://outside.example.org/submit">Submit your product</a><a href="/pitch">Submit your story</a><a href="mailto:editor@press.example.org">Editorial submissions</a>','Submission is free. To submit, you must sign in. Submission requires a product URL.'));
 assert.equal(result.entryUrl,'https://press.example.org/pitch');assert.equal(result.kind,'submit');assert.equal(result.email,'editor@press.example.org');assert.equal(result.fee,'free');assert.equal(result.feeQuote,'Submission is free.');assert.equal(result.login,'yes');assert.match(result.requirements,/requires a product URL/);assert.equal(result.date,'');
 const form=inspectSnapshot(page('<h1>Submit your product</h1><form action="/send"><input name="product"><textarea name="description"></textarea></form>'));assert.equal(form.kind,'form');assert.equal(form.entryUrl,'https://press.example.org/');
 assert.equal(inspectSnapshot(page('<h1>Submit your product</h1><form action="/search" role="search"><input name="q"></form>')).kind,'unknown');
 assert.equal(inspectSnapshot(page('<h1>Submit your product</h1><form action="https://evil.example.org/send"></form>')).kind,'unknown');
});

test('unknown and conflicting conditions remain unknown and ordinary prices or search forms are not submission terms',()=>{
 const unknown=inspectSnapshot(page('<h1>Search</h1><form action="/search"></form><a href="mailto:support@press.example.org">Support</a>','Our product is free. Sign in for your dashboard. A subscription costs $9.99.'));assert.equal(unknown.kind,'unknown');assert.equal(unknown.fee,'unknown');assert.equal(unknown.login,'unknown');assert.equal(unknown.email,'');
 const paid=inspectSnapshot(page('','Submission fee is $9.99.'));assert.equal(paid.fee,'paid');assert.equal(paid.feeQuote,'Submission fee is $9.99.');
 const mixed=inspectSnapshot(page('','Submission is free. Paid listing is available. Submission needs no account required. Submission requires sign in required.'));assert.equal(mixed.fee,'unknown');assert.equal(mixed.login,'unknown');
});

test('inspection rejects private and credential URLs before requesting a page',async()=>{
 for(const url of ['http://127.0.0.1/','https://user:secret@example.org/','https://private.internal/','file:///tmp/page'])await assert.rejects(inspectChannel(url));
});


test('published dates require explicit page evidence, absent or ambiguous dates stay empty and text is bounded',()=>{
 assert.equal(inspectSnapshot(page('<meta property="article:published_time" content="2026-02-14T09:30:00Z">')).date,'2026-02-14T09:30:00.000Z');
 assert.equal(inspectSnapshot(page('<time itemprop="datePublished" datetime="2026-02-14"></time>')).date,'2026-02-14');
 assert.equal(inspectSnapshot(page('<!-- <meta property="article:published_time" content="2026-02-14"> -->')).date,'');
 assert.equal(inspectSnapshot(page('<time datetime="2026-02-14"></time>')).date,'');
 assert.equal(inspectSnapshot(page('<meta property="article:modified_time" content="2026-02-14T09:30:00Z">')).date,'');
 assert.equal(inspectSnapshot(page('<meta property="article:published_time" content="2026-02-30">')).date,'');
 assert.equal(inspectSnapshot(page('<meta property="article:published_time" content="2026-02-14"><meta property="article:published_time" content="2026-02-15">')).date,'');
 assert.equal(inspectSnapshot(page('<script type="application/ld+json">{"@type":"NewsArticle","datePublished":"2026-02-14"}</script>')).date,'2026-02-14');
 assert.equal(inspectSnapshot(page('', 'x'.repeat(3000))).text.length,1800);
});

test('negative, discontinued or conditional offers never enter free-first recommendations',()=>{
 for(const sentence of ['We do not offer free submissions.','Free submissions are no longer available.','Submission is free only for invited partners.','不再提供免费投稿。']){
  const result=inspectSnapshot(page('',sentence));
  assert.equal(result.fee,'unknown');assert.equal(result.feeQuote,sentence);assert.equal(result.requirements,sentence);
 }
 assert.equal(inspectSnapshot(page('','We do not accept pitches.')).closed,true);
 assert.equal(inspectSnapshot(page('','Submission is free.')).fee,'free');
});

test('inspectSnapshot prefers clean main/article text over navigation chrome while preserving footer editorial links',()=>{
 const html='<html><body><nav>Home Pricing Sign in Cookie Preferences Subscribe</nav><main><h1>Editorial Pitch Guidelines</h1><p>We review practical productivity tools for independent builders and product teams. Keep submissions concise and factual.</p></main><footer><a href="mailto:tips@example.org">Send a tip</a> Privacy Terms</footer></body></html>';
 const result=inspectSnapshot({url:'https://example.org/pitch',title:'Pitch',html,text:'Home Pricing Sign in Cookie Preferences Subscribe Editorial Pitch Guidelines We review practical productivity tools for independent builders and product teams. Keep submissions concise and factual. Send a tip Privacy Terms'});
 assert.equal(result.email,'tips@example.org');
 assert.match(result.text,/Editorial Pitch Guidelines/);
 assert.doesNotMatch(result.text,/Cookie Preferences/);
});

test('inspectSnapshot detects non-English editorial submission links and local-language newsroom emails',()=>{
 const home=inspectSnapshot({url:'https://news.example.fi/',title:'News',html:'<footer><a href="/uutisvinkki/">Lähetä uutisvinkki</a><a href="/yhteystiedot/">Yhteystiedot</a></footer>',text:'Uutiset'});
 assert.equal(home.kind,'submit');
 assert.equal(home.entryUrl,'https://news.example.fi/uutisvinkki/');
 const tip=inspectSnapshot({url:'https://news.example.fi/uutisvinkki/',title:'Lähetä uutisvinkki',html:'<main><h1>Lähetä uutisvinkki</h1><p>Voit lähettää uutisvinkki suoraan osoitteeseen toimitus@news.example.fi.</p><form action="/uutisvinkki/"><textarea name="tip"></textarea></form></main>',text:'Lähetä uutisvinkki. Voit lähettää uutisvinkki suoraan osoitteeseen toimitus@news.example.fi.'});
 assert.equal(tip.kind,'form');
 assert.equal(tip.email,'toimitus@news.example.fi');
});
