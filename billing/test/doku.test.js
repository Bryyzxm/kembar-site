import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { dokuSignature, dokuStatusToOrderStatus } from "../src/index.js";
import { makeD1, count } from "./helpers/d1.js";
import {
  DOKU_CLIENT_ID,
  DOKU_SECRET,
  createDokuOrder,
  dokuEnv,
  dokuNotification,
  dokuSignatureFor,
  mockDokuFetch,
  postDoku,
  signDoku,
} from "./helpers/doku.js";

test("DOKU signature follows the official non-SNAP component string", async () => {
  const params = {
    clientId: "MCH-0001-TEST",
    requestId: "req-123",
    timestamp: "2026-12-21T08:45:42Z",
    target: "/checkout/v1/payment",
    body: '{"order":{"amount":99000,"invoice_number":"INV-1"}}',
    secret: "secret",
  };
  const actual = await dokuSignature(params);
  assert.equal(actual, dokuSignatureFor(params));
  assert.match(actual, /^HMACSHA256=.+=$/);
  assert.equal(await dokuSignature({ ...params, secret: "" }), "");
});

test("DOKU status mapping ignores retryable FAILED and grants only SUCCESS", () => {
  assert.equal(dokuStatusToOrderStatus("SUCCESS"), "paid");
  assert.equal(dokuStatusToOrderStatus("REFUNDED"), "refunded");
  assert.equal(dokuStatusToOrderStatus("EXPIRED"), "failed");
  assert.equal(dokuStatusToOrderStatus("PENDING"), "pending");
  assert.equal(dokuStatusToOrderStatus("FAILED"), "pending");
  assert.equal(dokuStatusToOrderStatus(""), "pending");
});

test("DOKU checkout creates a pending doku order and calls signed hosted checkout", async () => {
  const db = makeD1();
  const env = dokuEnv(db);
  const calls = [];
  const restore = mockDokuFetch(calls);
  try {
    const res = await worker.fetch(
      new Request("https://billing.example/api/checkout/doku", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://kembar.web.id" },
        body: JSON.stringify({ email: "Buyer@Example.com", name: "Buy-er 123", locale: "id" }),
      }),
      env
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "https://kembar.web.id");
    const body = await res.json();
    assert.match(body.order_id, /^kembar-doku-/);
    assert.ok(body.order_id.length <= 30, "invoice_number must fit credit-card limit");
    assert.equal(body.redirect_url, "https://sandbox.doku.com/checkout-link-v2/test-token");

    const row = db.raw.prepare("SELECT * FROM orders WHERE order_id = ?").get(body.order_id);
    assert.equal(row.rail, "doku");
    assert.equal(row.email, "buyer@example.com");
    assert.equal(Number(row.amount_idr), 99000);
    assert.equal(Number(row.amount_minor), 99000);
    assert.equal(row.currency, "IDR");
    assert.equal(row.status, "pending");

    assert.equal(calls.length, 1);
    const call = calls[0];
    assert.equal(call.url, "https://api-sandbox.doku.com/checkout/v1/payment");
    assert.equal(call.method, "POST");
    assert.equal(call.headers.get("client-id"), DOKU_CLIENT_ID);
    assert.ok(call.headers.get("request-id"));
    assert.match(call.headers.get("request-timestamp"), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    const expectedSig = dokuSignatureFor({
      clientId: DOKU_CLIENT_ID,
      requestId: call.headers.get("request-id"),
      timestamp: call.headers.get("request-timestamp"),
      target: "/checkout/v1/payment",
      body: call.rawBody,
      secret: DOKU_SECRET,
    });
    assert.equal(call.headers.get("signature"), expectedSig);

    assert.equal(call.body.order.amount, 99000);
    assert.equal(call.body.order.invoice_number, body.order_id);
    assert.equal(call.body.order.currency, "IDR");
    assert.equal(call.body.order.language, "ID");
    assert.equal(call.body.order.auto_redirect, true);
    assert.match(call.body.order.callback_url, new RegExp(`order_id=${body.order_id}`));
    assert.equal(call.body.order.callback_url_result, call.body.order.callback_url);
    assert.deepEqual(call.body.order.line_items, [
      { id: "kembar-early-access", name: "Kembar Early Access", quantity: 1, price: 99000 },
    ]);
    assert.equal(call.body.payment.payment_due_date, 15);
    assert.equal(call.body.payment.payment_method_types, undefined, "omit so DOKU shows all enabled methods");
    assert.equal(call.body.customer.email, "buyer@example.com");
    assert.equal(call.body.customer.name, "Buyer");
    assert.equal(call.body.additional_info.override_notification_url, "https://billing.example/webhook/doku");
  } finally {
    restore();
  }
});

