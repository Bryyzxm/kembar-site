import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,verify} from 'node:crypto';
import worker from '../src/index.js';
import {day,deliver,hash} from '../src/accounts.js';
import {pricing,quote,reserve} from '../src/pricing.js';
import {settle,sweep,reconcile} from '../src/payment.js';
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
 const purchase=async h=>{const q=(await call('quote',null,h)).data;return (await call('checkout',{...q,method:q.methods[0].code},h)).data};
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
  const orders=await Promise.allSettled(candidates.map(u=>reserve(env,u,{kind:'purchase',amount:amount*1000,batch,method:'VIRTUAL_ACCOUNT_BCA'})));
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
 const {createHmac}=await import('node:crypto');
 const sign=s=>'HMACSHA256='+createHmac('sha256',env.DOKU_SECRET_KEY).update(s).digest('base64');
 let valid=false,invoice=order.order_id,amount=149000;
 globalThis.fetch.mock.mockImplementation(async(url,{headers:h})=>{
   const target=new URL(url).pathname, prefix=`Client-Id:${env.DOKU_CLIENT_ID}\nRequest-Id:${h['Request-Id']}\n`,time=h['Request-Timestamp'];
   assert.equal(h.Signature,sign(prefix+`Request-Timestamp:${time}\nRequest-Target:${target}`));
   const stamp=new Date(Date.parse(time)+1000).toISOString().replace('.000Z','Z');
   const signature=sign(prefix+`Response-Timestamp:${stamp}\nRequest-Target:${target}`);
   return Response.json(dokuNotification(invoice,{amount}),{headers:{'Response-Timestamp':stamp,Signature:valid?signature:'invalid'}});
 });
 await sweep(env);assert.equal(count(env.DB,'entitlements'),0,'invalid signature must block settlement');
 valid=true;invoice='other-invoice';await reconcile(env,order.order_id);
 assert.equal(raw.prepare('SELECT review_reason FROM orders').get().review_reason,'wrong_invoice');
 // Reset only the disposable fixture between independent evidence scenarios.
 raw.exec("UPDATE orders SET status='reconciliation_required',review_reason=NULL");
 assert.equal(count(env.DB,'entitlements'),0,'unrelated invoice must not settle');
 invoice=order.order_id;amount=149001;await reconcile(env,order.order_id);
 assert.equal(count(env.DB,'entitlements'),0,'wrong amount must not settle');
 assert.equal(raw.prepare('SELECT status FROM orders').get().status,'amount_mismatch');
 amount=149000;await reconcile(env,order.order_id);
 assert.equal(count(env.DB,'entitlements'),0,'amount mismatch requires a human decision');
 raw.exec("UPDATE orders SET status='reconciliation_required',review_reason=NULL");
 await reconcile(env,order.order_id);
 assert.equal(count(env.DB,'entitlements'),1,'signed GET must settle');
 await assert.rejects(reconcile(env,order.order_id),/not_ready/);
 raw.exec("UPDATE orders SET paid_at='2025-01-01'");
 await reconcile(env,order.order_id);assert.equal(count(env.DB,'entitlements'),1);
});
test('late success after confirmed release blocks repeat checkout and requires reconciliation',async t=>{
 const {call,notify,login,purchase,raw,env}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),{order_id:id}=await purchase(web);
 await notify(id,'EXPIRED');await notify(id);
 assert.equal((await call('orders/'+id,null,web)).data.status,'reconciliation_required');
 assert.equal((await pricing(env)).sold,0);
 await call('checkout',{...(await call('quote',null,web)).data,method:'VIRTUAL_ACCOUNT_BCA'},web,409);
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
 const {order_id}= (await call('checkout',{...(await call('quote',null,h)).data,method:'VIRTUAL_ACCOUNT_BCA'},h)).data;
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
 assert.deepEqual(gateway[0].payment,{payment_due_date:15,payment_method_types:['VIRTUAL_ACCOUNT_BNI']});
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
 await assert.rejects(settle(env,expired,{...payload,channel:{id:'VIRTUAL_ACCOUNT_BNI'}},true),/wrong_channel/);
 await settle(env,expired,{...payload,channel:{id:'VIRTUAL_ACCOUNT_BCA'}},true);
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
 const o=(await call('checkout',{...q,method:'VIRTUAL_ACCOUNT_BCA'},web,502)).data;
 assert.equal((await call('orders/'+o.order_id,null,web)).data.status,'reconciliation_required');
 assert.equal((await pricing(env)).reserved,1);
 assert.equal(count(env.DB,'entitlements'),0);
});

