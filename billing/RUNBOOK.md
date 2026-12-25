# Runbook — rotasi secret, rollback, insiden

Berlaku untuk Worker `kembar-billing`. Semua perintah dijalankan dari `billing/`. Jangan pernah
menempelkan secret ke chat, issue, commit, atau halaman statis. Jangan deploy production tanpa
persetujuan user.

## Rotasi secret

### DOKU Client ID & Secret Key

Worker memakai Client ID + Secret Key DOKU untuk menandatangani request checkout dan
memverifikasi signature notifikasi non-SNAP (`HMACSHA256=` atas raw body).

1. Di DOKU Back Office (sandbox dulu), buat/rotate Secret Key; salin Client ID terbaru.
2. `npx wrangler secret put DOKU_CLIENT_ID`, lalu `npx wrangler secret put DOKU_SECRET_KEY`.
3. Kirim tes transaksi/notifikasi dari dashboard DOKU; cek log Worker tidak ada `403
   invalid_signature` dan order tes masuk `paid`.
4. Untuk production: ganti ke Client ID/Secret Key production, set `DOKU_IS_PRODUCTION="true"`,
   deploy, lalu tes transaksi kecil. Catat waktu rotasi di log operasi.
5. Jika Secret Key bocor: rotasi segera di DOKU Back Office, update secret Worker, dan audit
   `orders`/`licenses`/`webhook_events` untuk aktivitas anomali. Signature lama otomatis ditolak
   setelah secret diganti.

### Polar Access Token

1. Buat Organization Access Token baru di Polar dashboard dengan scope minimum `checkouts:write`.
2. `npx wrangler secret put POLAR_ACCESS_TOKEN`.
3. Tes `POST /api/checkout/polar` di environment yang sesuai (harus 200 + `redirect_url`).
4. Baru cabut token lama di Polar dashboard.
5. Jika token bocor: rotasi segera, cabut token lama, cek log Cloudflare/Polar untuk pemakaian
   asing. Token tidak memberi akses ke secret webhook atau data lisensi D1.

### Polar Webhook Secret

1. Di Polar dashboard, siapkan signing secret baru. Polar memakai satu secret per webhook endpoint;
   untuk menghindari jendela gagal, buat endpoint baru dengan URL yang sama (atau rotate di jam
   sepi), lalu segera `npx wrangler secret put POLAR_WEBHOOK_SECRET`.
2. Kirim ulang event tes / lihat delivery log Polar; pastikan `2xx` dan tidak ada `403`.
3. Hapus endpoint lama setelah event baru terkonfirmasi.
4. Jika secret bocor: rotasi segera; event palsu tetap tertolak setelah secret diganti. Cek D1
   (`webhook_events`, `orders` status `amount_mismatch`, `licenses`) untuk aktivitas anomali.

## Rollback

### Rollback kode Worker

```bash
npx wrangler deployments list
npx wrangler rollback <deployment-id>
```

Atau deploy ulang commit sebelumnya. Rollback kode tidak menghapus lisensi di D1.

### Kill switch Polar tanpa deploy

- Kosongkan `POLAR_PRODUCT_ID` / `POLAR_PRICE_CENTS` / `POLAR_CURRENCY` di `wrangler.toml` lalu
  deploy → checkout Polar 503 `polar_not_configured`; DOKU tetap jalan. Order Polar yang sudah
  terlanjur dibuat tetap bisa diproses webhook selama baris order punya `product_id`/`amount_minor`.
- Untuk mematikan rail DOKU sementara tanpa mengubah tunnel webhook: kosongkan `DOKU_CLIENT_ID`
  atau `DOKU_SECRET_KEY` lalu deploy → checkout DOKU 503 `doku_not_configured` dan webhook DOKU
  503 `gateway_not_configured`. Order yang sudah dibuat tetap bisa diproses setelah secret diisi
  lagi (notifikasi DOKU di-retry).
- Untuk menghentikan semua pemenuhan Polar sementara: hapus/disable webhook endpoint di dashboard
  Polar. Polar akan retry; event yang belum diproses tetap aman karena `webhook_events.processed=0`.
  Setelah endpoint aktif lagi, retry diproses idempoten.

### Rollback migrasi D1

Ambil export sebelum migrasi:

```bash
npx wrangler d1 export kembar-billing --remote --output backup-before-polar.sql
```

Jika perlu rollback data: hentikan webhook (kill switch), restore dari export ke database
pengganti/lokal dulu, verifikasi, baru arahkan binding. Jangan menjalankan `DROP COLUMN` langsung
di production tanpa backup.

### Mencabut / memulihkan lisensi manual (operator)

Insiden refund/chargeback yang lolos bisa ditangani manual di D1:

```sql
-- cabut akses
UPDATE licenses SET status = 'revoked' WHERE license_key = 'KEMBAR-....';
UPDATE orders SET status = 'refunded' WHERE order_id = 'kembar-polar-....';
-- pulihkan setelah dispute won (hanya setelah verifikasi)
UPDATE licenses SET status = 'active' WHERE license_key = 'KEMBAR-....';
```

`/v1/license/validate` membaca `licenses.status`; status selain `active` atau `expires_at` lewat
akan mengembalikan `ok:false`.

## Prosedur insiden singkat

1. Identifikasi rail/event: cek `webhook_events` (rail, order_id, processed, received_at) dan
   `orders.status` (`amount_mismatch`, `refunded`, `rejected`).
2. Kalau secret bocor: rotasi semua secret terkait (bagian di atas), lalu cabut token lama.
3. Kalau ada lisensi salah terbit: cabut manual, cek apakah order memang dibayar di dashboard
   DOKU/Polar.
4. Kalau webhook Polar gagal terus: cek delivery log Polar (status, response body), cek secret
   dan API version endpoint harus `2026-10`; event valid yang gagal diproses dibiarkan
   `processed=0` agar retry Polar melanjutkan.
5. Setelah pulih: kirim satu event tes, verifikasi D1 dan `/v1/license/validate`, catat kronologi.

## Status (2026-12-21)

Worker `kembar-billing` sudah live di `https://kembar-billing.bryyzxm.workers.dev` dengan D1
`kembar-billing`
(`4e54a90d-b93b-49b4-8048-88854312aad8`), schema terpasang, dan secret `POLAR_ACCESS_TOKEN` +
`POLAR_WEBHOOK_SECRET` tersimpan. Webhook Polar terdaftar dan signature live terverifikasi.
Blocker tersisa: onboarding/account review Polar belum selesai (checkout masih "Payments are
currently unavailable"), secret DOKU (`DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`) belum dipasang dan
Worker belum di-deploy ulang dengan rail DOKU (fail-closed `doku_not_configured` sampai secret
diisi), serta publish situs + keputusan copy/desain buy page masih menunggu user.
