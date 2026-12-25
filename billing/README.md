# Kembar Billing — DOKU + Polar sidecar

Payment gateway Worker untuk Kembar. Dua rail:

- **DOKU Checkout** (hosted payment page, non-SNAP) untuk pembeli Indonesia (IDR: QRIS, VA, e-wallet, retail, kartu — sesuai channel yang aktif di akun DOKU).
- **Polar** (hosted checkout) untuk pembeli luar negeri.

Keduanya bermuara ke satu tabel `orders` / `licenses` di D1 dan menerbitkan license key
`KEMBAR-XXXX-XXXX-XXXX` yang sama, jadi aplikasi Kembar cukup memanggil satu endpoint validasi.
Worker ini sengaja terpisah dari Worker situs live (`wrangler.toml` di root repo) agar deploy
situs tidak tersentuh.

Kenapa bentuknya begini: Kembar jalan lokal di mesin user, jadi notifikasi pembayaran tidak bisa
mengirim ke mesin user. Worker ini endpoint publiknya — membuat checkout, memverifikasi webhook,
menerbitkan/mencabut lisensi di D1, dan menjawab validasi. Launch aplikasi tidak boleh menunggu
jaringan; `POST /v1/license/validate` hanya membaca D1 (tanpa panggilan ke DOKU/Polar) dan
kontrak responsnya tetap `{ok, status, plan, expires_at}`.

## Endpoints

| Route | Caller | Purpose |
|---|---|---|
| `GET /health` | anyone | liveness + flag DOKU production |
| `POST /api/checkout/doku` `{email, name?, locale?}` | buy page | DOKU Checkout → `{order_id, redirect_url}` |
| `POST /api/checkout/polar` `{email, name?, locale?}` | buy page | Polar hosted checkout → `{order_id, redirect_url, checkout_id}` |
| `POST /webhook/doku` | DOKU | verifies non-SNAP HMAC-SHA256 notification on raw body, idempotent, issues/revokes license |
| `POST /webhook/polar` | Polar | verifies Standard Webhooks signature on raw body, dedup `webhook-id`, issues/revokes license |
| `POST /api/license/lookup` `{order_id, email}` | success page | returns license key for a paid order (order ID + email must match) |
| `POST /v1/license/validate` `{license_key}` | Kembar app | `{ok, status, plan, expires_at}` |

Threat model dan keputusan prototipe: [`THREAT-MODEL.md`](THREAT-MODEL.md), [`PROTOTYPES.md`](PROTOTYPES.md).
Runbook rotasi secret & rollback: [`RUNBOOK.md`](RUNBOOK.md).

## Status keputusan

Harga dan paket sudah diputuskan: **Kembar Founding Pass** — **IDR 99.000** (`PRICE_IDR="99000"`),
**USD 19** (`POLAR_PRICE_CENTS="1900"`, `POLAR_CURRENCY="usd"`), masa berlaku **365 hari**
(`LICENSE_DAYS="365"`).

Rail Polar sudah disiapkan dan di-deploy ke production (2026-12-21): Worker live di
`https://kembar-billing.bryyzxm.workers.dev`, D1 `kembar-billing`
(`4e54a90d-b93b-49b4-8048-88854312aad8`) sudah berisi schema dan secret Polar. Organisasi Polar
`kembar` (`2c111428-d625-4738-85d6-5111616f634c`) dengan produk private one-time **Kembar Founding
Pass** (`8db545f7-63f6-4d95-a7d7-f10edff219b7`, harga IDR 99.000 + USD 19); webhook endpoint
`kembar-billing-worker` ke `https://kembar-billing.bryyzxm.workers.dev/webhook/polar`
(API version `2026-10`, raw, 7 event) sudah terverifikasi signature-nya secara live.
`wrangler.toml` mengisi `POLAR_ENVIRONMENT="production"` dan `POLAR_PRODUCT_ID`.

