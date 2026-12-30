export class PublicError extends Error { constructor(code, message, status=400) { super(message); this.code=code; this.status=status; } }
export const fail=(code,message,status)=>{throw new PublicError(code,message,status)};
export const defaults=()=>({schemaVersion:1,markets:['DE','GB'],time:'10:00',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,dailyDeliveries:3,runCalls:20,dailyCalls:20,searchRequests:12,searchSeconds:900,reportLocation:'home',confirmed:false});
export function validateConfig(value){
 const d=defaults(); if(!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).length!==Object.keys(d).length || Object.keys(value).some(k=>!Object.hasOwn(d,k))) fail('CONFIG_INVALID','配置格式不正确，请检查后重试。');
 if(value.schemaVersion!==1 || !Array.isArray(value.markets) || !value.markets.length || value.markets.length>20 || new Set(value.markets).size!==value.markets.length || value.markets.some(m=>typeof m!=='string'||!/^[A-Z]{2}$/.test(m)) || typeof value.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time) || typeof value.timezone!=='string' || value.timezone.length>80 || typeof value.confirmed!=='boolean' || !['home','history'].includes(value.reportLocation)) fail('CONFIG_INVALID','配置格式不正确，请检查后重试。');
 try{new Intl.DateTimeFormat('en',{timeZone:value.timezone})}catch{fail('CONFIG_INVALID','请选择有效的运行时区。')}
 for(const [key,max] of Object.entries({dailyDeliveries:100,runCalls:1000,dailyCalls:1000,searchRequests:1000,searchSeconds:86400})) if(!Number.isInteger(value[key])||value[key]<1||value[key]>max) fail('CONFIG_INVALID','限额须为安全上限以内的正整数。');
 return structuredClone(value);
}
export function localDay(now,zone){ return new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now); }
