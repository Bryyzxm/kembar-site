// The marker is provisioned separately in each D1 database. A wrong binding
// must fail before OTP delivery, webhook processing, cron or a payment request.
import {sql} from './accounts.js';
const environments={
 production:['https://kembar.web.id','https://api.kembar.web.id','https://download.kembar.web.id','mail.kembar.web.id'],
 staging:['https://staging.kembar.web.id','https://api-staging.kembar.web.id','https://download-staging.kembar.web.id','mail-staging.kembar.web.id'],
 local:['http://127.0.0.1:8779','http://127.0.0.1:8789',null,null]
};
export async function ready(env,url){
 const name=env.BILLING_ENV;
 if(!Object.hasOwn(environments,name))return false;
 const [site,api,download,mail]=environments[name];
 const legacyPolar = name==='production' && url?.origin==='https://kembar-billing.bryyzxm.workers.dev'
    && url.pathname==='/webhook/polar';
 if(url&&!legacyPolar&&url.origin!==api&&!(url.origin===download&&url.pathname.startsWith('/v1/download/')))return false;
 if(env.SITE!==site||env.ALLOWED_ORIGIN!==site||env.DOKU_IS_PRODUCTION!==String(name==='production')||
    env.POLAR_ENVIRONMENT!==(name==='production'?'production':'sandbox')||env.LEGACY_CHECKOUT)return false;
 if(name==='local'){
   if(env.RESEND_API_KEY||env.DOKU_CLIENT_ID||env.DOKU_SECRET_KEY||env.POLAR_ACCESS_TOKEN)return false;
 }else if(env.MAIL_DOMAIN!==mail||env.DOKU_NOTIFICATION_URL!==api+'/webhook/doku')return false;
 try{return !!await sql(env,'SELECT 1 FROM billing_environment WHERE name=?',name).first()}catch{return false}
}
