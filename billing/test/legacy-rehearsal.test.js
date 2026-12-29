// In-memory rehearsal only. Never import a customer dump or use a remote binding here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import worker from '../src/index.js';
import { makeD1, SCHEMA_SQL } from './helpers/d1.js';
import { polarEnv, polarEvent, polarOrder, postPolar, POLAR_PRODUCT_ID } from './helpers/polar.js';

const migrations = new URL('../migrations/', import.meta.url);
const files = readdirSync(migrations)
  .filter((n) => /^\d{4}_.*\.sql$/.test(n) && Number(n.slice(0, 4)) >= 3)
  .sort();
const sql = (name) => readFileSync(new URL(name, migrations), 'utf8');
const aliases = ['buyer+old@example.org', 'buy.er@gmail.com', 'buyer@googlemail.com'];
const normal = 'buyer.name@example.org';

function migrated(t) {
  assert.deepEqual(
    files.map((f) => f.slice(0, 4)),
    ['0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010', '0011'],
  );
  const prefix = SCHEMA_SQL.indexOf(sql(files[0]));
  assert.ok(prefix > 0);
  const db = makeD1(SCHEMA_SQL.slice(0, prefix));
  const d = db.raw;
  t.after(() => d.close());
  d.exec('PRAGMA foreign_keys=ON');
  for (const [i, email] of [...aliases, normal].entries()) {
    d.prepare(
      "INSERT INTO orders(order_id,rail,email,amount_idr,status,license_key,created_at) VALUES(?,'polar',?,0,'paid',?,'2025')",
    ).run('old' + i, email, 'key' + i);
    d.prepare("INSERT INTO licenses VALUES(?,?,?,'first','active',NULL,'2025')").run(
      'key' + i,
      'old' + i,
      email,
    );
  }
  d.exec(
    "INSERT INTO orders(order_id,rail,email,amount_idr,status,created_at) VALUES('open','polar','pending@example.org',0,'pending','2025')",
  );
  d.prepare("UPDATE orders SET product_id=?,currency='usd',amount_minor=2300 WHERE order_id='open'").run(
    POLAR_PRODUCT_ID,
  );
  const columns = d
    .prepare('PRAGMA table_info(orders)')
    .all()
    .map((row) => row.name)
    .join(',');
  const snapshot = () => [
    d.prepare('SELECT ' + columns + ' FROM orders ORDER BY order_id').all(),
    d.prepare('SELECT * FROM licenses ORDER BY order_id').all(),
  ];
  const before = snapshot();
  for (const file of files) d.exec(sql(file));
  assert.deepEqual(snapshot(), before, 'migration changed a legacy financial or license field');
  assert.equal(
    d.prepare("SELECT count(*) n FROM orders WHERE kind='legacy' AND account_id IS NULL").get().n,
    5,
  );
  assert.equal(d.prepare('SELECT count(*) n FROM inventory WHERE opened OR sold OR reserved').get().n, 0);
  assert.deepEqual(d.prepare('PRAGMA foreign_key_check').all(), []);
  return db;
}

