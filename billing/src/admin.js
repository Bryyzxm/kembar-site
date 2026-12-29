import {checkoutMethods} from './channels.js';
import {grant} from './grants.js';
import {rows,sql,fail,hash,uid,day} from './accounts.js';
import {timingSafeEqual} from './index.js';
import {disconnect,accountStates} from './access.js';
import {reconcile} from './payment.js';
export async function admin({env,url,request,body,reply},user){
 const token=request.headers.get('x-kembar-admin');
 if(user.kind!=='web'||!env.ADMIN_TOKEN||!token||user.email!==env.ADMIN_EMAIL||!timingSafeEqual(await hash(token),await hash(env.ADMIN_TOKEN)))fail(403,'admin_required');
 const [, , ,resource,id,action]=url.pathname.split('/');
 const q='%'+(url.searchParams.get('q')||'').slice(0,250)+'%';
 const list=(query,...args)=>rows(env,query,...args);
 if(request.method==='GET'){
   if(resource==='overview'){
     const money=await list(`SELECT currency,sum(coalesce(amount_minor,amount_idr)) gross,sum(CASE WHEN status='refunded' THEN coalesce(amount_minor,amount_idr) ELSE 0 END) refunds,sum(CASE WHEN status='paid' THEN coalesce(amount_minor,amount_idr) ELSE 0 END) net FROM orders WHERE paid_at IS NOT NULL AND test_wave IS NULL GROUP BY currency`);
     const metrics=await sql(env,`SELECT (SELECT count(*) FROM accounts) accounts,(SELECT count(*) FROM early_access WHERE revoked_at IS NULL AND julianday(expires_at)>julianday('now')) early_access,(SELECT count(*) FROM trials) trials,(SELECT count(completed) FROM trials) completed,
      (SELECT count(DISTINCT account_id) FROM orders WHERE test_wave IS NULL AND status='paid') customers,
      (SELECT count(*) FROM trials t WHERE EXISTS(SELECT 1 FROM orders o WHERE o.account_id=t.account_id AND o.test_wave IS NULL AND o.status='paid' AND o.paid_at>=t.started)) converted,
      (SELECT count(*) FROM orders WHERE test_wave IS NULL AND status='paid' AND kind='renewal') renewals,
      count(CASE WHEN status='unactivated' THEN 1 END) waiting,
      count(CASE WHEN status='active' AND expires_at>? THEN 1 END) active,
      count(CASE WHEN status='active' AND expires_at BETWEEN ? AND ? THEN 1 END) expiring FROM entitlements WHERE order_id NOT IN (SELECT order_id FROM orders WHERE test_wave IS NOT NULL)`,new Date().toISOString(),new Date().toISOString(),new Date(Date.now()+30*day).toISOString()).first();
     return reply({money,metrics});
   }
   if(resource==='batches')return reply(await list(`SELECT i.*,(SELECT count(*) FROM orders WHERE test_wave IS NULL AND batch=i.id AND status IN ('processing','pending','reconciliation_required')) pending FROM inventory i ORDER BY id`));
   if(resource==='audit')return reply(await list('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100'));
   if(resource==='alerts')return reply(await list(`SELECT b.*,o.method,o.status FROM billing_alerts b JOIN orders o USING(order_id) WHERE resolved IS NULL ORDER BY b.created LIMIT 100`));
   if(resource==='methods'){
     const health=await list(`SELECT h.*,(SELECT count(*) FROM orders WHERE method=h.method AND test_wave IS NULL AND status='paid') sales FROM method_health h`);
     for(const {code} of checkoutMethods(env))if(!health.some(h=>h.method===code))health.push({method:code,paused:0,failures:0,sales:0});
     return reply(health);
   }
   if(resource==='refunds')return reply(await list('SELECT * FROM refund_history ORDER BY created DESC LIMIT 100'));
   if(resource==='waves')return reply(await list(`SELECT w.id,w.approved_until,w.max_orders,w.budget_idr,count(o.order_id) used,coalesce(sum(o.test_cost),0) committed FROM test_waves w LEFT JOIN orders o ON w.id=o.test_wave GROUP BY w.id`));
   if(resource==='orders')return reply(await list(`SELECT o.order_id,o.account_id,o.email,o.kind,o.method,o.paid_at,o.settlement,o.settled_at,o.deadline,o.test_wave,o.test_cost,o.check_attempts,o.last_check,o.confirmed_at,o.created_at,o.currency,coalesce(o.amount_minor,o.amount_idr) amount,o.status,o.review_reason,r.status refund FROM orders o LEFT JOIN refunds r USING(order_id) WHERE o.email LIKE ? OR o.order_id LIKE ? ORDER BY o.created_at DESC LIMIT 100`,q,q));
   if(resource==='accounts'){
     const accounts=await list(`SELECT DISTINCT a.id,a.email FROM accounts a LEFT JOIN orders o ON a.id=o.account_id WHERE a.email LIKE ? OR o.order_id LIKE ? ORDER BY a.verified_at DESC LIMIT 20`,q,q);
     return reply(await accountStates(env,accounts.map(a=>({...a,kind:'web'}))));
   }
   if(resource==='funnel')return reply(await list('SELECT event,sum(total) count FROM funnel GROUP BY event'));
 }
 if(request.method!=='POST'||body.confirm!==true||typeof body.reason!=='string'||!body.reason.trim()||!id)fail(400,'confirmation_required');
 const audit=sql(env,'INSERT INTO audit_logs(actor,action,target,reason) VALUES(?,?,?,?)',user.id,resource+'/'+action,id+(body.device?'/'+body.device:''),body.reason.slice(0,300));
 let change=[];
 if(resource==='batches'){
   if(action==='capacity'){
     if(!Number.isSafeInteger(body.capacity)||body.capacity<1)fail(400,'invalid_capacity');
     const [updated]=await env.DB.batch([
       sql(env,`UPDATE pricing_batches SET capacity=?,opened=CASE WHEN ?=(SELECT sold FROM inventory WHERE id=?) THEN 0 ELSE opened END
         WHERE id=? AND id<11 AND id IN (SELECT id FROM inventory WHERE sold+reserved<=?)
         AND NOT EXISTS(SELECT 1 FROM inventory WHERE id>CAST(? AS INTEGER) AND (opened OR sold+reserved>0)) RETURNING id`,body.capacity,body.capacity,id,id,body.capacity,id),
       sql(env,"INSERT INTO audit_logs(actor,action,target,reason) SELECT ?,'batches/capacity',?,? WHERE changes()=1",user.id,id,body.reason.trim().slice(0,300))]);
     if(!updated.results.length)fail(409,'capacity_conflict');
     return reply({ok:true});
   }
   if(action==='open')change=[sql(env,`UPDATE pricing_batches SET opened=1 WHERE id=? AND NOT EXISTS(SELECT 1 FROM inventory WHERE id<CAST(? AS INTEGER) AND (sold<capacity OR opened=1)) AND id IN (SELECT id FROM inventory WHERE capacity IS NULL OR sold<capacity)`,id,id)];
   if(action==='close')change=[sql(env,'UPDATE pricing_batches SET opened=0 WHERE id=?',id)];
   if(action==='price'&&[body.idr,body.usd].every(n=>Number.isSafeInteger(n)&&n>0))change=[sql(env,'UPDATE pricing_batches SET idr=?,usd=? WHERE id=?',body.idr,body.usd,id)];
 }else if(resource==='accounts'){
   if(['grant','extend','revoke'].includes(action))return reply(await grant(env,user.id,id,action,body));
   if(action==='reset')change=[sql(env,'DELETE FROM trials WHERE account_id=? AND completed IS NULL',id)];
   if(action==='remove')change=disconnect(env,id,body.device);
   if(action==='resend')change=[sql(env,`INSERT INTO email_outbox(id,email,template,due) SELECT ?,email,template,0 FROM email_outbox WHERE email=(SELECT email FROM accounts WHERE id=?) AND template IN ('welcome','paid','active','renew','refund') ORDER BY rowid DESC LIMIT 1`,uid(),id)];
 }else if(resource==='methods'&&['pause','resume'].includes(action)){
   change=[sql(env,`INSERT INTO method_health(method,paused) VALUES(?,?) ON CONFLICT(method) DO UPDATE SET paused=excluded.paused,failures=0,updated=CURRENT_TIMESTAMP`,id,Number(action==='pause'))];
 }else if(resource==='orders'&&action==='revoke-test'){
   const order=await sql(env,`SELECT account_id FROM orders WHERE order_id=? AND test_wave IS NOT NULL AND kind='purchase'`,id).first();
   if(!order)fail(409,'not_private');
   change=[sql(env,"UPDATE entitlements SET status='revoked' WHERE order_id=? AND status IN ('active','unactivated')",id),sql(env,"DELETE FROM sessions WHERE account_id=? AND kind='desktop'",order.account_id)];
 }else if(resource==='orders'&&action==='confirm-refund'){
   const ref=body.reference;
   if(typeof ref!=='string'||!/^[\w-]{3,80}$/.test(ref)||!Number.isSafeInteger(body.amount))fail(400,'invalid_refund');
   const order=await sql(env,"SELECT amount_idr,status FROM orders WHERE order_id=? AND kind!='legacy' AND rail='doku' AND paid_at IS NOT NULL",id).first();
   if(!order||!['paid','refunded'].includes(order.status)||order.amount_idr!==body.amount)fail(409,'refund_mismatch');
   change=[sql(env,"INSERT OR IGNORE INTO refund_history(order_id,event,amount,reference) VALUES(?,'support_confirmed',?,?)",id,body.amount,ref),
     sql(env,"UPDATE orders SET status='refunded',review_reason=NULL WHERE order_id=? AND status='paid'",id),
     sql(env,"UPDATE billing_alerts SET resolved=CURRENT_TIMESTAMP WHERE order_id=? AND reason IN ('partial_refund','dispute','refund_review')",id)];
 }else if(resource==='orders'&&action==='settlement'&&['matched','mismatch'].includes(body.outcome)){
   const order=await sql(env,"SELECT settlement FROM orders WHERE order_id=? AND kind!='legacy' AND rail='doku' AND paid_at IS NOT NULL",id).first();
   if(!order)fail(409,'not_paid');
   change=[sql(env,'UPDATE orders SET settlement=?,settled_at=CURRENT_TIMESTAMP WHERE order_id=?',body.outcome,id)];
   if(body.outcome==='mismatch')change.push(sql(env,`INSERT INTO billing_alerts(order_id,reason) VALUES(?,'settlement_mismatch') ON CONFLICT(order_id,reason) DO UPDATE SET resolved=NULL`,id));
   else change.push(sql(env,`UPDATE billing_alerts SET resolved=CURRENT_TIMESTAMP WHERE order_id=? AND reason='settlement_mismatch'`,id));
 }else if(resource==='orders'&&action==='reconcile'){
   await audit.run();return reply(await reconcile(env,id));
 }
 if(!change.length)fail(400,'unsupported_action');
 await env.DB.batch([...change,audit]);
 if(action==='open'&&!(await sql(env,'SELECT 1 FROM pricing_batches WHERE id=? AND opened=1',id).first()))fail(409,'previous_batch_not_full');
 return reply({ok:true});
}
