import { createHash, createHmac, randomUUID } from "node:crypto";
import { makeD1 } from "./d1.js";

export const DOKU_CLIENT_ID = "MCH-0001-TEST";
export const DOKU_SECRET = "doku-test-secret-key";

export function dokuEnv(db = makeD1(), overrides = {}) {
  return {
    LEGACY_CHECKOUT: 'test', DB: db,
    DOKU_CLIENT_ID,
    DOKU_SECRET_KEY: DOKU_SECRET,
    DOKU_METHODS_15M: "VIRTUAL_ACCOUNT_BCA",
    DOKU_IS_PRODUCTION: "false",
    DOKU_FINISH_URL: "https://kembar.web.id/buy/",
    PRICE_IDR: "99000",
    PLAN_NAME: "Kembar Early Access",
    LICENSE_DAYS: "",
    ALLOWED_ORIGIN: "https://kembar.web.id,http://127.0.0.1:8765",
    RATE_LIMIT_PER_MIN: "60",
    ...overrides,
  };
}

export function dokuSignatureFor({ clientId, requestId, timestamp, target, body, secret }) {
  const digest = createHash("sha256").update(body).digest("base64");
  const component = [
    `Client-Id:${clientId}`,
    `Request-Id:${requestId}`,
    `Request-Timestamp:${timestamp}`,
    `Request-Target:${target}`,
    `Digest:${digest}`,
  ].join("\n");
  const signature = createHmac("sha256", secret).update(component).digest("base64");
  return `HMACSHA256=${signature}`;
}

export function signDoku(body, options = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const clientId = options.clientId ?? DOKU_CLIENT_ID;
  const requestId = options.requestId ?? randomUUID();
  const timestamp = options.timestamp ?? new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const target = options.target ?? "/webhook/doku";
  const secret = options.secret ?? DOKU_SECRET;
  const signature = dokuSignatureFor({ clientId, requestId, timestamp, target, body: text, secret });
  return {
    body: text,
    headers: {
      "content-type": "application/json",
      "client-id": clientId,
      "request-id": requestId,
      "request-timestamp": timestamp,
      signature,
    },
  };
}

export function dokuNotification(orderId, options = {}) {
  const status = options.status ?? "SUCCESS";
  const amount = options.amount ?? 99000;
  return {
    order: {
      invoice_number: orderId,
      amount,
    },
    transaction: {
      type: "SALE",
      status,
      date: "2026-12-21T10:00:00Z",
      original_request_id: options.originalRequestId ?? randomUUID(),
    },
    service: { id: options.serviceId ?? "VIRTUAL_ACCOUNT" },
    channel: { id: options.channelId ?? "VIRTUAL_ACCOUNT_BCA" },
  };
}

export async function postDoku(worker, env, payload, options = {}) {
  const signed = signDoku(payload, options);
  const request = new Request(`https://billing.example${options.target ?? "/webhook/doku"}`, {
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

export function mockDokuFetch(calls = [], responseOptions = {}) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const headers = new Headers(init.headers || {});
    const rawBody = init.body ? String(init.body) : "";
    calls.push({
      url: String(url),
      method: init.method,
      headers,
      rawBody,
      body: rawBody ? JSON.parse(rawBody) : null,
    });
    if (responseOptions.status && responseOptions.status !== 200) {
      return new Response(
        JSON.stringify(responseOptions.body ?? { error_messages: ["bad request"] }),
        { status: responseOptions.status, headers: { "content-type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({
        message: ["SUCCESS"],
        response: {
          order: { invoice_number: "x", amount: "99000", currency: "IDR" },
          payment: {
            payment_method_types: ["QRIS", "VIRTUAL_ACCOUNT_BCA", "CREDIT_CARD"],
            payment_due_date: 60,
            token_id: "test-token-id",
            url: responseOptions.redirectUrl ?? "https://sandbox.doku.com/checkout-link-v2/test-token",
            expired_date: "20261221120000",
          },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };
  return () => {
    globalThis.fetch = original;
  };
}

export async function createDokuOrder(worker, env, payload = {}) {
  const calls = [];
  const restore = mockDokuFetch(calls);
  try {
    const response = await worker.fetch(
      new Request("https://billing.example/api/checkout/doku", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://kembar.web.id" },
        body: JSON.stringify({ email: "Buyer@Example.com", name: "Buyer", locale: "id", ...payload }),
      }),
      env
    );
    const body = await response.json();
    return { response, body, calls };
  } finally {
    restore();
  }
}

export function hostedResponse(request, overrides={}) {
  // DOKU returns the hosted checkout expiry as a Jakarta wall-clock timestamp.
  const expiry = new Date(Date.now() + (7 * 60 + request.payment.payment_due_date) * 60000);
  const expired_date = expiry.toISOString().replace(/\D/g,'').slice(0,14);
  return Response.json({response:{payment:{...request.payment, expired_date,
    url:'https://sandbox.doku.com/checkout-link-v2/test', ...overrides}}});
}
