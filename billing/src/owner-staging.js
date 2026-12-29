import worker from './worker.js';
function bindings(env){
 const owner=typeof env.STAGING_TESTER==='string' && env.STAGING_TESTER===env.ADMIN_EMAIL && /^[a-z0-9]+@gmail[.]com$/.test(env.STAGING_TESTER) ? env.STAGING_TESTER : '';
 return {...env,STAGING_EMAILS:owner,ADMIN_UNLIMITED:owner?'true':'false'};
}
export default {fetch(request,env,ctx){return worker.fetch(request,bindings(env),ctx)},
 scheduled(event,env){return worker.scheduled(event,bindings(env))}};
