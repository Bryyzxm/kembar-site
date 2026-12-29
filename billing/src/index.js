// Kembar billing sidecar — DOKU Checkout (Indonesia, IDR) + Polar (international).
//
// Why a sidecar: Kembar is a local Python app with no public URL, so payment
// notifications cannot reach the user's machine. This tiny Cloudflare Worker
// receives them, verifies the signature, issues a license key, and later
// answers license validation.
//
// Endpoints:
//   GET  /health
//   POST /api/checkout/doku     {email, name?, locale?}   -> DOKU Checkout {order_id, redirect_url}
//   POST /api/checkout/polar    {email, name?, locale?}   -> Polar hosted checkout {order_id, redirect_url, checkout_id}
//   POST /webhook/doku          DOKU HTTP notification     -> verifies HMAC-SHA256 + issues/revokes license
//   POST /webhook/polar         Polar webhook (Standard Webhooks) -> verifies + issues/revokes license
//   POST /api/license/lookup    {order_id, email}         -> {license_key, ...} (paid orders only)
//   POST /v1/license/validate   {license_key}             -> {ok, plan, status, expires_at}
//
// Secrets (wrangler secret put): DOKU_CLIENT_ID, DOKU_SECRET_KEY,
//   POLAR_ACCESS_TOKEN, POLAR_WEBHOOK_SECRET
// Vars (wrangler.toml): PRICE_IDR, PLAN_NAME, LICENSE_DAYS, DOKU_IS_PRODUCTION,
//   DOKU_FINISH_URL, ALLOWED_ORIGIN, POLAR_ENVIRONMENT, POLAR_PRODUCT_ID,
//   POLAR_PRICE_CENTS, POLAR_CURRENCY, POLAR_SUCCESS_URL, POLAR_RETURN_URL,
//   RATE_LIMIT_PER_MIN

import { createPolar, webhooks } from "@polar-sh/sdk/2026-10";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const POLAR_HANDLED_EVENTS = new Set([
  "order.paid",
  "order.refunded",
  "order.updated",
  "refund.created",
  "refund.updated",
  "dispute.created",
  "dispute.updated",
]);