test("DOKU checkout uses production base URL and EN language when configured", async () => {
  const db = makeD1();
  const env = dokuEnv(db, { DOKU_IS_PRODUCTION: "true" });
  const calls = [];
  const restore = mockDokuFetch(calls);
  try {
    const res = await worker.fetch(
      new Request("https://billing.example/api/checkout/doku", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://kembar.web.id" },
        body: JSON.stringify({ email: "buyer@example.com", locale: "en" }),
      }),
      env
    );
    assert.equal(res.status, 200);
    assert.equal(calls[0].url, "https://api.doku.com/checkout/v1/payment");
    assert.equal(calls[0].body.order.language, "EN");
    assert.equal(calls[0].body.customer.name, undefined);
  } finally {
    restore();
  }
});

test("DOKU checkout fails closed when config is incomplete", async () => {
  for (const [key, expectedError] of [
    ["DOKU_CLIENT_ID", "doku_not_configured"],
    ["DOKU_SECRET_KEY", "doku_not_configured"],
    ["PRICE_IDR", "pricing_not_configured"],
  ]) {
    const db = makeD1();
    let fetched = false;
    const original = globalThis.fetch;
    globalThis.fetch = async () => {
      fetched = true;
      throw new Error("must not call DOKU when config is incomplete");
    };
    try {
      const res = await worker.fetch(
        new Request("https://billing.example/api/checkout/doku", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "https://kembar.web.id" },
          body: JSON.stringify({ email: "a@b.co" }),
        }),
        dokuEnv(db, { [key]: "" })
      );
      assert.equal(res.status, 503, key);
      assert.equal((await res.json()).error, expectedError, key);
      assert.equal(count(db, "orders"), 0, key);
      assert.equal(fetched, false, key);
    } finally {
      globalThis.fetch = original;
    }
  }
});

test("DOKU checkout marks the order failed and returns 502 when DOKU rejects", async () => {
  const db = makeD1();
  const env = dokuEnv(db);
  const restore = mockDokuFetch([], { status: 400, body: { error_messages: ["order.amount must greater than 0"] } });
  try {
    const res = await worker.fetch(
      new Request("https://billing.example/api/checkout/doku", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://kembar.web.id" },
        body: JSON.stringify({ email: "a@b.co" }),
      }),
      env
    );
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.error, "gateway_error");
    assert.deepEqual(body.detail, ["order.amount must greater than 0"]);
    const row = db.raw.prepare("SELECT status FROM orders LIMIT 1").get();
    assert.equal(row.status, "failed");
  } finally {
    restore();
  }
});

test("DOKU webhook forged, tampered, unsigned, wrong client-id and missing config are rejected before DB", async () => {
  const db = makeD1();
  const env = dokuEnv(db);
  const payload = dokuNotification("kembar-doku-test");
  const explodingDb = {
    prepare() {
      throw new Error("DB must not be touched for invalid signatures");
    },
  };

  // Forged secret.
  let res = await worker.fetch(
    new Request("https://billing.example/webhook/doku", {
      method: "POST", headers: signDoku(payload, { secret: "wrong" }).headers,
      body: signDoku(payload).body,
    }),
    { ...env, DB: explodingDb }
  );
  assert.equal(res.status, 403);

  // Wrong client id.
  res = await worker.fetch(
    new Request("https://billing.example/webhook/doku", {
      method: "POST", headers: signDoku(payload, { clientId: "MCH-OTHER" }).headers,
      body: signDoku(payload).body,
    }),
    { ...env, DB: explodingDb }
  );
  assert.equal(res.status, 403);

  // Missing headers.
  res = await worker.fetch(
    new Request("https://billing.example/webhook/doku", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
    }),
    { ...env, DB: explodingDb }
  );
  assert.equal(res.status, 403);

  // Tampered body with valid headers from another body.
  const signed = signDoku(payload);
  res = await worker.fetch(
    new Request("https://billing.example/webhook/doku", {
      method: "POST", headers: signed.headers, body: signed.body.replace("99000", "1"),
    }),
    { ...env, DB: explodingDb }
  );
  assert.equal(res.status, 403);

  // Signature computed for a different target path.
  res = await worker.fetch(
    new Request("https://billing.example/webhook/doku", {
      method: "POST", headers: signDoku(payload, { target: "/other" }).headers, body: signed.body,
    }),
    { ...env, DB: explodingDb }
  );
  assert.equal(res.status, 403);

  // Missing DOKU config fails closed.
  res = await worker.fetch(
    new Request("https://billing.example/webhook/doku", {
      method: "POST", headers: signed.headers, body: signed.body,
    }),
    { ...env, DOKU_SECRET_KEY: "", DB: explodingDb }
  );
  assert.equal(res.status, 503);
});

