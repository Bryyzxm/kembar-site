// No browser, outbound connections, or live signup clicks.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const code = readFileSync(new URL('../site/assets/analytics.js', import.meta.url), 'utf8');
const requests = [];
const storage = new Map();
function page(measurement = 'on', blocked = false, config = {}) {
  const handlers = {};
  const events = {addEventListener: (name, fn) => { handlers[name] = fn; }};
  const box = {...events};
  const join = {...events};
  const label = {hidden: true, querySelector: () => box, after() {}};
  const retry = {...events};
  runInNewContext(code, {
    crypto, URLSearchParams, URL, window: events,
    document: {
      documentElement: {lang: 'en'}, createElement: () => retry,
      currentScript: {dataset: {measurement}},
      querySelector: s => s === '#measurement' ? label : s === '.join-whatsapp' ? join : null,
      querySelectorAll: s => s === '.join-whatsapp' ? [join] : [],
      referrer: config.referrer ?? 'https://CANARY.invalid/?token=CANARY'
    },
    location: {hostname:'site.invalid', search: config.search ?? '?utm_source=tiktok&email=CANARY'},
    sessionStorage: {getItem: k => k === 'kembar_ref' && config.prior},
    localStorage: {
      getItem(k) { if (blocked) throw Error(); return storage.get(k) ?? null; },
      setItem(k, v) { if (config.noWrite) throw Error(); storage.set(k, v); },
      removeItem: k => storage.delete(k)
    },
    fetch(path, opts) {
      assert.equal(path, '/api/landing-measurement');
      assert.equal(opts.credentials, 'omit');
      assert.equal(opts.referrerPolicy, 'origin');
      assert.ok(!opts.body.includes('CANARY'));
      requests.push(JSON.parse(opts.body));
      return Promise.resolve({ok: !config.offline});
    }
  });
  return {box, handlers, join, label, retry};
}
const whatsapp = 'https://chat.whatsapp.com/FOxcIVLGKVr0ABbTK3qUU3';
for (const locale of ['', 'id/']) {
  const html = readFileSync(new URL(`../site/${locale}index.html`, import.meta.url), 'utf8');
  assert.ok(html.includes(`class="join-whatsapp" href="${whatsapp}"`));
  assert.ok(!html.includes('buttondown'));
  assert.doesNotMatch(html, /<form\b/);
  assert.doesNotMatch(html, /class="join-whatsapp"[^>]*target="_blank"/);
  assert.match(html, /data-measurement="off"/);
  assert.match(html, /id="measurement"><input type="checkbox" autocomplete="off">/);
}
assert.ok(page('off').label.hidden);
assert.ok(page('on', true).label.hidden);
const first = page();
first.handlers.click();
assert.equal(requests.length, 0);
first.box.checked = true;
first.handlers.change();
const next = page();
assert.ok(next.box.checked);
next.handlers.online();
next.handlers.click();
assert.match(requests.at(-1).journey, /^[a-f0-9]{32}$/);
assert.equal(new Set(requests.map(r => r.visitor)).size, 1);
assert.deepEqual(requests.map(r => r.event), ['visit', 'visit', 'visit', 'submit']);
assert.equal(requests.at(-1).channel, 'tiktok');
next.box.checked = false;
next.handlers.change();
first.handlers.click();
assert.equal(requests.at(-1).event, 'revoke');
await new Promise(resolve => setImmediate(resolve));
assert.equal(storage.size, 0);
assert.equal(page().box.checked, false);

// Exercise the optional gateway using the exact payloads from the click handler.
import gateway from './measurement-worker.mjs';
const origin = 'https://site.invalid';
const env = {KEMBAR_ANALYTICS:'1', LANDING_ORIGIN:origin, EDITOR_ORIGIN:'https://editor.invalid',
  KEMBAR_RELAY_SECRET:'s'.repeat(32),
  ASSETS:{fetch:async () => new Response('<script data-measurement="off">', {headers:{'Content-Type':'text/html'}})}};
const html = await (await gateway.fetch(new Request(origin), env)).text();
assert.match(html, /measurement="on"/);
assert.ok(!html.includes(env.KEMBAR_RELAY_SECRET));
const post = (payload, from=origin, settings=env, length) => {
  const body = JSON.stringify(payload);
  return gateway.fetch(new Request(origin+'/api/landing-measurement', {method:'POST',body,
    headers:{Origin:from, 'Content-Length':String(length ?? body.length), 'Content-Type':'application/json',
      Cookie:'CANARY', Authorization:'CANARY', 'X-Kembar-Relay':'CANARY', Referer:'https://CANARY.invalid'}}), settings);
};
const forwarded = [];
globalThis.fetch = async (url, options) => {
  forwarded.push({url,options});
  return new Response('{}');
};
assert.equal((await post(requests[0], 'https://other.invalid')).status, 403);
assert.equal((await post({...requests[0],note:'CANARY'})).status, 400);
assert.equal((await post({...requests[0],event:['visit']})).status, 400);
assert.equal((await post(requests[0], origin, {...env,KEMBAR_RELAY_SECRET:undefined})).status, 403);
assert.equal((await post(requests[0], origin, {...env,EDITOR_ORIGIN:origin})).status, 403);
assert.equal((await post('x'.repeat(513))).status, 413);
assert.equal((await post('x'.repeat(513), origin, env, 32)).status, 413);
assert.equal(forwarded.length, 0);
for (const data of requests) assert.equal((await post(data)).status, 204);
assert.ok(!JSON.stringify(forwarded).includes('CANARY'));
assert.ok(forwarded.every(x => x.url === env.EDITOR_ORIGIN+'/api/landing-measurement'));
assert.ok(forwarded.every(x => x.options.headers['X-Kembar-Relay'] === env.KEMBAR_RELAY_SECRET));

for (const [prior, expected] of [['youtu.be','youtube'],['t.co','x'],['www.twitter.com','x'],
  ['google.co.id','google'],['google.co.id.invalid','other']]) {
  storage.clear();
  const config = {search:'', referrer:origin+'/id/', prior};
  const a = page('on', false, config), b = page();
  for (const tab of [a,b]) {
    tab.box.checked = true;
    tab.handlers.change();
    assert.equal(requests.at(-1).channel, expected);
  }
  assert.equal(requests.at(-2).visitor, requests.at(-1).visitor);
  config.noWrite = config.offline = true;
  a.box.checked = false;
  a.handlers.change();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.at(-1).event, 'revoke');
  assert.equal(a.retry.hidden, false);
  assert.ok(!a.box.checked && a.box.disabled);
  a.handlers.click();
  assert.equal(requests.at(-1).event, 'revoke');
  config.offline = false;
  a.handlers.online();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests.at(-2), requests.at(-1));
  assert.equal(a.retry.hidden, true);
  assert.equal(storage.size, 0);
}
if (process.argv.includes('--fixture')) console.log(JSON.stringify(forwarded.map(x => JSON.parse(x.options.body))));