async function scenario(t) {
  const db = migrated(t);
  const env = polarEnv(db, {
    LICENSE_DAYS: '365',
    RESEND_API_KEY: 'fixture',
    OTP_SECRET: crypto.randomUUID(),
    SALES_PAUSED: 'true',
    CHECKOUT_DISABLED: 'true',
  });
  delete env.LEGACY_CHECKOUT;
  const inbox = new Map();
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    const mail = JSON.parse(options.body);
    if (mail.subject.includes('Kode')) inbox.set(mail.to[0], mail.text.match(/\d{6}/)[0]);
    return Response.json({ ok: true });
  });
  async function call(path, body, cookie = '', status = 200) {
    const request = new Request('https://billing.example/v1/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const response = await worker.fetch(request, env);
    assert.equal(response.status, status, path);
    return { data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  async function login(email) {
    await call('auth/request-otp', { email });
    const code = inbox.get(email);
    assert.ok(code);
    await call('auth/verify-otp', { email, code: 'wrong' }, '', 401);
    assert.equal(db.raw.prepare('SELECT count(*) n FROM accounts WHERE email=?').get(email).n, 0);
    const { cookie } = await call('auth/verify-otp', { email, code });
    assert.ok(cookie);
    return async () => (await call('access', null, cookie)).data;
  }
  return { env, d: db.raw, inbox, call, login };
}

test('legacy OTP binds exact buyers only and never claims a similar mailbox', async (t) => {
  const { d, inbox, call, login } = await scenario(t);
  for (const email of aliases) {
    for (const route of ['request-otp', 'verify-otp']) {
      assert.equal((await call('auth/' + route, { email }, '', 400)).data.error, 'email_alias');
    }
    assert.ok(!inbox.has(email));
  }
  const exact = await login(normal);
  assert.equal((await exact()).source, 'legacy');
  assert.equal((await exact()).expires_at, null);
  assert.equal((await exact()).can_export, true);
  for (const email of ['buyer@gmail.com', 'buyer@example.org']) {
    const other = await login(email);
    assert.equal((await other()).source, 'trial', 'similar mailbox inherited a legacy purchase');
  }
  assert.deepEqual(
    d
      .prepare('SELECT order_id FROM orders WHERE account_id IS NOT NULL')
      .all()
      .map((o) => o.order_id),
    ['old3'],
  );
  assert.equal(d.prepare('SELECT count(*) n FROM entitlements').get().n, 0);
});

test('operator rehearsal for one reviewed license preserves payer and can roll back', async (t) => {
  const { d, login } = await scenario(t);
  const destination = await login('independent@example.org');
  const { account_id: id, source } = await destination();
  assert.equal(source, 'trial');
  const original = () => [
    d.prepare('SELECT * FROM orders ORDER BY order_id').all(),
    d.prepare('SELECT * FROM licenses ORDER BY order_id').all(),
    d.prepare('SELECT * FROM audit_logs').all(),
  ];
  const before = original();
  // Only model the effect of a reviewed support decision on a disposable DB.
  // Verification of the original mailbox and merchant evidence is external to this test.
  function applyFixture() {
    d.exec('BEGIN');
    const order = d
      .prepare(
        "UPDATE orders SET account_id=? WHERE order_id='old0' AND account_id IS NULL AND status='paid'",
      )
      .run(id);
    assert.equal(order.changes, 1);
    const license = d
      .prepare(
        "UPDATE licenses SET email=(SELECT email FROM accounts WHERE id=?) WHERE order_id='old0' AND status='active'",
      )
      .run(id);
    assert.equal(license.changes, 1);
    d.exec(
      "INSERT INTO audit_logs(actor,action,target,reason) VALUES('fixture','legacy_recovery','old0','synthetic case')",
    );
  }
  applyFixture();
  d.exec('ROLLBACK');
  assert.deepEqual(original(), before);
  assert.equal((await destination()).source, 'trial');
  applyFixture();
  d.exec('COMMIT');
  const state = await destination();
  assert.equal(state.source, 'legacy');
  assert.equal(state.plan, 'first');
  assert.equal(state.expires_at, null);
  assert.equal(state.can_export, true);
  assert.equal(d.prepare("SELECT email FROM orders WHERE order_id='old0'").get().email, aliases[0]);
  assert.equal(d.prepare("SELECT license_key FROM licenses WHERE order_id='old0'").get().license_key, 'key0');
  assert.equal(d.prepare('SELECT count(*) n FROM orders WHERE account_id IS NOT NULL').get().n, 1);
  assert.equal(d.prepare('SELECT count(*) n FROM accounts').get().n, 1);
  d.exec("UPDATE licenses SET status='refunded' WHERE order_id='old0'");
  assert.equal((await destination()).can_export, false);
  assert.equal(d.prepare('SELECT count(*) n FROM audit_logs').get().n, 1);
});

test('legacy pending Polar order settles once after migration, refund survives late payment', async (t) => {
  const { env, d, login } = await scenario(t);
  const buyer = await login('pending@example.org');
  assert.equal((await buyer()).source, 'trial');
  const paid = polarEvent('order.paid', polarOrder('open'));
  const notify = async (event) => assert.equal((await postPolar(worker, env, event)).response.status, 200);
  // Simulate a clock tick between capturing the grant timestamp and writing the license.
  const clock = Date.now;
  const tick = t.mock.method(Date, 'now', () => clock() + 1000);
  await notify(paid);
  tick.mock.restore();
  const active = await buyer();
  assert.equal(active.source, 'legacy');
  assert.equal(active.status, 'active');
  assert.equal(Date.parse(active.expires_at) - Date.parse(active.activated_at), 365 * 86400000);
  await notify(paid);
  assert.equal((await buyer()).expires_at, active.expires_at);
  assert.equal(d.prepare("SELECT count(*) n FROM licenses WHERE order_id='open'").get().n, 1);
  await notify(
    polarEvent('order.refunded', polarOrder('open', { status: 'refunded', refunded_amount: 2300 })),
  );
  await notify(paid);
  assert.equal((await buyer()).status, 'refunded');
  assert.equal((await buyer()).can_export, false);
  for (const table of ['reservations', 'entitlements']) {
    assert.equal(d.prepare('SELECT count(*) n FROM ' + table).get().n, 0);
  }
});
