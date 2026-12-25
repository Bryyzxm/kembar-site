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
