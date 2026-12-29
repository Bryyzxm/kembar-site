-- Kembar account billing schema for DOKU Checkout and prepared Polar support.
-- Fresh database: apply once in the chosen local, staging, or production environment.
-- Existing database: use the numbered migrations, never replay this fresh schema.

CREATE TABLE IF NOT EXISTS orders (
  order_id    TEXT PRIMARY KEY,
  rail        TEXT NOT NULL DEFAULT 'doku',      -- doku | polar (legacy: midtrans)
  email       TEXT NOT NULL,
  amount_idr  INTEGER NOT NULL,                  -- DOKU amount in IDR; Polar rows store 0 here
  amount_minor INTEGER,                          -- Polar amount in smallest currency unit (e.g. cents)
  currency    TEXT NOT NULL DEFAULT 'IDR',
  product_id  TEXT,                              -- Polar product ID expected for this order
  status      TEXT NOT NULL DEFAULT 'pending',   -- pending | paid | failed | amount_mismatch | refunded
  license_key TEXT UNIQUE,
  polar_order_id    TEXT,
  polar_customer_id TEXT,
  polar_checkout_id TEXT,
  created_at  TEXT NOT NULL,
  paid_at     TEXT
);

CREATE TABLE IF NOT EXISTS licenses (
  license_key TEXT PRIMARY KEY,
  order_id    TEXT NOT NULL UNIQUE,
  email       TEXT NOT NULL,
  plan        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'active',    -- active | refunded | revoked
  expires_at  TEXT,                              -- NULL = lifetime
  created_at  TEXT NOT NULL
);

-- Idempotency: one row per unique DOKU notification request-id or Polar webhook-id.
-- processed = 0 lets webhook retries resume a delivery whose processing failed mid-way.
CREATE TABLE IF NOT EXISTS webhook_events (
  event_key   TEXT PRIMARY KEY,
  rail        TEXT NOT NULL DEFAULT 'doku',
  order_id    TEXT NOT NULL,
  processed   INTEGER NOT NULL DEFAULT 1,
  received_at TEXT NOT NULL
);

-- Tombstones: a refund/chargeback that arrives before order.paid blocks a late grant.
CREATE TABLE IF NOT EXISTS polar_revocations (
  polar_order_id TEXT PRIMARY KEY,
  reason         TEXT NOT NULL,
  created_at     TEXT NOT NULL
);

-- Per-IP rate limiting for public lookup/validate endpoints.
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket       TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_polar_order_id ON orders(polar_order_id);
CREATE INDEX IF NOT EXISTS idx_licenses_email ON licenses(email);
-- Apply once after the Polar schema. Existing order/key values remain intact.
CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT UNIQUE COLLATE NOCASE NOT NULL,verified_at TEXT NOT NULL);
CREATE TABLE otp_challenges(email TEXT PRIMARY KEY,nonce TEXT UNIQUE NOT NULL,sent INTEGER NOT NULL,attempts INTEGER DEFAULT 0,used INTEGER DEFAULT 0);
CREATE TABLE sessions(digest TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts,kind TEXT NOT NULL,expires INTEGER NOT NULL,device TEXT);
CREATE INDEX account_sessions ON sessions(account_id, device);
CREATE TABLE devices(account_id TEXT REFERENCES accounts,id TEXT,name TEXT,last_seen TEXT,PRIMARY KEY(account_id,id));
CREATE TABLE trials(account_id TEXT PRIMARY KEY REFERENCES accounts,project TEXT UNIQUE,installation TEXT,started TEXT,completed TEXT);
CREATE TABLE pricing_batches(id INTEGER PRIMARY KEY, idr INTEGER NOT NULL CHECK(idr>0),usd INTEGER NOT NULL CHECK(usd>0),capacity INTEGER,opened INTEGER DEFAULT 0);
CREATE UNIQUE INDEX single_open ON pricing_batches(opened) WHERE opened=1;
INSERT INTO pricing_batches(id,idr,usd,capacity) VALUES
 (1,149000,1900,10),(2,159000,2100,10),(3,159000,2100,10),
 (4,169000,2300,10),(5,169000,2300,10),(6,169000,2300,10),
 (7,179000,2500,10),(8,179000,2500,10),(9,179000,2500,10),
 (10,189000,2700,10),(11,199000,2900,NULL);
