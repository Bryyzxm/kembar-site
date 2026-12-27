# Kembar Billing

Cloudflare Worker untuk account, trial, entitlement, DOKU Checkout, operasional pelanggan, dan distribusi release Kembar. D1 menyimpan data billing. R2 menyimpan installer yang sudah melewati release gates.

## Checkout dan API

Website dan desktop menggunakan account OTP yang sama. Desktop checkout memakai handoff token sekali pakai lalu sesi checkout terbatas. Hak akses baru aktif setelah webhook DOKU diverifikasi atau operator menyelesaikan reconciliation sesuai bukti gateway.

Endpoint utama:

| Route | Fungsi |
|---|---|
| `GET /health` | Status Worker dan mode DOKU |
| `POST /v1/auth/request-otp`, `POST /v1/auth/verify-otp` | Login email OTP |
| `GET /v1/me`, `GET /v1/access`, `GET /v1/devices` | Account, entitlement, dan device |
| `GET /v1/pricing`, `GET /v1/quote` | Harga dan quote akun |
| `POST /v1/checkout/session`, `POST /v1/checkout/exchange`, `POST /v1/checkout` | Checkout DOKU dengan konteks terbatas |
| `GET /v1/orders` | Status order milik account |
| `POST /webhook/doku` | Verifikasi notifikasi DOKU dan settlement |
| `GET /v1/releases`, `GET /v1/download/:file` | Release yang sudah melewati gate |
| `/v1/admin/*` | Aksi admin dengan authorization terpisah dan audit log |
| `POST /api/license/lookup` | Lookup license legacy berdasarkan order dan email |

Legacy `/api/checkout/*` routes return `410 use_account_checkout` outside fixtures. Legacy license lookup and `POST /v1/license/validate` remain available to preserve existing purchases.

## Harga dan checkout

Harga akun berasal dari `pricing_batches` di D1. `schema.sql` mengisi 10 slot batch pertama seharga Rp149.000 per pembeli dan harga reguler Rp199.000. `PRICE_IDR` hanya dibaca oleh checkout legacy dalam fixture. Penjualan tetap tertutup sampai admin membuka batch, sales kembali aktif, dan konfigurasi checkout valid.

Setiap environment harus mengisi `DOKU_METHODS_15M` hanya dengan method yang telah diverifikasi mendukung expiry 15 menit di environment tersebut. Nilai kosong atau format invalid menonaktifkan checkout. Worker mengirim daftar itu sebagai `payment.payment_method_types` dan menetapkan `payment_due_date: 15`. Jangan memakai metode produksi berdasarkan asumsi atau hasil Sandbox.

Default operasional harus fail-closed: `SALES_PAUSED=true`, `CHECKOUT_DISABLED=true`, tidak ada batch terbuka, dan daftar metode kosong. Jangan membuka penjualan sampai secret, webhook, expiry, refund dan rekonsiliasi diuji di environment yang sama.

## Setup lokal

```sh
cd billing
npm ci
npx wrangler d1 execute kembar-sandbox --local --file=schema.sql --config wrangler.local.toml
npx wrangler dev --config wrangler.local.toml
```

Worker lokal memakai port 8789 dan website lokal memakai 8779. `wrangler.local.toml` adalah fixture lokal, bukan konfigurasi remote. Jangan arahkan perintah lokal ke binding production.

## Secret provisioning

Jangan taruh credential di Git, issue, chat, log, atau halaman web. Untuk local Worker, isi `billing/.dev.vars` dari terminal sendiri. File tersebut di-ignore oleh Git. Jangan menampilkan nilainya setelah disimpan.

Secret Worker yang digunakan:

- `DOKU_CLIENT_ID` dan `DOKU_SECRET_KEY`
- `ACCESS_SIGNING_KEY` berupa private key Ed25519 dalam format PKCS8 DER base64 untuk signed offline grants
- `OTP_SECRET` untuk membuat OTP dan `RESEND_API_KEY` untuk mengirim email
- `ADMIN_EMAIL` berupa alamat login huruf kecil dan `ADMIN_TOKEN` yang terpisah dari sesi login dan secret OTP

Config production mempertahankan ID produk Polar dan harga legacy USD 19 (1.900 sen). Checkout internasional masih tertutup. Jangan menetapkan `LEGACY_CHECKOUT` di Worker. Simpan `POLAR_WEBHOOK_SECRET` untuk notifikasi transaksi lama bila ada. `POLAR_ACCESS_TOKEN` hanya diperlukan untuk pembuatan checkout Polar legacy.

`wrangler.toml` khusus production dan mengarah ke API production karena rekonsiliasi tetap berjalan saat penjualan ditutup. Gunakan `wrangler.local.toml` untuk lokal dan salinan `wrangler.staging.example.toml` untuk Sandbox. Lihat [RUNBOOK.md](RUNBOOK.md) untuk pemisahan origin dan binding R2 sebelum deploy.

## Database dan migrasi

`schema.sql` adalah schema bersih saat ini. Untuk database lama, jalankan migrasi berurutan yang belum tercatat, mulai dari `0002_polar.sql` lalu `0003_accounts.sql` sampai `0006_reconciliation.sql`. Jangan jalankan ulang migrasi `ALTER TABLE`.

Sebelum migrasi remote, buat export D1. Jalankan pada database staging dahulu, cek row count, inventory, legacy orders/licenses dan alur account checkout. Pertahankan export beserta commit kode yang sesuai sampai migrasi dinyatakan berhasil. Worker rollback tidak membatalkan perubahan schema atau transaksi.

## Release files

R2 hanya boleh menerima installer setelah manifest release mencatat checksum dan seluruh release checks bernilai true. Worker memeriksa metadata ukuran dan SHA-256 pada object sebelum download. Tanpa manifest valid atau object yang cocok, download tidak tersedia.

Desktop release juga harus memuat public verifier key Ed25519 `billing.pub` dan dependency `cryptography`. Build macOS menerima `--billing-public-key /path/to/billing.pub`; Windows recipe menerima `-BillingPublicKey`. File tersebut hanya public key. Jangan pernah memasukkan private signing key ke desktop package atau repository.

## Verification

```sh
npm test
python3 test/mutations.py
python3 test/release_config.py  # Python 3.11+
node_modules/.bin/wrangler deploy --dry-run --config wrangler.local.toml --outdir .wrangler/final-dry
```

Test Worker memakai D1 SQLite lokal dan mock DOKU/Resend. Itu tidak membuktikan ketersediaan channel merchant, delivery webhook, atau pembayaran Sandbox.

Lihat [RUNBOOK.md](RUNBOOK.md), [INTEGRATION.md](INTEGRATION.md), dan [THREAT-MODEL.md](THREAT-MODEL.md) sebelum mengoperasikan environment remote.