Rail Indonesia sudah diganti dari Midtrans ke **DOKU Checkout** (2026-12-21): route
`/api/checkout/doku` + `/webhook/doku`, order ID `kembar-doku-…` (≤30 karakter agar aman untuk
channel kartu), signature non-SNAP dihitung dari raw body. Kode sudah lulus test lokal; **secret
DOKU (`DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`) belum dipasang dan Worker belum di-deploy ulang**.
Sebelum production: aktifkan channel pembayaran di DOKU Back Office, daftarkan Notification URL
`https://kembar-billing.bryyzxm.workers.dev/webhook/doku`, isi secret, lalu set
`DOKU_IS_PRODUCTION="true"` dan deploy. Tanpa secret DOKU, rail Indonesia fail-closed `503
doku_not_configured`. Order Midtrans lama (rail `midtrans`) tidak diproses oleh webhook DOKU; tidak
ada kunci Midtrans production yang pernah dipasang.

Status live (2026-12-21): `/health` 200, checkout Polar membuat order pending + URL hosted checkout,
webhook palsu 403, signature webhook valid 200. **Blocker tersisa di sisi Polar:** akun masih
menampilkan checkout "Payments are currently unavailable" / "kembar is in test mode" karena
onboarding production belum selesai (identity verification, payout account, website, support email,
country, lalu submit Account Review). Halaman buy sudah diarahkan ke Worker live, tetapi publish
situs dan keputusan copy/desain final masih menunggu persetujuan.

## Setup sandbox → production

Butuh akun Cloudflare, DOKU, dan Polar. Jangan deploy ke production atau mengubah situs live
tanpa persetujuan.

### 1. Cloudflare D1 + secrets

```bash
cd billing
npm install
npx wrangler d1 create kembar-billing          # paste database_id ke wrangler.toml
# DB baru:
npx wrangler d1 execute kembar-billing --remote --file=schema.sql
# DB yang sudah ada (rail Polar sudah terpasang): tidak perlu migrasi baru;
# DOKU memakai kolom yang sama dengan rail='doku'.

npx wrangler secret put DOKU_CLIENT_ID              # Client ID dari DOKU Back Office
npx wrangler secret put DOKU_SECRET_KEY             # Secret Key dari DOKU Back Office
npx wrangler secret put POLAR_ACCESS_TOKEN          # org access token, scope checkouts:write
npx wrangler secret put POLAR_WEBHOOK_SECRET        # signing secret dari webhook endpoint Polar
npx wrangler deploy
```

`wrangler.toml` memakai blok `[vars]` (format yang dibaca Wrangler 4). Isi variabel non-secret di sana:
`DOKU_IS_PRODUCTION`, `DOKU_FINISH_URL`, `POLAR_ENVIRONMENT`, `POLAR_PRODUCT_ID`,
`POLAR_PRICE_CENTS`, `POLAR_CURRENCY`, `POLAR_SUCCESS_URL`, `POLAR_RETURN_URL`,
`RATE_LIMIT_PER_MIN`. Lihat `.env.example`.

### 2. DOKU sandbox → production

1. Di DOKU Back Office (sandbox dulu), ambil **Client ID** dan **Secret Key**; masukkan lewat
   `wrangler secret put DOKU_CLIENT_ID` dan `DOKU_SECRET_KEY`.
2. Aktifkan channel pembayaran yang diinginkan (QRIS, virtual account, e-wallet, retail, kartu).
   Worker sengaja tidak mengirim `payment.payment_method_types`, jadi DOKU menampilkan semua
   channel yang aktif di akun.
3. Daftarkan **Notification URL** di DOKU Back Office:
   `https://kembar-billing.<account>.workers.dev/webhook/doku`. Worker juga mengirim
   `additional_info.override_notification_url` ke URL yang sama per transaksi.