test('checkout confirms DOKU Jakarta expiry and allowed methods before redirect',async t=>{
 const {env,raw,login,call,notify}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),q=(await call('quote',null,web)).data;
 const expires=minutes=>new Date(Date.now()+(420+minutes)*60000).toISOString().replace(/\D/g,'').slice(0,14);
 const valid={url:'https://sandbox.doku.com/checkout-link-v2/test',payment_due_date:15,payment_method_types:['VIRTUAL_ACCOUNT_BCA'],expired_date:expires(15)};
 for(const change of [{expired_date:expires(60)},{expired_date:undefined},{expired_date:'invalid'},{payment_due_date:60},{payment_method_types:[]},{payment_method_types:['VIRTUAL_ACCOUNT_BCA','CREDIT_CARD']}]){
   raw.exec('DELETE FROM method_health'); // each bad provider response is an independent fixture
   globalThis.fetch.mock.mockImplementation(async()=>Response.json({response:{payment:{...valid,...change}}}));
   const id=(await call('checkout',{...q,method:'VIRTUAL_ACCOUNT_BCA'},web,502)).data.order_id;
   assert.equal((await call('orders/'+id,null,web)).data.redirect_url,null);
   await notify(id,'EXPIRED');
 }
 globalThis.fetch.mock.mockImplementation(async()=>Response.json({response:{payment:valid}}));
 const result=(await call('checkout',{...q,method:'VIRTUAL_ACCOUNT_BCA'},web)).data;
 assert.equal(result.redirect_url,valid.url);
 const o=raw.prepare('SELECT o.deadline,r.expires FROM orders o JOIN reservations r USING(order_id) WHERE o.order_id=?').get(result.order_id);
 assert.equal(result.deadline,o.deadline);assert.equal(o.expires,o.deadline);
 assert.equal(Date.parse(o.deadline)%1000,0);
 assert.equal(new Date(Date.parse(o.deadline)+7*3600000).toISOString().replace(/\D/g,'').slice(0,14),valid.expired_date);
 assert.equal(count(env.DB,'entitlements'),0);
});

for(const [production,origin,allowed] of [
 [false,'https://staging.doku.com',true],
 [false,'https://staging.doku.com.example.org',false],
 [false,'https://user@staging.doku.com',false],
 [false,'http://staging.doku.com',false],
 [true,'https://staging.doku.com',false],
 [true,'https://sandbox.doku.com',false],
 [true,'https://jokul.doku.com',true],
])test('hosted checkout '+(production?'production':'sandbox')+' '+origin,async t=>{
 const {env,raw,login,call}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),q=(await call('quote',null,web)).data;
 if(production)enableProduction(env);
 const url=origin+'/checkout-link-v2/test';
 globalThis.fetch.mock.mockImplementation(async(_,opts)=>hostedResponse(JSON.parse(opts.body),{url}));
 const result=(await call('checkout',{...q,method:production?'VIRTUAL_ACCOUNT_BNI':'VIRTUAL_ACCOUNT_BCA'},web,allowed?200:502)).data;
 const order=(await call('orders/'+result.order_id,null,web)).data;
 assert.equal(result.redirect_url,allowed?url:undefined);
 assert.equal(order.redirect_url,allowed?url:null);
 assert.equal(order.status,allowed?'pending':'reconciliation_required');
 assert.equal(count(env.DB,'entitlements'),0);
});

test('one selected channel per order and server-owned duration',async t=>{
 const {env,raw,login,call,gateway}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 env.DOKU_METHODS_15M='VIRTUAL_ACCOUNT_BCA,QRIS';
 env.DOKU_LONG_METHODS='ONLINE_TO_OFFLINE_ALFA:60';
 const web=await login(false),q=(await call('quote',null,web)).data;
 assert.deepEqual(q.methods?.map(m=>[m.code,m.minutes]),[['VIRTUAL_ACCOUNT_BCA',15],['QRIS',15],['ONLINE_TO_OFFLINE_ALFA',60]],'quote must show active channels and windows');
 for(const method of [undefined,null,'VIRTUAL_ACCOUNT_BNI','qris',['QRIS']])await call('checkout',{...q,method},web,400);
 assert.equal(gateway.length,0);assert.equal((await pricing(env)).reserved,0);
 const o=(await call('checkout',{...q,method:'ONLINE_TO_OFFLINE_ALFA',minutes:1,payment_due_date:1,methods:[]},web)).data;
 assert.deepEqual(gateway[0].payment,{payment_method_types:['ONLINE_TO_OFFLINE_ALFA'],payment_due_date:60});
 const saved=raw.prepare('SELECT o.method,o.deadline,r.expires FROM orders o JOIN reservations r USING(order_id)').get();
 assert.equal(saved.method,'ONLINE_TO_OFFLINE_ALFA');assert.equal(saved.deadline,o.deadline);assert.equal(saved.expires,o.deadline);
 assert.ok(Math.abs(Date.parse(o.deadline)-Date.now()-3600000)<3000);
 env.DOKU_LONG_METHODS='';
 assert.equal((await call('orders/'+o.order_id,null,web)).data.method,saved.method);
 const payload=dokuNotification(o.order_id,{amount:149000,channelId:saved.method});
 await postDoku(worker,env,payload);await postDoku(worker,env,payload);
 assert.equal((await pricing(env)).sold,1);assert.equal(count(env.DB,'entitlements'),1);assert.equal(count(env.DB,'email_outbox',"template='paid'"),1);
});
test('signed success on a different channel is reviewed and acknowledged without a grant',async t=>{
 const {env,raw,login,call}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 env.DOKU_METHODS_15M='VIRTUAL_ACCOUNT_BCA';
 const web=await login(false),q=(await call('quote',null,web)).data;
 const {order_id:id}=(await call('checkout',{...q,method:'VIRTUAL_ACCOUNT_BCA'},web)).data;
 for(let i=0;i<2;i++){
  const result=await postDoku(worker,env,dokuNotification(id,{channelId:'QRIS'}));
  assert.equal(result.response.status,200,'signed final mismatch is acknowledged after review is recorded');
 }
 const order=raw.prepare('SELECT status,review_reason FROM orders WHERE order_id=?').get(id);
 assert.equal(order.status,'amount_mismatch');
 assert.equal(order.review_reason,'wrong_channel');
 assert.equal((await call('orders/'+id,null,web)).data.review_required,1);
 assert.equal((await pricing(env)).reserved,1,'mismatched method keeps the reserved slot for manual review');
 assert.equal(count(env.DB,'entitlements'),0);
 assert.equal(raw.prepare('SELECT count(*) n FROM webhook_events WHERE processed=0').get().n,0,'handled review events must not trigger provider retries');
 assert.equal(count(env.DB,'audit_logs',"reason='wrong_channel'"),1);
});
test('signed success webhook with a missing channel stays in review after Check Status',async t=>{
 const {env,raw,login,call}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 env.DOKU_METHODS_15M='VIRTUAL_ACCOUNT_BCA';
 const web=await login(false),q=(await call('quote',null,web)).data;
 const {order_id:id}=(await call('checkout',{...q,method:'VIRTUAL_ACCOUNT_BCA'},web)).data;
 const payload=dokuNotification(id);delete payload.channel;
 const result=await postDoku(worker,env,payload);
 assert.equal(result.response.status,200);
 assert.equal(raw.prepare('SELECT review_reason FROM orders WHERE order_id=?').get(id).review_reason,'wrong_channel');
 const order=raw.prepare('SELECT * FROM orders WHERE order_id=?').get(id);
 const status=await settle(env,order,{order:{invoice_number:id,amount:149000},transaction:{status:'SUCCESS'}},true);
 assert.equal(status.status,'amount_mismatch','success without the selected channel cannot clear review');
 assert.equal(raw.prepare('SELECT review_reason FROM orders WHERE order_id=?').get(id).review_reason,'wrong_channel');
 assert.equal(count(env.DB,'entitlements'),0);
});
test('disabled method cannot create a hold from a stale tab',async t=>{
 const {raw,login,call,env,gateway}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),q=(await call('quote',null,web)).data;
 env.DOKU_METHODS_15M='QRIS';
 await call('checkout',{...q,method:'VIRTUAL_ACCOUNT_BCA'},web,400);
 assert.equal(gateway.length,0);assert.equal(count(env.DB,'reservations'),0);
});
test('wrong expiry amount keeps the slot while two tabs race for methods',async t=>{
 const {raw,env,login,call,notify,gateway}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 env.DOKU_METHODS_15M='VIRTUAL_ACCOUNT_BCA,QRIS';
 const web=await login(false),q=(await call('quote',null,web)).data;
 const attempts=await Promise.all(['VIRTUAL_ACCOUNT_BCA','QRIS'].map(method=>worker.fetch(new Request('https://billing.example/v1/checkout',{method:'POST',headers:web,body:JSON.stringify({...q,method})}),env)));
 assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);assert.equal(gateway.length,1);
 const id=(await attempts.find(r=>r.ok).json()).order_id;
 const method=gateway[0].payment.payment_method_types[0];
 const bad=await postDoku(worker,env,dokuNotification(id,{channelId:method,status:'EXPIRED',amount:1}));
 assert.equal(bad.response.status,409);
 assert.equal((await pricing(env)).reserved,1,'wrong amount cannot release the reservation');
});

