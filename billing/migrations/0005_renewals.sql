CREATE TRIGGER extend_access AFTER UPDATE OF status ON orders
WHEN NEW.kind='renewal' AND NEW.status='paid' AND OLD.status!='paid'
BEGIN
 -- Adopt a finite legacy term on its first renewal. Keep the original key intact.
 INSERT OR IGNORE INTO entitlements(account_id,order_id,batch,amount,currency,status,activated_at,expires_at)
 SELECT NEW.account_id,l.order_id,11,NEW.amount_idr,NEW.currency,'active',l.created_at,l.expires_at
 FROM licenses l JOIN orders o USING(order_id) WHERE o.account_id=NEW.account_id AND l.status='active' AND l.expires_at IS NOT NULL ORDER BY l.expires_at DESC LIMIT 1;
 INSERT INTO renewals SELECT NEW.order_id,NEW.account_id,expires_at,
 strftime('%Y-%m-%dT%H:%M:%fZ',max(expires_at,NEW.paid_at),'+365 days'),NEW.special
 FROM entitlements WHERE account_id=NEW.account_id AND status='active' AND expires_at IS NOT NULL AND remaining>=NEW.special;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM renewals WHERE order_id=NEW.order_id) THEN RAISE(ABORT,'review renewal') END;
 UPDATE entitlements SET expires_at=(SELECT extended FROM renewals WHERE order_id=NEW.order_id),remaining=0 WHERE account_id=NEW.account_id;
END;
CREATE TRIGGER reverse_renewal AFTER UPDATE OF status ON orders
WHEN NEW.kind='renewal' AND NEW.status='refunded' AND OLD.status='paid'
BEGIN
 UPDATE entitlements SET expires_at=CASE WHEN expires_at=(SELECT extended FROM renewals WHERE order_id=NEW.order_id)
 THEN (SELECT previous FROM renewals WHERE order_id=NEW.order_id) ELSE strftime('%Y-%m-%dT%H:%M:%fZ',expires_at,'-365 days') END WHERE account_id=NEW.account_id;
END;
