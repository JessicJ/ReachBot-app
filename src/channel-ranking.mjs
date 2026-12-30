// Keep historical IDs intact. Only collapse known aliases, never an entire
// registrable domain (different publishers may share a hosting service).
const aliases=new Map([
 ['m.techcrunch.com','techcrunch.com'],
 ['mobile.theverge.com','theverge.com']
]);
export function identity(host){
 const value=host.toLowerCase().replace(/\.$/,'').replace(/^www\./,'');
 return aliases.get(value)??value;
}
export function initChannels(db){
 db.exec(`CREATE TABLE IF NOT EXISTS channel_reviews(
 candidate_id TEXT NOT NULL REFERENCES news_candidates(id),run_id TEXT NOT NULL REFERENCES market_batches(id),
 body TEXT NOT NULL, PRIMARY KEY(candidate_id,run_id));
 CREATE INDEX IF NOT EXISTS channel_by_run ON channel_reviews(run_id);`);
}
export function channelHistory(db,exceptId){
 const withheld=new Set(),ids=new Map(),emails=new Set(),reviews=new Map();
 for(const row of db.prepare('SELECT recipient FROM gmail_blocked_recipients UNION SELECT recipient FROM gmail_deliveries WHERE candidate_id IS NOT ?').all(exceptId??null))emails.add(row.recipient.toLowerCase());
 const rows=db.prepare(`SELECT c.id,c.host,c.status,d.candidate_id AS sent,r.body FROM news_candidates c
 LEFT JOIN gmail_deliveries d ON c.id=d.candidate_id
 LEFT JOIN channel_reviews r ON r.rowid=(SELECT max(rowid) FROM channel_reviews WHERE candidate_id=c.id)
 ORDER BY c.rowid`).all();
 for(const row of rows){
  const key=identity(row.host);
  if(!ids.has(key))ids.set(key,row.id);
  const review=row.body&&JSON.parse(row.body);
  if(review)reviews.set(row.id,review);
  if(['submitted','skipped'].includes(row.status)||row.sent&&row.sent!==exceptId||emails.has(review?.email?.toLowerCase()))withheld.add(key);
 }
 return {withheld,ids,reviews};
}
export function suppressedAlias(db,id){
 const candidate=db.prepare('SELECT host FROM news_candidates WHERE id=?').get(id);
 return !candidate||channelHistory(db,id).withheld.has(identity(candidate.host));
}
export function recommend(db,candidates,policy,basis,now,scope){
 const {withheld,reviews}=channelHistory(db);
 const selected=new Set(policy?.preferences??(policy?.preference&&policy.preference!=='auto'?[policy.preference]:[]));
 const ranked=[],seen=new Set();
 for(const c of candidates){
  const q=reviews.get(c.id);
  if(!q)continue;
  c.quality=q;
  if(scope&&q.market!=='GLOBAL'&&!scope.includes(q.market))continue;
  const key=identity(new URL(c.url).hostname);
  if(q.closed||q.unreachable||!q.score||q.type==='other'||q.score<45||q.points.product<12||withheld.has(key)||seen.has(key))continue;
  if(q.productVersion!==basis.productVersion||q.approvedId!==basis.approvedId||q.sourceVersion!==basis.sourceVersion||+now-Date.parse(q.at)>30*86400000)continue;
  if(!policy||policy.types.length&&!policy.types.includes(q.type))continue;
  if(selected.has('high')&&q.score<75)continue;
  if(selected.has('direct')&&!['submit','listing','form','email'].includes(q.kind))continue;
  seen.add(key);ranked.push(c);
 }
 const boost=c=>Number(selected.has('free')&&c.quality.fee==='free');
 return ranked.sort((a,b)=>boost(b)-boost(a)||b.quality.score-a.quality.score||b.quality.at.localeCompare(a.quality.at)).map(c=>c.id);
}
