import worker from './worker.js';
function bindings(env){
 const owner=typeof env.STAGING_TESTER==='string' && env.STAGING_TESTER===env.ADMIN_EMAIL && /^[a-z0-9]+@gmail[.]com$/.test(env.STAGING_TESTER) ? env.STAGING_TESTER : '';
 const buyer=owner && typeof env.STAGING_BUYER==='string' && /^[a-z0-9]+@gmail[.]com$/.test(env.STAGING_BUYER)
  && env.STAGING_BUYER!==owner ? env.STAGING_BUYER : '';
 return {...env,STAGING_EMAILS:[owner,buyer].filter(Boolean).join(','),ADMIN_UNLIMITED:owner?'true':'false'};
}
export default {fetch(request,env,ctx){return worker.fetch(request,bindings(env),ctx)},
 scheduled(event,env){return worker.scheduled(event,bindings(env))}};
