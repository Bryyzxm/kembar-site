import {sql,rows,day,fail} from './accounts.js';
export const devices=(env,id)=>rows(env,'SELECT id,name,last_seen FROM devices WHERE account_id=? ORDER BY last_seen DESC',id);
export function disconnect(env,id,device){
  return [sql(env,'DELETE FROM devices WHERE account_id=? AND id=?',id,device),sql(env,"DELETE FROM sessions WHERE kind='desktop' AND account_id=? AND device=?",id,device)];
}
export async function access(env,user){
  const id=user.id, now=new Date().toISOString();
  const current=await sql(env,'SELECT e.*,o.paid_at FROM entitlements e JOIN orders o USING(order_id) WHERE e.account_id=?',id).first();
  // Keep legacy validation tied to the original row, including future revocations.
  const old=await sql(env,`SELECT l.plan,l.status,l.expires_at,l.created_at activated_at,o.paid_at,o.currency,o.amount_minor amount FROM licenses l JOIN orders o USING(order_id) WHERE o.account_id=? AND lower(l.email)=? ORDER BY l.status='active' DESC,l.expires_at IS NULL DESC,l.expires_at DESC LIMIT 1`,id,user.email).first();
  const live=x=>x?.status==='active'&&(!x.expires_at||x.expires_at>now);
  const e=live(old)&&(!live(current)||!old.expires_at||old.expires_at>current.expires_at)?old:current||old;
  const trial=await sql(env,'SELECT project,started,completed,installation FROM trials WHERE account_id=?',id).first();
  const list=await devices(env,id);
  const trialState=trial?.completed?'trial_used':trial?'trial_running':'trial_available';
  const status=e?(e.status==='active'&&!live(e)?'expired':e.status):trialState;
  const allowed=(live(e)&&(user.kind==='web'||list.some(d=>d.id===user.device)))||(!e&&!trial?.completed&&(user.kind==='web'||!trial||trial.installation===user.device));
  const special=!!(e?.remaining&&e.status!=='refunded'&&e.status!=='revoked'&&(!e.expires_at||Date.parse(e.expires_at)+30*day>=Date.now()));
  const regular=await sql(env,'SELECT idr,usd FROM pricing_batches WHERE id=11').first();
  const currency=e?.currency||'IDR';
  return {account_id:id,email:user.email,plan:e?.plan||(e?e.batch<=10?'founding_creator':'regular':'trial'),status,batch:e?.batch,paid_at:e?.paid_at,activated_at:e?.activated_at,expires_at:e?.expires_at,
    trial:trialState,trial_used:!!trial?.completed,project:trial?.project,can_create_project:allowed&&(!!e||!trial),can_use_ai:allowed,can_export:allowed,devices:list,devices_used:list.length,devices_limit:2,
    renewal:e&&{amount:special?e.amount:currency==='USD'?regular.usd:regular.idr,currency,founding_renewals_remaining:Number(special)}};
}
export async function rights({route,env,body,reply,url},user){
  const id=user.id;
  if(route==='GET /v1/devices')return reply(await devices(env,id));
  if(/^DELETE \/v1\/devices\/[\w-]+$/.test(route)){
    await env.DB.batch(disconnect(env,id,url.pathname.split('/').pop()));
    return reply({ok:true});
  }
  if(route==='POST /v1/activate'){
    const device=body.device;
    if(user.kind!=='desktop'||!/^[\w-]{16,80}$/.test(device||'')||(user.device&&user.device!==device))fail(403,'device_invalid');
    const now=Date.now(),ts=new Date(now).toISOString();
    const before=await access(env,user);
    const paid=['active','unactivated','expired'].includes(before.status);
    const [claim]=await env.DB.batch([
      sql(env,`UPDATE sessions SET device=? WHERE digest=? AND (device IS NULL OR device=?) RETURNING device`,device,user.digest,device),
      sql(env,`INSERT INTO devices SELECT account_id,device,?,? FROM sessions WHERE digest=? AND device=? AND ?=1 AND (SELECT count(*) FROM devices WHERE account_id=? AND id!=?)<2 ON CONFLICT(account_id,id) DO UPDATE SET last_seen=excluded.last_seen,name=excluded.name`,String(body.name||'Kembar').slice(0,60),ts,user.digest,device,Number(paid),id,device),
      sql(env,`UPDATE entitlements SET status='active',activated_at=?,expires_at=? WHERE account_id=? AND status='unactivated' AND activated_at IS NULL AND EXISTS(SELECT 1 FROM devices WHERE account_id=? AND id=?)`,ts,new Date(now+365*day).toISOString(),id,id,device),
      sql(env,`INSERT OR IGNORE INTO email_outbox(id,email,template,due) SELECT 'active-'||order_id,?,'active',? FROM entitlements WHERE account_id=? AND status='active'`,user.email,now,id)]);
    if(!claim.results.length)fail(401,'login_required');
    user.device=device;
    const state=await access(env,user);
    if(paid&&!state.devices.some(d=>d.id===device))return reply({...state,error:'device_limit'},409);
    const last=await sql(env,"SELECT order_id,status,created_at FROM orders WHERE account_id=? AND kind!='legacy' ORDER BY created_at DESC LIMIT 1",id).first();
    return reply(await proof(env,{...state,current:device,last_order:last}));
  }
  if(route==='GET /v1/access')return reply(await access(env,user));
}

export async function trial({env,route,body,reply},user){
  if(!['POST /v1/trial/start','POST /v1/trial/complete'].includes(route))return;
  if(user.kind!=='desktop'||!user.device||!/^[a-f0-9]{32}$/.test(body.project||''))fail(403,'invalid_project');
  const {id,device}=user, ts=new Date().toISOString();
  if(route.endsWith('start')){
    if(!(await access(env,user)).status.startsWith('trial_'))fail(409,'trial_unavailable');
    await sql(env,`INSERT OR IGNORE INTO trials SELECT ?,?,?,?,NULL WHERE NOT EXISTS(SELECT 1 FROM entitlements WHERE account_id=?)`,id,body.project,device,ts,id).run();
    if(!await sql(env,'SELECT 1 FROM trials WHERE account_id=? AND project=? AND installation=? AND completed IS NULL',id,body.project,device).first())fail(409,'trial_locked');
  }else{
    const result=await sql(env,`UPDATE trials SET completed=COALESCE(completed,?) WHERE account_id=? AND project=? AND installation=? RETURNING completed`,ts,id,body.project,device).first();
    if(!result)fail(409,'invalid_project');
  }
  return reply(await access(env,user));
}

async function proof(env,state){
  if(!env.ACCESS_SIGNING_KEY||state.status!=='active'||!state.can_export)return state;
  const issued=Date.now(),until=Math.min(issued+7*day,Date.parse(state.expires_at)||Infinity);
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(env.ACCESS_SIGNING_KEY),c=>c.charCodeAt(0)),'Ed25519',false,['sign']);
  const payload=JSON.stringify({state,issued,until});
  const sig=await crypto.subtle.sign('Ed25519',key,new TextEncoder().encode(payload));
  return {...state,proof:{payload,signature:btoa(String.fromCharCode(...new Uint8Array(sig)))}};
}
