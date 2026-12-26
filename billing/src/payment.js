import {sql,rows,uid,fail,site} from './accounts.js';
import {reserve,checkoutMethods} from './pricing.js';
import {dokuConfig,dokuSignature,dokuBase,hmacSha256Base64,sha256Base64,timingSafeEqual} from './index.js';
const timestamp=()=>new Date().toISOString().replace(/\.\d{3}Z$/,'Z');
const pending="('pending','processing','reconciliation_required','amount_mismatch')";
export async function orders({env,url,body,route,request,reply},user){
  if(route==='GET /v1/checkout/context'){
    const item=await sql(env,`SELECT order_id FROM orders WHERE account_id=? AND kind!='legacy' AND status IN ${pending} ORDER BY created_at DESC LIMIT 1`,user.id).first();
    return reply({email:user.email,pending:item?.order_id||null});
  }
  if(/^GET \/v1\/orders(\/[\w-]+)?$/.test(route)){
    const id=url.pathname.split('/')[3]||null;
    const list=await rows(env,`SELECT order_id,kind,amount_idr,amount_minor,currency,status,batch,created_at,paid_at,deadline,CASE WHEN status='pending' AND deadline>? THEN redirect END redirect_url FROM orders WHERE account_id=? AND (? IS NULL OR order_id=?) ORDER BY created_at DESC`,new Date().toISOString(),user.id,id,id);
    if(id&&!list.length)fail(404,'not_found');
    return reply(id?list[0]:list);
  }
  if(route!=='POST /v1/checkout')return;
  const cfg=dokuConfig(env),methods=checkoutMethods(env);
  if(!cfg.ok||!methods.length||env.CHECKOUT_DISABLED==='true')fail(503,'checkout_disabled');
  const order=await reserve(env,user,body),id=order.order_id;
  const callback=site(env)+'/payment/status/?order_id='+id;
  const target='/checkout/v1/payment',requestId=uid(),time=timestamp();
  const data=JSON.stringify({order:{amount:order.amount_idr,currency:'IDR',invoice_number:id,language:body.locale==='en'?'EN':'ID',callback_url:callback,callback_url_result:callback,auto_redirect:true},payment:{payment_due_date:15,payment_method_types:methods},customer:{email:user.email},additional_info:{override_notification_url:new URL(request.url).origin+'/webhook/doku'}});
  const signature=await dokuSignature({clientId:cfg.clientId,requestId,timestamp:time,target,body:data,secret:cfg.secretKey});
  try{
    const res=await fetch(dokuBase(env)+target,{method:'POST',headers:{'Client-Id':cfg.clientId,'Request-Id':requestId,'Request-Timestamp':time,Signature:signature,'Content-Type':'application/json'},body:data,redirect:'error'});
    if(!res.ok){
      if([400,422].includes(res.status))await sql(env,"UPDATE orders SET status='failed' WHERE order_id=? AND status='pending'",id).run();
      throw Error();
    }
    const redirect=new URL((await res.json()).response.payment.url);
    if(redirect.protocol!=='https:'||!redirect.hostname.endsWith('.doku.com'))throw Error();
    await sql(env,'UPDATE orders SET redirect=? WHERE order_id=?',redirect.href,id).run();
    return reply({order_id:id,deadline:order.deadline,redirect_url:redirect.href});
  }catch{
    await sql(env,"UPDATE orders SET status='reconciliation_required' WHERE order_id=? AND status='pending'",id).run();
    return reply({order_id:id,error:'gateway_error'},502);
  }
}
export async function settle(env,order,payload,verifiedStatus=false){
  const id=order.order_id, event=payload.transaction?.status, detail=payload.order;
  if(detail?.invoice_number!==id||order.currency!=='IDR'||order.rail!=='doku')fail(409,'wrong_order');
  // Non-SNAP omits currency on some domestic channels. Those orders are IDR only.
  const mismatch=(detail.currency&&detail.currency!=='IDR')||Number(detail.amount)!==order.amount_idr;
  if(['SUCCESS','REFUNDED'].includes(event)&&mismatch){
    await sql(env,`UPDATE orders SET status='amount_mismatch' WHERE order_id=? AND status IN ${pending}`,id).run();
  }else if(event==='SUCCESS'){
    const now=new Date().toISOString();
    const reference=payload.transaction?.reference_number||payload.transaction?.payment_id||null;
    // A signed late notification moves a released order into review. Only a separate
    // status response can reclaim a slot, and only if capacity still exists.
    await env.DB.batch([
      sql(env,`UPDATE orders SET review_reason='late_payment',status=CASE WHEN EXISTS(
         SELECT 1 FROM orders x WHERE x.account_id=orders.account_id AND x.kind!='legacy' AND x.status IN ${pending}
       ) THEN status ELSE 'reconciliation_required' END WHERE order_id=? AND status IN ('failed','expired')`,id),
      sql(env,`UPDATE reservations SET state='held' WHERE order_id=? AND state='released' AND ?=1
        AND batch IN (SELECT id FROM inventory WHERE capacity IS NULL OR sold+reserved<capacity)
        AND EXISTS(SELECT 1 FROM orders o WHERE o.order_id=? AND o.status='reconciliation_required' AND o.review_reason='late_payment'
         AND NOT EXISTS(SELECT 1 FROM entitlements WHERE account_id=o.account_id))`,id,Number(verifiedStatus),id),
      sql(env,`UPDATE orders SET status='paid',paid_at=?,payment_reference=?,review_reason=NULL WHERE order_id=? AND status IN ${pending}
         AND (review_reason IS NULL OR ?=1) AND (kind='renewal' OR EXISTS (SELECT 1 FROM reservations WHERE order_id=? AND state='held'))`,now,reference,id,Number(verifiedStatus),id),
      sql(env,`UPDATE orders SET review_reason='duplicate_payment' WHERE order_id=? AND status='paid' AND payment_reference!=?`,id,reference),
      sql(env,`INSERT INTO audit_logs(actor,action,target,reason) SELECT 'DOKU','review',order_id,review_reason FROM orders WHERE order_id=? AND review_reason IS NOT NULL AND NOT EXISTS(SELECT 1 FROM audit_logs WHERE target=? AND reason=orders.review_reason)`,id,id)
    ]);
  }else if(event==='REFUNDED'){
    await sql(env,"UPDATE orders SET status='refunded',review_reason=NULL WHERE order_id=? AND status!='refunded'",id).run();
  }else if(event==='EXPIRED'){
    await sql(env,`UPDATE orders SET status='expired' WHERE order_id=? AND review_reason IS NULL AND status IN ${pending}`,id).run();
  }else if(['TIMEOUT','REDIRECT'].includes(event)){
    await sql(env,"UPDATE orders SET status='processing' WHERE order_id=? AND status='pending'",id).run();
  }
  return sql(env,'SELECT status FROM orders WHERE order_id=?',id).first();
}
export async function reconcile(env,id){
  const order=await sql(env,"SELECT * FROM orders WHERE order_id=? AND rail='doku' AND kind!='legacy'",id).first();
  const {ok,clientId,secretKey}=dokuConfig(env);
  if(!ok||!order||Date.now()-Date.parse(order.created_at)<60000)fail(409,'not_ready');
  const requestId=uid(),time=timestamp(),target='/orders/v1/status/'+id;
  const prefix=`Client-Id:${clientId}\nRequest-Id:${requestId}\n`;
  const sign=async text=>'HMACSHA256='+await hmacSha256Base64(secretKey,prefix+text);
  const res=await fetch(dokuBase(env)+target,{headers:{'Client-Id':clientId,'Request-Id':requestId,'Request-Timestamp':time,Signature:await sign(`Request-Timestamp:${time}\nRequest-Target:${target}`)},redirect:'error'});
  const raw=await res.text(),stamp=res.headers.get('response-timestamp');
  if(!res.ok||!stamp||!timingSafeEqual(res.headers.get('signature'),await sign(`Response-Timestamp:${stamp}\nRequest-Target:${target}\nDigest:${await sha256Base64(raw)}`)))fail(502,'status_unverified');
  return settle(env,order,JSON.parse(raw),true);
}
export async function sweep(env){
  const due=await rows(env,`UPDATE orders SET status='reconciliation_required',checked_at=CURRENT_TIMESTAMP WHERE order_id IN (SELECT order_id FROM orders WHERE deadline<? AND status IN ('pending','processing','reconciliation_required') ORDER BY checked_at,deadline LIMIT 12) RETURNING order_id`,new Date(Date.now()-60000).toISOString());
  for(const order of due){try{await reconcile(env,order.order_id)}catch{/* retain hold */}}
}
