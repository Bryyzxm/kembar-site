-- Kembar billing sidecar (DOKU + Polar). Fresh install, apply once:
--   npx wrangler d1 execute kembar-billing --remote --file=schema.sql
-- Existing DB with the Polar migration: no schema change is needed; DOKU orders
--   explicitly store rail='doku' in the existing columns.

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
