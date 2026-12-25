# Prototipe keputusan — hasil observasi

Tanggal: 2026-12-21. Tiga keputusan diuji sebelum implementasi final. Tidak ada secret yang
disimpan di repo; token sandbox hanya di folder temp dan `.dev.vars` (gitignored).

## 1. Lisensi native Polar vs `KEMBAR-…` dari Worker

**Yang diuji**

- **Worker-issued:** `POST /v1/license/validate` membaca D1 lokal (SQLite lewat adapter D1 di test).
  Rata-rata 100 panggilan in-process: **0,034 ms**; tidak ada panggilan jaringan ke pihak ketiga;
  jalan saat offline karena aplikasi memakai cache lokal dan endpoint tetap tersedia selama Worker
  bisa dijangkau.
- **Native Polar:** `POST https://sandbox-api.polar.sh/v1/customer-portal/license-keys/validate`
  dengan key dummy + organization_id (unauthenticated, sesuai docs): respons **HTTP 404**,
  latensi jaringan 4 sampel: **431, 303, 313, 306 ms** (rata-rata ~338 ms). Validasi native
  mewajibkan `organization_id` (dan `benefit_id` bila >1 produk) dan panggilan jaringan setiap
  validasi/sesi; SDK docs menyatakan valid key butuh `status: granted` dicek lewat API.
- **Batasan uji:** alur native dengan key valid belum bisa diuji end-to-end di sandbox karena
  identitas agent anonim belum di-claim sehingga belum bisa membuat customer/order/benefit grant
  atau membaca order. Yang terukur adalah jalur 404 + kebutuhan konfigurasi + latency jaringan.

**Rekomendasi & pilihan:** **Worker-issued `KEMBAR-XXXX-XXXX-XXXX` untuk kedua rail.** Alasan:
kontrak `POST /v1/license/validate` sudah ada dan harus tetap kompatibel; satu format key untuk
DOKU dan Polar; validasi tidak bergantung uptime/API key Polar; refund/chargeback sudah
dicabut lewat webhook kita sendiri; tidak perlu menyimpan `POLAR_ORGANIZATION_ID`/`benefit_id` di
aplikasi. Kekurangan: tidak ada customer portal/activation limit bawaan Polar. Jika nanti itu
dibutuhkan, native license key bisa ditambah sebagai adaptor validasi terpisah (butuh
`POLAR_ORGANIZATION_ID`, `POLAR_LICENSE_BENEFIT_ID`, dan cache D1 untuk offline) tanpa mengubah
format respons.

## 2. `@polar-sh/sdk` langsung di Worker fetch vs adapter Hono

**Yang diuji**

- `@polar-sh/sdk@1.9.0` diimpor dari `@polar-sh/sdk/2026-10`; official `polar-integration` skill
  menyatakan adapter `@polar-sh/hono` (dan adapter framework lain) **deprecated** dan tidak boleh
  di-install untuk integrasi baru. SDK menyediakan `webhooks.validateEvent` yang memverifikasi
  Standard Webhooks atas raw body, cek `webhook-id`/`webhook-timestamp` (toleransi 300 detik),
  lalu mem-parse dan menolak event type tak dikenal.
- Dry-run bundle Wrangler 4.176.0:
  - Worker billing dengan SDK direct: **230,35 KiB / 27,89 KiB gzip**.
  - Probe Worker Hono minimal (`app.get("/health")`): **45,41 KiB / 11,77 KiB gzip** (baseline
    Hono ~11,77 KiB gzip; belum termasuk adapter Polar yang deprecated).
- Dry-run juga mengungkap `wrangler.toml` lama menaruh variabel di top-level sehingga Wrangler
  memberi warning `Unexpected fields found in top-level field`; sudah diperbaiki ke blok `[vars]`
  dan binding `env.*` terverifikasi terbaca.

**Rekomendasi & pilihan:** **SDK langsung di Worker fetch.** Bundle +16 KiB gzip dibanding Hono
minimal, tetapi menghindari dependency adapter deprecated, tetap Web Standards (`Request`/`Response`),
dan memakai verifikasi webhook resmi SDK. Adapter Hono tidak memberi keuntungan fungsional untuk
tiga endpoint ini.

## 3. Buy page: pemilih rail eksplisit vs deteksi otomatis

**Yang diuji** — heuristik `timezone Indonesia || language id` pada 4 profil:

| Profil | Saran heuristik |
|---|---|
| Browser `id-ID`, tz `Asia/Jakarta` | doku |
| Browser `id-ID`, tz `Asia/Singapore` | doku |
| Browser `en-US`, tz `Asia/Makassar` | doku |
| Browser `id-ID`, tz `Europe/Berlin` (traveler) | doku (padahal di luar Indonesia) |

Heuristik bisa salah untuk traveler/ekspat/VPN, dan rail menentukan mata uang serta metode
bayar; auto-redirect berisiko membuat pembeli salah gateway. Halaman juga statis tanpa geo
lookup server.

**Rekomendasi & pilihan:** **pilihan rail eksplisit** (radio DOKU / Polar) dengan **preselect
saran** dari bahasa/timezone, tanpa auto-redirect. Pembeli selalu melihat dan bisa mengubah
pilihan sebelum lanjut. Halaman buy diletakkan di `/buy/` dan `/buy/id/` agar landing page dan
kontrak `docs/SPEC.md` tidak berubah; copy/desain masih draft menunggu user.

## Uji sandbox Polar yang sempat dilakukan

- Identitas agent anonim sandbox dibuat (belum di-claim; tidak ada organisasi production).
- Organisasi sandbox `kembar-proto-…` + produk fixture **"Kembar Early Access (sandbox test
  fixture)"** harga fixture 2300 cents USD dibuat hanya untuk uji; **bukan keputusan harga/nama**.
- `polar.checkouts.create` lewat SDK nyata menghasilkan checkout hosted nyata:
  `https://sandbox.polar.sh/checkout/polar_c_…` (status `open`).
- Produk/checkout fixture ini tidak dipakai sebagai konfigurasi final. Konfigurasi final memakai
  paket yang sudah diputuskan user (Kembar Founding Pass, IDR 99.000, USD 19 = 1900 cents,
  365 hari); produk production `8db545f7-63f6-4d95-a7d7-f10edff219b7` dan webhook endpoint
  `kembar-billing-worker` sudah dibuat di organisasi Polar `kembar` (2026-12-21).
- Webhook Polar production sudah terdaftar (API version `2026-10`, raw, 7 event); verifikasi
  signature Standard Webhooks + seluruh alur webhook diuji lokal dengan secret uji dan Worker
  `wrangler dev` + D1 lokal (lihat laporan verifikasi). Delivery live menunggu deploy Worker.
