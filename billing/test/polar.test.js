import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { makeD1, count } from "./helpers/d1.js";
import {
  DOKU_CLIENT_ID,
  DOKU_SECRET,
  dokuNotification,
  postDoku,
} from "./helpers/doku.js";
import {
  POLAR_CHECKOUT_ID,
  POLAR_ORDER_ID,
  POLAR_PRODUCT_ID,
  POLAR_SECRET,
  createPolarOrder,
  jsonRequest,
  mockPolarFetch,
  polarEnv,
  polarEvent,
  polarOrder,
  postPolar,
  signPolar,
} from "./helpers/polar.js";

function insertDokuOrder(db, orderId = "kembar-doku-test-1") {
  db.raw
    .prepare(
      "INSERT INTO orders (order_id, rail, email, amount_idr, amount_minor, currency, status, created_at) VALUES (?, 'doku', ?, 99000, 99000, 'IDR', 'pending', ?)"
    )
    .run(orderId, "id@example.com", new Date().toISOString());
  return orderId;
}

test("Polar checkout creates a pending polar order and calls hosted checkout", async () => {
  const db = makeD1();
  const env = polarEnv(db);
  const calls = [];
  const restore = mockPolarFetch(calls);
  try {
    const res = await worker.fetch(
      jsonRequest("/api/checkout/polar", { email: "Buyer@Example.com", name: "Buyer", locale: "id" }, { origin: "https://kembar.web.id", "cf-connecting-ip": "203.0.113.7" }),
      env
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "https://kembar.web.id");
    const body = await res.json();
    assert.match(body.order_id, /^kembar-polar-/);
    assert.equal(body.redirect_url, "https://sandbox.polar.sh/checkout/chk_test");
    assert.equal(body.checkout_id, POLAR_CHECKOUT_ID);

    const row = db.raw.prepare("SELECT * FROM orders WHERE order_id = ?").get(body.order_id);
    assert.equal(row.rail, "polar");
    assert.equal(row.email, "buyer@example.com");
    assert.equal(row.currency, "usd");
    assert.equal(Number(row.amount_minor), 2300);
    assert.equal(row.product_id, POLAR_PRODUCT_ID);
    assert.equal(row.status, "pending");
    assert.equal(row.polar_checkout_id, POLAR_CHECKOUT_ID);

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://sandbox-api.polar.sh/v1/checkouts/");
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].headers.get("authorization"), "Bearer polar_oat_test_token");
    assert.deepEqual(calls[0].body.products, [POLAR_PRODUCT_ID]);
    assert.equal(calls[0].body.customer_email, "buyer@example.com");
    assert.equal(calls[0].body.customer_ip_address, "203.0.113.7");
    assert.equal(calls[0].body.currency, "usd");
    assert.equal(calls[0].body.allow_discount_codes, false);
    assert.equal(calls[0].body.metadata.order_id, body.order_id);
    assert.match(calls[0].body.success_url, new RegExp(`order_id=${body.order_id}`));
    assert.equal(calls[0].body.locale, "id");
  } finally {
    restore();
  }
});

test("Polar checkout fails closed when config is incomplete", async () => {
  for (const key of ["POLAR_ACCESS_TOKEN", "POLAR_PRODUCT_ID", "POLAR_PRICE_CENTS", "POLAR_CURRENCY"]) {
    const db = makeD1();
    let fetched = false;
    const original = globalThis.fetch;
    globalThis.fetch = async () => {
      fetched = true;
      throw new Error("must not call Polar when config is incomplete");
    };
    try {
      const res = await worker.fetch(
        jsonRequest("/api/checkout/polar", { email: "a@b.co" }, { origin: "https://kembar.web.id" }),
        polarEnv(db, { [key]: "" })
      );
      assert.equal(res.status, 503, key);
      assert.equal((await res.json()).error, "polar_not_configured", key);
      assert.equal(count(db, "orders"), 0, key);
      assert.equal(fetched, false, key);
    } finally {
      globalThis.fetch = original;
    }
  }
});

