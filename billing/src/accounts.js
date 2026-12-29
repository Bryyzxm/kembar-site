import { timingSafeEqual } from './index.js';
const bytes = new TextEncoder();
export const day = 86400000;
export const uid = () => crypto.randomUUID();
export const fail = (status,error) => {throw Object.assign(new Error(error),{status})};
export const sql = (env,query,...params) => env.DB.prepare(query).bind(...params);
export const rows = async (...args) => (await sql(...args).all()).results;
export const hash = async value => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes.encode(value)))));
export const site = env => env.SITE || 'https://kembar.web.id';
const cookie = (value,seconds=2592000,name='__Host-kembar') => ({'Set-Cookie':`${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`});
async function code(env,nonce){
  if(!env.OTP_SECRET) fail(503,'otp_unavailable');
  const key=await crypto.subtle.importKey('raw',bytes.encode(env.OTP_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const data=await crypto.subtle.sign('HMAC',key,bytes.encode(nonce));
  return String(new DataView(data).getUint32(0)%1000000).padStart(6,'0');
}
const messages={welcome:'Selamat datang di Kembar. Coba satu video gratis dengan AI kamu sendiri.',paid:'Pembayaran berhasil. Login di aplikasi untuk mengaktifkan Kembar.',active:'Lisensi Kembar kamu sudah aktif.',renew:'Lisensi kamu berhasil diperpanjang.',refund:'Refund untuk pesanan kamu sudah dikonfirmasi.',expired:'Lisensi berakhir. Project dan hasil export kamu tetap tersimpan.',grace:'Tujuh hari lagi untuk menggunakan harga renewal Founding Creator.'};
export async function deliver(env){
  const now=Date.now();
  for(const item of await rows(env,'SELECT * FROM email_outbox WHERE sent IS NULL AND due<=? AND attempts<12 ORDER BY due LIMIT 30',now)){
    if(!tester(env,item.email))continue;
    const lock=await sql(env,'UPDATE email_outbox SET attempts=attempts+1,due=? WHERE id=? AND sent IS NULL AND due<=?',now+Math.min(3600000,30000*2**item.attempts),item.id,now).run();
    if(!lock.meta.changes) continue;
    try {
      const otp=item.template==='otp';
      if(otp && !await sql(env,'SELECT 1 FROM otp_challenges WHERE nonce=? AND used=0 AND attempts<5 AND sent>?',item.id,now-600000).first()){
        await sql(env,'DELETE FROM email_outbox WHERE id=?',item.id).run(); continue;
      }
      // A renewal or refund can make a queued reminder obsolete before its retry.
      if(['14','7','1','expired','grace'].includes(item.template) && !await sql(env,
          `SELECT 1 FROM entitlements WHERE status='active' AND order_id||'-'||expires_at||'-'||?=?
             AND (?!='grace' OR remaining=1)`,item.template,item.id,item.template).first()){
        await sql(env,'DELETE FROM email_outbox WHERE id=? AND sent IS NULL',item.id).run();continue;
      }
      const subject=otp?'Kode login Kembar':messages[item.template] || `Lisensi Kembar berakhir dalam ${item.template} hari.`;
      const text=otp?`Kode login kamu ${await code(env,item.id)}. Berlaku 10 menit. Jangan bagikan kode ini.`:`${subject}\n${site(env)}/account/\n${site(env)}/download/`;
      const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Idempotency-Key':item.id,'Content-Type':'application/json'},body:JSON.stringify({from:`Kembar <${otp?'login':item.template==='welcome'?'hello':'billing'}@${env.MAIL_DOMAIN||'mail.kembar.web.id'}>`,to:[item.email],subject,text})});
      if(res.ok) await sql(env,'UPDATE email_outbox SET sent=? WHERE id=?',now,item.id).run();
    } catch { /* backoff already scheduled, no payloads logged */ }
  }
}
export async function session(env,account,desktop,reply,checkout=false){
  const seconds=checkout?1200:30*day/1000;
  const token=uid()+uid();
  await sql(env,'INSERT INTO sessions(digest,account_id,kind,expires) VALUES(?,?,?,?)',await hash(token),account,checkout?'checkout':desktop?'desktop':'web',Date.now()+seconds*1000).run();
  return reply({account_id:account,...(desktop?{token}:{})},200,desktop?{}:checkout?cookie(token,seconds,'__Host-kembar-checkout'):cookie(token));
}
const dashboardCookie='__Host-kembar-dashboard';
// Never rewrite an alias into another account, especially an owner account.
export function emailAlias(email){
  const [name,host]=email.toLowerCase().split('@');
  const domain=host?.replace(/[.]+$/,'');
  return name.includes('+')||domain==='googlemail.com'||
    (domain==='gmail.com'&&(name.includes('.')||host!==domain));
}
const tester=(env,email)=>env.BILLING_ENV!=='staging'||(env.STAGING_EMAILS||'').split(',').some(s=>s.trim().toLowerCase()===email);
export async function authenticate({request,env,body,route,reply,ctx}){
  const now=Date.now();
  if(['POST /v1/auth/request-otp','POST /v1/auth/verify-otp'].includes(route)){
    const email=String(body.email||'').trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254) fail(400,'email_invalid');
    if(emailAlias(email))fail(400,'email_alias');
    if(!tester(env,email))fail(403,'tester_required');
    if(!env.OTP_SECRET||!env.RESEND_API_KEY) fail(503,'otp_unavailable');
    const bucket='otp:'+await hash(request.headers.get('cf-connecting-ip')||'local');
    const rate=await sql(env,`INSERT INTO rate_limits VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN window_start=excluded.window_start THEN count+1 ELSE 1 END,window_start=excluded.window_start RETURNING count`,bucket,Math.floor(now/60000)).first();
    if(rate.count>20) fail(429,'rate_limited');
    if(route.endsWith('request-otp')){
      const nonce=uid();
      const [result]=await env.DB.batch([
        sql(env,`INSERT INTO otp_challenges VALUES(?,?,?,0,0) ON CONFLICT(email) DO UPDATE SET nonce=excluded.nonce,sent=excluded.sent,attempts=0,used=0 WHERE sent<=? RETURNING sent`,email,nonce,now,now-60000),
        sql(env,`INSERT INTO email_outbox(id,email,template,due) SELECT nonce,email,'otp',sent FROM otp_challenges WHERE nonce=?`,nonce)]);
      if(!result.results.length) fail(429,'resend_later');
      const sending=deliver(env);
      if(ctx)ctx.waitUntil(sending); else await sending;
      return reply({expires_in:600,resend_in:60});
    }
    const challenge=await sql(env,`UPDATE otp_challenges SET attempts=attempts+1 WHERE email=? AND used=0 AND attempts<5 AND sent>? RETURNING nonce`,email,now-600000).first();
    if(!challenge || !timingSafeEqual(await code(env,challenge.nonce),body.code) || !(await sql(env,'UPDATE otp_challenges SET used=1 WHERE nonce=? AND used=0',challenge.nonce).run()).meta.changes) fail(401,'invalid_code');
    const id=uid();
    await env.DB.batch([
      sql(env,'INSERT OR IGNORE INTO accounts VALUES(?,?,?)',id,email,new Date(now).toISOString()),
      sql(env,`INSERT INTO email_outbox(id,email,template,due) SELECT id,email,'welcome',? FROM accounts WHERE id=?`,now,id),
      sql(env,`UPDATE orders SET account_id=(SELECT id FROM accounts WHERE email=?) WHERE account_id IS NULL AND lower(email)=?`,email,email)]);
    return session(env,(await sql(env,'SELECT id FROM accounts WHERE email=?',email).first()).id,body.desktop===true,reply);
  }
  if(route==='POST /v1/dashboard/exchange'){
    if(typeof body.session!=='string')fail(401,'login_required');
    const parent=await sql(env,'DELETE FROM dashboard_links WHERE digest=? AND expires>? RETURNING session_digest',await hash(body.session),now).first();
    const account=parent&&await sql(env,`SELECT a.id,a.email FROM accounts a JOIN sessions s ON s.account_id=a.id WHERE s.digest=? AND s.kind='desktop' AND s.expires>?`,parent.session_digest,now).first();
    if(!account||emailAlias(account.email)||!tester(env,account.email))fail(401,'login_required');
    const token=uid()+uid();
    await sql(env,"INSERT INTO sessions(digest,account_id,kind,expires) VALUES(?,?,'dashboard',?)",await hash(token),account.id,now+1200000).run();
    return reply({ok:true},200,cookie(token,1200,dashboardCookie));
  }
  const dashboard=request.headers.get('x-kembar-dashboard')==='1';
  const bearer=request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  const checkout=request.headers.get('x-kembar-checkout')==='1';
  const token=dashboard?request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-kembar-dashboard=([^;]+)/)?.[1]:checkout?request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-kembar-checkout=([^;]+)/)?.[1]:bearer||request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-kembar=([^;]+)/)?.[1];
  if(!token) fail(401,'login_required');
  const user=await sql(env,`SELECT a.id,a.email,s.kind,s.device,s.digest FROM sessions s JOIN accounts a ON s.account_id=a.id WHERE digest=? AND kind=? AND expires>?`,await hash(token),dashboard?'dashboard':checkout?'checkout':bearer?'desktop':'web',now).first();
  if(!user)fail(401,'login_required');
  if(emailAlias(user.email))fail(403,'email_alias');
  if(!tester(env,user.email))fail(403,'tester_required');
  if(dashboard&&!['GET /v1/access','GET /v1/orders','POST /v1/auth/logout'].includes(route)&&!/^GET \/v1\/orders\/[\w-]+$/.test(route))
    fail(403,'dashboard_only');
  if(route==='POST /v1/dashboard/session'){
    if(user.kind!=='desktop')fail(403,'desktop_required');
    const value=uid()+uid();
    await sql(env,'INSERT INTO dashboard_links VALUES(?,?,?)',await hash(value),user.digest,now+180000).run();
    return reply({url:site(env)+'/account/#session='+value});
  }
  if(checkout && !['GET /v1/checkout/context','GET /v1/quote','POST /v1/checkout','POST /v1/checkout/change-method'].includes(route)
      && !/^GET \/v1\/orders\/kb[a-f0-9]{27}$/.test(route))fail(403,'checkout_only');
  if(route==='POST /v1/auth/logout'){
    await sql(env,'DELETE FROM sessions WHERE digest=?',user.digest).run();
    return reply({ok:true},200,dashboard?cookie('',0,dashboardCookie):bearer?{}:cookie('',0));
  }
  if(route==='POST /v1/auth/refresh'){
    await sql(env,'UPDATE sessions SET expires=? WHERE digest=?',now+30*day,user.digest).run();
    return reply({ok:true},200,bearer?{}:cookie(token));
  }
  if(route==='GET /v1/me')return reply({account_id:user.id,email:user.email});
  return user;
}
