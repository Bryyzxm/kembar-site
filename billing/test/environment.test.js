import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import {makeD1} from './helpers/d1.js';
for(const name of ['production','staging','local'])test(name+' environment rejects a crossed host, D1 or webhook',async()=>{
 const prod=name==='production',local=name==='local';
 const SITE=local?'http://127.0.0.1:8779':prod?'https://kembar.web.id':'https://staging.kembar.web.id';
 const api=local?'http://127.0.0.1:8789':prod?'https://api.kembar.web.id':'https://api-staging.kembar.web.id';
 const env={DB:makeD1(),BILLING_ENV:name,SITE,ALLOWED_ORIGIN:SITE,DOKU_IS_PRODUCTION:String(prod),POLAR_ENVIRONMENT:prod?'production':'sandbox',
  MAIL_DOMAIN:prod?'mail.kembar.web.id':'mail-staging.kembar.web.id',DOKU_NOTIFICATION_URL:api+'/webhook/doku',CHECKOUT_DISABLED:'true'};
 const request=async(overrides={},origin=api)=>worker.fetch(new Request(origin+'/health'),{...env,...overrides});
 assert.equal((await request()).status,503);
 env.DB.raw.prepare('INSERT INTO billing_environment VALUES(1,?)').run(name);
 assert.equal((await request()).status,200);
 assert.equal((await request({},'https://wrong.example.org')).status,503);
 assert.equal((await request({DOKU_IS_PRODUCTION:String(!prod)})).status,503);
 assert.equal((await request(local?{DOKU_CLIENT_ID:'real'}:{DOKU_NOTIFICATION_URL:api+'/wrong'})).status,503);
 // Verify the scheduled entrypoint, including retries against the same database.
 const now=Date.now();
 const insert=env.DB.raw.prepare('INSERT INTO initiatives(id,expires) VALUES(?,?)');
 const remaining=()=>env.DB.raw.prepare('SELECT id FROM initiatives ORDER BY id').all().map(row=>row.id);
 insert.run('expired',now-1000);
 insert.run('future',now+3600000);
 await worker.scheduled({},env);
 await worker.scheduled({},env);
 assert.deepEqual(remaining(),['future'],'only expired initiatives should be removed');
 insert.run('protected',now-1000);
 env.DB.raw.prepare('UPDATE billing_environment SET name=?').run(prod?'staging':'production');
 assert.equal((await request()).status,503,'crossed database');
 await assert.rejects(worker.scheduled({},env),/environment mismatch/);
 assert.deepEqual(remaining(),['future','protected'],'a crossed database must remain untouched');
});

test('production keeps only the legacy Polar webhook on workers.dev and fails closed before R2',async t=>{
 const SITE='https://kembar.web.id',base='https://api.kembar.web.id';
 const legacy='https://kembar-billing.bryyzxm.workers.dev';
 const env={DB:makeD1(),SITE,ALLOWED_ORIGIN:SITE,BILLING_ENV:'production',DOKU_IS_PRODUCTION:'true',
   MAIL_DOMAIN:'mail.kembar.web.id',DOKU_NOTIFICATION_URL:base+'/webhook/doku',POLAR_ENVIRONMENT:'production',
   SALES_PAUSED:'true',CHECKOUT_DISABLED:'true',DOKU_PRODUCTION_VERIFIED:'',DOKU_PRIVATE_WAVE:''};
 t.after(()=>env.DB.raw.close());
 env.DB.raw.exec("INSERT INTO billing_environment VALUES(1,'production')");
 const {ready}=await import('../src/environment.js');
 assert.ok(await ready(env,new URL(legacy+'/webhook/polar')));
 for(const path of ['/v1/pricing','/v1/auth/request-otp','/webhook/doku','/api/checkout/polar']){
  assert.equal(await ready(env,new URL(legacy+path)),false);
 }
 const get=path=>worker.fetch(new Request(base+path),env);
 assert.equal((await (await get('/v1/pricing')).json()).can_buy,false);
 assert.deepEqual(await (await get('/v1/releases')).json(),[]);
 assert.equal((await get('/v1/quote')).status,401);
 assert.equal((await worker.fetch(new Request('https://download.kembar.web.id/v1/download/Kembar.zip'),env)).status,404);
 assert.equal((await worker.fetch(new Request(base+'/api/checkout/polar',{method:'POST'}),env)).status,410);
});
