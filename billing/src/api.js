import {measure} from './lifecycle.js';
import {releases,download} from './releases.js';
import {access} from './access.js';
import {admin} from './admin.js';
import {orders} from './payment.js';
import {pricing,bridge,quote} from './pricing.js';
import {rights,trial} from "./access.js";
import {authenticate,fail} from './accounts.js';
export async function api(request,env,origin,ctx){
  const headers={'cache-control':'no-store','vary':'Origin',...(origin?{'access-control-allow-origin':origin,'access-control-allow-credentials':'true'}:{})};
  const reply=(data,status=200,extra={})=>Response.json(data,{status,headers:{...headers,...extra}});
  try{
    if(request.headers.has('origin')&&!origin)fail(403,'origin');
    const url=new URL(request.url),route=request.method+' '+url.pathname;
    const body=request.method==='POST'?await request.json().catch(()=>null):{};
    if(!body||typeof body!=='object')fail(400,'invalid_json');
    const args={request,env,body,route,url,reply,ctx};
    if(route==='POST /v1/measure')return await measure(args);
    if(route==='GET /v1/releases')return reply(await releases(env));
    if(route.startsWith('GET /v1/download/'))return await download(env,url.pathname.split('/').pop());
    if(route==='GET /v1/pricing')return reply(await pricing(env));
    if(route==='POST /v1/checkout/exchange')return await bridge(args);
    const user=await authenticate(args);
    if(user instanceof Response)return user;
    if(route==='GET /v1/updates'){
      const state=await access(env,user);
      if(state.status!=='active'||!state.can_export)fail(403,'license_required');
      return reply(await releases(env));
    }
    if(url.pathname.startsWith('/v1/admin/'))return await admin(args,user);
    const state=await rights(args,user)||await trial(args,user); if(state)return state;
    if(route==='GET /v1/quote')return reply(await quote(env,user));
    if(route==='POST /v1/checkout/session')return await bridge(args,user);
    const order=await orders(args,user); if(order)return order;
    fail(404,'not_found');
  }catch(e){return e.status?reply({error:e.message},e.status):reply({error:'service_error'},503)}
}
