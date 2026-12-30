import test from 'node:test';
import assert from 'node:assert/strict';
import {marketZone,marketInstant,nextMarketTime,localDate} from '../public/core/market-time.js';
import {catalog} from '../src/market-plan.mjs';
import {inspectSnapshot} from '../src/channel-sources.mjs';

test('all enabled markets support wall times independently of the local machine',()=>{
 for(const {code,language} of catalog)if(language){
  const zone=marketZone(code);assert.ok(zone,code);
  assert.equal(localDate(new Date(marketInstant('2026-12-31','10:00',zone)),zone),'2026-12-31');
 }
 assert.equal(marketZone('GLOBAL'),null);
 assert.equal(marketZone(undefined),null);
 const at=(market,day)=>marketInstant(day,'10:00',marketZone(market));
 assert.equal(at('US','2026-07-01'),'2026-07-01T14:00:00.000Z');
 assert.equal(at('US','2026-12-01'),'2026-12-01T15:00:00.000Z');
 assert.equal(at('CN','2026-12-01'),'2026-12-01T02:00:00.000Z');
 assert.equal(at('IN','2026-12-01'),'2026-12-01T04:30:00.000Z');
 assert.equal(marketInstant('2026-12-01','10:00','Asia/Kathmandu'),'2026-12-01T04:15:00.000Z');
});
test('DST gap advances to first valid minute and fold runs only once',()=>{
 const z='America/New_York';
 assert.equal(marketInstant('2026-03-08','02:30',z),'2026-03-08T07:00:00.000Z');
 assert.equal(marketInstant('2026-11-01','01:30',z),'2026-11-01T05:30:00.000Z');
 assert.equal(nextMarketTime(new Date('2026-11-01T05:31Z'),'01:30',z),'2026-11-02T06:30:00.000Z');
 assert.equal(nextMarketTime(new Date('2026-12-31T23:10Z'),'10:00','Asia/Shanghai'),'2027-01-01T02:00:00.000Z');
});
test('channel uses the publisher address only when unambiguous and in the target market',()=>{
 const org={'@type':'NewsMediaOrganization',url:'https://www.example.com',address:{addressCountry:'US',addressLocality:'Seattle'}};
 const inspect=items=>inspectSnapshot({url:'https://example.com/submit',html:'<script type="application/ld+json">'+JSON.stringify(items)+'</script>'});
 const quality=inspect([{'@type':'Article',publisher:org}]);
 assert.equal(marketZone('US',{quality}),'America/Los_Angeles');
 assert.equal(marketZone('CA',{quality}),'America/Toronto');
 for(const items of [[{...org,url:'https://other.org'}],[{...org,'@type':'Event'}],[org,{...org,address:{...org.address,addressLocality:'New York'}}]]){
  assert.equal(marketZone('US',{quality:inspect(items)}),'America/New_York');
 }
});