test("DOKU SUCCESS issues one KEMBAR license, lookup and validate work", async () => {
  const db = makeD1();
  const env = dokuEnv(db);
  const { body: checkout } = await createDokuOrder(worker, env);
  assert.ok(checkout.order_id);

  const { response, body } = await postDoku(worker, env, dokuNotification(checkout.order_id));
  assert.equal(response.status, 200);
  assert.equal(body.status, "paid");

  const row = db.raw.prepare("SELECT * FROM orders WHERE order_id = ?").get(checkout.order_id);
  assert.equal(row.status, "paid");
  assert.match(row.license_key, /^KEMBAR-/);
  assert.equal(count(db, "licenses", "order_id = ?", checkout.order_id), 1);

  const lookup = await worker.fetch(
    new Request("https://billing.example/api/license/lookup", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://kembar.web.id" },
      body: JSON.stringify({ order_id: checkout.order_id, email: "buyer@example.com" }),
    }),
    env
  );
  assert.equal(lookup.status, 200);
  const lookedUp = await lookup.json();
  assert.equal(lookedUp.license_key, row.license_key);
  assert.equal(lookedUp.status, "active");

  const validate = await worker.fetch(
    new Request("https://billing.example/v1/license/validate", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://kembar.web.id" },
      body: JSON.stringify({ license_key: row.license_key.toLowerCase() }),
    }),
    env
  );
  assert.equal(validate.status, 200);
  assert.deepEqual(await validate.json(), {
    ok: true,
    status: "active",
    plan: "Kembar Early Access",
    expires_at: null,
  });
});

test("DOKU duplicate request-id and duplicate SUCCESS never issue a second key", async () => {
  const db = makeD1();
  const env = dokuEnv(db);
  const { body: checkout } = await createDokuOrder(worker, env);
  const requestId = "doku-request-1";
  const first = await postDoku(worker, env, dokuNotification(checkout.order_id), { requestId });
  assert.equal(first.body.status, "paid");
  const key = db.raw.prepare("SELECT license_key FROM orders WHERE order_id = ?").get(checkout.order_id).license_key;

  const retry = await postDoku(worker, env, dokuNotification(checkout.order_id), { requestId });
  assert.equal(retry.response.status, 200);
  assert.deepEqual(retry.body, { received: true, duplicate: true });

  // Same order, fresh request-id: idempotent duplicate_order.
  const second = await postDoku(worker, env, dokuNotification(checkout.order_id));
  assert.equal(second.response.status, 200);
  assert.equal(second.body.status, "paid");
  assert.equal(second.body.duplicate_order, true);
  assert.equal(count(db, "licenses", "order_id = ?", checkout.order_id), 1);
  assert.equal(
    db.raw.prepare("SELECT license_key FROM orders WHERE order_id = ?").get(checkout.order_id).license_key,
    key
  );
});

test("DOKU amount mismatch, malformed payload and unknown orders never grant a license", async () => {
  const db = makeD1();
  const env = dokuEnv(db);
  const { body: checkout } = await createDokuOrder(worker, env);

  let res = await postDoku(worker, env, dokuNotification(checkout.order_id, { amount: 1000 }));
  assert.equal(res.response.status, 200);
  assert.equal(res.body.status, "amount_mismatch");
  assert.equal(count(db, "licenses"), 0);
  assert.equal(
    db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get(checkout.order_id).status,
    "amount_mismatch"
  );
  assert.notEqual(
    db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get(checkout.order_id).status,
    "paid"
  );

  // Unknown order with valid signature is acknowledged, no license.
  res = await postDoku(worker, env, dokuNotification("kembar-doku-unknown"));
  assert.equal(res.response.status, 200);
  assert.equal(res.body.unknown_order, true);
  assert.equal(count(db, "licenses"), 0);

  // Malformed body with valid signature for that exact raw body.
  res = await postDoku(worker, env, "{not json");
  assert.equal(res.response.status, 400);
  assert.equal(res.body.error, "invalid_json");

  // Missing invoice number.
  res = await postDoku(worker, env, { transaction: { status: "SUCCESS" } });
  assert.equal(res.response.status, 400);
  assert.equal(res.body.error, "invalid_payload");
});

