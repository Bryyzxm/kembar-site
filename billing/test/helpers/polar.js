import { createHmac, randomUUID } from "node:crypto";
import { makeD1 } from "./d1.js";

export const POLAR_SECRET = "test-polar-webhook-secret-32-bytes!";
export const POLAR_PRODUCT_ID = "00000000-0000-4000-8000-000000000002";
export const POLAR_CHECKOUT_ID = "00000000-0000-4000-8000-000000000003";
export const POLAR_ORDER_ID = "00000000-0000-4000-8000-000000000004";

export function polarEnv(db = makeD1(), overrides = {}) {
  return {
    LEGACY_CHECKOUT: 'test', DB: db,
    POLAR_ACCESS_TOKEN: "polar_oat_test_token",
    POLAR_WEBHOOK_SECRET: POLAR_SECRET,
    POLAR_PRODUCT_ID,
    POLAR_PRICE_CENTS: "2300",
    POLAR_CURRENCY: "usd",
    POLAR_ENVIRONMENT: "sandbox",
    POLAR_SUCCESS_URL: "https://kembar.web.id/buy/",
    POLAR_RETURN_URL: "https://kembar.web.id/buy/",
    PLAN_NAME: "Kembar Early Access",
    LICENSE_DAYS: "",
    ALLOWED_ORIGIN: "https://kembar.web.id,http://127.0.0.1:8765",
    RATE_LIMIT_PER_MIN: "60",
    ...overrides,
  };
}

export function signPolar(body, options = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const id = options.id || `msg_${randomUUID()}`;
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  const secret = options.secret || POLAR_SECRET;
  const signature = createHmac("sha256", secret)
    .update(`${id}.${timestamp}.${text}`)
    .digest("base64");
  return {
    body: text,
    headers: {
      "content-type": "application/json",
      "webhook-id": id,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": `v1,${signature}`,
    },
  };
}

export function polarEvent(type, data, overrides = {}) {
  return {
    type,
    timestamp: new Date().toISOString(),
    api_version: "2026-10",
    organization_id: "00000000-0000-4000-8000-000000000001",
    external_organization_id: null,
    data,
    ...overrides,
  };
}

export function polarOrder(orderId, overrides = {}) {
  return {
    id: POLAR_ORDER_ID,
    created_at: "2026-12-21T00:00:00Z",
    modified_at: null,
    status: "paid",
    paid: true,
    subtotal_amount: 2300,
    discount_amount: 0,
    net_amount: 2300,
    tax_amount: 0,
    total_amount: 2300,
    applied_balance_amount: 0,
    due_amount: 0,
    refunded_amount: 0,
    refunded_tax_amount: 0,
    currency: "usd",
    billing_reason: "purchase",
    customer_id: "00000000-0000-4000-8000-000000000005",
    product_id: POLAR_PRODUCT_ID,
    checkout_id: POLAR_CHECKOUT_ID,
    metadata: { order_id: orderId, rail: "polar" },
    customer: { email: "buyer@example.com" },
    items: [],
    description: "Kembar Early Access",
    ...overrides,
  };
}

export async function postPolar(worker, env, event, options = {}) {
  const signed = signPolar(event, options);
  const request = new Request("https://billing.example/webhook/polar", {
    method: "POST",
    headers: signed.headers,
    body: options.rawBody ?? signed.body,
  });
  const response = await worker.fetch(request, env);
  let body = null;
  try {
    body = await response.json();
  } catch {}
  return { response, body, signed };
}

export function mockPolarFetch(calls = []) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const headers = new Headers(init.headers || {});
    calls.push({ url: String(url), method: init.method, headers, body: init.body ? JSON.parse(init.body) : null });
    return new Response(
      JSON.stringify({
        id: POLAR_CHECKOUT_ID,
        url: "https://sandbox.polar.sh/checkout/chk_test",
        client_secret: "secret",
        status: "open",
      }),
      { status: 201, headers: { "content-type": "application/json" } }
    );
  };
  return () => {
    globalThis.fetch = original;
  };
}

export async function createPolarOrder(worker, env) {
  const restore = mockPolarFetch();
  try {
    const response = await worker.fetch(
      new Request("https://billing.example/api/checkout/polar", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://kembar.web.id" },
        body: JSON.stringify({ email: "Buyer@Example.com", name: "Buyer" }),
      }),
      env
    );
    const body = await response.json();
    return { response, body };
  } finally {
    restore();
  }
}

export function jsonRequest(path, body, headers = {}) {
  return new Request(`https://billing.example${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
