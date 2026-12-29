-- Existing hosted sessions can have multiple channels. Leave those unbound.
ALTER TABLE orders ADD COLUMN method TEXT;
ALTER TABLE orders ADD COLUMN payment_minutes INTEGER;
