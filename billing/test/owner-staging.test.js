import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/owner-staging.js';
import {makeD1} from './helpers/d1.js';

test('owner staging only admits one exact address with both secrets set',async()=>{
 const SITE='https://staging.kembar.web.id',api='https://api-staging.kembar.web.id';
 const owner='testowner@gmail.com';
 const env={DB:makeD1(),BILLING_ENV:'staging',SITE,ALLOWED_ORIGIN:SITE,DOKU_IS_PRODUCTION:'false',
  MAIL_DOMAIN:'mail-staging.kembar.web.id',DOKU_NOTIFICATION_URL:api+'/webhook/doku',POLAR_ENVIRONMENT:'sandbox',
  ADMIN_EMAIL:owner,STAGING_EMAILS:owner};
 env.DB.raw.exec("INSERT INTO billing_environment VALUES(1,'staging')");
 for(const [tester,email,status] of [[undefined,owner,403],[owner+',other@gmail.com',owner,403],
  ['other@gmail.com',owner,403],[owner,'other@gmail.com',403],[owner,'testowner+trial@gmail.com',400],
  [owner,'test.owner@gmail.com',400],[owner,owner,503]]){
  const request=new Request(api+'/v1/auth/request-otp',{method:'POST',body:JSON.stringify({email})});
  const res=await worker.fetch(request,{...env,STAGING_TESTER:tester});
  assert.equal(res.status,status);
  if(status===503)assert.equal((await res.json()).error,'otp_unavailable');
 }
 assert.equal(env.DB.raw.prepare('SELECT count(*) n FROM otp_challenges').get().n,0);
});

test('one regular staging buyer can verify OTP without owner privileges, other accounts stay closed',async t=>{
 const SITE='https://staging.kembar.web.id',api='https://api-staging.kembar.web.id';
 const owner='owner@gmail.com',buyer='buyer@gmail.com';
 const env={DB:makeD1(),BILLING_ENV:'staging',SITE,ALLOWED_ORIGIN:SITE,DOKU_IS_PRODUCTION:'false',
  MAIL_DOMAIN:'mail-staging.kembar.web.id',DOKU_NOTIFICATION_URL:api+'/webhook/doku',POLAR_ENVIRONMENT:'sandbox',
  ADMIN_EMAIL:owner,ADMIN_TOKEN:'test',STAGING_TESTER:owner,STAGING_BUYER:buyer,OTP_SECRET:'fixture',
  RESEND_API_KEY:'fixture',SALES_PAUSED:'true',CHECKOUT_DISABLED:'true'};
 const db=env.DB.raw;
 db.exec("INSERT INTO billing_environment VALUES(1,'staging')");
 t.after(()=>db.close());
 let code;
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  assert.equal(url,'https://api.resend.com/emails');
  const msg=JSON.parse(options.body);
  assert.deepEqual(msg.to,[buyer]);
  code=msg.text.match(/\d{6}/)?.[0];
  return Response.json({ok:true});
 });
 const call=(path,body,headers={})=>worker.fetch(new Request(api+'/v1/'+path,{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,headers}),env);
 for(const bad of ['other@gmail.com',buyer+',other@gmail.com','',owner]){
  env.STAGING_BUYER=bad;
  assert.equal((await call('auth/request-otp',{email:buyer})).status,403);
 }
 env.STAGING_BUYER=buyer;
 assert.equal((await call('auth/request-otp',{email:buyer})).status,200);
 const login=await call('auth/verify-otp',{email:buyer,code});
 assert.equal(login.status,200);
 const headers={cookie:login.headers.get('set-cookie').split(';')[0],'x-kembar-admin':'test'};
 assert.equal((await (await call('access',null,headers)).json()).source,'trial');
 assert.equal((await call('admin/accounts',null,headers)).status,403);
 assert.equal((await call('quote',null,headers)).status,503);
 assert.equal((await (await call('pricing')).json()).can_buy,false);
 delete env.STAGING_BUYER;
 assert.equal((await call('access',null,headers)).status,403);
});

test('BNI rehearsal is confined to a verified staging buyer and a single approved order',async t=>{
 const {pricing,quote,reserve}=await import('../src/pricing.js');
 const method='VIRTUAL_ACCOUNT_BNI';
 const env={DB:makeD1(),BILLING_ENV:'staging',SALES_PAUSED:'true',DOKU_IS_PRODUCTION:'false',
  STAGING_BUYER:'buyer@gmail.com',ADMIN_EMAIL:'owner@gmail.com',STAGING_BNI_WAVE:'rc',
  DOKU_METHODS_15M:method,DOKU_CONTRACTS:JSON.stringify({[method]:{channel:method,kinds:['purchase'],
     fee:0,minutes:15,min:149000,max:149000,active:true,sandbox:'fixture'}})};
 const db=env.DB.raw;
 t.after(()=>db.close());
 db.exec(`INSERT INTO accounts VALUES ('b','buyer@gmail.com','2026'),('x','other@gmail.com','2026');
 INSERT INTO test_waves VALUES ('rc','2099-01-01',1,149000,'fixture');
 INSERT INTO test_grants VALUES ('rc','b','VIRTUAL_ACCOUNT_BNI','purchase',149000,0,0);`);
 const user={id:'b',email:env.STAGING_BUYER};
 assert.equal((await pricing(env)).can_buy,false);
 await assert.rejects(quote(env,{id:'x',email:'other@gmail.com'}), /sales_closed/);
 for(const overrides of [{CHECKOUT_DISABLED:'true'},{STAGING_BNI_WAVE:''},{ADMIN_EMAIL:user.email},{DOKU_IS_PRODUCTION:'true'}])
  await assert.rejects(quote({...env,...overrides},user),/sales_closed|checkout_disabled/);
 const q=await quote(env,user);
 assert.equal(q.private_test,true);
 assert.equal(q.amount,149000);
 assert.deepEqual(q.methods.map(x=>x.code),[method]);
 await reserve(env,user,{...q,method});
 await assert.rejects(reserve(env,user,{...q,method}),/test_account/);
 assert.equal(db.prepare('select count(*) n from reservations').get().n,0);
});
