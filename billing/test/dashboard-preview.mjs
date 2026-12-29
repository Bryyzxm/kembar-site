// Standalone browser fixture for environments where loopback listeners are unavailable.
// node test/dashboard-preview.mjs account id > /tmp/account-preview.html
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../../site/'+name,import.meta.url),'utf8');
const page=process.argv[2]||'account',lang=process.argv[3]||'id';
const landing=page==='landing';
if(!['account','admin','landing','pricing','login','buy','renew','payment/status'].includes(page)||!['id','en'].includes(lang))throw Error('unknown fixture');
const s={account_id:'sample',email:'creator@example.org',source:'early_access',plan:'early_access',status:'active',trial:'trial_used',
 expires_at:'2027-03-15T17:00:00.000Z',early_access_until:'2027-03-15T17:00:00.000Z',devices_used:1,devices_limit:2,devices:[{id:'device',name:'MacBook Air',last_seen:'2026-12-28T06:00:00Z'}]};
const order={order_id:'kb123456789012345678901234567',email:s.email,status:'pending',action:'continue',amount_idr:149000,amount:149000,currency:'IDR',created_at:'2026-12-28T05:00:00Z',method_name:'BNI Virtual Account'};
const price={id:1,opened:true,idr:149000,usd:990,capacity:10,sold:1,reserved:2,available:7,regular:{idr:199000},next:{idr:154000},can_buy:true};
const sample={me:s,access:s,orders:[order],pricing:price,releases:[],'admin/overview':{metrics:{accounts:12,trials:10,converted:2,active:2,early_access:1},money:[]},'admin/methods':[{method:'VIRTUAL_ACCOUNT_BNI',sales:1,failures:0}],'admin/accounts':[s],'admin/orders':[order],'admin/batches':[price]};
sample['checkout/context']={email:s.email};
sample.quote={kind:page==='renew'?'renewal':'purchase',batch:1,amount:149000,special:1,methods:[{category:'va',code:'VIRTUAL_ACCOUNT_BNI',name:'BNI Virtual Account',minutes:15,fields:[]}]};
sample['orders/'+order.order_id]={...order,status:'paid',paid_at:order.created_at};
const asset=(file,type)=>'data:image/'+type+';base64,'+Buffer.from(readFileSync(new URL('../../site/assets/'+file,import.meta.url))).toString('base64');
const css=(landing?read('assets/styles.css'):'')+read('assets/commerce.css');
const shop=read((landing?(lang==='en'?'':'id/'):page+'/')+'index.html');
const body=shop.slice(shop.indexOf('<body'),shop.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g,'').replace(/(?:srcset|poster|src)="[^"]*"/g,m=>m.includes('lockup-light.svg')?'src="'+asset('lockup-light.svg','svg+xml')+'"':'');
const fixture=`
const location={hostname:'127.0.0.1',pathname:'/${page}/',search:'?lang=${lang}&order_id=${order.order_id}',hash:''};
const localStorage={getItem(){},setItem(){}},sessionStorage={...localStorage,removeItem(){}};
const sample=${JSON.stringify(sample)};
const fetch=async(url,options)=>{
 const path=new URL(url).pathname.slice(4);
 if(options.method!=='GET'){
   window.lastAction={path,body:JSON.parse(options.body||'{}')};
   return Response.json({error:'preview_only'},{status:403});
 }
 return Response.json(sample[path]||[]);
};
`;
console.log('<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><style>'+css.replace(/url\([^)]*\)/g,'none').replace('none top center','url('+asset('day-sm.webp','webp')+') top center')+'</style></head>'+body+'<script type="module">'+fixture+read('assets/commerce.js')+'</script></body></html>');
