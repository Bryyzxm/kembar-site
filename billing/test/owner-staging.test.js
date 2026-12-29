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
