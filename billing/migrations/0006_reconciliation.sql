ALTER TABLE orders ADD COLUMN checked_at TEXT;
ALTER TABLE orders ADD COLUMN review_reason TEXT;
ALTER TABLE orders ADD COLUMN payment_reference TEXT;
CREATE INDEX pending_checks ON orders(status,checked_at,deadline);
