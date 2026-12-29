import {sql,rows,day,fail,emailAlias} from './accounts.js';
export const devices=(env,id)=>rows(env,'SELECT id,name,last_seen FROM devices WHERE account_id=? ORDER BY last_seen DESC',id);
export function disconnect(env,id,device){
  return [sql(env,'DELETE FROM devices WHERE account_id=? AND id=?',id,device),sql(env,"DELETE FROM sessions WHERE kind='desktop' AND account_id=? AND device=?",id,device)];
}
export async function access(env,user){
  return (await accountStates(env,[user]))[0];
}

// Load all rows for a page of accounts in one D1 snapshot. Reuse the same
// entitlement precedence for desktop, dashboard, admin and checkout.
export async function accountStates(env,users){
  if(!users.length)return [];
  const ids=users.map(user=>user.id),marks=ids.map(()=>'?').join(',');
  const now=new Date().toISOString();
  const [paid,legacy,grants,trials,installed,prices]=await env.DB.batch([
    sql(env,`SELECT e.*,o.paid_at FROM entitlements e JOIN orders o USING(order_id) WHERE e.account_id IN (${marks})`,...ids),
    sql(env,`SELECT o.account_id,l.plan,l.status,l.expires_at,l.created_at activated_at,o.paid_at,o.currency,o.amount_minor amount
      FROM licenses l JOIN orders o USING(order_id) JOIN accounts a ON a.id=o.account_id
      WHERE o.account_id IN (${marks}) AND lower(l.email)=a.email
      ORDER BY l.status='active' DESC,l.expires_at IS NULL DESC,l.expires_at DESC`,...ids),
    sql(env,`SELECT account_id,expires_at FROM early_access WHERE account_id IN (${marks}) AND revoked_at IS NULL AND expires_at>?`,...ids,now),
    sql(env,`SELECT account_id,project,completed,installation FROM trials WHERE account_id IN (${marks})`,...ids),
    sql(env,`SELECT account_id,id,name,last_seen FROM devices WHERE account_id IN (${marks}) ORDER BY last_seen DESC`,...ids),
    sql(env,'SELECT idr,usd FROM pricing_batches WHERE id=11'),
  ]);
  // Only the verified account matching the server-side owner setting qualifies.
  const owner=env.ADMIN_UNLIMITED==='true'&&env.ADMIN_EMAIL&&!emailAlias(env.ADMIN_EMAIL)
    ? await sql(env,'SELECT id FROM accounts WHERE email=? AND verified_at IS NOT NULL',env.ADMIN_EMAIL).first()
    : null;
  return users.map(user=>{
    const mine=row=>row.account_id===user.id;
    const list=installed.results.filter(mine).map(({id,name,last_seen})=>({id,name,last_seen}));
    const state=resolveAccess(user,now,paid.results.find(mine),legacy.results.find(mine),grants.results.find(mine),
      trials.results.find(mine),list,prices.results[0]);
    if(!owner||owner.id!==user.id||user.email!==env.ADMIN_EMAIL)return state;
    const allowed=['web','dashboard'].includes(user.kind)||list.some(d=>d.id===user.device);
    return {...state,source:'admin',plan:'admin',status:'active',expires_at:undefined,
      can_create_project:allowed,can_use_ai:allowed,can_export:allowed,offline_hours:168,
      offline_until:allowed?new Date(Date.parse(now)+7*day).toISOString():null};
  });
}

