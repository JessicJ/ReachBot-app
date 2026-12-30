import {randomUUID} from 'node:crypto';
import {dirname,join} from 'node:path';
import {fail} from './config.mjs';

const fields=['name','siteUrl','domain','audience','signature'];
function details(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(' ')!==[...fields,'expectedVersion'].sort().join(' ')||!Number.isSafeInteger(body.expectedVersion)||body.expectedVersion<1)fail('BODY_INVALID','请填写产品资料并保留已读取的版本。');
 const value={};
 for(const field of fields){if(typeof body[field]!=='string'||body[field].length>(field==='audience'?2000:field==='siteUrl'?2000:200))fail('BODY_INVALID','请检查产品资料的长度。');value[field]=body[field].trim();}
 if(!value.name)fail('BODY_INVALID','请填写产品名称。');
 let site;try{site=new URL(value.siteUrl)}catch{fail('BODY_INVALID','请填写完整的产品官网地址。')}
 if(!['https:','http:'].includes(site.protocol)||site.username||site.password)fail('BODY_INVALID','请填写有效的公开官网地址。');
 value.siteUrl=site.href;return value;
}

export function initProducts(db){
 db.exec('CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, body TEXT NOT NULL)');
 db.prepare('INSERT OR IGNORE INTO products(id,body) VALUES(?,?)').run('default',JSON.stringify({id:'default',name:'DoMore',siteUrl:'https://app.domore.bot/',domain:'',audience:'',signature:'DoMore Team',version:1}));
}

export class Products {
 constructor(store,dataPath){
  this.store=store;this.directory=dirname(dataPath);
 }
 list(){return this.store.db.prepare('SELECT body FROM products ORDER BY rowid').all().map(row=>JSON.parse(row.body));}
 get(id){if(typeof id!=='string'||id.length>100)fail('PRODUCT_REQUIRED','请选择已有产品。',404);const row=this.store.db.prepare('SELECT body FROM products WHERE id=?').get(id);if(!row)fail('PRODUCT_REQUIRED','请选择已有产品。',404);return JSON.parse(row.body);}
 path(id){this.get(id);return join(this.directory,`product-${id}.sqlite`);}
 save(id,body,{create=false}={}){
  const value=details(body);
  return this.store.transaction(()=>{
   const current=this.get(id);if(current.version!==body.expectedVersion)fail('PRODUCT_CONFLICT','产品资料已被更新，请刷新后核对。',409);
   const product={...value,id:create?randomUUID():id,version:create?1:current.version+1};
   if(create){this.store.db.prepare('UPDATE products SET body=? WHERE id=?').run(JSON.stringify({...current,version:current.version+1}),id);this.store.db.prepare('INSERT INTO products(id,body) VALUES(?,?)').run(product.id,JSON.stringify(product));}
   else this.store.db.prepare('UPDATE products SET body=? WHERE id=?').run(JSON.stringify(product),id);
   return product;
  });
 }
}
