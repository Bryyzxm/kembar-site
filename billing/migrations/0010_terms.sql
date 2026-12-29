-- Replay still-paid extensions from the original term, including gaps after expiry.
-- Subtracting 365 days twice is incorrect when refunds arrive out of order.
DROP TRIGGER reverse_renewal;
CREATE TRIGGER reverse_renewal AFTER UPDATE OF status ON orders
WHEN NEW.kind='renewal' AND NEW.status='refunded' AND OLD.status='paid'
BEGIN
 UPDATE entitlements SET expires_at=(
   WITH RECURSIVE terms(idx,expiry) AS (
     SELECT 0,(SELECT previous FROM renewals WHERE account_id=NEW.account_id ORDER BY rowid LIMIT 1)
     UNION ALL
     SELECT r.rowid,CASE WHEN o.status='paid' THEN strftime('%Y-%m-%dT%H:%M:%fZ',max(t.expiry,o.paid_at),'+365 days') ELSE t.expiry END
     FROM terms t JOIN renewals r ON r.rowid=(SELECT min(x.rowid) FROM renewals x WHERE x.account_id=NEW.account_id AND x.rowid>t.idx)
     JOIN orders o ON o.order_id=r.order_id
   ) SELECT expiry FROM terms ORDER BY idx DESC LIMIT 1
 ),remaining=CASE WHEN NEW.special=1 THEN 1 ELSE remaining END
 WHERE account_id=NEW.account_id AND EXISTS(SELECT 1 FROM renewals WHERE order_id=NEW.order_id);
END;
ALTER TABLE orders ADD COLUMN settlement TEXT CHECK(settlement IN ('matched','mismatch'));
ALTER TABLE orders ADD COLUMN settled_at TEXT;