test('partial refunds and disputes preserve access and block new payments until reviewed',async t=>{
 const {login,purchase,notify,call,raw,env}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),{order_id:id}=await purchase(web);await notify(id);
 const partial=dokuNotification(id,{amount:149000,status:'REFUNDED'});partial.transaction.type='PARTIAL_REFUND';partial.refund={amount:50000};
 for(const p of [partial,partial,dokuNotification(id,{amount:149000,status:'DISPUTED'})])await postDoku(worker,env,p);
 assert.equal(raw.prepare('SELECT status FROM entitlements').get().status,'unactivated','partial refund cannot revoke');
 assert.equal((await call('orders/'+id,null,web)).data.review_required,1);
 assert.equal(count(env.DB,'refund_history'),2);assert.equal(count(env.DB,'refunds'),0);
 await notify(id,'REFUNDED');await notify(id,'REFUNDED');assert.equal(count(env.DB,'refunds'),1);
 assert.equal(raw.prepare('SELECT status FROM entitlements').get().status,'refunded');
});
test('corrected success cannot silently override a channel review',async t=>{
 const {login,purchase,raw,env}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const {order_id:id}=await purchase(await login(false));
 await postDoku(worker,env,dokuNotification(id,{amount:149000,channelId:'QRIS'}));
 await settle(env,raw.prepare('SELECT * FROM orders').get(),dokuNotification(id,{amount:149000}),true);
 assert.equal(count(env.DB,'entitlements'),0,'manual hold survives status check');
});
test('Personal production rejects restricted channels even with an old verification flag',async t=>{
 const {env,raw,login,call}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false);env.DOKU_IS_PRODUCTION='true';env.DOKU_PRODUCTION_VERIFIED='VIRTUAL_ACCOUNT_BCA:15';
 await call('quote',null,web,503);assert.equal((await pricing(env)).can_buy,false);
});
function enableProduction(env){
 const method='VIRTUAL_ACCOUNT_BNI';
 const proof={active:true,personal:true,minutes:15,kinds:['purchase','renewal'],channel:method,min:10000,max:200000,fee:4000,
   sandbox:'fixture',staging:'fixture',review:'fixture',privatePayment:'fixture',settlement:'fixture',refund:'fixture',desktop:'fixture',releaseApproval:'fixture'};
 Object.assign(env,{DOKU_IS_PRODUCTION:'true',DOKU_METHODS_15M:method,DOKU_PRODUCTION_VERIFIED:method+':15',DOKU_CONTRACTS:JSON.stringify({[method]:proof})});
 return method;
}
test('private wave is verified, cost capped and separate from public inventory and revenue',async t=>{
 const {raw,env,login,call}=setup(t);const web=await login(false),method=enableProduction(env);
 Object.assign(env,{DOKU_PRIVATE_WAVE:'w1',SALES_PAUSED:'true',DOKU_PRODUCTION_VERIFIED:''});
 await call('quote',null,web,503);
 raw.exec(`INSERT INTO test_waves VALUES('w1','2099-01-01',2,14000,'fixture');
 INSERT INTO test_grants SELECT 'w1',id,'VIRTUAL_ACCOUNT_BNI','purchase',10000,4000,0 FROM accounts;
 INSERT INTO accounts VALUES('other','other@example.org','2026');
 INSERT INTO test_grants VALUES('w1','other','VIRTUAL_ACCOUNT_BNI','purchase',10000,4000,0);`);
 const q=(await call('quote',null,web)).data;
 assert.equal(q.amount,10000);assert.ok(q.private_test);
 await call('checkout',{...q,method,amount:1},web,409);
 const candidates=raw.prepare('SELECT * FROM accounts').all();
 const results=await Promise.allSettled(candidates.map(user=>reserve(env,user,{...q,method})));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1,'wave budget cannot be overspent');
 const order=results.find(r=>r.status==='fulfilled').value;
 assert.equal(order.test_cost,14000);assert.equal(order.test_wave,'w1');
 await settle(env,order,dokuNotification(order.order_id,{channelId:method,amount:10000}));
 assert.equal(count(env.DB,'reservations'),0,'private test must not hold slots');
 assert.equal(count(env.DB,'entitlements'),1);assert.equal((await pricing(env)).sold,0);
 const admin={...web,'x-kembar-admin':env.ADMIN_TOKEN};
 const {money,metrics}= (await call('admin/overview',null,admin)).data;
 assert.deepEqual(money,[]);assert.equal(metrics.customers,0);
 await call('admin/orders/'+order.order_id+'/revoke-test',{confirm:true,reason:'fixture complete'},admin);
 assert.equal(raw.prepare('SELECT status FROM entitlements').get().status,'revoked');
 assert.equal(raw.prepare('SELECT status FROM orders').get().status,'paid');
});
test('Akulaku needs transient buyer details and a matching line item before any hold',async t=>{
 const {raw,env,login,call,gateway}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const method=env.DOKU_METHODS_15M='PEER_TO_PEER_AKULAKU';const web=await login(false);
 const q=(await call('quote',null,web)).data;
 assert.equal(q.methods[0].category,'paylater');
 const buyer={name:'Nama Uji',phone:'6281234567890',address:'Jalan Contoh',postcode:'12345',city:'Bogor',state:'Jawa Barat'};
 for(const input of [undefined,{...buyer,phone:'123'},{...buyer,extra:'reject'}])await call('checkout',{...q,method,buyer:input},web,400);
 assert.equal(count(env.DB,'orders'),0);assert.equal(gateway.length,0);
 await call('checkout',{...q,method,buyer},web);
 assert.deepEqual(gateway[0].customer,{...buyer,email,id:raw.prepare('SELECT id FROM accounts').get().id});assert.equal(gateway[0].order.line_items[0].price,q.amount);
 assert.ok(gateway[0].order.line_items[0].sku);
 for(const table of ['orders','audit_logs','email_outbox','payment_checks'])assert.ok(!JSON.stringify(raw.prepare('SELECT * FROM '+table).all()).includes(buyer.phone));
});
test('sweep backs off, queues an unresolved hold and pauses only the failing channel',async t=>{
 const {raw,env,login,purchase,call}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false);env.DOKU_METHODS_15M+=',QRIS';await purchase(web);
 raw.prepare('UPDATE orders SET created_at=?,deadline=?').run(new Date(Date.now()-1800000).toISOString(),new Date(Date.now()-120000).toISOString());
 const row=()=>raw.prepare('SELECT * FROM orders').get();
 await Promise.all([sweep(env),sweep(env)]);assert.equal(row().check_attempts,1,'one claimed retry');
 for(let i=2;i<=5;i++){raw.exec('UPDATE orders SET next_check=0');await sweep(env);assert.equal(row().check_attempts,i);assert.ok(row().next_check>Date.now()+59000*2**(i-1));}
 assert.equal(row().review_reason,'unresolved');assert.equal((await pricing(env)).reserved,1);
 assert.deepEqual((await call('quote',null,web)).data.methods.map(m=>m.code),['QRIS']);
 raw.exec('UPDATE orders SET next_check=0');await sweep(env);assert.equal(row().check_attempts,5);
 assert.equal(count(env.DB,'billing_alerts'),1);
});
test('out of order renewal refunds restore only the original term and special credit',async t=>{
 const {login,call,purchase,notify,raw}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const desktop=await login(),web=await login(false);await notify((await purchase(web)).order_id);
 const original=(await call('activate',{device},desktop)).data.expires_at;
 const first=(await purchase(web)).order_id;await notify(first);
 const second=(await purchase(web)).order_id;await notify(second,'SUCCESS',199000);
 const term=()=>raw.prepare('SELECT expires_at FROM entitlements').get().expires_at;
 assert.equal(Date.parse(term())-Date.parse(original),730*day);
 await notify(first,'REFUNDED');await notify(first,'REFUNDED');assert.equal(Date.parse(term())-Date.parse(original),365*day);
 await notify(second,'REFUNDED',199000);assert.equal(term(),original,'refund must preserve the original term');
 assert.equal((await call('quote',null,web)).data.amount,149000);
});
test('only staff can record paid settlement and clear its alert with matched evidence',async t=>{
 const {raw,env,login,call,purchase,notify}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),id=(await purchase(web)).order_id,admin={...web,'x-kembar-admin':env.ADMIN_TOKEN};
 const path='admin/orders/'+id+'/settlement',body={confirm:true,reason:'sanitized evidence fixture',outcome:'mismatch'};
 await call(path,body,web,403);await call(path,body,admin,409);
 await notify(id);await call(path,body,admin);
 assert.equal((await call('admin/alerts',null,admin)).data[0].reason,'settlement_mismatch');
 await call(path,{...body,outcome:'matched'},admin);
 assert.deepEqual((await call('admin/alerts',null,admin)).data,[]);
 assert.equal((await call('admin/orders',null,admin)).data[0].settlement,'matched');
});
test('support-confirmed full refund requires staff, matching amount and evidence',async t=>{
 const {env,raw,call,login,purchase,notify}=setup(t);raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),id=(await purchase(web)).order_id,admin={...web,'x-kembar-admin':env.ADMIN_TOKEN};
 await notify(id);const path='admin/orders/'+id+'/confirm-refund';
 const body={confirm:true,reason:'Verified external refund',amount:149000,reference:'DOKU-REF-FIXTURE'};
 await call(path,body,web,403);await call(path,{...body,reference:''},admin,400);await call(path,{...body,amount:5000},admin,409);
 assert.equal(raw.prepare('SELECT status FROM entitlements').get().status,'unactivated');
 await call(path,body,admin);await call(path,body,admin);await notify(id);
 assert.equal(raw.prepare('SELECT status FROM entitlements').get().status,'refunded');
 assert.equal(count(env.DB,'refund_history'),1);assert.equal(count(env.DB,'email_outbox',"template='refund'"),1);
 assert.equal((await pricing(env)).sold,1);
});

