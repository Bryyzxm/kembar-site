import {access} from './access.js';
import {sql,fail,uid,site,hash,session} from './accounts.js';
// Only methods tested with a 15-minute lifetime belong in this environment's list.
export function checkoutMethods(env){
  const methods=(env.DOKU_METHODS_15M||'').split(',').map(value=>value.trim());
  return methods.every(value=>/^[A-Z][A-Z0-9_]{1,63}$/.test(value))?[...new Set(methods)]:[];
}
export async function pricing(env){
  const batch=await sql(env,'SELECT * FROM inventory WHERE opened=1 OR sold>0 ORDER BY id DESC LIMIT 1').first()||await sql(env,'SELECT * FROM inventory WHERE id=1').first();
  const next=await sql(env,'SELECT id,idr,usd FROM inventory WHERE id=?',batch.id+1).first();
  const regular=await sql(env,'SELECT idr,usd FROM pricing_batches WHERE id=11').first();
  const available=batch.capacity===null?null:batch.capacity-batch.sold-batch.reserved;
  return {...batch,next,regular,available,can_buy:!!batch.opened&&available!==0&&env.SALES_PAUSED!=='true'&&env.CHECKOUT_DISABLED!=='true'&&checkoutMethods(env).length>0};
}
export async function quote(env,user){
  const state=await access(env,user);
  if(state.renewal){
    if(!['active','expired'].includes(state.status)||!state.expires_at||state.renewal.currency!=='IDR')fail(409,'renewal_unavailable');
    return {kind:'renewal',batch:state.batch||11,amount:state.renewal.amount,special:state.renewal.founding_renewals_remaining};
  }
  const batch=await pricing(env);
  if(!batch.can_buy)fail(409,'sales_closed');
  return {kind:'purchase',batch:batch.id,amount:batch.idr,special:Number(batch.id<=10)};
}
export async function reserve(env,user,expected){
  const q=await quote(env,user);
  if(expected.amount!==q.amount||expected.batch!==q.batch||expected.kind!==q.kind)fail(409,'quote_changed');
  const now=Date.now(),deadline=new Date(now+900000).toISOString(),id='kb'+uid().replaceAll('-','').slice(0,27);
  // Only an INSERT that sees a free slot inside this write transaction can create a hold.
  const [result]=await env.DB.batch([
    sql(env,`INSERT INTO orders(order_id,rail,email,account_id,amount_idr,amount_minor,currency,kind,batch,special,created_at,deadline)
      SELECT ?,'doku',?,?,?,?, 'IDR',?,?,?,?,? FROM inventory WHERE id=?
      AND (?='renewal' OR (opened=1 AND idr=? AND (capacity IS NULL OR sold+reserved<capacity) AND NOT EXISTS(SELECT 1 FROM entitlements WHERE account_id=?)))
      AND NOT EXISTS(SELECT 1 FROM orders WHERE account_id=? AND review_reason IS NOT NULL AND status!='refunded')
      ON CONFLICT DO NOTHING RETURNING *`,id,user.email,user.id,q.amount,q.amount,q.kind,q.batch,q.special,new Date(now).toISOString(),deadline,q.batch,q.kind,q.amount,user.id,user.id),
    sql(env,`INSERT INTO reservations SELECT order_id,batch,'held',deadline FROM orders WHERE order_id=? AND kind='purchase'`,id)]);
  if(!result.results.length)fail(409,'checkout_unavailable');
  return result.results[0];
}
export async function bridge({env,route,body,reply},user){
  if(route==='POST /v1/checkout/session'){
    if(user.kind!=='desktop')fail(403,'desktop_required');
    const q=await quote(env,user), token=uid()+uid();
    await sql(env,'INSERT INTO initiatives VALUES(?,?,?)',await hash(token),user.id,Date.now()+180000).run();
    return reply({url:site(env)+(q.kind==='renewal'?'/renew/':'/buy/')+'#session='+token});
  }
  if(route==='POST /v1/checkout/exchange'){
    const item=await sql(env,'DELETE FROM initiatives WHERE id=? AND expires>? RETURNING account_id',await hash(body.session),Date.now()).first();
    if(!item)fail(401,'session_expired');
    return session(env,item.account_id,false,reply,true);
  }
}
