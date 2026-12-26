import {rows,sql,fail,hash,uid,day} from './accounts.js';
import {timingSafeEqual} from './index.js';
import {devices,disconnect,access} from './access.js';
import {reconcile} from './payment.js';
export async function admin({env,url,request,body,reply},user){
 const token=request.headers.get('x-kembar-admin');
 if(user.kind!=='web'||!env.ADMIN_TOKEN||!token||user.email!==env.ADMIN_EMAIL||!timingSafeEqual(await hash(token),await hash(env.ADMIN_TOKEN)))fail(403,'admin_required');
 const [, , ,resource,id,action]=url.pathname.split('/');
 const q='%'+(url.searchParams.get('q')||'').slice(0,250)+'%';
 const list=(query,...args)=>rows(env,query,...args);
 if(request.method==='GET'){
   if(resource==='overview'){
     const money=await list(`SELECT currency,sum(coalesce(amount_minor,amount_idr)) gross,sum(CASE WHEN status='refunded' THEN coalesce(amount_minor,amount_idr) ELSE 0 END) refunds,sum(CASE WHEN status='paid' THEN coalesce(amount_minor,amount_idr) ELSE 0 END) net FROM orders WHERE paid_at IS NOT NULL GROUP BY currency`);
     const metrics=await sql(env,`SELECT (SELECT count(*) FROM accounts) accounts,(SELECT count(*) FROM trials) trials,(SELECT count(completed) FROM trials) completed,
      (SELECT count(DISTINCT account_id) FROM orders WHERE status='paid') customers,
      (SELECT count(*) FROM trials t WHERE EXISTS(SELECT 1 FROM orders o WHERE o.account_id=t.account_id AND o.status='paid' AND o.paid_at>=t.started)) converted,
      (SELECT count(*) FROM orders WHERE status='paid' AND kind='renewal') renewals,
      count(CASE WHEN status='unactivated' THEN 1 END) waiting,
      count(CASE WHEN status='active' AND expires_at>? THEN 1 END) active,
      count(CASE WHEN status='active' AND expires_at BETWEEN ? AND ? THEN 1 END) expiring FROM entitlements`,new Date().toISOString(),new Date().toISOString(),new Date(Date.now()+30*day).toISOString()).first();
     return reply({money,metrics});
   }
   if(resource==='batches')return reply(await list(`SELECT i.*,(SELECT count(*) FROM orders WHERE batch=i.id AND status IN ('processing','pending','reconciliation_required')) pending FROM inventory i ORDER BY id`));
   if(resource==='audit')return reply(await list('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100'));
   if(resource==='orders')return reply(await list(`SELECT o.order_id,o.account_id,o.email,o.kind,o.created_at,o.currency,coalesce(o.amount_minor,o.amount_idr) amount,o.status,o.review_reason,r.status refund FROM orders o LEFT JOIN refunds r USING(order_id) WHERE o.email LIKE ? OR o.order_id LIKE ? ORDER BY o.created_at DESC LIMIT 100`,q,q));
   if(resource==='accounts'){
     const accounts=await list(`SELECT DISTINCT a.id,a.email FROM accounts a LEFT JOIN orders o ON a.id=o.account_id WHERE a.email LIKE ? OR o.order_id LIKE ? ORDER BY a.verified_at DESC LIMIT 20`,q,q);
     const result=[];for(const a of accounts)result.push(await access(env,{...a,kind:'web'}));return reply(result);
   }
   if(resource==='funnel')return reply(await list('SELECT event,sum(total) count FROM funnel GROUP BY event'));
 }
 if(request.method!=='POST'||!body.confirm||!body.reason?.trim()||!id)fail(400,'confirmation_required');
 const audit=sql(env,'INSERT INTO audit_logs(actor,action,target,reason) VALUES(?,?,?,?)',user.id,resource+'/'+action,id+(body.device?'/'+body.device:''),body.reason.slice(0,300));
 let change=[];
 if(resource==='batches'){
   if(action==='open')change=[sql(env,`UPDATE pricing_batches SET opened=1 WHERE id=? AND NOT EXISTS(SELECT 1 FROM inventory WHERE id<CAST(? AS INTEGER) AND (sold<capacity OR opened=1)) AND id IN (SELECT id FROM inventory WHERE capacity IS NULL OR sold<capacity)`,id,id)];
   if(action==='close')change=[sql(env,'UPDATE pricing_batches SET opened=0 WHERE id=?',id)];
   if(action==='price'&&[body.idr,body.usd].every(n=>Number.isSafeInteger(n)&&n>0))change=[sql(env,'UPDATE pricing_batches SET idr=?,usd=? WHERE id=?',body.idr,body.usd,id)];
 }else if(resource==='accounts'){
   if(action==='reset')change=[sql(env,'DELETE FROM trials WHERE account_id=? AND completed IS NULL',id)];
   if(action==='remove')change=disconnect(env,id,body.device);
   if(action==='resend')change=[sql(env,`INSERT INTO email_outbox(id,email,template,due) SELECT ?,email,template,0 FROM email_outbox WHERE email=(SELECT email FROM accounts WHERE id=?) AND template IN ('welcome','paid','active','renew','refund') ORDER BY rowid DESC LIMIT 1`,uid(),id)];
 }else if(resource==='orders'&&action==='reconcile'){
   await audit.run();return reply(await reconcile(env,id));
 }
 if(!change.length)fail(400,'unsupported_action');
 await env.DB.batch([...change,audit]);
 if(action==='open'&&!(await sql(env,'SELECT 1 FROM pricing_batches WHERE id=? AND opened=1',id).first()))fail(409,'previous_batch_not_full');
 return reply({ok:true});
}
