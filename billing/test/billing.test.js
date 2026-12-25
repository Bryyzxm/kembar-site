import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { makeLicenseKey, timingSafeEqual } from "../src/index.js";
import { signDoku } from "./helpers/doku.js";

test("license keys have the KEMBAR-XXXX-XXXX-XXXX shape without lookalike chars", () => {
  const key = makeLicenseKey(Uint8Array.from({ length: 12 }, (_, i) => i * 7));
  assert.match(key, /^KEMBAR-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
});

test("timingSafeEqual basics", () => {
  assert.equal(timingSafeEqual("abc", "abc"), true);
  assert.equal(timingSafeEqual("abc", "abd"), false);
  assert.equal(timingSafeEqual("abc", "abcd"), false);
});

test("health endpoint", async () => {
  const res = await worker.fetch(new Request("http://x/health"), {});
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, service: "kembar-billing", production: false });
  const prod = await worker.fetch(new Request("http://x/health"), { DOKU_IS_PRODUCTION: "true" });
  assert.equal((await prod.json()).production, true);
});

test("checkout fails closed when price is not configured", async () => {
  const req = new Request("http://x/api/checkout/doku", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "a@b.co" }),
  });
  const res = await worker.fetch(req, { LEGACY_CHECKOUT: "test", DB: {} });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "pricing_not_configured");
});

test("webhook with forged signature is rejected before any DB work", async () => {
  const signed = signDoku({ order: { invoice_number: "kembar-doku-x", amount: 99000 }, transaction: { status: "SUCCESS" } }, {
    secret: "wrong-secret",
  });
  const req = new Request("http://x/webhook/doku", {
    method: "POST", headers: signed.headers, body: signed.body,
  });
  const res = await worker.fetch(req, {
    DOKU_CLIENT_ID: "MCH-0001-TEST",
    DOKU_SECRET_KEY: "doku-test-secret-key",
    DB: {
      prepare() {
        throw new Error("DB must not be touched for invalid signatures");
      },
    },
  });
  assert.equal(res.status, 403);
});
