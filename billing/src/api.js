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
    const user=await authenticate(args);
    if(user instanceof Response)return user;
    const state=await rights(args,user)||await trial(args,user); if(state)return state;
    fail(404,'not_found');
  }catch(e){return e.status?reply({error:e.message},e.status):reply({error:'service_error'},503)}
}
