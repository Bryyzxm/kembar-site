import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,verify} from 'node:crypto';
import worker from '../src/index.js';
import {day,deliver,hash} from '../src/accounts.js';
import {pricing,quote,reserve} from '../src/pricing.js';
import {settle,sweep} from '../src/payment.js';
import {reminders} from '../src/lifecycle.js';
import {dokuEnv,postDoku,dokuNotification,hostedResponse} from './helpers/doku.js';
import {count} from './helpers/d1.js';
const email='tester@example.org', device='a'.repeat(40),project='b'.repeat(32);
const pair=generateKeyPairSync('ed25519');
function setup(t){
 const env=dokuEnv(undefined,{RESEND_API_KEY:'fixture',OTP_SECRET:crypto.randomUUID(),ADMIN_EMAIL:email,ADMIN_TOKEN:crypto.randomUUID(),ACCESS_SIGNING_KEY:pair.privateKey.export({type:'pkcs8',format:'der'}).toString('base64')});
 delete env.LEGACY_CHECKOUT;
 const {raw}=env.DB;raw.exec('PRAGMA foreign_keys=ON');
 const mail=[],gateway=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   if(url==='https://api.resend.com/emails'){mail.push(JSON.parse(options.body));return new Response(null,{status:env.failMail?503:200})}
   if(url==='https://api-sandbox.doku.com/checkout/v1/payment'){gateway.push(JSON.parse(options.body));return hostedResponse(JSON.parse(options.body))}
   throw Error('unexpected provider');
 });
 async function call(path,body,headers={},status=200,method=body?'POST':'GET'){
  const req=new Request('https://billing.example/v1/'+path,{method,body:body?JSON.stringify(body):undefined,headers});
  const res=await worker.fetch(req,env),data=await res.json();assert.equal(res.status,status,path+' '+(data.error||res.status));return {data,cookie:res.headers.get('set-cookie')?.split(';')[0]};
 }
 async function login(desktop=true){
  raw.exec('UPDATE otp_challenges SET sent=0');await call('auth/request-otp',{email});
  const code=mail.findLast(m=>m.subject.includes('Kode')).text.match(/\d{6}/)[0];
  const {data,cookie}=await call('auth/verify-otp',{email,code,desktop});return desktop?{Authorization:'Bearer '+data.token}:{cookie};
 }
 const purchase=async h=>(await call('checkout',(await call('quote',null,h)).data,h)).data;
 const notify=async (id,status='SUCCESS',amount=149000)=>{
   const {response}=await postDoku(worker,env,dokuNotification(id,{status,amount}));assert.equal(response.status,200);
 };
 return {call,env,raw,mail,gateway,login,purchase,notify};
}
test('OTP cooldown, attempt limit, expiry, retry and one-time redemption',async t=>{
 const {raw,call,mail,env,login}=setup(t);env.failMail=true;
 await call('auth/request-otp',{email});await call('auth/request-otp',{email},{},429);
 raw.exec('UPDATE email_outbox SET due=0');env.failMail=false;await deliver(env);assert.deepEqual(mail[1],mail[0]);
 const code=mail[1].text.match(/\d{6}/)[0];
 for(let i=0;i<5;i++)await call('auth/verify-otp',{email,code:'wrong'},{},401);
 await call('auth/verify-otp',{email,code},{},401);
 const browser=await login(false);assert.match(browser.cookie,/^__Host-kembar=/);
 const valid=mail.at(-1).text.match(/\d{6}/)[0];await call('auth/verify-otp',{email,code:valid},{},401);
 raw.exec('UPDATE otp_challenges SET sent=0');await call('auth/request-otp',{email});raw.exec('UPDATE otp_challenges SET sent=0');
 await call('auth/verify-otp',{email,code:mail.at(-1).text.match(/\d{6}/)[0]},{},401);
 await call('auth/logout',{},browser);await call('me',null,browser,401);
});
test('concurrent devices share one trial and a replay cannot consume twice',async t=>{
 const {call,login,raw}=setup(t),a=await login(),b=await login();
 await call('activate',{device},a);await call('activate',{device:'c'.repeat(40)},b);
 await call('trial/start',{project},a);await call('trial/start',{project:'a'.repeat(32)},b,409);
 await call('trial/complete',{project},b,409);assert.equal((await call('access',null,a)).data.trial_used,false);
 await call('trial/complete',{project},a);await call('trial/complete',{project},a);
 assert.equal(raw.prepare('select count(completed) n from trials').get().n,1);
 assert.equal((await call('access',null,await login())).data.can_use_ai,false);
});
test('verified checkout, device transfer, signed proof, renewal, reminder and refund',async t=>{
 const {call,login,raw,env,gateway,purchase,notify}=setup(t),desktop=await login(),web=await login(false);
 const admin={...web,'x-kembar-admin':env.ADMIN_TOKEN};
 await call('admin/overview',null,web,403);await call('admin/overview',null,admin);
 await call('admin/batches/2/open',{confirm:true,reason:'test'},admin,409);
 await call('admin/batches/1/open',{confirm:true,reason:'test'},admin);
 const url=(await call('checkout/session',{},desktop)).data.url,session=url.split('#session=')[1];
 await call('checkout/exchange',{session});await call('checkout/exchange',{session},{},401);
 await call('checkout',{amount:1},web,409);
 const {order_id:id}=await purchase(web);
 assert.equal(gateway[0].payment.payment_due_date,15);assert.equal(gateway[0].order.amount,149000);
 await notify(id,'PENDING');assert.equal((await call('access',null,web)).data.status,'trial_available');
 await notify(id);await notify(id);assert.equal(count(env.DB,'entitlements'),1);
 assert.equal((await call('access',null,web)).data.status,'unactivated');
 const a=(await call('activate',{device},desktop)).data;
 assert.equal(Date.parse(a.expires_at)-Date.parse(a.activated_at),365*day);
 assert.ok(verify(null,Buffer.from(a.proof.payload),pair.publicKey,Buffer.from(a.proof.signature,'base64')));
 const grant=JSON.parse(a.proof.payload);assert.equal(grant.until-grant.issued,7*day);
 const b=await login(),c=await login();await call('activate',{device:'b'.repeat(40)},b);
 await call('activate',{device:'c'.repeat(40)},c,409);
 await call('devices/'+device,null,web,200,'DELETE');await call('access',null,desktop,401);
 assert.equal((await call('activate',{device:'c'.repeat(40)},c)).data.expires_at,a.expires_at);
 await call('admin/batches/1/close',{confirm:true,reason:'test'},admin);
 const renewal=await purchase(web);await notify(renewal.order_id);await notify(renewal.order_id);
 const renewed=(await call('access',null,web)).data;
 assert.equal(Date.parse(renewed.expires_at)-Date.parse(a.expires_at),365*day);assert.equal(renewed.renewal.amount,199000);
 assert.equal(count(env.DB,'reservations'),1);
 for(const n of [14,7,1,0,0])await reminders(env,Date.parse(renewed.expires_at)-n*day);
 assert.equal(count(env.DB,'email_outbox',"template IN ('14','7','1','expired')"),4);
 await notify(renewal.order_id,'REFUNDED');assert.equal(raw.prepare('select expires_at from entitlements').get().expires_at,a.expires_at);
 await notify(id,'REFUNDED');await notify(id);assert.equal(raw.prepare('select status from entitlements').get().status,'refunded');
 assert.equal((await pricing(env)).sold,1);
});
test('100 sold globally across manual batches, no oversell on simultaneous last slots',async t=>{
 const {env,raw}=setup(t);let buyers=0;
 for(const [index,amount] of [149,159,159,169,169,169,179,179,179,189].entries()){
  const batch=index+1;assert.equal((await pricing(env)).can_buy,false);
  raw.prepare('UPDATE pricing_batches SET opened=1 WHERE id=?').run(batch);
  const candidates=Array.from({length:11},()=>{const id=crypto.randomUUID(),email=id+'@example.org';raw.prepare('INSERT INTO accounts VALUES(?,?,?)').run(id,email,'2026');return {id,email}});
  const orders=await Promise.allSettled(candidates.map(u=>reserve(env,u,{kind:'purchase',amount:amount*1000,batch})));
  assert.equal(orders.filter(x=>x.status==='rejected').length,1);
  for(const {value:o} of orders)if(o){await settle(env,o,dokuNotification(o.order_id,{amount:amount*1000}));buyers++}
  assert.equal((await pricing(env)).sold,10);
 }
 assert.equal(buyers,100);
});
test('uncertain payment holds capacity until expiry, refund before success, amount review',async t=>{
 const {env,raw,login,purchase,notify}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),o=await purchase(web);raw.exec("UPDATE orders SET deadline='2000-01-01'");await sweep(env);assert.equal((await pricing(env)).reserved,1);
 await notify(o.order_id,'EXPIRED');assert.equal((await pricing(env)).reserved,0);
 const second=await purchase(web);await notify(second.order_id,'SUCCESS',1);assert.equal(count(env.DB,'entitlements'),0);
 await notify(second.order_id,'REFUNDED');await notify(second.order_id);assert.equal(count(env.DB,'entitlements'),0);
});
test('expired term receives exactly 30 days of founding renewal eligibility',async t=>{
 const {raw,login,call,notify,purchase}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),desktop=await login();const first=await purchase(web);await notify(first.order_id);
 await call('activate',{device},desktop);raw.exec('UPDATE pricing_batches SET opened=0');
 const expiry=days=>raw.prepare('UPDATE entitlements SET expires_at=?').run(new Date(Date.now()-days*day).toISOString());
 expiry(31);assert.equal((await call('quote',null,web)).data.amount,199000);
 expiry(29);assert.equal((await call('quote',null,web)).data.amount,149000);
 const renewed=await purchase(web);await notify(renewed.order_id);
 const term=(await call('access',null,web)).data;
 assert.equal(Date.parse(term.expires_at)-Date.parse(raw.prepare('SELECT paid_at FROM orders WHERE order_id=?').get(renewed.order_id).paid_at),365*day);
 assert.equal(term.renewal.founding_renewals_remaining,0);
});
test('web access follows legacy key status after email verification',async t=>{
 const {raw,login,call}=setup(t);
 raw.prepare("INSERT INTO orders(order_id,email,amount_idr,created_at,status) VALUES('old',?,1,'2025','paid')").run(email.toUpperCase());
 raw.prepare("INSERT INTO licenses VALUES('legacy-key','old',?,'first','active',NULL,'2025')").run(email);
 const user=await login(false);const old=(await call('access',null,user)).data;
 assert.equal(old.status,'active');assert.equal(old.expires_at,null);assert.equal(old.plan,'first');
 raw.exec("UPDATE licenses SET status='revoked'");assert.equal((await call('access',null,user)).data.status,'revoked');
});
test('R2 requires release gates, matching checksum metadata and current license for updates',async t=>{
 const {env,call,login}=setup(t);
 const item={file:'Kembar-1.2.3-mac.dmg',platform:'macos',released:'2026-01-02',size:15,version:'1.2.3',sha256:'f'.repeat(64),requirements:'macOS',checks:{signed:true,cleanInstall:true,redistribution:true,onboarding:true,export:true,payment:true,reviewed:true}};
 env.INSTALLERS={get:async()=>({json:async()=>[item]}),head:async()=>({size:item.size,customMetadata:{sha256:item.sha256}})};
 assert.deepEqual((await call('releases')).data,[]);item.checks.notarized=true;
 assert.equal((await call('releases')).data[0].file,item.file);
 await call('updates',null,await login(),403);
});
test('measurement requires opt-in, stores only aggregate counters',async t=>{
 const {call,raw}=setup(t);await call('measure',{event:'login'},{},400);
 await call('measure',{event:'login',consent:true});await call('measure',{event:'login',consent:true});
 assert.equal(raw.prepare('SELECT total FROM funnel').get().total,2);
});
test('server-side reconciliation checks signed non-SNAP response and settles once',async t=>{
 const {raw,env,login,purchase}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const order=await purchase(await login(false));raw.exec("UPDATE orders SET created_at='2025-01-01',deadline='2025-01-01'");
 const {createHmac,createHash}=await import('node:crypto');
 const sign=s=>'HMACSHA256='+createHmac('sha256',env.DOKU_SECRET_KEY).update(s).digest('base64');
 const body=JSON.stringify(dokuNotification(order.order_id,{amount:149000}));
 let valid=false;
 globalThis.fetch.mock.mockImplementation(async(url,{headers:h})=>{
   const target=new URL(url).pathname, prefix=`Client-Id:${env.DOKU_CLIENT_ID}\nRequest-Id:${h['Request-Id']}\n`,time=h['Request-Timestamp'];
   assert.equal(h.Signature,sign(prefix+`Request-Timestamp:${time}\nRequest-Target:${target}`));
   const digest=createHash('sha256').update(body).digest('base64');
   return new Response(body,{headers:{'Response-Timestamp':time,Signature:valid?sign(prefix+`Response-Timestamp:${time}\nRequest-Target:${target}\nDigest:${digest}`):'invalid'}});
 });
 await sweep(env);assert.equal(count(env.DB,'entitlements'),0);valid=true;await sweep(env);assert.equal(count(env.DB,'entitlements'),1);
});
test('late success after confirmed release blocks repeat checkout and requires reconciliation',async t=>{
 const {call,notify,login,purchase,raw,env}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),{order_id:id}=await purchase(web);
 await notify(id,'EXPIRED');await notify(id);
 assert.equal((await call('orders/'+id,null,web)).data.status,'reconciliation_required');
 assert.equal((await pricing(env)).sold,0);
 await call('checkout',(await call('quote',null,web)).data,web,409);
});
test('after a refund the account cannot resume an unused trial or get a special price',async t=>{
 const {call,notify,login,purchase,raw}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),{order_id:id}=await purchase(web);
 await notify(id);await notify(id,'REFUNDED');
 const state=(await call('access',null,web)).data;
 assert.equal(state.can_create_project,false);assert.equal(state.renewal.founding_renewals_remaining,0);
});
test('late confirmation requires a free slot and duplicate transaction is reviewed once',async t=>{
 const {raw,env,login,purchase,notify}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const {order_id:id}=await purchase(await login(false));await notify(id,'EXPIRED');await notify(id);
 const order=raw.prepare('SELECT * FROM orders WHERE order_id=?').get(id);
 const payload=dokuNotification(id,{amount:149000});payload.transaction.reference_number='payment-one';
 await settle(env,order,payload,true);assert.equal((await pricing(env)).sold,1);
 await settle(env,order,payload);assert.equal(raw.prepare('SELECT review_reason FROM orders').get().review_reason,null);
 payload.transaction.reference_number='payment-two';await settle(env,order,payload);await settle(env,order,payload);
 assert.equal(count(env.DB,'audit_logs',"reason='duplicate_payment'"),1);assert.equal(count(env.DB,'entitlements'),1);
});
test('desktop handoff grants only temporary checkout access while preserving the normal browser session',async t=>{
 const {call,login,raw,notify}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const desktop=await login(),web=await login(false);
 const issue=async()=> (await call('checkout/session',{},desktop)).data.url.split('#session=')[1];
 const token=await issue();
 const grant=await call('checkout/exchange',{session:token},web);
 assert.match(grant.cookie,/^__Host-kembar-checkout=/);
 const h={cookie:web.cookie+'; '+grant.cookie,'x-kembar-checkout':'1'};
 await call('checkout/exchange',{session:token},{},401);
 await call('access',null,h,403);await call('devices/'+device,null,h,403,'DELETE');
 await call('auth/refresh',{},h,403);await call('orders',null,h,403);
 assert.equal((await call('checkout/context',null,h)).data.email,email);
 const {order_id}= (await call('checkout',(await call('quote',null,h)).data,h)).data;
 assert.equal((await call('checkout/context',null,h)).data.pending,order_id);
 await notify(order_id);
 assert.equal((await call('orders/'+order_id,null,h)).data.status,'paid');
 assert.equal((await call('access',null,{cookie:h.cookie})).data.status,'unactivated');
 raw.exec("UPDATE sessions SET expires=0 WHERE kind='checkout'");
 await call('quote',null,h,401);await call('me',null,web);
});
test('checkout requires a reviewed method list before reserving or contacting DOKU',async t=>{
 const {env,raw,login,purchase,gateway,call}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const user=await login(false),q=(await call('quote',null,user)).data;
 for(const config of ['', ' ', 'VIRTUAL_ACCOUNT_BNI,*']){
   env.DOKU_METHODS_15M=config;
   await call('checkout',q,user,503);
   assert.equal((await pricing(env)).can_buy,false);
   assert.equal((await pricing(env)).reserved,0);
   assert.equal(gateway.length,0);
 }
 env.DOKU_METHODS_15M='VIRTUAL_ACCOUNT_BNI, VIRTUAL_ACCOUNT_BRI';
 const first=await purchase(user);
 assert.deepEqual(gateway[0].payment,{payment_due_date:15,payment_method_types:['VIRTUAL_ACCOUNT_BNI','VIRTUAL_ACCOUNT_BRI']});
 assert.equal(gateway[0].order.callback_url_result,'https://kembar.web.id/payment/status/?order_id='+first.order_id);
 assert.equal(gateway[0].additional_info.override_notification_url,'https://billing.example/webhook/doku');
});
test('renewal cancels an obsolete reminder retry without dropping the receipt',async t=>{
 const {env,raw,login,purchase,notify,call,mail}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),desktop=await login();
 await notify((await purchase(web)).order_id);await call('activate',{device},desktop);
 raw.prepare('UPDATE entitlements SET expires_at=?').run(new Date(Date.now()+7*day).toISOString());
 await reminders(env);env.failMail=true;await deliver(env);
 assert.equal(mail.filter(m=>m.subject.includes('7 hari')).length,1);
 await notify((await purchase(web)).order_id);env.failMail=false;raw.exec('UPDATE email_outbox SET due=0');await deliver(env);
 assert.equal(mail.filter(m=>m.subject.includes('7 hari')).length,1);
 assert.equal(mail.filter(m=>m.subject.includes('diperpanjang')).length,1);
});

