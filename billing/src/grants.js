import {sql,fail,day} from './accounts.js';

// A WIB calendar date includes the entire last day. Store an exclusive UTC instant.
function deadline(value, now){
  if(typeof value !== 'string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail(400,'invalid_end_date');
  const midnight = Date.parse(value+'T00:00:00Z');
  if(!Number.isFinite(midnight)||new Date(midnight).toISOString().slice(0,10)!==value)
    fail(400,'invalid_end_date');
  const end = new Date(midnight+day*17/24).toISOString();
  if(end<=now)fail(400,'invalid_end_date');
  return end;
}

export async function grant(env,actor,id,action,body){
  const now=new Date().toISOString(),reason=body.reason.trim();
  if(reason.length>300)fail(400,'invalid_reason');
  const end=action==='revoke'?null:deadline(body.end_date,now);
  // A conditional write and its history/audit triggers are one SQLite statement.
  const result=await sql(env,`
    INSERT INTO early_access(account_id,expires_at,changed_at,actor,action,reason)
    SELECT a.id,coalesce(?,g.expires_at),?,?,?,? FROM accounts a
    LEFT JOIN early_access g ON a.id=g.account_id
    WHERE a.id=? AND length(trim(a.verified_at))>0 AND (
      (?='grant' AND (g.account_id IS NULL OR g.revoked_at IS NOT NULL OR g.expires_at<=?))
      OR (? IN ('extend','revoke') AND g.revoked_at IS NULL AND g.expires_at>?
          AND (?='revoke' OR ?>g.expires_at)))
    ON CONFLICT(account_id) DO UPDATE SET
      expires_at=excluded.expires_at,changed_at=excluded.changed_at,
      revoked_at=CASE WHEN excluded.action='revoke' THEN excluded.changed_at END,
      actor=excluded.actor,action=excluded.action,reason=excluded.reason
    RETURNING expires_at,revoked_at`,end,now,actor,action,reason,id,action,now,action,now,action,end).first();
  if(!result)fail(409,'grant_conflict');
  return result;
}