4. Isi `PRICE_IDR`, `PLAN_NAME`, `LICENSE_DAYS`, `DOKU_FINISH_URL`; `DOKU_IS_PRODUCTION="false"`
   memakai `https://api-sandbox.doku.com`. Halaman buy mengirim `locale` sehingga checkout DOKU
   tampil dalam `ID`/`EN`.
5. Tes transaksi DOKU sandbox dari halaman buy: setelah bayar, DOKU mengirim notifikasi ke
   `/webhook/doku`; cek order di D1 berubah `paid`, lisensi muncul, lalu `lookup` + `validate`
   mengembalikan key `KEMBAR-…`. Notifikasi `FAILED` sengaja diabaikan (pembeli boleh ganti metode);
   `EXPIRED` menandai order `failed`; `REFUNDED` mencabut lisensi.
6. Untuk production: ganti ke Client ID/Secret Key production, set `DOKU_IS_PRODUCTION="true"`,
   deploy, lalu tes transaksi kecil.

Detail signature DOKU (non-SNAP): `HMACSHA256=` + base64(HMAC-SHA256(secret,
`Client-Id:…\nRequest-Id:…\nRequest-Timestamp:…\nRequest-Target:<path>\nDigest:<base64-sha256(raw-body)>`)).
Verifikasi selalu memakai raw body yang persis diterima; `Request-Target` untuk webhook adalah
path `/webhook/doku`.

### 3. Polar sandbox

1. Buat organization sandbox + produk one-time fixed price. Produk tidak perlu benefit License Keys
   karena Worker yang menerbitkan `KEMBAR-…`; kalau benefit dipasang, key Polar tidak dipakai Worker.
2. Buat Organization Access Token dengan scope `checkouts:write` (jangan taruh di repo/aplikasi;
   masukkan lewat `wrangler secret put POLAR_ACCESS_TOKEN`).
3. Isi `POLAR_PRODUCT_ID`, `POLAR_PRICE_CENTS` (satuan terkecil, mis. cents), `POLAR_CURRENCY`
   (kode ISO 3 huruf lowercase). Pastikan nominal produk Polar sama dengan `POLAR_PRICE_CENTS`.
4. Di dashboard Polar sandbox → Webhooks, buat endpoint:
   - URL: `https://kembar-billing.<account>.workers.dev/webhook/polar`
   - API version: `2026-10` (harus sama dengan import SDK di Worker)
   - Events: `order.paid`, `order.refunded`, `order.updated`, `refund.created`, `refund.updated`,
     `dispute.created`, `dispute.updated`
   - Salin signing secret endpoint → `wrangler secret put POLAR_WEBHOOK_SECRET`.
5. `POLAR_ENVIRONMENT="sandbox"`, deploy, lalu tes checkout dari halaman buy (kartu tes Polar
   `4242 4242 4242 4242`) dan cek delivery log Polar + baris D1.
6. Production: organisasi Polar `kembar` sudah dibuat (2026-12-21) dengan produk **Kembar Founding
   Pass** (`8db545f7-63f6-4d95-a7d7-f10edff219b7`) dan webhook endpoint `kembar-billing-worker`.
   `wrangler.toml` sudah memakai `POLAR_ENVIRONMENT="production"`. Setelah Worker ter-deploy, isi
   secret `POLAR_ACCESS_TOKEN` (scope `checkouts:write`) dan `POLAR_WEBHOOK_SECRET` (signing secret
   endpoint production), lalu tes transaksi kecil di production untuk memastikan `order.paid`
   membawa `currency:"usd"`, `net_amount:1900`.

### 4. Halaman buy (`site/buy/`)

Halaman statis: `site/buy/index.html` (EN) dan `site/buy/id/index.html` (ID), aset
`site/assets/buy.css` + `site/assets/buy.js`. Kedua halaman memakai
`<meta name="kembar-billing-base" content="https://kembar-billing.bryyzxm.workers.dev">`
(custom domain bisa menggantikannya). Halaman tidak di-link dari landing page yang ada agar
kontrak `docs/SPEC.md` tidak berubah; copy/desain masih draft dan menunggu keputusan user.
Jangan deploy situs live tanpa persetujuan.