test('checkout expiry confirmed before channel selection releases exactly one slot',async t=>{
 const {env,raw,login,purchase,call}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),{order_id:id}=await purchase(web);
 const order=raw.prepare('SELECT * FROM orders WHERE order_id=?').get(id);
 const payload={order:{invoice_number:id,amount:149000,status:'ORDER_EXPIRED'},transaction:{status:'PENDING'},channel:{id:''}};
 await settle(env,order,payload,true);
 assert.equal((await pricing(env)).reserved,1,'an early order-level expiry must not free a live slot');
 raw.exec("UPDATE orders SET deadline='2000-01-01T00:00:00.000Z'");
 const expired=raw.prepare('SELECT * FROM orders WHERE order_id=?').get(id);
 await settle(env,expired,payload);
 await settle(env,expired,{...payload,order:{...payload.order,amount:1}},true);
 await settle(env,expired,{...payload,transaction:{status:'REDIRECT'}},true);
 await settle(env,expired,{...payload,channel:{id:'VIRTUAL_ACCOUNT_BNI'}},true);
 assert.equal((await pricing(env)).reserved,1,'a live payment channel or unconfirmed expiry must keep its slot');
 await settle(env,expired,payload,true);
 assert.equal((await call('orders/'+id,null,web)).data.status,'expired','confirmed abandoned checkout must close');
 assert.equal((await pricing(env)).reserved,0);
 assert.equal(count(env.DB,'entitlements'),0);
 const retry=await purchase(web);assert.notEqual(retry.order_id,id);
 await settle(env,expired,payload,true);assert.equal((await pricing(env)).reserved,1);
});

