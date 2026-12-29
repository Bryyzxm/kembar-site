// Opt-in DOKU Checkout exercise. Local database, synthetic email, no account settings changed.
import { readFileSync } from 'node:fs';
import { credentials, pendingInvoice, waitForExpiry, sandboxNotificationUrl } from './helpers/sandbox.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { verify, createPublicKey, randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { fixture } from './helpers/local.js';
import { dokuNotification, signDoku } from './helpers/doku.js';
import { sandboxBrowserOptions } from './helpers/sandbox-browser.js';
import { BNI_SIMULATOR, driveSandboxBni } from './helpers/sandbox-drive.js';
import { driveWallet, wallets } from './helpers/sandbox-wallet.js';
import { channels,catalog } from '../src/channels.js';
import { reconcile } from '../src/payment.js';
import worker from '../src/index.js';

const runWrangler = promisify(execFile);
const automate = process.argv.includes('--simulate');
const headed = process.argv.includes('--headed');
const recover = process.argv[2] === '--recover';
const inspect = process.argv[2]==='--status';
const expiry = process.argv[2] === '--sandbox-expiry';
const live = process.argv[2] === '--sandbox' || expiry || inspect || recover;
let checkpoint;
const rehearsal = process.argv[2] === '--rehearse';
const site = 'http://127.0.0.1:8779',
  api = 'http://127.0.0.1:8789';
let method = process.argv[3] || 'VIRTUAL_ACCOUNT_BNI';
const minutes = Number(process.argv[4] || 15);
let echo = false;
const email = 'sandbox-' + randomUUID().slice(0, 8) + '@example.org';
const network = globalThis.fetch;
let website,
  f,
  webhook,
  browser,
  origin,
  invoice,
  checkoutSent = false,
  confirmed = false,
  checked = false;