test("DOKU FAILED stays pending and allows retry, EXPIRED marks failed, PENDING is ignored", async () => {
  const db = makeD1();
  const env = dokuEnv(db);
  const { body: checkout } = await createDokuOrder(worker, env);

  let res = await postDoku(worker, env, dokuNotification(checkout.order_id, { status: "FAILED" }));
  assert.equal(res.response.status, 200);
  assert.equal(res.body.ignored, true);
  assert.equal(db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get(checkout.order_id).status, "pending");
  assert.equal(count(db, "licenses"), 0);

  res = await postDoku(worker, env, dokuNotification(checkout.order_id, { status: "PENDING" }));
  assert.equal(res.response.status, 200);
  assert.equal(res.body.ignored, true);
  assert.equal(db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get(checkout.order_id).status, "pending");

  // Buyer can still successfully pay after a failed attempt.
  res = await postDoku(worker, env, dokuNotification(checkout.order_id, { status: "SUCCESS" }));
  assert.equal(res.body.status, "paid");
  assert.equal(count(db, "licenses"), 1);

  // EXPIRED only downgrades pending orders, never a paid one.
  const { body: checkout2 } = await createDokuOrder(worker, env);
  res = await postDoku(worker, env, dokuNotification(checkout2.order_id, { status: "EXPIRED" }));
  assert.equal(res.response.status, 200);
  assert.equal(res.body.status, "failed");
  assert.equal(db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get(checkout2.order_id).status, "failed");
});

test("DOKU refund revokes access and blocks a late SUCCESS", async () => {
  const db = makeD1();
  const env = dokuEnv(db);
  const { body: checkout } = await createDokuOrder(worker, env);
  await postDoku(worker, env, dokuNotification(checkout.order_id));
  const key = db.raw.prepare("SELECT license_key FROM orders WHERE order_id = ?").get(checkout.order_id).license_key;

  const refunded = await postDoku(worker, env, dokuNotification(checkout.order_id, { status: "REFUNDED" }));
  assert.equal(refunded.response.status, 200);
  assert.equal(refunded.body.status, "refunded");
  assert.equal(db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get(checkout.order_id).status, "refunded");
  assert.equal(db.raw.prepare("SELECT status FROM licenses WHERE order_id = ?").get(checkout.order_id).status, "refunded");

  let res = await worker.fetch(
    new Request("https://billing.example/v1/license/validate", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://kembar.web.id" },
      body: JSON.stringify({ license_key: key }),
    }),
    env
  );
  assert.deepEqual(await res.json(), {
    ok: false, status: "refunded", plan: "Kembar Early Access", expires_at: null,
  });

  // Late/duplicate SUCCESS with a fresh request-id must not re-grant.
  const late = await postDoku(worker, env, dokuNotification(checkout.order_id, { status: "SUCCESS" }));
  assert.equal(late.response.status, 200);
  assert.equal(late.body.status, "refunded");
  assert.equal(late.body.duplicate_order, true);
  assert.equal(count(db, "licenses"), 1);
  res = await worker.fetch(
    new Request("https://billing.example/v1/license/validate", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://kembar.web.id" },
      body: JSON.stringify({ license_key: key }),
    }),
    env
  );
  assert.equal((await res.json()).ok, false);
});

test("DOKU webhook cannot touch a Polar order", async () => {
  const db = makeD1();
  const env = dokuEnv(db);
  db.raw
    .prepare(
      "INSERT INTO orders (order_id, rail, email, amount_idr, amount_minor, currency, status, created_at) VALUES (?, 'polar', ?, 0, 1900, 'usd', 'pending', ?)"
    )
    .run("kembar-polar-test", "buyer@example.com", new Date().toISOString());
  const res = await postDoku(worker, env, dokuNotification("kembar-polar-test", { amount: 1900 }));
  assert.equal(res.response.status, 200);
  assert.equal(res.body.unknown_order, true);
  assert.equal(count(db, "licenses"), 0);
  assert.equal(
    db.raw.prepare("SELECT status FROM orders WHERE order_id = ?").get("kembar-polar-test").status,
    "pending"
  );
});