export function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function shaHex(algo, text) {
  const digest = await crypto.subtle.digest(algo, new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export async function hmacSha256Base64(secret, text) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return bytesToBase64(new Uint8Array(signature));
}

export async function sha256Base64(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return bytesToBase64(new Uint8Array(digest));
}

// DOKU Checkout (non-SNAP) signs each request and notification with
// HMAC-SHA256 over:
//   Client-Id:<id>\nRequest-Id:<id>\nRequest-Timestamp:<ts>\nRequest-Target:<path>\nDigest:<sha256-base64(body)>
export async function dokuSignature({ clientId, requestId, timestamp, target, body, secret }) {
  if (!clientId || !requestId || !timestamp || !target || !secret) return "";
  const digest = await sha256Base64(body);
  const component = [
    `Client-Id:${clientId}`,
    `Request-Id:${requestId}`,
    `Request-Timestamp:${timestamp}`,
    `Request-Target:${target}`,
    `Digest:${digest}`,
  ].join("\n");
  return `HMACSHA256=${await hmacSha256Base64(secret, component)}`;
}

export async function verifyDokuSignature(request, rawBody, secret, clientId, target) {
  const signature = request.headers.get("signature") || "";
  const reqClientId = request.headers.get("client-id") || "";
  const requestId = request.headers.get("request-id") || "";
  const timestamp = request.headers.get("request-timestamp") || "";
  if (!signature || !reqClientId || !requestId || !timestamp || !secret || !clientId) return false;
  if (!timingSafeEqual(reqClientId, clientId)) return false;
  const expected = await dokuSignature({
    clientId: reqClientId,
    requestId,
    timestamp,
    target,
    body: rawBody,
    secret,
  });
  return timingSafeEqual(signature, expected);
}

export function dokuStatusToOrderStatus(status) {
  const s = String(status || "").toUpperCase();
  if (s === "SUCCESS") return "paid";
  if (s === "REFUNDED") return "refunded";
  if (s === "EXPIRED") return "failed";
  // PENDING and FAILED stay pending: DOKU Checkout lets the buyer retry another
  // method after FAILED, and only a verified SUCCESS grants access.
  return "pending";
}

const LICENSE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L lookalikes
export function makeLicenseKey(randomBytes) {
  const chars = [...randomBytes].map((b) => LICENSE_ALPHABET[b % LICENSE_ALPHABET.length]);
  return `KEMBAR-${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
}

function json(body, status = 200, corsOrigin, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...(corsOrigin ? { "access-control-allow-origin": corsOrigin, "vary": "Origin" } : {}),
      ...extraHeaders,
    },
  });
}

function corsOriginFor(request, env) {
  const origin = request.headers.get("origin") || "";
  const allowed = (env.ALLOWED_ORIGIN || "https://kembar.web.id").split(",").map((s) => s.trim());
  return allowed.includes(origin) ? origin : "";
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function dokuConfig(env) {
  const clientId = String(env.DOKU_CLIENT_ID || "").trim();
  const secretKey = String(env.DOKU_SECRET_KEY || "");
  return { clientId, secretKey, ok: Boolean(clientId && secretKey) };
}

export function dokuBase(env) {
  return env.DOKU_IS_PRODUCTION === "true"
    ? "https://api.doku.com"
    : "https://api-sandbox.doku.com";
}

export function polarConfig(env) {
  const productId = String(env.POLAR_PRODUCT_ID || "").trim();
  const priceRaw = String(env.POLAR_PRICE_CENTS || "").trim();
  const priceCents = /^\d+$/.test(priceRaw) ? Number.parseInt(priceRaw, 10) : NaN;
  const currency = String(env.POLAR_CURRENCY || "").trim().toLowerCase();
  const token = String(env.POLAR_ACCESS_TOKEN || "");
  const webhookSecret = String(env.POLAR_WEBHOOK_SECRET || "");
  const ok = Boolean(
    token &&
      productId &&
      Number.isInteger(priceCents) &&
      priceCents > 0 &&
      /^[a-z]{3}$/.test(currency)
  );
  return { productId, priceCents, currency, token, webhookSecret, ok };
}

async function checkRateLimit(env, request, name) {
  const limit = Number.parseInt(env.RATE_LIMIT_PER_MIN || "60", 10);
  if (!Number.isInteger(limit) || limit <= 0) return { allowed: true };
  const ip =
    request.headers.get("cf-connecting-ip") ||
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown";
  const now = Math.floor(Date.now() / 1000);
  const windowStart = now - (now % 60);
  const bucket = `${name}:${ip}`;
  await env.DB.prepare(
    `INSERT INTO rate_limits (bucket, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT(bucket) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1 ELSE 1 END,
       window_start = excluded.window_start`
  ).bind(bucket, windowStart).run();
  const row = await env.DB.prepare("SELECT window_start, count FROM rate_limits WHERE bucket = ?")
    .bind(bucket).first();
  const count = Number(row?.count || 1);
  if (count > limit) {
    return { allowed: false, limit, retryAfter: Math.max(1, 60 - (now % 60)) };
  }
  return { allowed: true };
}

function rateLimited(env, request, name) {
  return checkRateLimit(env, request, name);
}

async function handleDokuCheckout(request, env, origin) {
  const body = await readJson(request);
  const email = String(body?.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return json({ error: "email_invalid" }, 400, origin);
  const amount = Number.parseInt(env.PRICE_IDR || "", 10);
  if (!Number.isInteger(amount) || amount <= 0) return json({ error: "pricing_not_configured" }, 503, origin);
  const cfg = dokuConfig(env);
  if (!cfg.ok) return json({ error: "doku_not_configured" }, 503, origin);
  const rl = await rateLimited(env, request, "checkout_doku");
  if (!rl.allowed) {
    return json({ error: "rate_limited" }, 429, origin, { "retry-after": String(rl.retryAfter) });
  }

  const name = String(body?.name || "").trim().slice(0, 50);
  // DOKU invoice_number max 30 chars when the card channel is active; keep it
  // 28 chars: "kembar-doku-" (12) + base36 timestamp (8) + 8 hex chars.
  const orderId = `kembar-doku-${Date.now().toString(36)}${crypto.randomUUID().slice(0, 8)}`;
  await env.DB.prepare(
    "INSERT INTO orders (order_id, rail, email, amount_idr, amount_minor, currency, status, created_at) VALUES (?, 'doku', ?, ?, ?, 'IDR', 'pending', ?)"
  ).bind(orderId, email, amount, amount, new Date().toISOString()).run();

  const finishBase = env.DOKU_FINISH_URL || env.POLAR_SUCCESS_URL || "https://kembar.web.id/buy/";
  const finishUrl = new URL(finishBase);
  finishUrl.searchParams.set("order_id", orderId);
  const callbackUrl = finishUrl.toString();
  const customer = { email };
  const safeName = name.replace(/[^A-Za-z ]/g, "").replace(/\s+/g, " ").trim();
  if (safeName) customer.name = safeName;

  const requestId = crypto.randomUUID();
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const target = "/checkout/v1/payment";
  const payload = {
    order: {
      amount,
      invoice_number: orderId,
      currency: "IDR",
      callback_url: callbackUrl,
      callback_url_result: callbackUrl,
      language: body?.locale === "en" ? "EN" : "ID",
      auto_redirect: true,
      line_items: [
        { id: "kembar-early-access", name: env.PLAN_NAME || "Kembar Early Access", quantity: 1, price: amount },
      ],
    },
    payment: { payment_due_date: 15 },
    customer,
    additional_info: {
      override_notification_url: `${new URL(request.url).origin}/webhook/doku`,
    },
  };
  const rawBody = JSON.stringify(payload);
  const signature = await dokuSignature({
    clientId: cfg.clientId,
    requestId,
    timestamp,
    target,
    body: rawBody,
    secret: cfg.secretKey,
  });
  const res = await fetch(`${dokuBase(env)}${target}`, {
    method: "POST",
    headers: {
      "Client-Id": cfg.clientId,
      "Request-Id": requestId,
      "Request-Timestamp": timestamp,
      "Signature": signature,
      "Content-Type": "application/json",
    },
    body: rawBody,
  });
  const data = await res.json().catch(() => ({}));
  const redirectUrl = data?.response?.payment?.url;
  if (!res.ok || !redirectUrl) {
    await env.DB.prepare("UPDATE orders SET status = 'failed' WHERE order_id = ?").bind(orderId).run();
    return json({ error: "gateway_error", detail: data?.error_messages || data?.message || null }, 502, origin);
  }
  return json({ order_id: orderId, redirect_url: redirectUrl }, 200, origin);
}

async function handlePolarCheckout(request, env, origin) {
  const body = await readJson(request);
  const email = String(body?.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return json({ error: "email_invalid" }, 400, origin);
  const cfg = polarConfig(env);
  if (!cfg.ok) return json({ error: "polar_not_configured" }, 503, origin);
  const rl = await rateLimited(env, request, "checkout_polar");
  if (!rl.allowed) {
    return json({ error: "rate_limited" }, 429, origin, { "retry-after": String(rl.retryAfter) });
  }

  const name = String(body?.name || "").trim().slice(0, 50);
  const customerIp =
    request.headers.get("cf-connecting-ip") ||
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    undefined;
  const orderId = `kembar-polar-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const successBase = env.POLAR_SUCCESS_URL || "https://kembar.web.id/buy/";
  const successUrl = new URL(successBase);
  successUrl.searchParams.set("order_id", orderId);
  const returnUrl = env.POLAR_RETURN_URL || "https://kembar.web.id/buy/";
  const locale = body?.locale === "id" ? "id" : body?.locale === "en" ? "en" : undefined;

  await env.DB.prepare(
    `INSERT INTO orders
       (order_id, rail, email, amount_idr, amount_minor, currency, product_id, status, created_at)
     VALUES (?, 'polar', ?, 0, ?, ?, ?, 'pending', ?)`
  ).bind(orderId, email, cfg.priceCents, cfg.currency, cfg.productId, new Date().toISOString()).run();

  try {
    const polar = createPolar({
      accessToken: cfg.token,
      environment: env.POLAR_ENVIRONMENT === "sandbox" ? "sandbox" : "production",
    });
    const checkout = await polar.checkouts.create({
      products: [cfg.productId],
      customer_email: email,
      customer_name: name || undefined,
      customer_ip_address: customerIp,
      currency: cfg.currency,
      locale,
      allow_discount_codes: false,
      metadata: { order_id: orderId, rail: "polar" },
      success_url: successUrl.toString(),
      return_url: returnUrl,
    });
    if (!checkout?.id || !checkout?.url) throw new Error("polar_checkout_incomplete");
    await env.DB.prepare(
      "UPDATE orders SET polar_checkout_id = ? WHERE order_id = ? AND status = 'pending'"
    ).bind(checkout.id, orderId).run();
    return json({ order_id: orderId, redirect_url: checkout.url, checkout_id: checkout.id }, 200, origin);
  } catch (err) {
    await env.DB.prepare("UPDATE orders SET status = 'failed' WHERE order_id = ?").bind(orderId).run();
    return json(
      { error: "gateway_error", detail: err?.message ? String(err.message).slice(0, 120) : null },
      502,
      origin
    );
  }
}

async function handleDokuWebhook(request, env) {
  const cfg = dokuConfig(env);
  if (!cfg.ok) return json({ error: "gateway_not_configured" }, 503);

  // Raw body, unmodified: the signature digest is over the exact bytes DOKU sent.
  const rawBody = await request.text();
  const target = new URL(request.url).pathname;
  const valid = await verifyDokuSignature(request, rawBody, cfg.secretKey, cfg.clientId, target);
  if (!valid) return json({ error: "invalid_signature" }, 403);

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const orderId = String(payload?.order?.invoice_number || "");
  if (!orderId) return json({ error: "invalid_payload" }, 400);

  const requestId = request.headers.get("request-id") || "";
  const eventKey = `doku:${requestId || (await shaHex("SHA-256", rawBody))}`;
  await env.DB.prepare(
    "INSERT INTO webhook_events (event_key, rail, order_id, processed, received_at) VALUES (?, 'doku', ?, 0, ?) ON CONFLICT(event_key) DO NOTHING"
  ).bind(eventKey, orderId, new Date().toISOString()).run();
  const seen = await env.DB.prepare("SELECT processed FROM webhook_events WHERE event_key = ?")
    .bind(eventKey).first();
  if (Number(seen?.processed) === 1) return json({ received: true, duplicate: true }, 200);

  let result;
  try {
    const order = await env.DB.prepare("SELECT * FROM orders WHERE order_id = ?").bind(orderId).first();
    if (!order || order.rail !== "doku") {
      result = { unknown_order: true };
    } else if (order.kind && order.kind !== 'legacy') {
      result = await settle(env,order,payload);
    } else {
      const status = dokuStatusToOrderStatus(payload?.transaction?.status);
      if (status === "paid") {
        // Amount must match the order we created before granting anything.
        if (Number(payload?.order?.amount) !== Number(order.amount_idr)) {
          await markOrderMismatch(env, orderId);
          result = { status: "amount_mismatch" };
        } else if (order.status === "refunded" || order.status === "revoked") {
          // Late SUCCESS after a refund must never re-grant access.
          await env.DB.prepare("UPDATE orders SET status = 'refunded' WHERE order_id = ?").bind(orderId).run();
          await env.DB.prepare("UPDATE licenses SET status = 'refunded' WHERE order_id = ?").bind(orderId).run();
          result = { status: "refunded", duplicate_order: true };
        } else if (order.status === "paid" && order.license_key) {
          result = { status: "paid", duplicate_order: true };
        } else {
          const now = new Date().toISOString();
          const granted = await ensureLicense(env, order, now);
          await env.DB.prepare(
            "UPDATE orders SET status = 'paid', license_key = ?, paid_at = COALESCE(paid_at, ?) WHERE order_id = ? AND status NOT IN ('refunded', 'revoked')"
          ).bind(granted.licenseKey, now, orderId).run();
          const updated = await env.DB.prepare("SELECT status FROM orders WHERE order_id = ?").bind(orderId).first();
          if (!updated || updated.status !== "paid") {
            await env.DB.prepare("UPDATE licenses SET status = 'refunded' WHERE order_id = ?").bind(orderId).run();
            result = { status: "refunded" };
          } else {
            result = { status: "paid" };
          }
        }
      } else if (status === "refunded") {
        await env.DB.prepare("UPDATE orders SET status = 'refunded' WHERE order_id = ?").bind(orderId).run();
        await env.DB.prepare("UPDATE licenses SET status = 'refunded' WHERE order_id = ?").bind(orderId).run();
        result = { status: "refunded" };
      } else if (status === "failed") {
        await env.DB.prepare("UPDATE orders SET status = 'failed' WHERE order_id = ? AND status = 'pending'").bind(orderId).run();
        result = { status: "failed" };
      } else {
        result = { ignored: true, reason: "not_final" };
      }
    }
  } catch (error) {
    if (error?.status === 409) return json({ error: error.message }, 409);
    // Leave processed = 0 so a DOKU retry can resume; do not leak internals.
    return json({ error: "processing_failed" }, 500);
  }

  await env.DB.prepare("UPDATE webhook_events SET processed = 1 WHERE event_key = ?").bind(eventKey).run();
  return json({ received: true, ...result }, 200);
}

async function ensureLicense(env, order, nowIso) {
  if (order.license_key) {
    return { licenseKey: order.license_key, created: false };
  }
  const existing = await env.DB.prepare("SELECT * FROM licenses WHERE order_id = ?")
    .bind(order.order_id).first();
  if (existing) return { licenseKey: existing.license_key, created: false, license: existing };

  const days = Number.parseInt(env.LICENSE_DAYS || "", 10);
  const expiresAt = Number.isInteger(days) && days > 0
    ? new Date(Date.parse(nowIso) + days * 86400000).toISOString()
    : null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const licenseKey = makeLicenseKey(crypto.getRandomValues(new Uint8Array(12)));
    await env.DB.prepare(
      "INSERT OR IGNORE INTO licenses (license_key, order_id, email, plan, status, expires_at, created_at) VALUES (?, ?, ?, ?, 'active', ?, ?)"
    ).bind(
      licenseKey,
      order.order_id,
      order.email,
      env.PLAN_NAME || "Kembar Early Access",
      expiresAt,
      nowIso
    ).run();
    const row = await env.DB.prepare("SELECT * FROM licenses WHERE order_id = ?")
      .bind(order.order_id).first();
    if (row) return { licenseKey: row.license_key, created: licenseKey === row.license_key, license: row };
  }
  throw new Error("license_issue_failed");
}

async function handlePolarWebhook(request, env) {
  const secret = String(env.POLAR_WEBHOOK_SECRET || "");
  if (!secret) return json({ error: "gateway_not_configured" }, 503);

  // Raw body, unmodified: Standard Webhooks HMAC is over the exact bytes.
  const rawBody = await request.text();
  const headers = {
    "webhook-id": request.headers.get("webhook-id") || "",
    "webhook-timestamp": request.headers.get("webhook-timestamp") || "",
    "webhook-signature": request.headers.get("webhook-signature") || "",
  };

  let event;
  try {
    event = await webhooks.validateEvent(rawBody, headers, secret);
  } catch (error) {
    if (error instanceof webhooks.PolarWebhookVerificationError) {
      return json({ error: "invalid_signature" }, 403);
    }
    if (error instanceof webhooks.PolarWebhookUnknownTypeError) {
      return json({ received: true, ignored: true }, 202);
    }
    if (error instanceof webhooks.PolarWebhookError) {
      return json({ error: "invalid_payload" }, 400);
    }
    throw error;
  }

  if (!POLAR_HANDLED_EVENTS.has(event.type)) {
    return json({ received: true, ignored: true }, 202);
  }

  const webhookId = headers["webhook-id"];
  const eventKey = `polar:${webhookId}`;
  const data = event.data || {};
  const metaOrderId = typeof data.metadata?.order_id === "string" ? data.metadata.order_id : "";
  const orderRef = metaOrderId || (data.order_id ? `polar:${data.order_id}` : `polar:${data.id || webhookId}`);

  await env.DB.prepare(
    "INSERT INTO webhook_events (event_key, rail, order_id, processed, received_at) VALUES (?, 'polar', ?, 0, ?) ON CONFLICT(event_key) DO NOTHING"
  ).bind(eventKey, orderRef, new Date().toISOString()).run();
  const seen = await env.DB.prepare("SELECT processed FROM webhook_events WHERE event_key = ?")
    .bind(eventKey).first();
  if (Number(seen?.processed) === 1) {
    return json({ received: true, duplicate: true }, 200);
  }

  let result;
  try {
    if (event.type === "order.paid") result = await processPolarPaid(env, data);
    else if (event.type === "order.refunded") result = await processPolarRefunded(env, data);
    else if (event.type === "order.updated") result = await processPolarOrderUpdated(env, data);
    else if (event.type === "refund.created" || event.type === "refund.updated") {
      result = await processPolarRefund(env, data, event.type);
    } else if (event.type === "dispute.created" || event.type === "dispute.updated") {
      result = await processPolarDispute(env, data, event.type);
    }
  } catch {
    // Leave processed = 0 so a Polar retry can resume; do not leak internals.
    return json({ error: "processing_failed" }, 500);
  }

  await env.DB.prepare("UPDATE webhook_events SET processed = 1 WHERE event_key = ?")
    .bind(eventKey).run();
  return json({ received: true, ...result }, 200);
}

async function revokePolarOrder(env, { orderId, polarOrderId, reason }) {
  const now = new Date().toISOString();
  if (polarOrderId) {
    await env.DB.prepare(
      "INSERT INTO polar_revocations (polar_order_id, reason, created_at) VALUES (?, ?, ?) ON CONFLICT(polar_order_id) DO NOTHING"
    ).bind(polarOrderId, reason, now).run();
  }

  let target = null;
  if (orderId) {
    const row = await env.DB.prepare("SELECT order_id, rail FROM orders WHERE order_id = ?")
      .bind(orderId).first();
    if (row && row.rail !== "polar") return { ignored: "rail_mismatch" };
    if (row) target = row.order_id;
  }
  if (!target && polarOrderId) {
    const row = await env.DB.prepare("SELECT order_id FROM orders WHERE polar_order_id = ? AND rail = 'polar'")
      .bind(polarOrderId).first();
    if (row) target = row.order_id;
  }
  if (!target) return { status: "revoked", unknown_order: true };

  await env.DB.prepare("UPDATE orders SET status = 'refunded' WHERE order_id = ? AND status <> 'refunded'")
    .bind(target).run();
  await env.DB.prepare("UPDATE licenses SET status = 'refunded' WHERE order_id = ?")
    .bind(target).run();
  return { status: "refunded" };
}

async function processPolarPaid(env, data) {
  const metaOrderId = typeof data?.metadata?.order_id === "string" ? data.metadata.order_id : null;
  if (!metaOrderId) return { ignored: true, reason: "missing_order_id" };
  const order = await env.DB.prepare("SELECT * FROM orders WHERE order_id = ?").bind(metaOrderId).first();
  if (!order || order.rail !== "polar") return { unknown_order: true };

  if (order.polar_order_id && String(data.id) !== order.polar_order_id) {
    return { status: "rejected", reason: "provider_order_mismatch" };
  }
  if (
    order.polar_checkout_id &&
    data.checkout_id &&
    String(data.checkout_id) !== order.polar_checkout_id
  ) {
    await markOrderMismatch(env, order.order_id);
    return { status: "amount_mismatch", reason: "checkout_mismatch" };
  }

  // Late/duplicate order.paid after a refund or chargeback must never re-grant.
  const revoked = data.id
    ? await env.DB.prepare("SELECT 1 AS hit FROM polar_revocations WHERE polar_order_id = ?").bind(data.id).first()
    : null;
  if (revoked || order.status === "refunded") {
    if (data.id) {
      await revokePolarOrder(env, { orderId: order.order_id, polarOrderId: data.id, reason: "late_paid_after_revoke" });
    }
    return { status: "refunded", duplicate_order: true };
  }

  if (order.status === "paid" && order.license_key) {
    return { status: "paid", duplicate_order: true };
  }

  if (data.status !== "paid" || data.paid !== true) {
    return { status: "ignored", reason: "not_paid" };
  }

  const productOk = String(data.product_id || "") === String(order.product_id || "");
  const currencyOk = String(data.currency || "").toLowerCase() === String(order.currency || "").toLowerCase();
  const netOk = Number.isInteger(data.net_amount) && data.net_amount === Number(order.amount_minor);
  const totalOk = Number.isInteger(data.total_amount) && data.total_amount >= Number(order.amount_minor);
  const discountOk = Number(data.discount_amount || 0) === 0;
  if (!productOk || !currencyOk || !netOk || !totalOk || !discountOk) {
    await markOrderMismatch(env, order.order_id);
    return { status: "amount_mismatch" };
  }

  const now = new Date().toISOString();
  const granted = await ensureLicense(env, order, now);
  await env.DB.prepare(
    `UPDATE orders SET
       status = 'paid', license_key = ?, paid_at = COALESCE(paid_at, ?),
       polar_order_id = COALESCE(polar_order_id, ?),
       polar_customer_id = COALESCE(polar_customer_id, ?),
       polar_checkout_id = COALESCE(polar_checkout_id, ?)
     WHERE order_id = ? AND status NOT IN ('refunded', 'revoked')`
  ).bind(
    granted.licenseKey,
    now,
    data.id || null,
    data.customer_id || null,
    data.checkout_id || null,
    order.order_id
  ).run();
  const updated = await env.DB.prepare("SELECT status FROM orders WHERE order_id = ?")
    .bind(order.order_id).first();
  if (!updated || updated.status !== "paid") {
    await env.DB.prepare("UPDATE licenses SET status = 'refunded' WHERE order_id = ?")
      .bind(order.order_id).run();
    return { status: "refunded" };
  }
  return { status: "paid" };
}

async function markOrderMismatch(env, orderId) {
  await env.DB.prepare(
    "UPDATE orders SET status = 'amount_mismatch' WHERE order_id = ? AND status NOT IN ('paid', 'refunded', 'rejected')"
  ).bind(orderId).run();
}

async function processPolarRefunded(env, data) {
  // order.refunded payload is the Order object (has metadata + id + refunded_amount/status).
  const orderId = typeof data?.metadata?.order_id === "string" ? data.metadata.order_id : null;
  const polarOrderId = data?.id ? String(data.id) : null;
  return revokePolarOrder(env, {
    orderId,
    polarOrderId,
    reason: data?.status === "partially_refunded" ? "partial_refund" : "refund",
  });
}

async function processPolarOrderUpdated(env, data) {
  const status = data?.status;
  if (status === "refunded" || status === "partially_refunded" || status === "void") {
    const orderId = typeof data?.metadata?.order_id === "string" ? data.metadata.order_id : null;
    return revokePolarOrder(env, {
      orderId,
      polarOrderId: data?.id ? String(data.id) : null,
      reason: status === "void" ? "void" : status === "partially_refunded" ? "partial_refund" : "refund",
    });
  }
  return { ignored: true, reason: "order_updated_not_actionable" };
}

async function processPolarRefund(env, data, eventType) {
  if (data?.status !== "succeeded") return { ignored: true, reason: "refund_not_succeeded" };
  return revokePolarOrder(env, {
    orderId: null,
    polarOrderId: data?.order_id ? String(data.order_id) : null,
    reason: eventType === "refund.updated" ? "refund_updated" : "refund_created",
  });
}

async function processPolarDispute(env, data, eventType) {
  // Chargeback/dispute: fail closed and keep access revoked; a won dispute needs a manual restore.
  if (eventType === "dispute.updated" && (data?.status === "won" || data?.status === "prevented")) {
    return { status: "revoked", ignored_restore: true };
  }
  return revokePolarOrder(env, {
    orderId: null,
    polarOrderId: data?.order_id ? String(data.order_id) : null,
    reason: `dispute_${data?.status || eventType}`,
  });
}

async function handleLookup(request, env, origin) {
  const rl = await rateLimited(env, request, "lookup");
  if (!rl.allowed) {
    return json({ error: "rate_limited" }, 429, origin, { "retry-after": String(rl.retryAfter) });
  }
  const body = await readJson(request);
  const orderId = String(body?.order_id || "");
  const email = String(body?.email || "").trim().toLowerCase();
  const lic = await env.DB.prepare(
    "SELECT l.license_key, l.plan, l.status, l.expires_at FROM licenses l JOIN orders o ON o.order_id = l.order_id WHERE l.order_id = ? AND lower(o.email) = ?"
  ).bind(orderId, email).first();
  if (!lic) return json({ error: "license_not_found" }, 404, origin);
  if (lic.status !== "active") {
    return json({ error: "license_inactive", status: lic.status, plan: lic.plan, expires_at: lic.expires_at }, 409, origin);
  }
  return json({ license_key: lic.license_key, plan: lic.plan, status: lic.status, expires_at: lic.expires_at }, 200, origin);
}

async function handleValidate(request, env, origin) {
  const rl = await rateLimited(env, request, "validate");
  if (!rl.allowed) {
    return json({ ok: false, error: "rate_limited" }, 429, origin, { "retry-after": String(rl.retryAfter) });
  }
  const body = await readJson(request);
  const key = String(body?.license_key || "").trim().toUpperCase();
  if (!key) return json({ ok: false, error: "license_key_required" }, 400, origin);
  const lic = await env.DB.prepare("SELECT * FROM licenses WHERE license_key = ?").bind(key).first();
  if (!lic) return json({ ok: false, status: "not_found" }, 200, origin);
  const expired = lic.expires_at && new Date(lic.expires_at).getTime() < Date.now();
  const ok = lic.status === "active" && !expired;
  return json(
    { ok, status: expired ? "expired" : lic.status, plan: lic.plan, expires_at: lic.expires_at },
    200, origin
  );
}

import {settle} from './payment.js';
import {api} from './api.js';
import {scheduled} from './lifecycle.js';
export default {
  scheduled,
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = corsOriginFor(request, env);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          ...(origin ? { "access-control-allow-origin": origin } : {}),
          "access-control-allow-methods": "POST, GET, DELETE, OPTIONS",
          "access-control-allow-credentials": "true",
          "access-control-allow-headers": "content-type,x-kembar-admin,x-kembar-checkout,x-kembar-dashboard",
          "vary": "Origin",
        },
      });
    }
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "kembar-billing", production: env.DOKU_IS_PRODUCTION === "true" });
    }
    if (url.pathname.startsWith('/api/checkout/') && env.LEGACY_CHECKOUT !== 'test') return json({error:'use_account_checkout'},410,origin);
    if (request.method === "POST" && url.pathname === "/api/checkout/doku") return handleDokuCheckout(request, env, origin);
    if (request.method === "POST" && url.pathname === "/api/checkout/polar") return handlePolarCheckout(request, env, origin);
    if (request.method === "POST" && url.pathname === "/webhook/doku") return handleDokuWebhook(request, env);
    if (request.method === "POST" && url.pathname === "/webhook/polar") return handlePolarWebhook(request, env);
    if (request.method === "POST" && url.pathname === "/api/license/lookup") return handleLookup(request, env, origin);
    if (request.method === "POST" && url.pathname === "/v1/license/validate") return handleValidate(request, env, origin);
    if(url.pathname.startsWith('/v1/')) return api(request,env,origin,ctx);
    return json({ error: "not_found" }, 404, origin);
  },
};