let simulator;
let step = 'configuration';
function requireOK(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { name: 'SetupError' });
}
async function readNotification(id,status) {
  const config=readFileSync(new URL('../wrangler.webhook.toml',import.meta.url),'utf8');
  const namespace=config.match(/binding = "NOTIFICATIONS"\s*id = "([a-f0-9]{32})"/);
  requireOK(namespace,'Missing isolated notification namespace');
  const result=await runWrangler('node_modules/.bin/wrangler',['kv','key','get',id+'-'+status,'--namespace-id',namespace[1],'--remote','--text','--config','wrangler.webhook.toml'],{encoding:'utf8',timeout:12000}).catch(()=>null);
  if(!result||!result.stdout.trim())return null;
  try{return JSON.parse(result.stdout)}catch{return null}
}
let consume=true;
const observedNotifications = new Set();
async function applySuccess(event) {
  const send=()=>worker.fetch(new Request(api+'/webhook/doku',{method:'POST',headers:event.headers,body:event.body}),f.env);
  const response=await send();
  requireOK(response.ok && (await response.json()).status==='paid','Signed webhook rejected');
  const data=JSON.parse(event.body);
  requireOK(data.order?.invoice_number===invoice && data.channel?.id===method &&
    data.transaction?.status==='SUCCESS' && Number(data.order.amount)===149000,'Unexpected webhook details');
  requireOK((await send()).ok,'Duplicate webhook rejected');
  confirmed=true;
}
async function consumeNotifications() {
  const statuses=['SUCCESS','EXPIRED','FAILED','REFUNDED','TIMEOUT'];
  while(consume&&invoice&&!confirmed) {
    for(const status of statuses) {
      if (!consume || confirmed) return;
      const event=await readNotification(invoice,status);
      if (!consume) return;
      if(!event)continue;
      const requestId=event.headers?.['request-id'];
      const fingerprint=requestId||`${status}:${event.body}`;
      if(observedNotifications.has(fingerprint))continue;
      if(status==='SUCCESS')return applySuccess(event);
      const local=await worker.fetch(new Request(api+'/webhook/doku',{method:'POST',headers:event.headers,body:event.body}),f.env);
      if(local.ok)observedNotifications.add(fingerprint);
      // The local Worker verifies the stored signature again before applying an event.
    }
    await sleep(2000);
  }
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
        data.payment.payment_due_date === minutes &&
        data.payment.payment_method_types.join(',') === method &&
        data.additional_info.override_notification_url === webhook,
      'Unexpected checkout',
    );
    invoice = data.order.invoice_number;
    checkpoint.begin(invoice,method,data.payment.payment_due_date);
    checkoutSent = true;
  } else
    requireOK(
      invoice && url === 'https://api-sandbox.doku.com/orders/v1/status/' + invoice,
      'Unexpected provider',
    );
  const res = await network(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) });
  console.log(checkout ? 'Sandbox Checkout API' : 'Sandbox Check Status API', res.status);
  if (checkout && res.ok) {
    const { response } = await res.clone().json();
    const { order, payment } = response || {};
    echo = order?.invoice_number===invoice && Number(order.amount)===149000 &&
      (!order.currency || order.currency==='IDR') && payment?.payment_due_date===minutes &&
      Array.isArray(payment.payment_method_types) && payment.payment_method_types.length===1 &&
      payment.payment_method_types[0]===method;
    console.log('Checkout echo matches invoice, amount, method and duration:',echo);
  }
  if (checkout && [400,422].includes(res.status)) {
    const body = await res.clone().json().catch(()=>null);
    const message = JSON.stringify(body?.message || '').toUpperCase();
    const reason = message.includes('INACTIVE') ? 'inactive channel' :
      message.includes('METHOD') ? 'payment method rejected' : 'request rejected';
    console.log('Sandbox', reason, method);
    try { checkpoint.reject(invoice,res.status,body); }
    catch { console.log('Unconfirmed rejection. Checkpoint retained for reconciliation.'); }
  }
  if (!checkout && res.ok) {
    const data = await res.clone().json();
    checked =
      data.order?.invoice_number === invoice &&
      Number(data.order.amount) === 149000 &&
      data.channel?.id===method && data.transaction?.status === 'SUCCESS';
  }
  return res;
}
function stop() {
  website?.close();
  website?.closeAllConnections();
  consume=false;
  f?.close();
}
async function run() {
  requireOK(!live || recover || inspect || method!=='QRIS','DOKU has no QRIS Sandbox. Use --rehearse QRIS 15.');
  if(live)checkpoint=pendingInvoice();
  const saved=checkpoint?.read();
  if (recover || inspect) method=saved?.method;
  requireOK((live || rehearsal) && channels.has(method),
    recover||inspect?'No outstanding Sandbox invoice':'Use --rehearse or --sandbox METHOD 15 [--headed] [--simulate]');
  requireOK(!automate || (process.argv[2]==='--sandbox' && ['EMONEY_OVO','EMONEY_DANA'].includes(method)),
    'Automatic simulation requires a supported Sandbox wallet.');
  const keys = live ? credentials() : {};
  if (recover || inspect) {
    step='read outstanding Sandbox invoice';
    invoice=saved.id;
    f=await fixture({ origin:api, gateway:provider });
    Object.assign(f.env, keys, { DOKU_IS_PRODUCTION:'false' });
    const db=f.raw;
    const created=new Date(saved.created).toISOString();
    const deadline=new Date(saved.created+saved.minutes*60000).toISOString();
    db.prepare("INSERT INTO accounts VALUES ('local',?,?)").run(email,created);
    db.prepare(`INSERT INTO orders(order_id,email,account_id,kind,batch,amount_idr,amount_minor,method,created_at,deadline,payment_minutes,notification_channel)
      VALUES(?,?,'local','purchase',1,149000,149000,?,?,?,?,?)`).run(invoice,email,method,created,deadline,saved.minutes,method);
    db.prepare("INSERT INTO reservations VALUES(?,1,'held',?)").run(invoice,deadline);
    if(inspect){
      const check=()=>reconcile(f.env,invoice);
      const state=process.argv.includes('--wait-expiry')
        ? await waitForExpiry(Date.parse(deadline),check)
        : await check();
      console.log('Signed Sandbox status only',method,state.status);
      if (state.status==='expired') {
        const stock=db.prepare('SELECT reserved,sold FROM inventory WHERE id=1').get();
        requireOK(!stock.reserved && !stock.sold && !db.prepare('SELECT * FROM entitlements').get() &&
          !db.prepare("SELECT 1 FROM email_outbox WHERE template='paid'").get(),'Unconfirmed expiry');
        console.log('Expired without a sale, reservation, grant or receipt.');
      }
      if (['pending','processing'].includes(state.status)) {
        console.log('Checkpoint retained. Use --status --wait-expiry for an unpaid order.');
        process.exitCode=2;
        return;
      }
      const statusOnly = !process.argv.includes('--accept-status-only');
      checkpoint.finish(invoice,state.status,{statusOnly});
      if(statusOnly && state.status==='paid') console.log('Checkpoint retained. Run --recover, or --status --accept-status-only if no webhook is available.');
      return;
    }
    step='recover signed Sandbox notification';
    const event=await readNotification(invoice,'SUCCESS');
    requireOK(event,'No retained webhook. Use --status to reconcile without claiming delivery.');
    await applySuccess(event);
    requireOK(confirmed && db.prepare('SELECT sold FROM inventory WHERE id=1').get().sold===1 &&
      db.prepare('SELECT status FROM entitlements').get()?.status==='unactivated','Recovery requires a matching signed webhook');
    console.log('Verified retained webhook and duplicate, one sale in fresh fixture. Browser return unverified.');
    return provePurchase({account_id:'local'});
  }
  const wallet = wallets.get(method);
  if (live && !expiry && method !== 'VIRTUAL_ACCOUNT_BNI' && !automate)
    requireOK(headed,'Interactive Sandbox methods require --headed.');
  requireOK(Number.isInteger(minutes)&&minutes>=15&&minutes<=999999,'Invalid payment window');
  if(live){
    requireOK(!saved,'Use --recover or --status before starting another invoice.');
    requireOK(process.env.DOKU_SANDBOX_PREVIOUS_FINAL==='yes','Confirm prior invoices in Sandbox history before starting.');
  }
  step = 'browser and webhook listener';
  browser = await chromium.launch({ ...sandboxBrowserOptions(live,headed), args:['--mute-audio'] });
  if(live&&!expiry&&(!wallet || wallet.url)){
    step='loading official Sandbox simulator';
    simulator=await browser.newPage({viewport:{width:1280,height:900}});
    const bni = method === 'VIRTUAL_ACCOUNT_BNI';
    const target = bni ? BNI_SIMULATOR : wallet?.url || 'https://sandbox.doku.com/integration/simulator/';
    const response = await simulator.goto(target, { waitUntil: 'domcontentloaded' });
    requireOK(response?.ok() && simulator.url() === target, 'Simulator unavailable');
    if (bni) await simulator.locator('#paymentsimulatorform-virtual_account').waitFor();
  }
  origin = api;
  webhook = sandboxNotificationUrl(process.env.DOKU_NOTIFICATION_URL);
  f = await fixture({ origin, gateway: live ? provider : undefined });
  Object.assign(f.env, keys, {DOKU_IS_PRODUCTION:'false',DOKU_METHODS_15M:minutes===15?method:'',DOKU_LONG_METHODS:minutes===15?'':method+':'+minutes,DOKU_NOTIFICATION_URL:webhook});
  for (const [path,status] of [['/v1/me',401],['/v1/admin/overview',401],['/webhook/doku',404]])
    requireOK((await network(api + path)).status === status, 'Unexpected unauthenticated route');
  if (live) {
    step = 'stable Sandbox webhook readiness';
    let ready = false;
    for (let i = 0; i < 12 && !ready; i++) {
      await sleep(1250);
      const health = new URL('/health', webhook);
      const r = await network(health, {
        method: 'GET',
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      }).catch(() => null);
      ready = r?.status === 200 && (await r.json().catch(()=>null))?.production===false;
    }
    requireOK(ready, 'Stable Sandbox webhook unavailable');
  }
  const browserContext = await browser.newContext({ viewport: process.argv.includes('--desktop') ?
    {width:1440,height:900} : {width:390,height:860} });
  let page = await browserContext.newPage();
  page.on('response',r=>{
    if (r.request().isNavigationRequest() && r.status()>=400)
      console.log('Hosted navigation failed',r.status());
  });
  page.setDefaultTimeout(12000);
  website = createServer((req, res) => {
    const path = new URL(req.url, site).pathname;
    const html = /^\/(pricing|login|buy|payment\/status)\/$/.test(path);
    const assets = new Map([
      ['/assets/commerce.js', 'text/javascript'], ['/assets/commerce.css', 'text/css'],
      ['/assets/favicon.svg', 'image/svg+xml'], ['/assets/lockup-light.svg', 'image/svg+xml'],
      ['/assets/day.webp', 'image/webp'],
    ]);
    if (!html && !assets.has(path)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader(
      'content-type',
      html ? 'text/html; charset=utf-8' : assets.get(path),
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
  await page.getByRole('combobox',{name:'Payment method'}).selectOption(method);
  if(catalog.get(method).fields.length){
    if(live)console.log('Enter only approved Sandbox test details in the checkout form, then click Pay.');
    else for(const key of catalog.get(method).fields){
      const values={name:'Nama Uji',phone:'6281234567890',address:'Jalan Contoh',postcode:'12345',city:'Bogor',state:'Jawa Barat'};
      await page.locator('input[name='+key+']').fill(values[key]);
    }
  }
  const [checkout] = await Promise.all([
    page.waitForResponse((r) => r.url() === api + '/v1/checkout' && r.request().method() === 'POST', {
      timeout: live?300000:30000,
    }),
    live&&catalog.get(method).fields.length?undefined:page.getByText('Pay with DOKU').click(),
  ]);
  requireOK(checkout.ok(), 'Checkout rejected');
  await page.waitForURL(
    (url) => ['https://sandbox.doku.com', 'https://staging.doku.com'].includes(url.origin),
    { waitUntil: 'domcontentloaded',timeout:30000 },
  );
  const row = (sql,...args) => f.raw.prepare(sql).get(...args);
  const o = row('SELECT * FROM orders');
  requireOK(
    o.amount_idr === 149000 && o.status === 'pending' && !row('SELECT * FROM entitlements'),
    'Premature activation',
  );
  requireOK(row('SELECT reserved FROM inventory WHERE id=1').reserved === 1, 'Missing reservation');
  requireOK(o.method===method && o.payment_minutes===minutes && (!live || invoice===o.order_id),'Wrong order');
  console.log('Verified Checkout request',method,minutes,'minutes, provider deadline within tolerance');
  if (live && wallet) requireOK(echo,'Missing exact wallet Checkout echo');
  if (expiry) {
    step = 'unpaid Sandbox order expiry';
    console.log('Leave this unpaid. Checking the Sandbox order 61 seconds after its deadline.');
    await page.close();
    const state = await waitForExpiry(Date.parse(o.deadline),()=>reconcile(f.env, invoice));
    const stock = row('SELECT reserved,sold FROM inventory WHERE id=1');
    requireOK(
      state.status === 'expired' && !stock.reserved && !stock.sold && !row('SELECT * FROM entitlements') &&
        !row("SELECT 1 FROM email_outbox WHERE template='paid'"),
      'Unconfirmed expiry',
    );
    checkpoint.finish(invoice,state.status);
    console.log('DOKU SANDBOX UNPAID EXPIRY PASS. No payment submitted by runner.');
    return;
  }
  invoice=o.order_id;
  if(live)void consumeNotifications().catch(()=>{consume=false});
  if (rehearsal) {
    const context=page.context();
    const emails=()=>f.raw.prepare('SELECT id,template FROM email_outbox ORDER BY id').all();
    const before=JSON.stringify(emails());
    await page.goto(site+'/payment/status/?order_id='+invoice+'&status=SUCCESS');
    await page.getByText('Payment pending',{exact:true}).waitFor();
    requireOK(!row('SELECT * FROM entitlements')&&!row("SELECT * FROM email_outbox WHERE template='paid'") && before===JSON.stringify(emails()) && !row('SELECT sold FROM inventory WHERE id=1').sold, 'Browser callback activated order');
    const replacement=await context.newPage();
    await page.close();
    page=replacement;
    const signed = signDoku(dokuNotification(invoice, { amount: 149000, channelId: method }));
    const send = (body) => worker.fetch(new Request(api+'/webhook/doku',{method:'POST',headers:signed.headers,body}),f.env);
    requireOK(
      (await send(signed.body + ' ')).status === 403 && !row('SELECT * FROM entitlements'),
      'Unverified callback accepted',
    );
    await applySuccess(signed);
    await page.goto(site + '/payment/status/?order_id=' + invoice);
  } else {
    console.log('Sandbox hosted checkout opened. Complete only the matching test method in the official DOKU simulator.',method);
    if (wallet) {
      step='Sandbox wallet simulation';
      if (automate) await driveWallet(page,simulator,method,invoice,()=>({
        confirmed,status:row('SELECT status FROM orders').status,deadline:Date.parse(o.deadline),
      }),echo,label=>{step=label});
      else console.log(wallet.hint);
    } else if (method === 'VIRTUAL_ACCOUNT_BNI') {
      step = 'BNI Register inquiry and simulation';
      await driveSandboxBni(page, simulator, () => ({
        confirmed, status: row('SELECT status FROM orders').status, deadline: Date.parse(o.deadline),
      }), { invoice });
    }
  }
  step = 'signed webhook and browser return';
  const callback=site+'/payment/status/?order_id='+invoice;
  const returned=()=>!page.isClosed() && page.url().startsWith(site+'/payment/status/') &&
    new URL(page.url()).searchParams.get('order_id')===invoice;
  if(live) {
    const until=Date.parse(o.deadline)+120000;
    while(consume&&!confirmed&&Date.now()<until)await sleep(1000);
    requireOK(confirmed,'No valid SUCCESS webhook. Check --recover or --status before retrying.');
    if(!returned()&&!page.isClosed())await page.waitForURL(callback,{timeout:12000}).catch(()=>{});
    if (!returned() && wallet) {
      console.log('Browser return missing. Checking authenticated order history independently.');
      if (page.isClosed()) page = await browserContext.newPage();
      await page.goto(callback);
    } else requireOK(returned(),'Unexpected callback');
  }
  await page.getByText('Payment received.', { exact: true }).waitFor({ timeout:12000 });
  requireOK(returned(),'Unexpected callback');
  requireOK(
    confirmed && row('SELECT status FROM entitlements').status === 'unactivated',
    'No matching signed webhook',
  );
  requireOK(row('SELECT sold FROM inventory WHERE id=1').sold === 1, 'Missing sale');
  console.log('Verified webhook, one sale and unactivated purchase.');
  await provePurchase(o);
}
async function provePurchase(o) {
  const row = (sql,...args) => f.raw.prepare(sql).get(...args);
  if (live) {
    step = 'signed Check Status';
    const paidAt = Date.parse(row('SELECT paid_at FROM orders').paid_at);
    await sleep(Math.max(0, paidAt+61000-Date.now()));
    const state = await reconcile(f.env, invoice);
    const order = row('SELECT confirmed_at,review_reason FROM orders');
    requireOK(checked && state.status === 'paid' && order.confirmed_at && !order.review_reason, 'Unconfirmed Check Status');
    console.log('Verified signed Check Status', method, 'SUCCESS IDR 149000');
  }
  step = 'desktop account and proof';
  const call = async (path, body, token) => {
    const r = await network(api + '/v1/' + path, {
      method: 'POST',
      headers: token ? { authorization: 'Bearer ' + token } : {},
      body: JSON.stringify(body),
    });
    requireOK(r.ok, 'Desktop ' + path + ' returned HTTP ' + r.status);
    return r.json();
  };
  // The OTP inbox is local only. Advance its cooldown in the disposable rehearsal database.
  if (rehearsal) f.raw.exec('UPDATE otp_challenges SET sent=0');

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
  requireOK(
    (await call('activate', { device }, token)).expires_at === active.expires_at,
    'Reactivation changed expiry',
  );
  requireOK(
    row('SELECT sold FROM inventory WHERE id=1').sold === 1 &&
    row('SELECT count(*) n FROM entitlements').n === 1 &&
      row("SELECT count(*) n FROM email_outbox WHERE template='paid'").n === 1,
    'Duplicate grant or receipt',
  );
  if (live) checkpoint.finish(invoice, 'paid');
  console.log(
    recover ? 'DOKU SANDBOX RECOVERY PASS' : live ? 'DOKU SANDBOX PAYMENT PASS' : 'LOCAL REHEARSAL PASS (no DOKU traffic)',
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
  console.error('FAILED at',step,e?.name==='SetupError'?e.message:'');
  process.exitCode = 1;
} finally {
  stop();
  await browser?.close();
}