test("order.paid issues one KEMBAR license, lookup and validate work", async () => {
  const db = makeD1();
  const env = polarEnv(db);
  const { body: checkout } = await createPolarOrder(worker, env);
  assert.ok(checkout.order_id);

  const order = polarOrder(checkout.order_id);
  const { response, body } = await postPolar(worker, env, polarEvent("order.paid", order));
  assert.equal(response.status, 200);
  assert.equal(body.status, "paid");

  const row = db.raw.prepare("SELECT * FROM orders WHERE order_id = ?").get(checkout.order_id);
  assert.equal(row.status, "paid");
  assert.equal(row.polar_order_id, POLAR_ORDER_ID);
  assert.match(row.license_key, /^KEMBAR-/);
  assert.equal(count(db, "licenses", "order_id = ?", checkout.order_id), 1);

  const lookup = await worker.fetch(
    jsonRequest("/api/license/lookup", { order_id: checkout.order_id, email: "buyer@example.com" }, { origin: "https://kembar.web.id" }),
    env
  );
  assert.equal(lookup.status, 200);
  const lookedUp = await lookup.json();
  assert.equal(lookedUp.license_key, row.license_key);
  assert.equal(lookedUp.status, "active");
  assert.equal(lookedUp.plan, "Kembar Early Access");

  const validate = await worker.fetch(
    jsonRequest("/v1/license/validate", { license_key: row.license_key.toLowerCase() }, { origin: "https://kembar.web.id" }),
    env
  );
  assert.equal(validate.status, 200);
  assert.deepEqual(await validate.json(), {
    ok: true,
    status: "active",
    plan: "Kembar Early Access",
    expires_at: null,
  });
  assert.equal(validate.headers.get("cache-control"), "no-store");
});

test("duplicate webhook-id retry and duplicate order.paid never issue a second key", async () => {
  const db = makeD1();
  const env = polarEnv(db);
  const { body: checkout } = await createPolarOrder(worker, env);
  const event = polarEvent("order.paid", polarOrder(checkout.order_id));
  const signed = signPolar(event);

  const firstReq = new Request("https://billing.example/webhook/polar", {
    method: "POST", headers: signed.headers, body: signed.body,
  });
  const first = await worker.fetch(firstReq, env);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).status, "paid");
  const key = db.raw.prepare("SELECT license_key FROM orders WHERE order_id = ?").get(checkout.order_id).license_key;

  // Exact same webhook-id (Polar retry).
  const retryReq = new Request("https://billing.example/webhook/polar", {
    method: "POST", headers: signed.headers, body: signed.body,
  });
  const retry = await worker.fetch(retryReq, env);
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), { received: true, duplicate: true });

  // Different webhook-id, same order.paid payload (idempotent order grant).
  const second = await postPolar(worker, env, event);
  assert.equal(second.response.status, 200);
  assert.equal(second.body.status, "paid");
  assert.equal(second.body.duplicate_order, true);

  assert.equal(count(db, "licenses", "order_id = ?", checkout.order_id), 1);
  assert.equal(
    db.raw.prepare("SELECT license_key FROM orders WHERE order_id = ?").get(checkout.order_id).license_key,
    key
  );
});

test("forged, tampered, unsigned and stale webhooks are rejected before DB work", async () => {
  const db = makeD1();
  const env = polarEnv(db);
  const { body: checkout } = await createPolarOrder(worker, env);

  const explodingDb = {
    prepare() {
      throw new Error("DB must not be touched for invalid signatures");
    },
  };
  const event = polarEvent("order.paid", polarOrder(checkout.order_id));

  // Forged signature.
  const forged = signPolar(event, { secret: "wrong-secret" });
  let res = await worker.fetch(
    new Request("https://billing.example/webhook/polar", { method: "POST", headers: forged.headers, body: forged.body }),
    { ...env, DB: explodingDb }
  );
  assert.equal(res.status, 403);

  // Unsigned / missing headers.
  res = await worker.fetch(
    new Request("https://billing.example/webhook/polar", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(event),
    }),
    { ...env, DB: explodingDb }
  );
  assert.equal(res.status, 403);

  // Tampered body with valid headers from another body.
  const signed = signPolar(event);
  res = await worker.fetch(
    new Request("https://billing.example/webhook/polar", {
      method: "POST", headers: signed.headers, body: signed.body.replace("2300", "1"),
    }),
    { ...env, DB: explodingDb }
  );
  assert.equal(res.status, 403);

  // Replay with stale timestamp (beyond 300s tolerance) is rejected before DB.
  const stale = signPolar(event, { timestamp: Math.floor(Date.now() / 1000) - 400 });
  res = await worker.fetch(
    new Request("https://billing.example/webhook/polar", { method: "POST", headers: stale.headers, body: stale.body }),
    { ...env, DB: explodingDb }
  );
  assert.equal(res.status, 403);

  // Missing webhook secret fails closed.
  res = await worker.fetch(
    new Request("https://billing.example/webhook/polar", { method: "POST", headers: signed.headers, body: signed.body }),
    { ...env, POLAR_WEBHOOK_SECRET: "", DB: explodingDb }
  );
  assert.equal(res.status, 503);
});