test('owner grants through end of WIB date, extends and revokes without consuming a trial or stock',async t=>{
 const {call,login,env,raw}=setup(t),web=await login(false),desktop=await login();
 const {account_id:id}= (await call('activate',{device},desktop)).data;
 await call('trial/start',{project},desktop);
 const admin={...web,'x-kembar-admin':env.ADMIN_TOKEN};
 const change={confirm:true,reason:'Creator pilot',end_date:'2099-02-28'};
 const path='admin/accounts/'+id+'/';
 await call(path+'grant',change,web,403);
 await call(path+'grant',change,{...desktop,'x-kembar-admin':env.ADMIN_TOKEN},403);
 await call('admin/accounts/missing/grant',change,admin,409);
 for(const invalid of [{confirm:false},{reason:' '},{end_date:'2099-02-29'},{end_date:'2000-01-01'}])
   await call(path+'grant',{...change,...invalid},admin,400);
 assert.equal(count(env.DB,'audit_logs'),0);
 await call(path+'grant',change,admin);
 await call(path+'grant',change,admin,409);
 const s=(await call('activate',{device},desktop)).data;
 assert.equal(s.account_id,(await call('me',null,web)).data.account_id);
 assert.equal(s.source,'early_access');assert.equal(s.status,'active');
 assert.equal(s.expires_at,'2099-02-28T17:00:00.000Z');
 assert.equal(s.trial,'trial_running');assert.equal(s.can_create_project,true);
 const {issued,until}=JSON.parse(s.proof.payload);
 assert.equal(until-issued,day,'early proof must end in 24 hours');assert.equal(Date.parse(s.offline_until),until);
 assert.equal((await call('access',null,web)).data.offline_hours,24);
 await call(path+'extend',change,admin,409);
 await call(path+'extend',{...change,end_date:'2099-03-01'},admin);
 assert.equal((await call('access',null,web)).data.expires_at,'2099-03-01T17:00:00.000Z');
 const second=await login(),third=await login(),other='d'.repeat(40);
 await call('activate',{device:other},second);
 const denied=await call('activate',{device:'e'.repeat(40)},third,409);
 assert.equal(denied.data.can_export,false);assert.ok(!denied.data.proof);
 await call('devices/'+other,null,web,200,'DELETE');
 assert.ok((await call('activate',{device:'e'.repeat(40)},third)).data.proof);
 await call(path+'revoke',change,admin);
 await call(path+'revoke',change,admin,409);
 const back=(await call('activate',{device},desktop)).data;
 assert.equal(back.status,'trial_running');assert.equal(back.project,project);assert.equal(back.can_create_project,false);
 assert.ok(!back.proof);assert.equal(back.source,'trial');
 assert.equal(count(env.DB,'audit_logs'),3);assert.equal(count(env.DB,'early_access_history'),3);
 for(const table of ['orders','reservations','entitlements'])assert.equal(count(env.DB,table),0);
 assert.deepEqual((await call('admin/overview',null,admin)).data.money,[]);
});
test('early access allows first purchase, survives pending and yields to paid exactly once',async t=>{
 const {call,login,env,raw,purchase,notify}=setup(t),web=await login(false),desktop=await login();
 const admin={...web,'x-kembar-admin':env.ADMIN_TOKEN},id=(await call('me',null,web)).data.account_id;
 const path='admin/accounts/'+id+'/',change={confirm:true,reason:'Invite',end_date:'2099-03-01'};
 await call('activate',{device},desktop);await call('trial/start',{project},desktop);await call('trial/complete',{project},desktop);
 await call(path+'grant',change,admin);
 const near=new Date(Date.now()+60000).toISOString();
 raw.prepare('UPDATE early_access SET expires_at=?').run(near);
 assert.equal((await call('activate',{device},desktop)).data.offline_until,near);
 raw.exec("UPDATE early_access SET expires_at='2001-01-01T00:00:00.000Z'");
 const expired=(await call('activate',{device},desktop)).data;
 assert.equal(expired.status,'trial_used');assert.equal(expired.can_export,false);assert.ok(!expired.proof);
 await call(path+'grant',change,admin);
 await call('admin/batches/1/open',change,admin);
 assert.equal((await call('quote',null,web)).data.kind,'purchase');
 const {order_id}=await purchase(web);await notify(order_id,'PENDING');
 assert.equal((await call('access',null,web)).data.source,'early_access');
 await notify(order_id);await notify(order_id);
 assert.equal((await call('access',null,web)).data.status,'unactivated');
 const s=(await call('activate',{device},desktop)).data;
 assert.equal(s.source,'paid');assert.equal(s.offline_hours,168);assert.equal(s.trial_used,true);
 assert.equal(Date.parse(s.expires_at)-Date.parse(s.activated_at),365*day);
 await call(path+'revoke',change,admin);
 assert.equal((await call('activate',{device},desktop)).data.expires_at,s.expires_at);
 assert.equal(count(env.DB,'reservations',"state='sold'"),1);assert.equal(count(env.DB,'entitlements'),1);
 assert.equal(count(env.DB,'email_outbox',"template='paid'"),1);
});
test('batch quota respects held and sold seats and regular remains unlimited',async t=>{
 const {call,login,env,purchase}=setup(t),web=await login(false),admin={...web,'x-kembar-admin':env.ADMIN_TOKEN};
 const body={confirm:true,reason:'Pilot',capacity:1};
 await call('admin/batches/1/capacity',body,admin);await call('admin/batches/1/open',body,admin);
 await purchase(web);assert.equal((await pricing(env)).available,0);
 await call('admin/batches/1/capacity',{...body,capacity:0},admin,400);
 await call('admin/batches/11/capacity',body,admin,409);
});
test('dashboard handoff is one-time, read only and separate from owner and payment cookies', async t=>{
 const {call,login,env,raw,purchase}=setup(t),web=await login(false),desktop=await login();
 const admin={...web,'x-kembar-admin':env.ADMIN_TOKEN};
 await call('admin/batches/1/open',{confirm:true,reason:'fixture'},admin);
 const order=await purchase(web);
 await call('dashboard/session',{},web,403);
 const link=async()=>(await call('dashboard/session',{},desktop)).data.url.split('#session=')[1];
 const session=await link();
 await call('checkout/exchange',{session},{},401);
 const {cookie}=await call('dashboard/exchange',{session});
 const h={cookie,'x-kembar-dashboard':'1','x-kembar-admin':env.ADMIN_TOKEN};
 await call('dashboard/exchange',{session},{},401);
 assert.equal((await call('access',null,h)).data.email,email);
 assert.equal((await call('orders',null,h)).data.length,1);
 assert.equal((await call('orders/'+order.order_id,null,h)).data.redirect_url,undefined);
 await call('admin/accounts',null,h,403);await call('devices/'+device,null,h,403,'DELETE');
 await call('checkout',{},h,403);await call('auth/refresh',{},h,403);
 await call('auth/logout',{},h);await call('access',null,h,401);await call('me',null,web);
 const expired=await link();raw.exec('UPDATE dashboard_links SET expires=0');
 await call('dashboard/exchange',{session:expired},{},401);
 const removed=await link();await call('auth/logout',{},desktop);
 await call('dashboard/exchange',{session:removed},{},401);
});
test('staging Resend sender, fail closed without credentials and retry only for allowed recipients',async t=>{
 const {call,env,mail,raw}=setup(t);
 Object.assign(env,{BILLING_ENV:'staging',MAIL_DOMAIN:'mail-staging.kembar.web.id',STAGING_EMAILS:email});
 for(const key of ['RESEND_API_KEY','OTP_SECRET']){
  const value=env[key];
  delete env[key];
  const {data}=await call('auth/request-otp',{email},{},503);
  assert.equal(data.error,'otp_unavailable');
  env[key]=value;
 }
 assert.equal(mail.length,0);
 assert.equal(count(env.DB,'otp_challenges'),0);
 assert.equal(count(env.DB,'email_outbox'),0);
 env.failMail=true;
 const {data}=await call('auth/request-otp',{email});
 assert.deepEqual(data,{expires_in:600,resend_in:60});
 assert.equal(mail.length,1);
 assert.equal(mail[0].from,'Kembar <login@mail-staging.kembar.web.id>');
 assert.deepEqual(mail[0].to,[email]);
 assert.match(mail[0].text,/\b[0-9]{6}\b/);
 raw.exec('UPDATE email_outbox SET due=0');
 env.failMail=false;
 env.STAGING_EMAILS='';
 await deliver(env);
 assert.equal(mail.length,1,'closing staging must stop queued OTP retries');
 assert.equal(count(env.DB,'email_outbox','sent IS NULL AND attempts=1'),1);
 env.STAGING_EMAILS=email;
 await deliver(env);
 assert.deepEqual(mail,[mail[0],mail[0]]);
 assert.equal(count(env.DB,'email_outbox','sent IS NOT NULL AND attempts=2'),1);
});
test('closed staging denies OTP, queued emails and previous desktop, web and checkout sessions',async t=>{
 const {call,login,env,mail,raw}=setup(t);
 const web=await login(false),desktop=await login();
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const session=(await call('checkout/session',{},desktop)).data.url.split('#session=')[1];
 const {cookie}=await call('checkout/exchange',{session});
 Object.assign(env,{BILLING_ENV:'staging',STAGING_EMAILS:'',CHECKOUT_DISABLED:'true',SALES_PAUSED:'true'});
 const sent=mail.length;
 await call('auth/request-otp',{email},{},403);
 await call('auth/verify-otp',{email,code:'123456'},{},403);
 await call('access',null,web,403);
 await call('activate',{device},desktop,403);
 await call('checkout/context',null,{cookie,'x-kembar-checkout':'1'},403);
 raw.exec("INSERT INTO email_outbox(id,email,template,due) VALUES('queued','tester@example.org','welcome',0)");
 await deliver(env);assert.equal(mail.length,sent);
 env.STAGING_EMAILS='  TESTER@example.org ';
 await call('me',null,web);
 await call('auth/request-otp',{email:'else@example.org'},{},403);
 await call('quote',null,web,503);
 assert.equal((await pricing(env)).can_buy,false);
});
test('another verified account cannot read or act on a different order or administer grants', async t=>{
 const {call,env,login,mail,raw,purchase}=setup(t),web=await login(false);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const {order_id}=await purchase(web),other='other@example.org';
 await call('auth/request-otp',{email:other});
 const code=mail.findLast(m=>m.subject.includes('Kode')).text.match(/\d{6}/)[0];
 const {cookie}=await call('auth/verify-otp',{email:other,code});
 const h={cookie,'x-kembar-admin':env.ADMIN_TOKEN};
 assert.deepEqual((await call('orders',null,h)).data,[],'orders must be scoped to the signed-in account');
 await call('orders/'+order_id,null,h,404);
 await call('checkout/change-method',{order_id},h,409);
 await call('admin/accounts',null,h,403);
 const id=(await call('me',null,web)).data.account_id;
 await call('admin/accounts/'+id+'/grant',{reason:'no',confirm:true,end_date:'2099-01-01'},h,403);
 assert.equal(count(env.DB,'early_access'),0);
 assert.equal((await call('orders/'+order_id,null,web)).data.status,'pending');
});
test('admin snapshot isolates grants and devices, rejects unverified targets and retains twenty results',async t=>{
 const {call,env,login,raw}=setup(t),web=await login(false);
 const h={...web,'x-kembar-admin':env.ADMIN_TOKEN};
 const add=raw.prepare('INSERT INTO accounts VALUES(?,?,?)');
 for(let n=1;n<=20;n++)add.run('a'+n,'a'+n+'@example.org','2026-12-01T00:00:00.000Z');
 add.run('blank','unverified@example.org','');
 const change={confirm:true,reason:'Pilot',end_date:'2099-01-01'};
 await call('admin/accounts/blank/grant',change,h,409);
 await call('admin/accounts/a1/grant',change,h);
 raw.exec("INSERT INTO devices VALUES('a1','fixture','Laptop','2026')");
 const users=(await call('admin/accounts?q=a',null,h)).data;
 assert.equal(users.length,20);
 const matching=(await call('admin/accounts?q=a1%40example.org',null,h)).data;
 assert.equal(matching.length,1);assert.equal(matching[0].source,'early_access');
 assert.equal(matching[0].devices[0].name,'Laptop');
 for(const u of users.filter(u=>u.account_id!=='a1')){
   assert.equal(u.source,'trial');assert.deepEqual(u.devices,[]);
 }
 assert.equal(count(env.DB,'audit_logs'),1);
});
test('an active grant cannot be shortened, and the exact expiry restores unused trial',async t=>{
 const {call,env,login,raw}=setup(t),web=await login(false),desktop=await login();
 const h={...web,'x-kembar-admin':env.ADMIN_TOKEN};
 const id=(await call('me',null,web)).data.account_id,path='admin/accounts/'+id+'/';
 const body={confirm:true,reason:'Expiry test',end_date:'2098-05-05'};
 await call(path+'grant',body,h);
 await call(path+'extend',{...body,end_date:'2098-05-04'},h,409);
 const end=Date.parse('2098-05-05T17:00:00.000Z');
 raw.exec('UPDATE sessions SET expires=4900000000000');
 t.mock.timers.enable({apis:['Date'],now:end-1});
 const prior=(await call('activate',{device},desktop)).data;
 assert.equal(prior.source,'early_access');assert.equal(JSON.parse(prior.proof.payload).until,end);
 t.mock.timers.tick(1);
 const s=(await call('activate',{device},desktop)).data;
 assert.equal(s.status,'trial_available');assert.equal(s.can_create_project,true);
 assert.equal(s.offline_until,null);assert.equal(s.proof,undefined);
 await call('trial/start',{project},desktop);
});
test('admin capacity cannot undercut reserved seats',async t=>{
 const {env,call,login,purchase,raw}=setup(t),web=await login(false),admin={...web,'x-kembar-admin':env.ADMIN_TOKEN};
 const body={reason:'test',confirm:true,capacity:1};
 raw.exec("UPDATE pricing_batches SET opened=1 WHERE id=1");
 await purchase(web);
 raw.exec("INSERT INTO accounts VALUES('second','second@example.org','2026')");
 await reserve(env,{id:'second',email:'second@example.org'},{amount:149000,kind:'purchase',batch:1,method:'VIRTUAL_ACCOUNT_BCA'});
 await call('admin/batches/1/capacity',body,admin,409);
 assert.equal((await pricing(env)).capacity,10);
 assert.equal((await pricing(env)).reserved,2);
 assert.equal(count(env.DB,'audit_logs'),0);
});

