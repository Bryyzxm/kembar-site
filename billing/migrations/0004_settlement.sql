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