test('late payment while another order is held suppresses retries and payment links',async t=>{
 const {env,raw,login,purchase,call,notify}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),first=await purchase(web);
 await notify(first.order_id,'EXPIRED');const second=await purchase(web);
 const before=(await call('orders/'+second.order_id,null,web)).data;
 assert.ok(before.redirect_url);
 await notify(first.order_id);
 for(const id of [first.order_id,second.order_id]){
   const o=(await call('orders/'+id,null,web)).data;
   assert.equal(o.review_required,1,'buyer must see a review instead of paying twice');
   assert.equal(o.redirect_url,null);
 }
 assert.equal((await call('checkout/context',null,web)).data.pending,first.order_id);
 assert.equal(count(env.DB,'entitlements'),0);
});

test('wrong environment hosted link is withheld without losing the order',async t=>{
 const {env,raw,login,call}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),q=(await call('quote',null,web)).data;
 globalThis.fetch.mock.mockImplementation(async(_,opts)=>hostedResponse(JSON.parse(opts.body),{url:'https://jokul.doku.com/checkout-link-v2/test'}));
 const o=(await call('checkout',q,web,502)).data;
 assert.equal((await call('orders/'+o.order_id,null,web)).data.status,'reconciliation_required');
 assert.equal((await pricing(env)).reserved,1);
 assert.equal(count(env.DB,'entitlements'),0);
});

