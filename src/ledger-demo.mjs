import {digest} from './materials.mjs';
// 仅服务端持有的合成官方公告；浏览器不能上传裁决、网址或证据。
export function controlledReopen(ledger,id){
 const sourceId='controlled-new-channel',url='https://editorial-update.test/new-channel';
 const excerpt='Controlled official notice: our independent editorial team now accepts app ideas through a newly opened public submissions form.';
 const pack={kind:'new_channel',evidence:[{sourceId,url,excerpt}],sources:[{id:sourceId,url,kind:'official',contentDigest:digest(excerpt),excerpt}],simulation:true};
 return ledger.reopen(id,{package:pack,review:{packageDigest:digest(pack),agent:'codex',model:'gpt-6.1-sol',reviewedAt:'2026-11-27T06:40:00Z',rationale:'受控官方公告明确新增公开编辑表单，因此允许模拟重开；不是日期变化或重复搜索授权。',obligations:['只用于模拟新渠道事件，不联系真实媒体。'],limitations:['合成公告不代表真实媒体变化。'],evidenceRefs:[sourceId]}});
}
