import {access} from './access.js';
import {sql,rows,fail,uid,site,hash,session} from './accounts.js';
import {checkoutMethods} from './channels.js';
import {buyerPayload} from './buyer.js';

async function availableMethods(env,kind,amount,privateTest=false){
  const paused=new Set((await rows(env,'SELECT method FROM method_health WHERE paused=1')).map(x=>x.method));
  return checkoutMethods(env,kind,amount,privateTest).filter(m=>!paused.has(m.code));
}
export async function pricing(env){
  const batch=await sql(env,'SELECT * FROM inventory WHERE opened=1 OR sold>0 ORDER BY id DESC LIMIT 1').first()||await sql(env,'SELECT * FROM inventory WHERE id=1').first();
  const next=await sql(env,'SELECT id,idr,usd FROM inventory WHERE id=?',batch.id+1).first();
  const regular=await sql(env,'SELECT idr,usd FROM pricing_batches WHERE id=11').first();
  const available=batch.capacity===null?null:batch.capacity-batch.sold-batch.reserved;
  return {...batch,next,regular,available,can_buy:!!batch.opened&&available!==0&&env.SALES_PAUSED!=='true'&&(await availableMethods(env,'purchase',batch.idr)).length>0};
}
const budget=`w.max_orders>(SELECT count(*) FROM orders WHERE test_wave=w.id)
  AND w.budget_idr>=g.amount+g.gateway_fee+g.refund_fee+coalesce((SELECT sum(test_cost) FROM orders WHERE test_wave=w.id),0)`;
