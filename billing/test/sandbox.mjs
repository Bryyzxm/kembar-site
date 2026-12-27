// Opt-in DOKU Checkout exercise. Local database, synthetic email, no account settings changed.
import { readFileSync, lstatSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { verify, createPublicKey, randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { fixture } from './helpers/local.js';
import { dokuNotification, signDoku } from './helpers/doku.js';
import { reconcile } from '../src/payment.js';
import worker from '../src/index.js';

const expiry = process.argv[2] === '--sandbox-expiry';
const live = process.argv[2] === '--sandbox' || expiry;
const rehearsal = process.argv[2] === '--rehearse';
const site = 'http://127.0.0.1:8779',
  api = 'http://127.0.0.1:8789';
const method = process.argv[3] || 'VIRTUAL_ACCOUNT_BNI';
const email = 'sandbox-' + randomUUID().slice(0, 8) + '@example.org';
const network = globalThis.fetch;
let website,
  f,
  browser,
  listener,
  tunnel,
  origin,
  invoice,
  checkoutSent = false,
  confirmed = false,
  checked = false;
let step = 'configuration';
function requireOK(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { name: 'SetupError' });
}
function credentials() {
  const path = existsSync('.dev.vars.sandbox') ? '.dev.vars.sandbox' : '.dev.vars';
  requireOK(existsSync(path), 'Missing Sandbox credentials. Run python3 test/configure-sandbox.py locally.');
  const meta = lstatSync(path);
  requireOK(
    meta.isFile() && meta.uid === process.getuid() && !(meta.mode & 0o077),
    'Expected an owner-only local file (chmod 600).',
  );
  const {
    DOKU_CLIENT_ID: id,
    DOKU_SECRET_KEY: key,
    DOKU_IS_PRODUCTION: prod,
  } = parseEnv(readFileSync(path, 'utf8'));
  requireOK(
    prod === 'false' && id?.startsWith('MCH-') && key && id !== 'MCH-0001-TEST',
    'Require DOKU_IS_PRODUCTION=false and Sandbox merchant credentials.',
  );
  return { DOKU_CLIENT_ID: id, DOKU_SECRET_KEY: key };
}
async function receive(req, res) {
  // The tunnel has its own listener. Never expose site, auth, fixture or admin routes.
  res.setHeader('X-Kembar-Listener', 'sandbox-only');
  const finish = (code) => {
    res.writeHead(code);
    res.end();
  };
  if (req.method !== 'POST' || req.url !== '/webhook/doku') return finish(404);
  try {
    const chunks = [];
    let n = 0;
    for await (const b of req) {
      if ((n += b.length) > 65536) return finish(413);
      chunks.push(b);
    }
    const body = Buffer.concat(chunks),
      data = JSON.parse(body.toString());
    if (!invoice || data.order?.invoice_number !== invoice) return finish(404);
    const r = await worker.fetch(
      new Request(origin + req.url, { method: 'POST', headers: req.headers, body }),
      f.env,
    );
    const result = await r.json();
    if (
      r.ok &&
      result.status === 'paid' &&
      data.transaction?.status === 'SUCCESS' &&
      data.channel?.id === method
    )
      confirmed = true;
    finish(r.status);
  } catch {
    finish(400);
  }
}
async function openTunnel(local) {
  tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', local], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Tunnel timed out')), 30000);
    tunnel.once('error', () => {
      clearTimeout(timer);
      reject(new Error('cloudflared unavailable'));
    });
    tunnel.once('exit', () => {
      clearTimeout(timer);
      reject(new Error('Tunnel stopped'));
    });
    tunnel.stderr.on('data', (b) => {
      const match = String(b).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/);
      if (match) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    });
  });
}
async function provider(url, options) {
  const checkout = url === 'https://api-sandbox.doku.com/checkout/v1/payment';
  if (checkout) {
    const data = JSON.parse(options.body);
    requireOK(
      !checkoutSent &&
        data.order.amount === 149000 &&
        data.order.currency === 'IDR' &&
        data.customer.email === email &&
        data.payment.payment_due_date === 15 &&
        data.payment.payment_method_types.join(',') === method &&
        data.additional_info.override_notification_url === origin + '/webhook/doku',
      'Unexpected checkout',
    );
    invoice = data.order.invoice_number;
    checkoutSent = true;
  } else
    requireOK(
      invoice && url === 'https://api-sandbox.doku.com/orders/v1/status/' + invoice,
      'Unexpected provider',
    );
  const res = await network(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) });
  console.log(checkout ? 'Sandbox Checkout API' : 'Sandbox Check Status API', res.status);
  if (!checkout && res.ok) {
    const data = await res.clone().json();
    checked =
      data.order?.invoice_number === invoice &&
      Number(data.order.amount) === 149000 &&
      data.transaction?.status === 'SUCCESS';
  }
  return res;
}
function stop() {
  website?.close();
  website?.closeAllConnections();
  tunnel?.kill();
  listener?.close();
  listener?.closeAllConnections();
  f?.close();
}
async function run() {
  requireOK(
    (live || rehearsal) && /^VIRTUAL_ACCOUNT_[A-Z0-9_]+$/.test(method),
    'Use --rehearse, --sandbox or --sandbox-expiry [VIRTUAL_ACCOUNT_BNI]',
  );
  const keys = live ? credentials() : {};
  step = 'browser and webhook listener';
  browser = await chromium.launch({ headless: !live });
  listener = createServer(receive);
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const local = 'http://127.0.0.1:' + listener.address().port;
  origin = live ? await openTunnel(local) : local;
  f = await fixture({ origin, gateway: live ? provider : undefined });
  Object.assign(f.env, keys, { DOKU_IS_PRODUCTION: 'false', DOKU_METHODS_15M: method });
  for (const path of ['/v1/me', '/v1/admin/overview', '/webhook/doku'])
    requireOK((await network(local + path)).status === 404, 'Route exposed');
  if (live) {
    step = 'tunnel readiness';
    let ready = false;
    for (let i = 0; i < 12 && !ready; i++) {
      await sleep(1250);
      const r = await network(origin + '/webhook/doku', {
        method: 'POST',
        body: '{}',
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      }).catch(() => null);
      ready = r?.status === 404 && r.headers.get('x-kembar-listener') === 'sandbox-only';
    }
    requireOK(ready, 'Tunnel not ready');
  }
  const page = await browser.newPage({ viewport: { width: 390, height: 860 } });
  page.setDefaultTimeout(12000);
  website = createServer((req, res) => {
    const path = new URL(req.url, site).pathname;
    const html = /^\/(pricing|login|buy|payment\/status)\/$/.test(path);
    if (!html && !/^\/assets\/commerce\.(js|css)$/.test(path)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader(
      'content-type',
      html ? 'text/html; charset=utf-8' : path.endsWith('.js') ? 'text/javascript' : 'text/css',
    );
    res.end(readFileSync('../site' + path + (html ? 'index.html' : '')));
  });
  website.listen(8779, '127.0.0.1');
  await once(website, 'listening');
  if (rehearsal)
    await page.route('https://sandbox.doku.com/**', (r) => r.fulfill({ body: 'Local checkout rehearsal' }));
  step = 'local OTP and price';
  await page.goto(site + '/pricing/?lang=en');
  await page.getByText('Buy Kembar').click();
  step = 'email';
  await page.locator('input[type=email]').fill(email);
  await page.getByText('Send code').click();
  step = 'otp';
  const field = page.locator('input[autocomplete=one-time-code]');
  await field.waitFor();
  await field.fill(f.inbox.get(email));
  await page.getByText('Verify', { exact: true }).click();
  step = 'hosted checkout';
  const [checkout] = await Promise.all([
    page.waitForResponse((r) => r.url() === api + '/v1/checkout' && r.request().method() === 'POST', {
      timeout: 30000,
    }),
    page.getByText('Pay with DOKU').click(),
  ]);
  requireOK(checkout.ok(), 'Checkout rejected');
  await page.waitForURL('https://sandbox.doku.com/**', { waitUntil: 'domcontentloaded' });
  const row = (sql) => f.raw.prepare(sql).get();
  const o = row('SELECT * FROM orders');
  requireOK(
    o.amount_idr === 149000 && o.status === 'pending' && !row('SELECT * FROM entitlements'),
    'Premature activation',
  );
  requireOK(row('SELECT reserved FROM inventory WHERE id=1').reserved === 1, 'Missing reservation');
  if (expiry) {
    step = 'unpaid Sandbox order expiry';
    console.log('Leave this unpaid. Checking the Sandbox order 61 seconds after its deadline.');
    await page.close();
    await sleep(Math.max(0, Date.parse(o.deadline) + 61000 - Date.now()));
    const state = await reconcile(f.env, invoice);
    const stock = row('SELECT reserved,sold FROM inventory WHERE id=1');
    requireOK(
      state.status === 'expired' && !stock.reserved && !stock.sold && !row('SELECT * FROM entitlements'),
      'Unconfirmed expiry',
    );
    console.log('DOKU SANDBOX UNPAID EXPIRY PASS. No payment channel selected.');
    return;
  }
  if (rehearsal) {
    invoice = o.order_id;
    const signed = signDoku(dokuNotification(invoice, { amount: 149000, channelId: method }));
    const send = (body) => network(origin + '/webhook/doku', { method: 'POST', headers: signed.headers, body });
    requireOK(
      (await send(signed.body + ' ')).status === 403 && !row('SELECT * FROM entitlements'),
      'Unverified callback accepted',
    );
    requireOK((await send(signed.body)).ok && (await send(signed.body)).ok, 'Callback failed');
    await page.goto(site + '/payment/status/?order_id=' + invoice);
  } else {
    console.log('Sandbox hosted checkout opened. Complete only the test VA in the official simulator.', method);
    const simulator = await page.context().newPage();
    await simulator.goto('https://sandbox.doku.com/integration/simulator/');
    await page.bringToFront();
  }
  step = 'signed webhook and browser return';
  await page.getByText('Payment received.', { exact: true }).waitFor({ timeout: live ? 960000 : 12000 });
  requireOK(
    page.url().startsWith(site + '/payment/status/') &&
      new URL(page.url()).searchParams.get('order_id') === invoice,
    'Unexpected callback',
  );
  requireOK(
    confirmed && row('SELECT status FROM entitlements').status === 'unactivated',
    'No matching signed webhook',
  );
  requireOK(row('SELECT sold FROM inventory WHERE id=1').sold === 1, 'Missing sale');
  console.log('Verified webhook, browser return and unactivated purchase.');
  step = 'desktop account and proof';
  const call = async (path, body, token) => {
    const r = await network(api + '/v1/' + path, {
      method: 'POST',
      headers: token ? { authorization: 'Bearer ' + token } : {},
      body: JSON.stringify(body),
    });
    requireOK(r.ok, 'Desktop API rejected request');
    return r.json();
  };
  // The OTP inbox is local only. Advance its cooldown in the disposable rehearsal database.
  if (rehearsal) f.raw.exec('UPDATE otp_challenges SET sent=0');
  else await sleep(61000);
  await call('auth/request-otp', { email });
  const { token } = await call('auth/verify-otp', { email, code: f.inbox.get(email), desktop: true });
  const device = randomUUID(),
    active = await call('activate', { device }, token);
  const key = createPublicKey({
    format: 'jwk',
    key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(f.publicKey, 'base64').toString('base64url') },
  });
  requireOK(
    active.status === 'active' &&
      active.account_id === o.account_id &&
      Date.parse(active.expires_at) - Date.parse(active.activated_at) === 365 * 86400000 &&
      verify(null, Buffer.from(active.proof.payload), key, Buffer.from(active.proof.signature, 'base64')),
    'Invalid desktop grant',
  );
  if (live) {
    step = 'signed Check Status';
    const state = await reconcile(f.env, invoice);
    requireOK(checked && state.status === 'paid', 'Unconfirmed Check Status');
  }
  requireOK(
    (await call('activate', { device }, token)).expires_at === active.expires_at,
    'Reactivation changed expiry',
  );
  requireOK(
    row('SELECT count(*) n FROM entitlements').n === 1 &&
      row("SELECT count(*) n FROM email_outbox WHERE template='paid'").n === 1,
    'Duplicate grant or receipt',
  );
  console.log(
    live ? 'DOKU SANDBOX PASS' : 'LOCAL REHEARSAL PASS (no DOKU traffic)',
    method,
    'IDR 149000, one grant, 365 days, signed proof. Resend simulated.',
  );
}
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    stop();
    process.exit(1);
  });
try {
  await run();
} catch (e) {
  // Browser errors can contain checkout tokens. Never print their messages or traces.
  console.error('FAILED at', step, step === 'configuration' && e.name === 'SetupError' ? e.message : '');
  process.exitCode = 1;
} finally {
  stop();
  await browser?.close();
}
