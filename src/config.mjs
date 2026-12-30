// 公开资源唯一登记；服务与源码入口只派生各自的读取投影。
export const publicAssets=Object.freeze([
 {path:'/',file:'index.html',type:'text/html; charset=utf-8'},
 {path:'/app.js',file:'app.js',type:'text/javascript; charset=utf-8'},
 {path:'/styles.css',file:'styles.css',type:'text/css; charset=utf-8'},
 {path:'/favicon.svg',file:'favicon.svg',type:'image/svg+xml'},
 {path:'/core/adapter.js',file:'core/adapter.js',type:'text/javascript; charset=utf-8'},
 {path:'/core/operations.js',file:'core/operations.js',type:'text/javascript; charset=utf-8'},
 {path:'/core/i18n.js',file:'core/i18n.js',type:'text/javascript; charset=utf-8'},
 {path:'/core/market-time.js',file:'core/market-time.js',type:'text/javascript; charset=utf-8'},
 {path:'/core/submission.js',file:'core/submission.js',type:'text/javascript; charset=utf-8'},
 {path:'/core/locales.js',file:'core/locales.js',type:'text/javascript; charset=utf-8'},
 {path:'/core/task-locales.js',file:'core/task-locales.js',type:'text/javascript; charset=utf-8'},
 {path:'/core/phrases.js',file:'core/phrases.js',type:'text/javascript; charset=utf-8'},
 {path:'/core/asset-locales.js',file:'core/asset-locales.js',type:'text/javascript; charset=utf-8'},
 {path:'/components/custom-select.js',file:'components/custom-select.js',type:'text/javascript; charset=utf-8'},
 {path:'/components/modal.js',file:'components/modal.js',type:'text/javascript; charset=utf-8'},
 {path:'/components/page-reload.js',file:'components/page-reload.js',type:'text/javascript; charset=utf-8'},
 {path:'/components/next-step.js',file:'components/next-step.js',type:'text/javascript; charset=utf-8'},
 {path:'/components/ui.js',file:'components/ui.js',type:'text/javascript; charset=utf-8'},
 {path:'/views/topbar.js',file:'views/topbar.js',type:'text/javascript; charset=utf-8'},
 {path:'/views/inbox-view.js',file:'views/inbox-view.js',type:'text/javascript; charset=utf-8'},
 {path:'/views/tasks-view.js',file:'views/tasks-view.js',type:'text/javascript; charset=utf-8'},
 {path:'/views/assets-view.js',file:'views/assets-view.js',type:'text/javascript; charset=utf-8'},
 {path:'/views/settings-view.js',file:'views/settings-view.js',type:'text/javascript; charset=utf-8'}
].map(Object.freeze));
export class PublicError extends Error { constructor(code, message, status=400) { super(message); this.code=code; this.status=status; } }
export const mahWaitMs=20*60*1000;
export const fail=(code,message,status)=>{throw new PublicError(code,message,status)};
export const defaults=()=>({schemaVersion:1,markets:['DE','GB'],time:'10:00',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,dailyDeliveries:3,runCalls:20,dailyCalls:20,searchRequests:12,searchSeconds:900,reportLocation:'home',confirmed:false});
export function validateConfig(value){
 const d=defaults(),errors={};
 const bad=(key,message)=>errors[key]=message;
 if(!value||typeof value!=='object'||Array.isArray(value))value={};
 if(Object.keys(value).length!==Object.keys(d).length||Object.keys(value).some(k=>!Object.hasOwn(d,k))||value.schemaVersion!==1)bad('config','配置格式不正确，请重新读取已保存配置。');
 if(!Array.isArray(value.markets)||!value.markets.length||value.markets.length>20||new Set(value.markets).size!==value.markets.length||value.markets.some(m=>typeof m!=='string'||!/^[A-Z]{2}$/.test(m)))bad('markets','请填写一至二十个不重复的两位大写市场代码。');
 if(typeof value.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time))bad('time','请选择有效的每日计划时间。');
 try{if(typeof value.timezone!=='string'||value.timezone.length>80)throw Error();new Intl.DateTimeFormat('en',{timeZone:value.timezone})}catch{bad('timezone','请选择有效的运行时区。')}
 if(typeof value.confirmed!=='boolean')bad('confirmed','请明确确认是否已核对配置。');
 if(!['home','history'].includes(value.reportLocation))bad('reportLocation','请选择首页或记录中的日报显示位置。');
 for(const [key,max] of Object.entries({dailyDeliveries:100,runCalls:1000,dailyCalls:1000,searchRequests:1000,searchSeconds:86400}))if(!Number.isInteger(value[key])||value[key]<1||value[key]>max)bad(key,`请输入一至${max}的整数。`);
 if(Object.keys(errors).length)throw Object.assign(new PublicError('CONFIG_INVALID','配置未能保存，请检查标出的字段。'),{errors});
 return structuredClone(value);
}
export function localDay(now,zone){ return new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now); }
