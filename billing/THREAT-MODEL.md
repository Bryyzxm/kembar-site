# Threat model — Kembar billing (DOKU + Polar)

Ditulis sebelum implementasi rail Polar, lalu diperbarui saat rail Indonesia diganti dari
Midtrans ke DOKU. Fokus: endpoint Worker `billing/`, data D1, dan halaman buy statis di `site/buy/`.

## Aset & batas kepercayaan

- **Aset:** `KEMBAR-…` license keys di D1, status order/lisensi, secret gateway (`DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`), akun DOKU/Polar.
- **Batas kepercayaan:**
  - Pembeli / browser (tidak dipercaya) → `POST /api/checkout/doku`, `/api/checkout/polar`, `/api/license/lookup`, `/v1/license/validate`.
  - DOKU & Polar (semi-dipercaya; diverifikasi lewat signature) → `/webhook/doku`, `/webhook/polar`.
  - Worker + D1 (dipercaya, fail-closed bila config kurang).
- **Tidak ada** secret gateway yang dikirim ke halaman statis atau aplikasi desktop.

## Ancaman dan mitigasi

| # | Ancaman | Vektor | Mitigasi |
|---|---|---|---|
| T1 | Webhook Polar palsu | POST langsung ke `/webhook/polar` dengan JSON buatan | Verifikasi Standard Webhooks oleh `@polar-sh/sdk/2026-10` `webhooks.validateEvent` atas **raw body** + header `webhook-id`, `webhook-timestamp`, `webhook-signature` sebelum parsing/DB apa pun. Gagal → 403. Secret kosong → 503 (fail-closed). |
| T2 | Replay webhook | Kirim ulang request webhook yang pernah sah | Toleransi timestamp 300 detik (oleh SDK) + dedup `webhook-id` di D1 (`webhook_events`, key `polar:<webhook-id>`). Replay dalam jendela waktu → `duplicate: true`, tidak memproses ulang. Replay setelah 300 detik ditolak signature. |
| T3 | Retry/duplikat event | Polar mengirim event yang sama dengan `webhook-id` sama (retry) atau event berbeda untuk order sama | `webhook-id` sama → duplicate. `webhook-id` beda dengan order sama → operasi idempoten: `licenses.order_id UNIQUE`, `INSERT … ON CONFLICT DO NOTHING`, order yang sudah `paid` tidak membuat key kedua. Baris `webhook_events.processed` memungkinkan retry setelah kegagalan proses tanpa kehilangan event. |
| T4 | Webhook terlambat / urutan terbalik | `order.paid` datang setelah refund/chargeback, atau refund datang sebelum paid | `polar_revocations` menyimpan tombstone per Polar order ID; refund/chargeback menandai `orders.status` dan `licenses.status`; `order.paid` mengecek status order + tombstone sebelum memberi lisensi. |
| T5 | Manipulasi nominal / mata uang / produk | Event sah tapi `net_amount`/`total_amount`/`currency`/`product_id` berbeda dari order yang dibuat Worker | Order Polar menyimpan `product_id`, `currency`, `amount_minor` saat checkout. `order.paid` wajib: `status === "paid"`, `paid === true`, `product_id` cocok, `currency` cocok, `net_amount === amount_minor`, `total_amount >= amount_minor`, dan discount code dimatikan saat checkout. Gagal → `amount_mismatch`, tidak ada lisensi, 200 agar tidak retry. |
| T6 | Spoofing success page | Membuka `/buy/?order_id=...` atau memanggil lookup dengan order_id acak | Halaman sukses hanya menampilkan form; key hanya keluar dari `POST /api/license/lookup` yang mewajibkan `order_id` + `email` cocok dan lisensi sudah dibuat webhook. URL success Polar bukan bukti bayar. |
| T7 | Brute-force / enumerasi license key | Menebak `KEMBAR-…` atau order_id lewat endpoint publik | Key 12 karakter dari alphabet 31 (~59 bit entropi), validasi mengembalikan bentuk seragam `{ok:false,status:"not_found"}`, tidak membocorkan data; rate limit per IP di D1 untuk validate & lookup (default 60/menit, bisa diatur `RATE_LIMIT_PER_MIN`). |
| T8 | Refund/chargeback tanpa pencabutan akses | `order.refunded`, `refund.*`, `dispute.created/updated` diabaikan | Event refund/dispute yang sah mencabut lisensi (`status='refunded'`/`'revoked'`), insert tombstone Polar order ID, dan validasi berikutnya `ok:false`. Partial refund ikut fail-closed (dicabut). |
| T9 | Kebocoran secret | Secret di repo, halaman, log, atau test | Secret hanya via `wrangler secret put` / `.dev.vars` (gitignored); test memakai nilai dummy; `.env.example` hanya placeholder; tidak ada logging token/key. Rotasi & rollback didokumentasikan di `RUNBOOK.md`. |
| T10 | CORS longgar | Origin asing memanggil endpoint pembayaran/lookup | CORS hanya memantulkan `Origin` yang ada di `ALLOWED_ORIGIN` (explicit allowlist), tanpa wildcard; webhook tidak memakai CORS. |
| T11 | Double-issue lisensi lintas rail | Event Polar memakai order DOKU atau sebaliknya; satu order diproses dua rail | `orders.rail` (`doku` / `polar`, legacy `midtrans`); webhook DOKU hanya memproses rail doku, webhook Polar hanya rail polar; `licenses.order_id UNIQUE`; order ID memakai prefix rail (`kembar-doku-…` / `kembar-polar-…`). |
| T12 | Konfigurasi setengah jadi / fail-open | Env Polar/DOKU kosong, secret hilang, DB error | Checkout & webhook DOKU gagal 503 `doku_not_configured` / `gateway_not_configured` bila `DOKU_CLIENT_ID` atau `DOKU_SECRET_KEY` kosong; checkout Polar gagal 503 `polar_not_configured` bila token/product ID/harga/currency belum diisi; webhook Polar fail-closed bila env webhook secret kosong; tidak ada grant tanpa verifikasi. |
| T14 | Webhook DOKU palsu / replay / nominal salah | POST langsung ke `/webhook/doku`; kirim ulang notifikasi sah; SUCCESS dengan amount berbeda | Verifikasi HMAC-SHA256 non-SNAP atas **raw body** + header `Client-Id`, `Request-Id`, `Request-Timestamp`, `Signature` sebelum parsing/DB; `Client-Id` harus sama dengan env. Gagal → 403; secret kosong → 503. Dedup per `doku:<Request-Id>` di `webhook_events`. `order.amount` wajib sama dengan `orders.amount_idr` sebelum lisensi diterbitkan; mismatch → `amount_mismatch`, tanpa lisensi. `FAILED`/`PENDING` tidak mengubah order; `EXPIRED` hanya menandai `failed` dari `pending`; `REFUNDED` mencabut lisensi; `SUCCESS` terlambat setelah refund tidak memberi akses. |
| T13 | Launch app terblokir saat offline | Aplikasi memanggil `/v1/license/validate` saat startup tanpa jaringan | Kontrak respons tetap `{ok,status,plan,expires_at}`; validasi hanya baca D1 (tanpa panggilan Polar), dan integrasi klien wajib background/non-blocking (didokumentasikan, tidak mengubah format respons). |

