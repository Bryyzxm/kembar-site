import billing from './index.js';
import {ready} from './environment.js';
export default {
  async scheduled(event,env){
    if(!await ready(env))throw Error('billing environment mismatch');
    return billing.scheduled(event,env);
  },
  async fetch(request,env,ctx){
    if(!await ready(env,new URL(request.url)))return Response.json({error:'environment'},{status:503});
    const url=new URL(request.url);
    if(url.hostname.startsWith('download')&&request.method!=='GET'&&request.method!=='OPTIONS')return new Response(null,{status:405});
    return billing.fetch(request,env,ctx);
  }
};