ALTER TABLE orders ADD COLUMN account_id TEXT REFERENCES accounts;
ALTER TABLE orders ADD COLUMN kind TEXT DEFAULT 'legacy';
ALTER TABLE orders ADD COLUMN batch INTEGER REFERENCES pricing_batches;
ALTER TABLE orders ADD COLUMN redirect TEXT;
ALTER TABLE orders ADD COLUMN special INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN deadline TEXT;
CREATE INDEX customer_orders ON orders(account_id,created_at);
CREATE UNIQUE INDEX checkout_in_progress ON orders(account_id) WHERE status IN ('pending','processing','reconciliation_required','amount_mismatch') AND kind!='legacy';
CREATE TABLE reservations(order_id TEXT PRIMARY KEY REFERENCES orders,batch INTEGER REFERENCES pricing_batches,state TEXT CHECK(state IN ('held','sold','released')),expires TEXT);
CREATE INDEX batch_slots ON reservations(batch,state);
CREATE VIEW inventory AS SELECT b.*,count(CASE WHEN state='sold' THEN 1 END) sold,count(CASE WHEN state='held' THEN 1 END) reserved FROM pricing_batches b LEFT JOIN reservations r ON b.id=r.batch GROUP BY b.id;
CREATE TABLE entitlements(account_id TEXT PRIMARY KEY REFERENCES accounts,order_id TEXT UNIQUE REFERENCES orders,batch INTEGER,amount INTEGER,currency TEXT,status TEXT,activated_at TEXT,expires_at TEXT,remaining INTEGER DEFAULT 0);
CREATE TABLE renewals(order_id TEXT PRIMARY KEY REFERENCES orders,account_id TEXT,previous TEXT,extended TEXT,special INTEGER);
CREATE TABLE refunds(order_id TEXT PRIMARY KEY REFERENCES orders,received TEXT,status TEXT);
CREATE TABLE email_outbox(id TEXT PRIMARY KEY,email TEXT NOT NULL,template TEXT NOT NULL,due INTEGER,attempts INTEGER DEFAULT 0,sent INTEGER);
CREATE INDEX queued ON email_outbox(due) WHERE sent IS NULL;
CREATE TABLE audit_logs(id INTEGER PRIMARY KEY,actor TEXT,action TEXT,target TEXT,reason TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE initiatives(id TEXT PRIMARY KEY,account_id TEXT,expires INTEGER);
CREATE TABLE funnel(day TEXT,event TEXT,total INTEGER,PRIMARY KEY(day,event));
CREATE TRIGGER account_payment AFTER UPDATE OF status ON orders
WHEN NEW.kind!='legacy' AND NEW.status='paid' AND OLD.status!='paid'
BEGIN
 INSERT INTO entitlements(account_id,order_id,batch,amount,currency,status,remaining)
 SELECT NEW.account_id,NEW.order_id,NEW.batch,NEW.amount_idr,NEW.currency,'unactivated',NEW.special WHERE NEW.kind='purchase';
 UPDATE reservations SET state='sold' WHERE order_id=NEW.order_id AND state='held';
 UPDATE pricing_batches SET opened=0 WHERE id=NEW.batch AND id IN (SELECT id FROM inventory WHERE sold>=capacity);
 INSERT INTO email_outbox(id,email,template,due) VALUES('paid-'||NEW.order_id,NEW.email,CASE NEW.kind WHEN 'renewal' THEN 'renew' ELSE 'paid' END,0);
END;
CREATE TRIGGER account_closed AFTER UPDATE OF status ON orders
WHEN NEW.kind!='legacy' AND NEW.status IN ('expired','failed','refunded') AND OLD.status!=NEW.status
BEGIN
 UPDATE reservations SET state='released' WHERE order_id=NEW.order_id AND state='held';
 UPDATE entitlements SET status='refunded' WHERE order_id=NEW.order_id AND NEW.status='refunded';
 INSERT INTO refunds SELECT NEW.order_id,CURRENT_TIMESTAMP,'confirmed' WHERE NEW.status='refunded';
 INSERT INTO email_outbox(id,email,template,due) SELECT 'refund-'||NEW.order_id,NEW.email,'refund',0 WHERE NEW.status='refunded';
END;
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
ALTER TABLE orders ADD COLUMN checked_at TEXT;
ALTER TABLE orders ADD COLUMN review_reason TEXT;
ALTER TABLE orders ADD COLUMN payment_reference TEXT;
CREATE INDEX pending_checks ON orders(status,checked_at,deadline);
-- Existing hosted sessions can have multiple channels. Leave those unbound.
ALTER TABLE orders ADD COLUMN method TEXT;
ALTER TABLE orders ADD COLUMN payment_minutes INTEGER;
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
CREATE TABLE billing_environment(singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 name TEXT NOT NULL CHECK(name IN ('production','staging','local')));
-- Set the singleton separately after verifying the target database and backup.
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

-- Grants are independent of order settlement, inventory and trial consumption.
CREATE TABLE early_access(
 account_id TEXT PRIMARY KEY REFERENCES accounts(id),
 expires_at TEXT NOT NULL,
 revoked_at TEXT,
 changed_at TEXT NOT NULL,
 actor TEXT NOT NULL REFERENCES accounts(id),
 action TEXT NOT NULL CHECK(action IN ('grant','extend','revoke')),
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 300)
);
CREATE TABLE early_access_history(
 id INTEGER PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id),
 actor TEXT NOT NULL REFERENCES accounts(id), action TEXT NOT NULL,
 previous_expiry TEXT, expires_at TEXT NOT NULL, changed_at TEXT NOT NULL, reason TEXT NOT NULL
);
CREATE INDEX grant_events ON early_access_history(account_id,id);
CREATE TRIGGER grant_created AFTER INSERT ON early_access BEGIN
 INSERT INTO early_access_history(account_id,actor,action,expires_at,changed_at,reason)
 VALUES(NEW.account_id,NEW.actor,NEW.action,NEW.expires_at,NEW.changed_at,NEW.reason);
END;
CREATE TRIGGER grant_changed AFTER UPDATE ON early_access BEGIN
 INSERT INTO early_access_history(account_id,actor,action,previous_expiry,expires_at,changed_at,reason)
 VALUES(NEW.account_id,NEW.actor,NEW.action,OLD.expires_at,NEW.expires_at,NEW.changed_at,NEW.reason);
END;
CREATE TRIGGER grant_audit AFTER INSERT ON early_access_history BEGIN
 INSERT INTO audit_logs(actor,action,target,reason,created)
 VALUES(NEW.actor,'accounts/'||NEW.action,NEW.account_id,NEW.reason,NEW.changed_at);
END;

CREATE TABLE dashboard_links(
 digest TEXT PRIMARY KEY, session_digest TEXT NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
 expires INTEGER NOT NULL
);