function resolveAccess(user,now,current,old,grant,trial,list,regular){
  const id=user.id;
  const live=x=>x?.status==='active'&&(!x.expires_at||x.expires_at>now);
  const e=live(old)&&(!live(current)||!old.expires_at||old.expires_at>current.expires_at)?old:current||old;
  const early=!!grant&&!live(e)&&e?.status!=='unactivated';
  const source=early?'early_access':e?(e===old?'legacy':'paid'):'trial';
  const trialState=trial?.completed?'trial_used':trial?'trial_running':'trial_available';
  const status=early?'active':e?(e.status==='active'&&!live(e)?'expired':e.status):trialState;
  const browser=['web','dashboard'].includes(user.kind);
  const allowed=early||live(e)
    ? browser||list.some(d=>d.id===user.device)
    : !e&&!trial?.completed&&(browser||!trial||trial.installation===user.device);
  const special=!!(e?.remaining&&e.status!=='refunded'&&e.status!=='revoked'&&(!e.expires_at||Date.parse(e.expires_at)+30*day>=Date.now()));
  const currency=e?.currency||'IDR';
  const offline_hours=status==='active'?(early?24:168):0;
  const expires_at=early?grant.expires_at:e?.expires_at;
  return {account_id:id,email:user.email,source,early_access_until:grant?.expires_at,offline_hours,
    offline_until:offline_hours&&allowed?new Date(Math.min(Date.parse(now)+offline_hours*3600000,expires_at?Date.parse(expires_at):Infinity)).toISOString():null,
    plan:early?'early_access':e?.plan||(e?e.batch<=10?'founding_creator':'regular':'trial'),status,batch:early?undefined:e?.batch,paid_at:e?.paid_at,activated_at:early?undefined:e?.activated_at,expires_at,
    trial:trialState,trial_used:!!trial?.completed,project:trial?.project,can_create_project:allowed&&(early||!!e||!trial),can_use_ai:allowed,can_export:allowed,devices:list,devices_used:list.length,devices_limit:2,
    renewal:e&&{status:e.status==='active'&&!live(e)?'expired':e.status,expires_at:e.expires_at,batch:e.batch,amount:special?e.amount:currency==='USD'?regular.usd:regular.idr,currency,founding_renewals_remaining:Number(special)}};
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
    const full=['active','unactivated'].includes(before.status);
    const [claim]=await env.DB.batch([
      sql(env,`UPDATE sessions SET device=? WHERE digest=? AND (device IS NULL OR device=?) RETURNING device`,device,user.digest,device),
      sql(env,`INSERT INTO devices SELECT account_id,device,?,? FROM sessions WHERE digest=? AND device=? AND ?=1 AND (SELECT count(*) FROM devices WHERE account_id=? AND id!=?)<2 ON CONFLICT(account_id,id) DO UPDATE SET last_seen=excluded.last_seen,name=excluded.name`,String(body.name||'Kembar').slice(0,60),ts,user.digest,device,Number(full),id,device),
      sql(env,`UPDATE entitlements SET status='active',activated_at=?,expires_at=? WHERE account_id=? AND status='unactivated' AND activated_at IS NULL AND EXISTS(SELECT 1 FROM devices WHERE account_id=? AND id=?)`,ts,new Date(now+365*day).toISOString(),id,id,device),
      sql(env,`INSERT OR IGNORE INTO email_outbox(id,email,template,due) SELECT 'active-'||order_id,?,'active',? FROM entitlements WHERE account_id=? AND status='active'`,user.email,now,id)]);
    if(!claim.results.length)fail(401,'login_required');
    user.device=device;
    const state=await access(env,user);
    if(full&&!state.devices.some(d=>d.id===device))return reply({...state,error:'device_limit'},409);
    const last=await sql(env,"SELECT order_id,status,created_at,amount_idr,method,deadline,review_reason,test_wave IS NOT NULL private_test FROM orders WHERE account_id=? AND kind!='legacy' ORDER BY created_at DESC LIMIT 1",id).first();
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
    await sql(env,`INSERT OR IGNORE INTO trials SELECT ?,?,?,?,NULL WHERE NOT EXISTS(SELECT 1 FROM entitlements WHERE account_id=?)
      AND NOT EXISTS(SELECT 1 FROM early_access WHERE account_id=? AND revoked_at IS NULL AND expires_at>?)`,id,body.project,device,ts,id,id,ts).run();
    if(!await sql(env,'SELECT 1 FROM trials WHERE account_id=? AND project=? AND installation=? AND completed IS NULL',id,body.project,device).first())fail(409,'trial_locked');
  }else{
    const result=await sql(env,`UPDATE trials SET completed=COALESCE(completed,?) WHERE account_id=? AND project=? AND installation=? RETURNING completed`,ts,id,body.project,device).first();
    if(!result)fail(409,'invalid_project');
  }
  return reply(await access(env,user));
}

async function proof(env,state){
  if(!env.ACCESS_SIGNING_KEY||state.status!=='active'||!state.can_export)return state;
  const issued=Date.now(),until=Math.min(issued+state.offline_hours*3600000,state.expires_at?Date.parse(state.expires_at):Infinity);
  if(!(until>issued))fail(409,'sync_required');
  state.offline_until=new Date(until).toISOString();
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(env.ACCESS_SIGNING_KEY),c=>c.charCodeAt(0)),'Ed25519',false,['sign']);
  const payload=JSON.stringify({state,issued,until});
  const sig=await crypto.subtle.sign('Ed25519',key,new TextEncoder().encode(payload));
  return {...state,proof:{payload,signature:btoa(String.fromCharCode(...new Uint8Array(sig)))}};
}
