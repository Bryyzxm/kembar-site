import {sql,day,deliver,fail} from './accounts.js';
import {sweep} from './payment.js';

// Repeatable per term, even when two cron invocations overlap.
export async function reminders(env,now=Date.now()){
 const iso=n=>new Date(now+n*day).toISOString();
 const jobs=[[14,'14'],[7,'7'],[1,'1'],[0,'expired'],[-23,'grace']].map(([offset,name])=>
   sql(env,`INSERT OR IGNORE INTO email_outbox(id,email,template,due)
     SELECT e.order_id||'-'||e.expires_at||'-'||?,a.email,?,? FROM entitlements e
     JOIN accounts a ON a.id=e.account_id WHERE e.status='active' AND e.expires_at>? AND e.expires_at<=?
     AND (?!='grace' OR e.remaining=1)`,name,name,now,iso(offset-1),iso(offset),name));
 await env.DB.batch([...jobs,sql(env,'DELETE FROM dashboard_links WHERE expires<=?',now),sql(env,'DELETE FROM sessions WHERE expires<=?',now),sql(env,'DELETE FROM initiatives WHERE expires<=?',now),sql(env,'DELETE FROM otp_challenges WHERE sent<=?',now-600000)]);
}
export async function scheduled(event,env){
 await Promise.all([sweep(env),reminders(env).then(()=>deliver(env))]);
}
const events=new Set(['landing','demo','download','login','ai_connected','trial_start','first_export','upgrade','checkout','payment','activated','second_project','renewal']);
export async function measure({env,body,reply}){
 if(body.consent!==true||!events.has(body.event))fail(400,'consent_required');
 await sql(env,`INSERT INTO funnel VALUES(date('now'),?,1) ON CONFLICT(day,event) DO UPDATE SET total=total+1`,body.event).run();
 return reply({ok:true});
}