test('only the configured verified owner has unlimited editing, without changing trial or billing',async t=>{
 const {env,call,login,raw}=setup(t),desktop=await login();
 await call('activate',{device},desktop);
 await call('trial/start',{project},desktop);
 await call('trial/complete',{project},desktop);
 env.ADMIN_UNLIMITED='true';
 const active=(await call('activate',{device},desktop)).data;
 assert.equal(active.source,'admin');assert.equal(active.status,'active');
 assert.ok(active.can_export&&active.can_use_ai&&active.can_create_project&&active.trial_used);
 assert.equal(active.expires_at,undefined);assert.ok(active.proof);
 assert.equal((await call('access',null,desktop)).data.can_export,true);
 await call('trial/start',{project},desktop,409);
 await call('activate',{device:'b'.repeat(40)},await login());
 const denied=await call('activate',{device:'c'.repeat(40)},await login(),409);
 assert.equal(denied.data.can_export,false);
 assert.equal(count(env.DB,'orders'),0);assert.equal(count(env.DB,'entitlements'),0);
 assert.equal(raw.prepare('SELECT count(completed) n FROM trials').get().n,1);
 env.ADMIN_EMAIL='someone-else@example.org';
 assert.equal((await call('access',null,desktop)).data.status,'trial_used');
 env.ADMIN_EMAIL=email;delete env.ADMIN_UNLIMITED;
 assert.equal((await call('access',null,desktop)).data.can_export,false);
});
test('reject alias registration before OTP, preserve dots on independent domains',async t=>{
 const {call,mail,env}=setup(t);
 for(const address of ['test+tag@example.org','TE.ST@gmail.com','test+1@GMAIL.COM','test@googlemail.com','te.st@gmail.com.']){
  for(const path of ['auth/request-otp','auth/verify-otp']){
   const result=await call(path,{email:address,code:'unused'}, {},400);
   assert.equal(result.data.error,'email_alias');
  }
 }
 assert.equal(mail.length,0);assert.equal(count(env.DB,'otp_challenges'),0);
 await call('auth/request-otp',{email:'Test.Name@company.example'});
 await call('auth/request-otp',{email:'Test@Gmail.com'});
 assert.equal(mail.length,2);
});