test("amount, currency and product mismatches never grant a license", async () => {
  const mutations = [
    { label: "lower net/total", patch: { net_amount: 100, total_amount: 100 } },
    { label: "lower total only", patch: { total_amount: 100 } },
    { label: "wrong currency", patch: { currency: "eur" } },
    { label: "wrong product", patch: { product_id: "00000000-0000-4000-8000-000000000099" } },
    { label: "discount applied", patch: { discount_amount: 100, net_amount: 2200 } },
    { label: "not paid flag", patch: { paid: false } },
    { label: "wrong status", patch: { status: "pending" } },
  ];
  for (const { label, patch } of mutations) {
    const db = makeD1();
    const env = polarEnv(db);
    const { body: checkout } = await createPolarOrder(worker, env);
    const { response, body } = await postPolar(
      worker,
      env,
      polarEvent("order.paid", polarOrder(checkout.order_id, patch))
    );
    assert.equal(response.status, 200, label);
    assert.ok(["amount_mismatch", "ignored"].includes(body.status), `${label}: ${JSON.stringify(body)}`);
    assert.equal(count(db, "licenses"), 0, label);
    assert.notEqual(
      db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get(checkout.order_id).status,
      "paid",
      label
    );
    const validate = await worker.fetch(
      jsonRequest("/v1/license/validate", { license_key: "KEMBAR-AAAA-BBBB-CCCC" }, { "cf-connecting-ip": "9.9.9.9" }),
      env
    );
    assert.equal((await validate.json()).ok, false, label);
  }
});

test("refund revokes access and blocks a late order.paid", async () => {
  const db = makeD1();
  const env = polarEnv(db);
  const { body: checkout } = await createPolarOrder(worker, env);
  await postPolar(worker, env, polarEvent("order.paid", polarOrder(checkout.order_id)));
  const key = db.raw.prepare("SELECT license_key FROM orders WHERE order_id = ?").get(checkout.order_id).license_key;

  const refunded = await postPolar(
    worker,
    env,
    polarEvent("order.refunded", polarOrder(checkout.order_id, { status: "refunded", refunded_amount: 2300 }))
  );
  assert.equal(refunded.response.status, 200);
  assert.equal(refunded.body.status, "refunded");
  assert.equal(db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get(checkout.order_id).status, "refunded");
  assert.equal(db.raw.prepare("SELECT status FROM licenses WHERE order_id = ?").get(checkout.order_id).status, "refunded");

  let res = await worker.fetch(jsonRequest("/v1/license/validate", { license_key: key }), env);
  assert.deepEqual(await res.json(), {
    ok: false, status: "refunded", plan: "Kembar Early Access", expires_at: null,
  });
  res = await worker.fetch(
    jsonRequest("/api/license/lookup", { order_id: checkout.order_id, email: "buyer@example.com" }),
    env
  );
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, "license_inactive");

  // Late/duplicate order.paid with a fresh webhook-id must not re-grant.
  const late = await postPolar(worker, env, polarEvent("order.paid", polarOrder(checkout.order_id)));
  assert.equal(late.body.status, "refunded");
  assert.equal(count(db, "licenses"), 1);
  res = await worker.fetch(jsonRequest("/v1/license/validate", { license_key: key }), env);
  assert.equal((await res.json()).ok, false);
});

