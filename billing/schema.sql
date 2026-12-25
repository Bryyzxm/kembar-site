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
