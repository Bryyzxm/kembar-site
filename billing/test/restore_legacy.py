"""Verify a private D1 SQL export offline. Only creates new, isolated files."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3

TABLES = ('orders', 'licenses', 'webhook_events', 'polar_revocations', 'rate_limits')
ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check(db):
    require(db.execute("PRAGMA integrity_check").fetchall() == [('ok',)], "integrity check failed")
    require(not db.execute("PRAGMA foreign_key_check").fetchall(), "foreign keys failed")


def verify(source, out):
    out.mkdir(mode=0o700, parents=True, exist_ok=False)
    raw = source.read_bytes()
    restored = out / 'restored.sqlite'
    with sqlite3.connect(restored) as db:
        db.executescript(raw.decode())
        check(db)
        tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
        require(tables == set(TABLES), "expected Polar 0002 only, check ledger before migration")
        columns = {table: [r[1] for r in db.execute(f'PRAGMA table_info({table})')] for table in TABLES}
        require('polar_checkout_id' in columns['orders'] and 'processed' in columns['webhook_events'], 'incomplete 0002')

        def snapshot(conn):
            return {t: conn.execute(f"SELECT {','.join(columns[t])} FROM {t} ORDER BY rowid").fetchall() for t in TABLES}

        before = snapshot(db)
        pending = db.execute("SELECT count(*) FROM orders WHERE status='pending' AND rail='polar'").fetchone()[0]
    db.close()
    migrations = sorted((ROOT / 'migrations').glob('*.sql'))
    require([x.name[:4] for x in migrations] == [f'{i:04d}' for i in range(2, 12)], 'review migration range')
    migrated = out / 'rehearsal.sqlite'
    with sqlite3.connect(restored.as_uri()+'?mode=ro', uri=True) as original, sqlite3.connect(migrated) as scratch:
        check(original)
        require(snapshot(original) == before, 'snapshot mismatch after reopen')
        original.backup(scratch)
        scratch.execute('PRAGMA foreign_keys=ON')
        for script in migrations[1:]:
            scratch.executescript("BEGIN;\n" + script.read_text() + "\nCOMMIT;")
        scratch.execute("INSERT INTO billing_environment VALUES(1,'local')")
    original.close()
    scratch.close()
    with sqlite3.connect(migrated.as_uri()+'?mode=ro', uri=True) as after:
        check(after)
        require(snapshot(after) == before, 'legacy history changed')
        require(after.execute("SELECT count(*) FROM orders WHERE kind IS NOT 'legacy' OR account_id IS NOT NULL").fetchone() == (0,), 'order linked')
        require(after.execute("SELECT count(*),sum(opened),sum(reserved),sum(sold) FROM inventory").fetchone() == (11,0,0,0), 'stock mismatch')
        require(after.execute("SELECT capacity,idr FROM inventory WHERE id=1").fetchone() == (10,149000), 'batch mismatch')
        for table in ('accounts','entitlements','trials','early_access','email_outbox'):
            require(not after.execute('SELECT 1 FROM '+table).fetchone(), 'unexpected data in '+table)
    after.close()
    return dict(sha256=hashlib.sha256(raw).hexdigest(), rows={k:len(v) for k,v in before.items()},
                pending_polar=pending, migrations=[x.name for x in migrations[1:]], environment='local')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('export', type=Path)
    parser.add_argument('out', type=Path)
    args = parser.parse_args()
    print(json.dumps(verify(args.export.resolve(), args.out.resolve()), indent=2))