test("chargeback revokes access, including when dispute arrives before order.paid", async () => {
  // After paid.
  {
    const db = makeD1();
    const env = polarEnv(db);
    const { body: checkout } = await createPolarOrder(worker, env);
    await postPolar(worker, env, polarEvent("order.paid", polarOrder(checkout.order_id)));
    const key = db.raw.prepare("SELECT license_key FROM orders WHERE order_id = ?").get(checkout.order_id).license_key;
    const dispute = await postPolar(
      worker,
      env,
      polarEvent("dispute.created", {
        id: "disp_1", order_id: POLAR_ORDER_ID, status: "needs_response",
        amount: 2300, currency: "usd", resolved: false, closed: false,
      })
    );
    assert.equal(dispute.body.status, "refunded");
    const res = await worker.fetch(jsonRequest("/v1/license/validate", { license_key: key }), env);
    assert.equal((await res.json()).ok, false);
  }

  // Dispute arrives before order.paid (out-of-order/late threat).
  {
    const db = makeD1();
    const env = polarEnv(db);
    const { body: checkout } = await createPolarOrder(worker, env);
    const polarId = "00000000-0000-4000-8000-0000000000aa";
    await postPolar(
      worker,
      env,
      polarEvent("dispute.created", {
        id: "disp_2", order_id: polarId, status: "needs_response",
        amount: 2300, currency: "usd", resolved: false, closed: false,
      })
    );
    const latePaid = await postPolar(
      worker,
      env,
      polarEvent("order.paid", polarOrder(checkout.order_id, { id: polarId }))
    );
    assert.equal(latePaid.body.status, "refunded");
    assert.equal(count(db, "licenses"), 0);
    assert.equal(db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get(checkout.order_id).status, "refunded");
  }
});

test("signed unknown event types are acknowledged without touching orders", async () => {
  const db = makeD1();
  const env = polarEnv(db);
  const res = await postPolar(worker, env, polarEvent("product.created", { id: "prod_1", name: "x" }));
  assert.equal(res.response.status, 202);
  assert.equal(res.body.ignored, true);
  assert.equal(count(db, "orders"), 0);
});

test("cross-rail webhooks cannot issue or touch the other rail", async () => {
  const db = makeD1();
  const env = polarEnv(db);
  const dokuOrderId = insertDokuOrder(db);
  const polarOrderEvent = polarOrder(dokuOrderId);
  const polarRes = await postPolar(worker, env, polarEvent("order.paid", polarOrderEvent));
  assert.equal(polarRes.body.unknown_order, true);
  assert.equal(count(db, "licenses"), 0);
  assert.equal(db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get(dokuOrderId).status, "pending");

  // Polar order paid, then a validly signed DOKU notification with the same order_id must be ignored.
  const { body: checkout } = await createPolarOrder(worker, env);
  const dokuRes = await postDoku(
    worker,
    { ...env, DOKU_CLIENT_ID, DOKU_SECRET_KEY: DOKU_SECRET },
    dokuNotification(checkout.order_id, { amount: 2300 })
  );
  assert.equal(dokuRes.response.status, 200);
  assert.equal(dokuRes.body.unknown_order, true);
  assert.equal(count(db, "licenses"), 0);
  assert.equal(db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get(checkout.order_id).status, "pending");
});

test("success lookup is not proof of payment and requires order_id + email", async () => {
  const db = makeD1();
  const env = polarEnv(db);
  const { body: checkout } = await createPolarOrder(worker, env);

  // Before payment: spoofing the success URL's order_id yields no key.
  let res = await worker.fetch(
    jsonRequest("/api/license/lookup", { order_id: checkout.order_id, email: "buyer@example.com" }, { origin: "https://kembar.web.id" }),
    env
  );
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, "license_not_found");

  await postPolar(worker, env, polarEvent("order.paid", polarOrder(checkout.order_id)));

  res = await worker.fetch(
    jsonRequest("/api/license/lookup", { order_id: checkout.order_id, email: "attacker@example.com" }, { origin: "https://kembar.web.id" }),
    env
  );
  assert.equal(res.status, 404);

  res = await worker.fetch(
    jsonRequest("/api/license/lookup", { order_id: checkout.order_id, email: "buyer@example.com" }, { origin: "https://kembar.web.id" }),
    env
  );
  assert.equal(res.status, 200);
  assert.match((await res.json()).license_key, /^KEMBAR-/);
});