test('an alias session created before the policy cannot reopen',async t=>{
 const {raw,env,call,login}=setup(t),desktop=await login();
 env.ADMIN_UNLIMITED='true';
 raw.prepare('UPDATE accounts SET email=? WHERE email=?').run('other+tag@example.org',email);
 assert.equal((await call('access',null,desktop,403)).data.error,'email_alias');
});

for (const [http,body,definitive] of [
 [400,{message:'Invoice number already exists'},false],
 [422,{message:'invalid payment method',response:{}},false],
 [400,null,false],
 [422,{message:'channel inactive'},true],
 [503,{message:'channel inactive'},false],
]) test('ambiguous checkout HTTP '+http+' '+JSON.stringify(body)+' cannot silently free an invoice',async t=>{
 const {env,raw,login,call}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),q=(await call('quote',null,web)).data;
 let calls=0;
 globalThis.fetch.mock.mockImplementation(async()=>{
   calls++;
   return body===null?new Response('<html>error</html>',{status:http}):Response.json(body,{status:http});
 });
 const payload={...q,method:q.methods[0].code};
 const {data}=await call('checkout',payload,web,502);
 const order=(await call('orders/'+data.order_id,null,web)).data;
 assert.equal(order.status,definitive?'failed':'reconciliation_required','only an explicit rejection may release the order');
 assert.equal((await pricing(env)).reserved,definitive?0:1);
 assert.equal(order.redirect_url,null);
 assert.equal(count(env.DB,'entitlements'),0);
 if(!definitive)await call('checkout',payload,web,409);
 assert.equal(calls,1);
 assert.equal(raw.prepare('SELECT last_check FROM orders').get().last_check,'checkout_http_'+http);
 assert.equal(data.error,'gateway_error');
});

test('unverified status 404 records only an HTTP code and holds the invoice',async t=>{
 const {env,raw,login,purchase,call}=setup(t);
 raw.exec('UPDATE pricing_batches SET opened=1 WHERE id=1');
 const web=await login(false),order=await purchase(web);
 raw.prepare('UPDATE orders SET created_at=?,deadline=?').run(new Date(Date.now()-1800000).toISOString(),new Date(Date.now()-120000).toISOString());
 globalThis.fetch.mock.mockImplementation(async()=>Response.json({error:'not found',extra:'private details'},{status:404}));
 await sweep(env);
 const row=raw.prepare('SELECT * FROM orders').get();
 assert.equal(row.last_check,'unverified_http_404','distinguish an unsigned not-found response from an expiry');
 assert.equal(row.status,'reconciliation_required');
 assert.equal((await pricing(env)).reserved,1);
 assert.equal(count(env.DB,'payment_checks'),0);
 assert.equal(count(env.DB,'entitlements'),0);
 assert.equal(count(env.DB,'billing_alerts'),0);
 assert.equal((await call('orders/'+order.order_id,null,web)).data.action,'wait');
});