async function privateQuote(env,user,state){
  const sandbox=env.BILLING_ENV==='staging' && env.DOKU_IS_PRODUCTION==='false'
    && env.SALES_PAUSED==='true' && user.email===env.STAGING_BUYER && user.email!==env.ADMIN_EMAIL;
  const wave=sandbox?env.STAGING_BNI_WAVE:env.DOKU_PRIVATE_WAVE;
  if(!wave||(!sandbox && env.DOKU_IS_PRODUCTION!=='true'))return;
  const kind=state.renewal?'renewal':'purchase';
  const grants=await rows(env,`SELECT g.* FROM test_grants g JOIN test_waves w ON w.id=g.wave
    JOIN accounts a ON a.id=g.account_id WHERE a.id=? AND a.verified_at IS NOT NULL AND w.id=? AND g.kind=?
    AND julianday(w.approved_until)>julianday('now') AND ${budget}`,user.id,wave,kind);
  if(!grants.length)return;
  if(kind==='renewal'&&(!['active','expired'].includes(state.renewal.status)||!await sql(env,
    'SELECT 1 FROM entitlements JOIN orders USING(order_id) WHERE entitlements.account_id=? AND test_wave IS NOT NULL',user.id).first()))fail(409,'renewal_unavailable');
  const methods=(await availableMethods(env,kind,undefined,true)).flatMap(m=>{
    const g=grants.find(g=>g.method===m.code);
    if(sandbox && (kind!=='purchase'||m.code!=='VIRTUAL_ACCOUNT_BNI'||g?.amount!==149000||m.minutes!==15))return [];
    if(!g||!checkoutMethods(env,kind,g.amount,true).some(v=>v.code===m.code))return [];
    const contract=JSON.parse(env.DOKU_CONTRACTS)[m.code];
    if(g.amount!==contract.min||g.gateway_fee<contract.fee)return [];
    return [{...m,amount:g.amount}];
  });
  if(!methods.length)fail(503,'checkout_disabled');
  return {methods,kind,batch:11,amount:methods[0].amount,special:0,private_test:true};
}
export async function quote(env,user){
  const state=await access(env,user);
  const test=await privateQuote(env,user,state);if(test)return test;
  if(await sql(env,'SELECT 1 FROM orders WHERE account_id=? AND test_wave IS NOT NULL',user.id).first())fail(409,'test_account');
  if(state.renewal){
    if(!['active','expired'].includes(state.renewal.status)||!state.renewal.expires_at||state.renewal.currency!=='IDR')fail(409,'renewal_unavailable');
    const amount=state.renewal.amount,methods=await availableMethods(env,'renewal',amount);
    if(!methods.length)fail(503,'checkout_disabled');
    return {methods,kind:'renewal',batch:state.renewal.batch||11,amount,special:state.renewal.founding_renewals_remaining};
  }
  const batch=await pricing(env),methods=await availableMethods(env,'purchase',batch.idr);
  if(!methods.length)fail(503,'checkout_disabled');
  if(!batch.can_buy)fail(409,'sales_closed');
  return {methods,kind:'purchase',batch:batch.id,amount:batch.idr,special:Number(batch.id<=10)};
}
export async function reserve(env,user,expected){
  const q=await quote(env,user);
  const method=q.methods.find(item=>item.code===expected.method);
  const amount=method?.amount??q.amount;
  if(expected.amount!==amount||expected.batch!==q.batch||expected.kind!==q.kind||Boolean(expected.private_test)!==Boolean(q.private_test))fail(409,'quote_changed');
  if(!method)fail(400,'invalid_method');
  const data=buyerPayload(env,user,method.code,expected.buyer,amount);
  const now=Date.now(),deadline=new Date(now+method.minutes*60000).toISOString(),id='kb'+uid().replaceAll('-','').slice(0,27);
  const wave=q.private_test?(env.BILLING_ENV==='staging'?env.STAGING_BNI_WAVE:env.DOKU_PRIVATE_WAVE):null;
  const common=[id,user.email,user.id,amount,amount,q.kind,q.batch,q.special,new Date(now).toISOString(),deadline,method.code,method.minutes,method.channel];
  const source=wave?`w.id,g.amount+g.gateway_fee+g.refund_fee FROM test_grants g JOIN test_waves w ON w.id=g.wave
      WHERE w.id=? AND g.account_id=? AND g.method=? AND g.kind=? AND g.amount=? AND julianday(w.approved_until)>julianday('now') AND ${budget}
      AND (g.kind='renewal' OR NOT EXISTS(SELECT 1 FROM entitlements WHERE account_id=g.account_id))`:
    `NULL,NULL FROM inventory WHERE id=?
      AND (?='renewal' OR (opened=1 AND idr=? AND (capacity IS NULL OR sold+reserved<capacity) AND NOT EXISTS(SELECT 1 FROM entitlements WHERE account_id=?)))`;
  const args=wave?[wave,user.id,method.code,q.kind,amount]:[q.batch,q.kind,amount,user.id];
  const [result]=await env.DB.batch([
    sql(env,`INSERT INTO orders(order_id,rail,email,account_id,amount_idr,amount_minor,currency,kind,batch,special,created_at,deadline,method,payment_minutes,notification_channel,test_wave,test_cost)
      SELECT ?,'doku',?,?,?,?, 'IDR',?,?,?,?,?,?,?,?,${source}
      AND NOT EXISTS(SELECT 1 FROM method_health WHERE method=? AND paused=1)
      AND NOT EXISTS(SELECT 1 FROM orders WHERE account_id=? AND review_reason IS NOT NULL)
      ON CONFLICT DO NOTHING RETURNING *`,...common,...args,method.code,user.id),
    sql(env,`INSERT INTO reservations SELECT order_id,batch,'held',deadline FROM orders WHERE order_id=? AND kind='purchase' AND test_wave IS NULL`,id)]);
  if(!result.results.length)fail(409,'checkout_unavailable');
  return {...result.results[0],data};
}
export async function bridge({env,route,body,reply},user){
  if(route==='POST /v1/checkout/session'){
    if(user.kind!=='desktop')fail(403,'desktop_required');
    const pending=await sql(env,"SELECT kind FROM orders WHERE account_id=? AND kind!='legacy' AND (review_reason IS NOT NULL OR status IN ('pending','processing','reconciliation_required','amount_mismatch')) LIMIT 1",user.id).first();
    const q=pending||await quote(env,user),token=uid()+uid();
    await sql(env,'INSERT INTO initiatives VALUES(?,?,?)',await hash(token),user.id,Date.now()+180000).run();
    return reply({url:site(env)+(q.kind==='renewal'?'/renew/':'/buy/')+'#session='+token});
  }
  if(route==='POST /v1/checkout/exchange'){
    const item=await sql(env,'DELETE FROM initiatives WHERE id=? AND expires>? RETURNING account_id',await hash(body.session),Date.now()).first();
    if(!item)fail(401,'session_expired');
    return session(env,item.account_id,false,reply,true);
  }
}
