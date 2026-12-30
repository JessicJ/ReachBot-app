// Public starting points only. Inclusion makes no claim about suitability, cost or acceptance.
export const platforms=Object.freeze([
 {type:'tech',name:'TechCrunch',url:'https://techcrunch.com/got-a-tip/'},
 {type:'directory',name:'YourHack AI',submission:'form',url:'https://yourhack.ai/submit-your-tool'},
 {type:'directory',name:'AlternativeTo',url:'https://alternativeto.net/faq/'},
 {type:'review',name:'G2',url:'https://www.g2.com/'},
 {type:'launch',name:'Product Hunt',url:'https://www.producthunt.com/'},
 {type:'launch',name:'BetaList',submission:'form',url:'https://betalist.com/submissions/new'},
 {type:'vertical',name:'KVR Audio',url:'https://www.kvraudio.com/'},
 {type:'community',name:'Hacker News',url:'https://news.ycombinator.com/'},
 {type:'community',name:'Indie Hackers',url:'https://www.indiehackers.com/'},
 {type:'newsletter',name:'TLDR',url:'https://tldr.tech/'},
 {type:'blog',name:'DEV Community',url:'https://dev.to/'},
 {type:'resource',name:'Awesome',url:'https://github.com/sindresorhus/awesome'}
].map(Object.freeze));
const url=value=>{try{const u=new URL(value);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port)return u.href}catch{}return ''};
export function submissionTarget(candidate){
 const q=candidate?.quality??{};
 if(q.closed||q.unreachable)return {kind:'unknown',url:'',verified:false};
 const checked=url(q.entryUrl);
 const manual=url(candidate?.entryUrl);
 if(manual&&(q.kind!=='contact'||manual!==checked))return {kind:'form',url:manual,verified:true};
 if(checked&&q.kind==='form')return {kind:'form',url:checked,verified:true};
 // Link text alone cannot establish that a submission form is available.
 const submissionLink=['submit','listing'].includes(q.kind)?checked:'';
 const known=platforms.find(p=>p.submission==='form'&&p.name===candidate?.name&&p.url===url(candidate?.sourceUrl)&&p.url===url(q.url));
 if(known&&q.kind==='unknown'&&q.provider==='platform'&&(q.title||q.text))return {kind:'form',url:known.url,verified:false};
 if(q.email)return {kind:'email',url:'',verified:false};
 if(submissionLink&&submissionLink===url(q.url))return {kind:'form',url:submissionLink,verified:false};
 const linked=submissionLink||url(q.linkedEntry);
 return {kind:'unknown',url:linked,verified:false};
}