test("validate and lookup are rate limited per IP", async () => {
  const db = makeD1();
  const env = polarEnv(db, { RATE_LIMIT_PER_MIN: "3" });
  for (let i = 0; i < 3; i++) {
    const res = await worker.fetch(
      jsonRequest("/v1/license/validate", { license_key: "KEMBAR-AAAA-BBBB-CCCC" }, { "cf-connecting-ip": "1.2.3.4" }),
      env
    );
    assert.equal(res.status, 200);
    assert.equal((await res.json()).ok, false);
  }
  const blocked = await worker.fetch(
    jsonRequest("/v1/license/validate", { license_key: "KEMBAR-AAAA-BBBB-CCCC" }, { "cf-connecting-ip": "1.2.3.4" }),
    env
  );
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error, "rate_limited");
  assert.ok(Number(blocked.headers.get("retry-after")) >= 1);

  const otherIp = await worker.fetch(
    jsonRequest("/v1/license/validate", { license_key: "KEMBAR-AAAA-BBBB-CCCC" }, { "cf-connecting-ip": "5.6.7.8" }),
    env
  );
  assert.equal(otherIp.status, 200);

  // Lookup has its own per-IP bucket.
  for (let i = 0; i < 3; i++) {
    const res = await worker.fetch(
      jsonRequest("/api/license/lookup", { order_id: "x", email: "a@b.co" }, { "cf-connecting-ip": "7.7.7.7" }),
      env
    );
    assert.equal(res.status, 404);
  }
  const lookupBlocked = await worker.fetch(
    jsonRequest("/api/license/lookup", { order_id: "x", email: "a@b.co" }, { "cf-connecting-ip": "7.7.7.7" }),
    env
  );
  assert.equal(lookupBlocked.status, 429);
  assert.equal((await lookupBlocked.json()).error, "rate_limited");
});

test("expired licenses validate as expired and non-active licenses as not ok", async () => {
  const db = makeD1();
  const env = polarEnv(db, { LICENSE_DAYS: "30" });
  const { body: checkout } = await createPolarOrder(worker, env);
  await postPolar(worker, env, polarEvent("order.paid", polarOrder(checkout.order_id)));
  const row = db.raw.prepare("SELECT license_key, expires_at FROM licenses WHERE order_id = ?").get(checkout.order_id);
  assert.ok(row.expires_at);
  let res = await worker.fetch(jsonRequest("/v1/license/validate", { license_key: row.license_key }), env);
  assert.equal((await res.json()).ok, true);

  db.raw.prepare("UPDATE licenses SET expires_at = ? WHERE order_id = ?").run("2020-01-01T00:00:00.000Z", checkout.order_id);
  res = await worker.fetch(jsonRequest("/v1/license/validate", { license_key: row.license_key }), env);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.status, "expired");
});

test("CORS reflects only allowlisted origins", async () => {
  const db = makeD1();
  const env = polarEnv(db);
  const preflight = await worker.fetch(
    new Request("https://billing.example/api/checkout/polar", { method: "OPTIONS", headers: { origin: "https://evil.example" } }),
    env
  );
  assert.equal(preflight.headers.get("access-control-allow-origin"), null);
  const allowed = await worker.fetch(
    new Request("https://billing.example/api/checkout/polar", { method: "OPTIONS", headers: { origin: "https://kembar.web.id" } }),
    env
  );
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://kembar.web.id");
  const disallowed = await worker.fetch(
    jsonRequest("/api/license/lookup", { order_id: "x", email: "a@b.co" }, { origin: "https://evil.example" }),
    env
  );
  assert.equal(disallowed.headers.get("access-control-allow-origin"), null);
});
