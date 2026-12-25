import {fail} from './accounts.js';
export async function releases(env){
  if(!env.INSTALLERS)return [];
  const manifest=await env.INSTALLERS.get('public/releases.json');
  if(!manifest)return [];
  const versions=await manifest.json(),result=[];
  for(const item of versions){
    const {file,version,platform,sha256,released,requirements,size,checks}=item;
    if(!['macos','windows'].includes(platform)||!/^\d+\.\d+\.\d+$/.test(version)||!file?.startsWith('Kembar-'+version+'-')||!/^Kembar-[\w.-]+\.(exe|msi|dmg|zip)$/.test(file)||!/^\w{64}$/.test(sha256)||!/^[a-f0-9]+$/.test(sha256)||!Date.parse(released)||!requirements||!Number.isSafeInteger(size)||size<=0)continue;
    const required=['signed','cleanInstall','redistribution','onboarding','export','payment','reviewed',platform==='macos'?'notarized':'windowsHardware'];
    if(!required.every(key=>checks?.[key]===true))continue;
    const meta=await env.INSTALLERS.head('public/'+file);
    if(meta?.size===size&&meta.customMetadata?.sha256===sha256)result.push({file,version,platform,sha256,released,requirements,size});
  }
  return result;
}
export async function download(env,name){
  const file=(await releases(env)).find(v=>v.file===name);
  if(!file)fail(404,'not_available');
  const object=await env.INSTALLERS.get('public/'+file.file);
  if(!object||object.size!==file.size||object.customMetadata?.sha256!==file.sha256)fail(404,'not_available');
  return new Response(object.body,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+file.file+'"','Content-Length':String(file.size),'X-Checksum-Sha256':file.sha256}});
}
