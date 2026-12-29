import {sql,rows,uid,fail,site} from './accounts.js';
import {reserve} from './pricing.js';
import {channels} from './channels.js';
import {dokuConfig,dokuSignature,dokuBase,hmacSha256Base64,timingSafeEqual} from './index.js';
const timestamp=()=>new Date().toISOString().replace(/\.\d{3}Z$/,'Z');
const pending="('pending','processing','reconciliation_required','amount_mismatch')";
// DOKU Checkout uses yyyyMMddHHmmss in UTC+7. Keep the hold aligned with
// the provider and reject sessions outside the selected payment window.
function hostedCheckout(payment,order,production){
  const redirect=new URL(payment.url);
  const hosted=production?['https://jokul.doku.com']:['https://sandbox.doku.com','https://staging.doku.com'];
  if(!hosted.includes(redirect.origin)||redirect.username||redirect.password)throw Error();
  const offered=payment.payment_method_types;
  if(offered!==undefined&&(!Array.isArray(offered)||offered.length!==1||offered[0]!==order.method))throw Error();
  if(payment.payment_due_date!==undefined&&Number(payment.payment_due_date)!==order.payment_minutes)throw Error();
  const date=payment.expired_date;
  if(typeof date!=='string'||!/^\d{14}$/.test(date))throw Error();
  const iso=date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8)+'T'+date.slice(8,10)+':'+date.slice(10,12)+':'+date.slice(12)+'+07:00';
  const expires=Date.parse(iso);
  if(!Number.isFinite(expires)||Math.abs(expires-Date.parse(order.deadline))>60000||expires<=Date.now())throw Error();
  return {redirect_url:redirect.href,deadline:new Date(expires).toISOString()};
}
export async function orders({env,url,body,route,request,reply},user){
  if(route==='GET /v1/checkout/context'){
    const item=await sql(env,`SELECT order_id FROM orders WHERE account_id=? AND kind!='legacy' AND (status IN ${pending} OR review_reason IS NOT NULL) ORDER BY review_reason IS NOT NULL DESC,created_at DESC LIMIT 1`,user.id).first();
    return reply({email:user.email,pending:item?.order_id||null});
  }
  if(/^GET \/v1\/orders(\/[\w-]+)?$/.test(route)){
    const id=url.pathname.split('/')[3]||null;
    // A late payment on an older invoice must also suppress newer payment links.
    const list=await rows(env,`WITH customer_orders AS (
      SELECT *,CASE WHEN review_reason IS NOT NULL OR (status IN ${pending} AND EXISTS(
        SELECT 1 FROM orders r WHERE r.account_id=o.account_id AND r.review_reason IS NOT NULL
      )) THEN 1 ELSE 0 END review_required FROM orders o WHERE account_id=? AND (? IS NULL OR order_id=?)
    ) SELECT order_id,kind,amount_idr,amount_minor,currency,status,batch,created_at,paid_at,deadline,method,payment_minutes,test_wave IS NOT NULL private_test,review_required,
      CASE WHEN status='pending' AND deadline>? AND review_required=0 THEN redirect END redirect_url
      FROM customer_orders ORDER BY created_at DESC`,user.id,id,id,new Date().toISOString());
    if(id&&!list.length)fail(404,'not_found');
    for(const o of list){
      if(user.kind==='dashboard')delete o.redirect_url;
      o.method_name=channels.get(o.method)||null;
      o.action=o.review_required?'support':o.status==='paid'?'receipt':o.redirect_url?'continue':
        ['failed','expired'].includes(o.status)?'retry':'wait';
    }
    return reply(id?list[0]:list);
  }
  if(route==='POST /v1/checkout/change-method'){
    const id=body.order_id;
    if(typeof id!=='string'||!/^kb[a-f0-9]{27}$/.test(id))fail(400,'invalid_order');
    // Claim a check once per minute, even if several tabs request a switch.
    const claimed=await sql(env,`UPDATE orders SET checked_at=CURRENT_TIMESTAMP
      WHERE account_id=? AND order_id=? AND kind!='legacy' AND rail='doku'
      AND status IN ('pending','processing','reconciliation_required') AND review_reason IS NULL
      AND check_attempts<5 AND (next_check IS NULL OR next_check<=unixepoch()*1000)
      AND created_at<=? AND (checked_at IS NULL OR checked_at<=datetime('now','-1 minute'))
      RETURNING order_id`,user.id,id,new Date(Date.now()-60000).toISOString()).first();
    if(!claimed)fail(409,'not_ready');
    return reply(await reconcile(env,id));
  }
  if(route!=='POST /v1/checkout')return;
  const cfg=dokuConfig(env);
  if(!cfg.ok||env.CHECKOUT_DISABLED==='true')fail(503,'checkout_disabled');
  const order=await reserve(env,user,body),id=order.order_id;
  const callback=site(env)+'/payment/status/?order_id='+id;
  const target='/checkout/v1/payment',requestId=uid(),time=timestamp();
  const data=JSON.stringify({order:{amount:order.amount_idr,currency:'IDR',invoice_number:id,language:body.locale==='en'?'EN':'ID',callback_url:callback,callback_url_result:callback,auto_redirect:true,line_items:order.data.line_items},payment:{payment_due_date:order.payment_minutes,payment_method_types:[order.method]},customer:order.data.customer,shipping_address:order.data.shipping_address,billing_address:order.data.billing_address,additional_info:{override_notification_url:env.DOKU_NOTIFICATION_URL||new URL(request.url).origin+'/webhook/doku'}});
  const signature=await dokuSignature({clientId:cfg.clientId,requestId,timestamp:time,target,body:data,secret:cfg.secretKey});
  let failure='checkout_transport',rejected=false;
  try{
    const res=await fetch(dokuBase(env)+target,{method:'POST',headers:{'Client-Id':cfg.clientId,'Request-Id':requestId,'Request-Timestamp':time,Signature:signature,'Content-Type':'application/json'},body:data,redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!res.ok){
      // A conflict, proxy error or ambiguous 4xx may still have a payable invoice.
      failure='checkout_http_'+res.status;
      if([400,422].includes(res.status)){
        const denial=await res.json().catch(()=>null);
        rejected=typeof denial?.message==='string' && !('response' in denial)
          && /^(?:channel inactive|invalid payment method|payment method (?:is )?(?:invalid|not supported))$/i.test(denial.message.trim());
      }
      throw Error();
    }
    failure='checkout_response';
    const {payment,order:echo}=(await res.json()).response;
    if(echo&&(echo.invoice_number!==id||Number(echo.amount)!==order.amount_idr||(echo.currency&&echo.currency!=='IDR'))){
      await review(env,id,'checkout_mismatch');throw Error();
    }
    const {redirect_url,deadline}=hostedCheckout(payment,order,env.DOKU_IS_PRODUCTION==='true');
    failure='checkout_persistence';
    const [saved]=await env.DB.batch([
      sql(env,"UPDATE orders SET redirect=?,deadline=? WHERE order_id=? AND status='pending' AND NOT EXISTS(SELECT 1 FROM orders r WHERE r.account_id=orders.account_id AND r.review_reason IS NOT NULL) RETURNING order_id",redirect_url,deadline,id),
      sql(env,"UPDATE reservations SET expires=(SELECT deadline FROM orders WHERE order_id=?) WHERE order_id=? AND state='held'",id,id)
    ]);
    await technical(env,order.method,false);
    if(!saved.results.length)return reply({order_id:id,error:'check_order'},409);
    return reply({order_id:id,deadline,redirect_url});
  }catch{
    await technical(env,order.method,true);
    await sql(env,"UPDATE orders SET status=?,last_check=? WHERE order_id=? AND status='pending'",
      rejected?'failed':'reconciliation_required',failure,id).run();
    return reply({order_id:id,error:'gateway_error'},502);
  }
}
async function technical(env,method,failed){
  if(!method)return;
  await sql(env,`INSERT INTO method_health(method,failures) VALUES(?,?) ON CONFLICT(method) DO UPDATE SET
    failures=CASE WHEN excluded.failures=0 THEN 0 ELSE failures+1 END,
    paused=CASE WHEN failures>=2 AND excluded.failures=1 THEN 1 ELSE paused END,updated=CURRENT_TIMESTAMP`,method,Number(failed)).run();
}
async function review(env,id,reason){
  await env.DB.batch([
    sql(env,`UPDATE orders SET status=CASE WHEN status IN ${pending} THEN 'amount_mismatch' ELSE status END,
      review_reason=CASE WHEN review_reason IS NULL OR review_reason IN ('late_payment','unresolved') THEN ? ELSE review_reason END
      WHERE order_id=? AND status!='refunded'`,reason,id),
    sql(env,`INSERT INTO audit_logs(actor,action,target,reason) SELECT 'DOKU','review',order_id,? FROM orders
      WHERE order_id=? AND review_reason IS NOT NULL AND NOT EXISTS(SELECT 1 FROM audit_logs WHERE target=? AND reason=?)`,reason,id,id,reason),
    sql(env,`INSERT OR IGNORE INTO billing_alerts(order_id,reason) SELECT order_id,? FROM orders WHERE order_id=? AND review_reason IS NOT NULL`,reason,id)
  ]);
  return sql(env,'SELECT status FROM orders WHERE order_id=?',id).first();
}
const value=n=>Number.isSafeInteger(n)&&n>=0?n:typeof n==='string'&&/^\d+(?:\.0+)?$/.test(n)&&Number.isSafeInteger(Number(n))?Number(n):null;
const reference=s=>typeof s==='string'||Number.isSafeInteger(s)?String(s).slice(0,128):null;
export async function settle(env,order,payload,verifiedStatus=false){
  const id=order.order_id,tx=payload?.transaction||{},event=tx.status,detail=payload?.order;
  if(order.currency!=='IDR'||order.rail!=='doku')fail(409,'wrong_order');
  if(detail?.invoice_number!==id)return review(env,id,'wrong_invoice');
  const amount=value(detail.amount),mismatch=(detail.currency!=null&&detail.currency!=='IDR')||amount!==order.amount_idr;
  const channelId=payload.channel?.id,expected=order.notification_channel||order.method;
  const ref=reference(tx.reference_number??tx.payment_id);
  const refundAmount=payload.refund?.amount??tx.amount;
  const partial=payload.card_payment?.type==='PARTIAL_REFUND'||['PARTIAL_REFUNDED','PARTIALLY_REFUNDED','PARTIAL_REFUND'].includes(event)||tx.type==='PARTIAL_REFUND'||
    (event==='REFUNDED'&&refundAmount!=null&&value(refundAmount)!==order.amount_idr);
  const dispute=['DISPUTE','DISPUTED','CHARGEBACK','CHARGEBACK_PENDING'].includes(event)||['DISPUTE','CHARGEBACK'].includes(tx.type);
  const refund=event==='REFUNDED'||partial||dispute||tx.type==='FULL_REFUND';
  const result=typeof event==='string'&&/^[A-Z_]{1,36}$/.test(event)?event:'UNKNOWN';
  await sql(env,`INSERT INTO payment_checks(order_id,source,result,channel,amount) VALUES(?,?,?,?,?)`,
    id,verifiedStatus?'status':'webhook',result,typeof channelId==='string'?channelId.slice(0,64):null,amount).run();
  if(refund){
    const kind=dispute?'dispute':partial?'partial_refund':event==='REFUNDED'&&!mismatch&&(!expected||channelId===expected)?'full_refund':'refund_review';
    await sql(env,`INSERT OR IGNORE INTO refund_history(order_id,event,amount,reference) VALUES(?,?,?,?)`,
      id,kind,value(refundAmount??detail.amount),reference(payload.refund?.reference_number??payload.card_payment?.request_id)??ref??'').run();
    if(kind!=='full_refund')return review(env,id,kind);
    await sql(env,"UPDATE orders SET status='refunded',review_reason=NULL WHERE order_id=? AND status!='refunded'",id).run();
  }else if(event==='SUCCESS'){
    if(expected&&channelId!==expected)return review(env,id,'wrong_channel');
    if(mismatch)return review(env,id,'wrong_amount');
    if(tx.type&& !['SALE','CAPTURE','PAYMENT','INSTALLMENT','MOTO'].includes(tx.type))return review(env,id,'transaction_type');
    const now=new Date().toISOString();
    await env.DB.batch([
      sql(env,`UPDATE orders SET review_reason='late_payment',status=CASE WHEN EXISTS(
         SELECT 1 FROM orders x WHERE x.account_id=orders.account_id AND x.kind!='legacy' AND x.status IN ${pending}
       ) THEN status ELSE 'reconciliation_required' END WHERE order_id=? AND status IN ('failed','expired') AND review_reason IS NULL`,id),
      sql(env,`UPDATE reservations SET state='held' WHERE order_id=? AND state='released' AND ?=1
        AND batch IN (SELECT id FROM inventory WHERE capacity IS NULL OR sold+reserved<capacity)
        AND EXISTS(SELECT 1 FROM orders o WHERE o.order_id=? AND o.status='reconciliation_required' AND o.review_reason='late_payment'
         AND NOT EXISTS(SELECT 1 FROM entitlements WHERE account_id=o.account_id))`,id,Number(verifiedStatus),id),
      sql(env,`UPDATE orders SET status='paid',paid_at=?,payment_reference=?,review_reason=NULL,check_attempts=0,next_check=?
         WHERE order_id=? AND status IN ('pending','processing','reconciliation_required')
         AND (review_reason IS NULL OR (?=1 AND (review_reason='unresolved' OR (review_reason='late_payment' AND kind='purchase'))))
         AND (kind='renewal' OR test_wave IS NOT NULL OR EXISTS (SELECT 1 FROM reservations WHERE order_id=? AND state='held'))
         AND NOT EXISTS(SELECT 1 FROM orders x WHERE x.account_id=orders.account_id AND x.order_id!=orders.order_id AND x.review_reason IS NOT NULL)`,
         now,ref,Date.now()+60000,id,Number(verifiedStatus),id),
      sql(env,`UPDATE orders SET review_reason='duplicate_payment' WHERE order_id=? AND status='paid' AND payment_reference!=? AND review_reason IS NULL`,id,ref),
      sql(env,`INSERT INTO audit_logs(actor,action,target,reason) SELECT 'DOKU','review',order_id,review_reason FROM orders WHERE order_id=? AND review_reason IS NOT NULL AND NOT EXISTS(SELECT 1 FROM audit_logs WHERE target=? AND reason=orders.review_reason)`,id,id),
      sql(env,`UPDATE orders SET confirmed_at=coalesce(confirmed_at,?) WHERE order_id=? AND status='paid' AND review_reason IS NULL AND ?=1`,now,id,Number(verifiedStatus))
    ]);
  }else if(event==='EXPIRED'||(
    verifiedStatus && detail.status==='ORDER_EXPIRED' && !mismatch && Date.parse(order.deadline)<=Date.now()
    && channelId==='' && (!event||event==='PENDING'||event==='FAILED')
  )){
    if(mismatch){await review(env,id,'wrong_amount');fail(409,'wrong_amount')}
    if(expected&&channelId&&channelId!==expected){await review(env,id,'wrong_channel');fail(409,'wrong_channel')}
    await sql(env,`UPDATE orders SET status='expired',review_reason=NULL WHERE order_id=? AND (review_reason IS NULL OR review_reason='unresolved') AND status IN ('pending','processing','reconciliation_required')`,id).run();
  }else if(expected&&channelId&&expected!==channelId)fail(409,'wrong_channel');
  else if(['TIMEOUT','REDIRECT'].includes(event)){
    await sql(env,"UPDATE orders SET status='processing' WHERE order_id=? AND status='pending'",id).run();
  }
  return sql(env,'SELECT status FROM orders WHERE order_id=?',id).first();
}
export async function reconcile(env,id){
  const order=await sql(env,"SELECT * FROM orders WHERE order_id=? AND rail='doku' AND kind!='legacy'",id).first();
  const {ok,clientId,secretKey}=dokuConfig(env);
  if(!ok||!order||Date.now()-Date.parse(order.paid_at||order.created_at)<60000)fail(409,'not_ready');
  const requestId=uid(),time=timestamp(),target='/orders/v1/status/'+id;
  const prefix=`Client-Id:${clientId}\nRequest-Id:${requestId}\n`;
  const sign=async text=>'HMACSHA256='+await hmacSha256Base64(secretKey,prefix+text);
  const res=await fetch(dokuBase(env)+target,{headers:{'Client-Id':clientId,'Request-Id':requestId,'Request-Timestamp':time,Signature:await sign(`Request-Timestamp:${time}\nRequest-Target:${target}`)},redirect:'error',signal:AbortSignal.timeout(12000)});
  // DOKU Non-SNAP GET responses omit Digest. POST notifications still sign the raw body.
  const stamp=res.headers.get('response-timestamp');
  if(!res.ok)throw Object.assign(new Error('status_unverified'),{status:502,providerStatus:res.status});
  if(!stamp||!timingSafeEqual(res.headers.get('signature'),await sign(`Response-Timestamp:${stamp}\nRequest-Target:${target}`)))fail(502,'status_unverified');
  const body=await res.json();
  const state=await settle(env,order,body,true);
  await sql(env,`UPDATE billing_alerts SET resolved=CURRENT_TIMESTAMP WHERE order_id=? AND reason='unresolved' AND EXISTS(SELECT 1 FROM orders WHERE order_id=? AND review_reason IS NULL)`,id,id).run();
  await sql(env,"UPDATE orders SET last_check=(SELECT result FROM payment_checks WHERE order_id=? AND source='status' ORDER BY id DESC LIMIT 1) WHERE order_id=?",id,id).run();
  return state;
}
export async function sweep(env){
  const now=Date.now(),ago=n=>new Date(now-n*60000).toISOString();
  const due=await rows(env,`UPDATE orders SET checked_at=CURRENT_TIMESTAMP,check_attempts=check_attempts+1,
    next_check=?+60000*(1 << check_attempts),status=CASE WHEN status='paid' THEN status ELSE 'reconciliation_required' END
    WHERE order_id IN (SELECT order_id FROM orders WHERE kind!='legacy' AND rail='doku' AND check_attempts<5
    AND (review_reason IS NULL OR review_reason IN ('late_payment','unresolved')) AND (next_check IS NULL OR next_check<=?)
    AND ((deadline<=? AND status IN ('pending','processing','reconciliation_required')) OR (status='paid' AND confirmed_at IS NULL AND paid_at<=?))
    ORDER BY next_check,deadline LIMIT 12) RETURNING order_id,method`,now,now,ago(1),ago(1));
  // A slow provider must not prevent the remaining due orders from being checked.
  for(let i=0;i<due.length;i+=4)await Promise.all(due.slice(i,i+4).map(async o=>{
    try{await reconcile(env,o.order_id);await technical(env,o.method,false)}catch(error){
      const code=error?.providerStatus;
      const label=Number.isInteger(code)&&code>=400&&code<600?'unverified_http_'+code:'unverified';
      await sql(env,"UPDATE orders SET last_check=? WHERE order_id=? AND confirmed_at IS NULL",label,o.order_id).run();
      await technical(env,o.method,true);
    }
  }));
  await env.DB.batch([
    sql(env,`UPDATE orders SET review_reason='unresolved' WHERE kind!='legacy' AND rail='doku' AND review_reason IS NULL AND
       ((status IN ('pending','processing','reconciliation_required') AND (deadline<=? OR check_attempts>=5))
       OR (status='paid' AND confirmed_at IS NULL AND check_attempts>=5))`,ago(15)),
    sql(env,`INSERT OR IGNORE INTO billing_alerts(order_id,reason) SELECT order_id,review_reason FROM orders WHERE review_reason IS NOT NULL`),
    sql(env,`INSERT OR IGNORE INTO billing_alerts(order_id,reason) SELECT order_id,'missing_access' FROM orders o WHERE kind!='legacy' AND status='paid' AND paid_at<=? AND
       ((kind='purchase' AND NOT EXISTS(SELECT 1 FROM entitlements WHERE order_id=o.order_id)) OR (kind='renewal' AND NOT EXISTS(SELECT 1 FROM renewals WHERE order_id=o.order_id)))`,ago(5)),
    sql(env,`INSERT INTO method_health(method,paused) SELECT DISTINCT method,1 FROM orders WHERE method IS NOT NULL AND
      (review_reason='duplicate_payment' OR batch IN (SELECT id FROM inventory WHERE sold+reserved>capacity)) ON CONFLICT(method) DO UPDATE SET paused=1`)
  ]);
}
