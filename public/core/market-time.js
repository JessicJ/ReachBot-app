// Market defaults are policy, independent of the operator's system and ledger zones.
const defaults=new Map(Object.entries({
 AE:'Asia/Dubai',AR:'America/Argentina/Buenos_Aires',AT:'Europe/Vienna',AU:'Australia/Sydney',
 BD:'Asia/Dhaka',BE:'Europe/Brussels',BG:'Europe/Sofia',BR:'America/Sao_Paulo',BW:'Africa/Gaborone',
 CA:'America/Toronto',CH:'Europe/Zurich',CL:'America/Santiago',CN:'Asia/Shanghai',CO:'America/Bogota',CU:'America/Havana',CZ:'Europe/Prague',
 DE:'Europe/Berlin',EE:'Europe/Tallinn',EG:'Africa/Cairo',ES:'Europe/Madrid',ET:'Africa/Addis_Ababa',FI:'Europe/Helsinki',FR:'Europe/Paris',
 GB:'Europe/London',GH:'Africa/Accra',GR:'Europe/Athens',HK:'Asia/Hong_Kong',HU:'Europe/Budapest',ID:'Asia/Jakarta',IE:'Europe/Dublin',
 IL:'Asia/Jerusalem',IN:'Asia/Kolkata',IT:'Europe/Rome',JP:'Asia/Tokyo',KE:'Africa/Nairobi',KR:'Asia/Seoul',LB:'Asia/Beirut',
 LT:'Europe/Vilnius',LV:'Europe/Riga',MA:'Africa/Casablanca',MX:'America/Mexico_City',MY:'Asia/Kuala_Lumpur',NA:'Africa/Windhoek',
 NG:'Africa/Lagos',NL:'Europe/Amsterdam',NO:'Europe/Oslo',NZ:'Pacific/Auckland',PE:'America/Lima',PH:'Asia/Manila',PK:'Asia/Karachi',
 PL:'Europe/Warsaw',PT:'Europe/Lisbon',RO:'Europe/Bucharest',RS:'Europe/Belgrade',RU:'Europe/Moscow',SA:'Asia/Riyadh',
 SE:'Europe/Stockholm',SG:'Asia/Singapore',SI:'Europe/Ljubljana',SK:'Europe/Bratislava',SN:'Africa/Dakar',TH:'Asia/Bangkok',
 TR:'Europe/Istanbul',TW:'Asia/Taipei',TZ:'Africa/Dar_es_Salaam',UA:'Europe/Kyiv',UG:'Africa/Kampala',US:'America/New_York',
 VE:'America/Caracas',VN:'Asia/Ho_Chi_Minh',ZA:'Africa/Johannesburg',ZW:'Africa/Harare'
}));
const cities=new Map();
for(const [country,zone,names]of [
 ['US','America/Los_Angeles','Los Angeles|San Francisco|San Diego|San Jose|Seattle|Portland OR|Las Vegas|Oakland|Palo Alto|Mountain View|Sacramento'],
 ['US','America/Chicago','Chicago|Houston|Dallas|Austin|Minneapolis|New Orleans|Nashville|San Antonio'],
 ['US','America/Denver','Denver|Salt Lake City|Boulder|Albuquerque'],['US','America/Phoenix','Phoenix|Tucson'],
 ['US','Pacific/Honolulu','Honolulu'],['US','America/Anchorage','Anchorage'],
 ['CA','America/Vancouver','Vancouver|Victoria BC'],['CA','America/Edmonton','Calgary|Edmonton'],
 ['CA','America/Winnipeg','Winnipeg'],['CA','America/Halifax','Halifax'],['CA','America/St_Johns',"St. John's"],
 ['AU','Australia/Perth','Perth'],['AU','Australia/Brisbane','Brisbane|Gold Coast'],['AU','Australia/Adelaide','Adelaide'],
 ['AU','Australia/Darwin','Darwin'],['AU','Australia/Melbourne','Melbourne'],['AU','Australia/Hobart','Hobart'],
 ['BR','America/Manaus','Manaus'],['MX','America/Tijuana','Tijuana'],['MX','America/Cancun','Cancún|Cancun'],
 ['ID','Asia/Makassar','Denpasar|Makassar'],['ID','Asia/Jayapura','Jayapura'],
 ['ES','Atlantic/Canary','Las Palmas de Gran Canaria|Santa Cruz de Tenerife'],['PT','Atlantic/Azores','Ponta Delgada'],
 ['RU','Asia/Vladivostok','Vladivostok'],['RU','Asia/Novosibirsk','Novosibirsk'],['RU','Asia/Yekaterinburg','Yekaterinburg']
])for(const city of names.split('|'))cities.set(country+'|'+city.toLowerCase(),zone);
export function marketZone(market,candidate){
 if(!defaults.has(market))return null;
 const location=candidate?.quality?.location;
 const city=location?.country===market?location.city:candidate?.market===market?candidate.city:null;
 return (typeof city==='string'&&cities.get(market+'|'+city.trim().toLowerCase()))||defaults.get(market)||null;
}
const formatters=new Map();
const dayMs=86400000;
function wall(instant,zone){
 if(!zone)throw RangeError('Missing market time zone');
 if(!formatters.has(zone))formatters.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
 const fields=Object.fromEntries(formatters.get(zone).formatToParts(instant).map(p=>[p.type,p.value]));
 return Date.UTC(+fields.year,+fields.month-1,+fields.day,+fields.hour,+fields.minute);
}
export function localDate(now,zone){return new Date(wall(now,zone)).toISOString().slice(0,10)}
// Try both offsets around a transition. A fold has two instants, a gap has none.
export function marketInstant(day,time,zone){
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw RangeError('Invalid local time');
 const target=Date.parse(day+'T'+time+':00Z');
 const before=target-dayMs,after=target+dayMs;
 const a=target-(wall(before,zone)-before),b=target-(wall(after,zone)-after);
 let first=Math.min(a,b),last=Math.max(a,b);
 if(wall(first,zone)===target)return new Date(first).toISOString();
 if(wall(last,zone)===target)return new Date(last).toISOString();
 // Missing local minute in a spring gap: first valid minute after the jump.
 while(last-first>60000){
  const mid=first+Math.floor((last-first)/120000)*60000;
  if(wall(mid,zone)<target)first=mid;else last=mid;
 }
 return new Date(last).toISOString();
}
export function nextMarketTime(now,time,zone){
 const day=localDate(now,zone);
 const first=marketInstant(day,time,zone);
 if(Date.parse(first)>+now)return first;
 const tomorrow=new Date(Date.parse(day+'T00:00Z')+dayMs).toISOString().slice(0,10);
 return marketInstant(tomorrow,time,zone);
}
