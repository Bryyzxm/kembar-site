-- Upgrade an existing Midtrans-only kembar-billing D1 database to support Polar.
-- Apply once:
--   npx wrangler d1 execute kembar-billing --remote --file=migrations/0002_polar.sql

ALTER TABLE orders ADD COLUMN rail TEXT NOT NULL DEFAULT 'midtrans';
ALTER TABLE orders ADD COLUMN amount_minor INTEGER;
ALTER TABLE orders ADD COLUMN currency TEXT NOT NULL DEFAULT 'IDR';
ALTER TABLE orders ADD COLUMN product_id TEXT;
ALTER TABLE orders ADD COLUMN polar_order_id TEXT;
ALTER TABLE orders ADD COLUMN polar_customer_id TEXT;
ALTER TABLE orders ADD COLUMN polar_checkout_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_polar_order_id ON orders(polar_order_id);

ALTER TABLE webhook_events ADD COLUMN rail TEXT NOT NULL DEFAULT 'midtrans';
ALTER TABLE webhook_events ADD COLUMN processed INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS polar_revocations (
  polar_order_id TEXT PRIMARY KEY,
  reason         TEXT NOT NULL,
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket       TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL
);