## Wiring ke aplikasi Kembar

Aplikasi memanggil `POST /v1/license/validate` `{license_key}` di background (timeout singkat,
cache hasil sukses terakhir) dan **tidak pernah memblokir launch saat offline**. Respons sukses
untuk lisensi aktif: `{ok:true, status:"active", plan, expires_at}`; lisensi tidak dikenal:
`{ok:false, status:"not_found"}`; dicabut/refund: `{ok:false, status:"refunded"}`; kadaluarsa:
`{ok:false, status:"expired"}`. Lihat catatan di README sebelumnya; `SUPPORT_URL` di
`plugins/ai-editor/lib/ai_editor/home.html` bisa diarahkan ke halaman buy setelah halaman itu
final dan disetujui.

## Tests

```bash
npm test
```

Test memakai `node:sqlite` sebagai adapter D1 agar SQL `schema.sql` asli yang dieksekusi. Cakupan:

- signature DOKU non-SNAP (komponen string resmi), status mapping, format key, fail-closed config;
- checkout DOKU (URL sandbox/production, header + signature, payload order/customer/callback,
  order pending `rail='doku'`, invoice ≤30 karakter, DOKU error → 502 + order `failed`);
- webhook DOKU: signature palsu, client-id salah, body diubah, header hilang, target beda, secret
  kosong; `SUCCESS` → lisensi, nominal salah → `amount_mismatch` tanpa lisensi; `FAILED`/`PENDING`
  diabaikan; `EXPIRED` → `failed` (hanya dari pending); `REFUNDED` mencabut lisensi dan `SUCCESS`
  terlambat tidak memberi akses; dedup `request-id`; order rail lain tidak tersentuh;
- checkout Polar (payload SDK, order pending, config kurang → 503 tanpa fetch/DB);
- webhook Polar: signature palsu, body diubah, header hilang, timestamp >300 detik, secret kosong;
- `order.paid` → lisensi, lookup, validate; retry `webhook-id` sama; event beda id untuk order sama;
- nominal/currency/produk/diskon/status salah → tidak ada lisensi;
- refund & chargeback mencabut akses; `order.paid` terlambat setelah refund/dispute tidak memberi akses;
- lintas rail (Polar ↔ DOKU) tidak saling memproses;
- success page lookup bukan bukti bayar; rate limit validate/lookup; CORS allowlist.

## Security notes

- Secret hanya via `wrangler secret put` / `.dev.vars` (gitignored); tidak ada secret di repo,
  halaman, atau log.
- Webhook DOKU diverifikasi dengan HMAC-SHA256 non-SNAP atas raw body + header `Client-Id`,
  `Request-Id`, `Request-Timestamp`, `Signature` sebelum parsing/DB; `Client-Id` harus cocok env;
  dedup per `doku:<Request-Id>`; nominal `order.amount` harus sama dengan `orders.amount_idr`
  sebelum lisensi diterbitkan.
- Webhook Polar diverifikasi dengan `@polar-sh/sdk/2026-10` `webhooks.validateEvent` atas raw body
  (Standard Webhooks, toleransi timestamp 300 detik) sebelum parsing/DB; dedup per `webhook-id`.
- Nominal Polar divalidasi terhadap order yang dibuat Worker (`net_amount`, `total_amount`,
  `currency`, `product_id`, diskon 0) sebelum lisensi diterbitkan.
- `licenses.order_id` unik + `orders.rail` (`doku` / `polar`) mencegah double-issue lintas rail.
- Refund/chargeback mencabut lisensi; Polar menulis tombstone `polar_revocations` untuk event
  terlambat, DOKU menolak `SUCCESS` terlambat lewat status order `refunded`.
- Detail lengkap: [`THREAT-MODEL.md`](THREAT-MODEL.md).
