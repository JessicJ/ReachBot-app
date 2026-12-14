import http from 'node:http';
import {fail} from './config.mjs';
export const mailScopes={send:'https://www.googleapis.com/auth/gmail.send',read:'https://www.googleapis.com/auth/gmail.readonly'};
export function mailDiagnostic(reference){return {sendAvailable:reference?.kind==='controlled-reference'&&reference?.permissions?.includes('send')===true,readAvailable:reference?.kind==='controlled-reference'&&reference?.permissions?.includes('read')===true,realConnectionAvailable:false,requestedPermissions:['gmail.send','gmail.readonly'],actualTokens:null};}
// start同步解析授权并执行request.end；协调器立即提交短写事务，再等待响应。
export function createOutbound({mode='formal',serviceOrigin,authorization,timeoutMs=3000}={}){
 let origin;if(mode==='controlled'){try{const u=new URL(serviceOrigin);if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw 0;origin=u.origin}catch{fail('OUTBOUND_BINDING','受控服务必须明确绑定本机回环地址。');}}
 function start(url,{method='POST',body,permission='send'}={}){
  if(mode!=='controlled')fail('FORMAL_DISABLED','正式发送尚未开放。',403);
  let reference;try{reference=typeof authorization==='function'?authorization():undefined;}catch{fail('AUTH_REQUIRED','受控连接尚未授权。',403);}
  if(!mailDiagnostic(reference)[permission==='read'?'readAvailable':'sendAvailable'])fail('AUTH_REQUIRED','受控连接尚未授权。',403);
  let target;try{target=new URL(url)}catch{fail('OUTBOUND_DENIED','此地址不允许提交。',403)}
  if(target.origin!==origin||target.username||target.password)fail('OUTBOUND_DENIED','此地址不允许提交。',403);
  const payload=body===undefined?undefined:JSON.stringify(body);
  return new Promise((resolve,reject)=>{
   const error=()=>{try{fail('TRANSPORT_FAILED','受控服务暂时无法确认请求结果。',502)}catch(e){reject(e)}};
   const req=http.request(target,{method,headers:{'content-type':'application/json',...(payload?{'content-length':Buffer.byteLength(payload)}:{})}},res=>{let bytes=0,parts=[];res.on('data',b=>{bytes+=b.length;if(bytes>1024*1024){req.destroy();error();}else parts.push(b)});res.on('error',error);res.on('end',()=>{try{if(res.statusCode>=300&&res.statusCode<400)fail('REDIRECT_DENIED','受控提交不允许跳转。',403);if(res.statusCode<200||res.statusCode>=300)fail('TRANSPORT_FAILED','受控服务未能确认请求。',502);let value;try{value=JSON.parse(Buffer.concat(parts).toString())}catch{fail('RESPONSE_INVALID','受控服务返回结果无法确认。',502)}resolve(value)}catch(e){reject(e)}});});
   req.on('error',error);req.setTimeout(timeoutMs,()=>{req.destroy();error()});req.end(payload);
  });
 }
 const request=async(url,options)=>start(url,options);request.start=start;return request;
}
export async function submitControlledForm(request,url,fields,{binding={},requiredFields,onPreflight=()=>{}}={}){
 const preflight=await request(url,{method:'GET'});await onPreflight(preflight);
 if(preflight.requiresLogin)return {status:'pending_form',reason:'该表单需要登录，请用户处理。'};
 if(preflight.requiresCaptcha)return {status:'pending_form',reason:'该表单需要验证码，请用户处理。'};
 if(preflight.formAvailable!==true||preflight.unknownRequirements===true||preflight.unsupported===true||preflight.unsupportedRequirements===true||preflight.requiredFields!==undefined&&(!Array.isArray(preflight.requiredFields)||preflight.requiredFields.some(k=>!Object.hasOwn(fields,k))||requiredFields&&JSON.stringify([...preflight.requiredFields].sort())!==JSON.stringify([...requiredFields].sort())))return {status:'pending_form',reason:'无法确认表单要求，请用户处理。'};
 const result=await request(url,{body:{fields,...binding}});
 if(result.confirmed!==true||typeof result.receipt!=='string'||!result.receipt)return {status:'unknown',reason:'未取得提交确认，请先核实结果。'};
 return {status:'confirmed',receipt:result,confirmationAvailable:true};
}
