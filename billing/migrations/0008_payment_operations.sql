-- Additive. Never replay on a fresh schema. Existing orders remain public.
CREATE TABLE test_waves(
 id TEXT PRIMARY KEY, approved_until TEXT NOT NULL, max_orders INTEGER NOT NULL CHECK(max_orders>0),
 budget_idr INTEGER NOT NULL CHECK(budget_idr>0), approval TEXT NOT NULL CHECK(length(trim(approval))>0)
);
CREATE TABLE test_grants(
 wave TEXT REFERENCES test_waves NOT NULL, account_id TEXT REFERENCES accounts NOT NULL,
 method TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('purchase','renewal')),
 amount INTEGER NOT NULL CHECK(amount>0), gateway_fee INTEGER NOT NULL CHECK(gateway_fee>=0),
 refund_fee INTEGER NOT NULL CHECK(refund_fee>=0), PRIMARY KEY(wave,account_id,method,kind)
);
ALTER TABLE orders ADD COLUMN test_wave TEXT REFERENCES test_waves;
ALTER TABLE orders ADD COLUMN test_cost INTEGER;
ALTER TABLE orders ADD COLUMN check_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN next_check INTEGER;
ALTER TABLE orders ADD COLUMN last_check TEXT;
ALTER TABLE orders ADD COLUMN confirmed_at TEXT;
ALTER TABLE orders ADD COLUMN notification_channel TEXT;
CREATE INDEX scheduled_orders ON orders(next_check,deadline);
CREATE INDEX test_spend ON orders(test_wave);
CREATE TABLE payment_checks(
 id INTEGER PRIMARY KEY,order_id TEXT REFERENCES orders NOT NULL,source TEXT NOT NULL,
 result TEXT NOT NULL,channel TEXT,amount INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX order_checks ON payment_checks(order_id,id);
CREATE TABLE refund_history(
 order_id TEXT REFERENCES orders NOT NULL, event TEXT NOT NULL,amount INTEGER,reference TEXT NOT NULL,
 created TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(order_id,event,reference)
);
CREATE TABLE method_health(method TEXT PRIMARY KEY,failures INTEGER DEFAULT 0,paused INTEGER DEFAULT 0,
 updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE billing_alerts(order_id TEXT REFERENCES orders NOT NULL,reason TEXT NOT NULL,
 created TEXT DEFAULT CURRENT_TIMESTAMP,resolved TEXT,PRIMARY KEY(order_id,reason));
-- Confirmation, grant, inventory and receipt remain in the same transaction.
CREATE TRIGGER grant_private AFTER UPDATE OF status ON orders
WHEN NEW.test_wave IS NOT NULL AND NEW.status='paid' AND OLD.status!='paid'
BEGIN
 INSERT INTO entitlements(account_id,order_id,batch,amount,currency,status,remaining)
 SELECT NEW.account_id,NEW.order_id,11,NEW.amount_idr,NEW.currency,'unactivated',0 WHERE NEW.kind='purchase';
 INSERT INTO email_outbox(id,email,template,due) VALUES('paid-'||NEW.order_id,NEW.email,CASE NEW.kind WHEN 'renewal' THEN 'renew' ELSE 'paid' END,0);
END;
DROP TRIGGER account_payment;
CREATE TRIGGER account_payment AFTER UPDATE OF status ON orders
WHEN NEW.test_wave IS NULL AND NEW.kind!='legacy' AND NEW.status='paid' AND OLD.status!='paid'
BEGIN
 INSERT INTO entitlements(account_id,order_id,batch,amount,currency,status,remaining)
 SELECT NEW.account_id,NEW.order_id,NEW.batch,NEW.amount_idr,NEW.currency,'unactivated',NEW.special WHERE NEW.kind='purchase';
 UPDATE reservations SET state='sold' WHERE order_id=NEW.order_id AND state='held';
 UPDATE pricing_batches SET opened=0 WHERE id=NEW.batch AND id IN (SELECT id FROM inventory WHERE sold>=capacity);
 INSERT INTO email_outbox(id,email,template,due) VALUES('paid-'||NEW.order_id,NEW.email,CASE NEW.kind WHEN 'renewal' THEN 'renew' ELSE 'paid' END,0);
END;