## Keputusan prototipe (ringkas)

1. **Lisensi:** Worker-issued `KEMBAR-…` untuk kedua rail (native Polar license key tetap didukung sebagai opsi terdokumentasi, tapi tidak dipilih karena validasi butuh panggilan jaringan Polar + org/benefit ID dan memecah format key).
2. **SDK:** `@polar-sh/sdk@1.9.0` (`@polar-sh/sdk/2026-10`) langsung di Worker fetch, bukan adapter Hono (adapter `@polar-sh/hono` deprecated; bundle diukur di `PROTOTYPES.md`).
3. **Buy page:** pilihan rail eksplisit (DOKU / Polar) dengan saran awal dari timezone/bahasa, tanpa auto-redirect; alasan di `PROTOTYPES.md`.

## Yang sengaja belum diputuskan (menunggu user)

- Copy & desain final halaman buy.
- Publish situs live (halaman buy sudah diarahkan ke URL Worker billing).
- Kapan transaksi production pertama diuji dan secret DOKU production dipasang (`DOKU_CLIENT_ID`,
  `DOKU_SECRET_KEY`, `DOKU_IS_PRODUCTION="true"`).
- Produk Polar production (`8db545f7-63f6-4d95-a7d7-f10edff219b7`) dan organisasi `kembar`
  sudah dibuat (2026-12-21); `wrangler.toml` memakai `POLAR_ENVIRONMENT="production"`.