test('checkout confirms DOKU Jakarta expiry and allowed methods before redirect',async t=>{
 const {env,raw,login,call,notify}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),q=(await call('quote',null,web)).data;
 const expires=minutes=>new Date(Date.now()+(420+minutes)*60000).toISOString().replace(/\D/g,'').slice(0,14);
 const valid={url:'https://sandbox.doku.com/checkout-link-v2/test',payment_due_date:15,payment_method_types:['VIRTUAL_ACCOUNT_BNI'],expired_date:expires(15)};
 for(const change of [{expired_date:expires(60)},{expired_date:undefined},{expired_date:'invalid'},{payment_due_date:60},{payment_method_types:[]},{payment_method_types:['VIRTUAL_ACCOUNT_BNI','CREDIT_CARD']}]){
   globalThis.fetch.mock.mockImplementation(async()=>Response.json({response:{payment:{...valid,...change}}}));
   const id=(await call('checkout',q,web,502)).data.order_id;
   assert.equal((await call('orders/'+id,null,web)).data.redirect_url,null);
   await notify(id,'EXPIRED');
 }
 globalThis.fetch.mock.mockImplementation(async()=>Response.json({response:{payment:valid}}));
 const result=(await call('checkout',q,web)).data;
 assert.equal(result.redirect_url,valid.url);
 const o=raw.prepare('SELECT o.deadline,r.expires FROM orders o JOIN reservations r USING(order_id) WHERE o.order_id=?').get(result.order_id);
 assert.equal(result.deadline,o.deadline);assert.equal(o.expires,o.deadline);
 assert.equal(Date.parse(o.deadline)%1000,0);
 assert.equal(new Date(Date.parse(o.deadline)+7*3600000).toISOString().replace(/\D/g,'').slice(0,14),valid.expired_date);
 assert.equal(count(env.DB,'entitlements'),0);
});
