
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
