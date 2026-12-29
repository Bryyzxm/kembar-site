# Matriks metode DOKU Checkout

Diperbarui 28 Desember 2026. Katalog runtime ada di `src/channels.js`. Limit referensi perlu dikonfirmasi untuk merchant. Tidak ada metode dengan bukti pembayaran production.

| Wave | Kode Checkout | Personal | Sandbox | Pilihan production | Min / max referensi IDR | Refund |
|---|---|---|---|---|---|---|
| 1 | `VIRTUAL_ACCOUNT_BNI` | Kandidat | Pembayaran dan webhook lulus, lihat bukti | Tercentang | 1 / 50.000.000 | DOKU Support, konfirmasi |
| 2 | `VIRTUAL_ACCOUNT_BANK_SYARIAH_MANDIRI` | Kandidat | Belum terbukti | Tercentang | 1 / 100.000.000 | DOKU Support, konfirmasi |
| 2 | `VIRTUAL_ACCOUNT_BRI` | Kandidat | Belum terbukti | Tercentang | 1 / 500.000.000 | DOKU Support, konfirmasi |
| 2 | `VIRTUAL_ACCOUNT_DOKU` | Kandidat | Belum terbukti | Tercentang | 1 / 250.000.000 | DOKU Support, konfirmasi |
| 2 | `VIRTUAL_ACCOUNT_BANK_PERMATA` | Kandidat | Belum terbukti | Tercentang | 1 / 9.999.999.999 | DOKU Support, konfirmasi |
| 2 | `VIRTUAL_ACCOUNT_BANK_CIMB` | Kandidat | Belum terbukti | Tercentang | 10.000 / 50.000.000.000 | DOKU Support, konfirmasi |
| 2 | `VIRTUAL_ACCOUNT_BANK_DANAMON` | Kandidat | Belum terbukti | Tercentang | 1 / 200.000.000 | DOKU Support, konfirmasi |
| 3 | `VIRTUAL_ACCOUNT_BTN` | Kandidat | Belum terbukti | Tercentang | 1 / 9.999.999.999 | DOKU Support, konfirmasi |
| 3 | `VIRTUAL_ACCOUNT_BNC` | Kandidat | Belum terbukti | Tercentang | Belum dikonfirmasi / Belum dikonfirmasi | DOKU Support, konfirmasi |
| 3 | `VIRTUAL_ACCOUNT_BJB` | Kandidat | Belum terbukti | Tercentang | Belum dikonfirmasi / Belum dikonfirmasi | DOKU Support, konfirmasi |
| 3 | `VIRTUAL_ACCOUNT_Sinarmas` | Kandidat | Belum terbukti | Tercentang | 1 / 50.000.000 | DOKU Support, konfirmasi |
| 4 | `EMONEY_DOKU` | Kandidat | HTTP 400, metode ditolak | Tercentang | 10.000 / Belum dikonfirmasi | DOKU Support, konfirmasi |
| 4 | `ONLINE_TO_OFFLINE_ALFA` | Kandidat | Belum terbukti | Tercentang | Belum dikonfirmasi / 2.500.000 | DOKU Support, konfirmasi |
| 4 | `ONLINE_TO_OFFLINE_INDOMARET` | Kandidat | Belum terbukti | Tercentang | Belum dikonfirmasi / 5.000.000 | DOKU Support, konfirmasi |
| 5 | `QRIS` | Kandidat | HTTP 400, Sandbox tidak didukung | UPDATING, 28 Des 2026 | 1 / 10.000.000 | DOKU Support, konfirmasi |
| 5 | `EMONEY_OVO` | Kandidat | Lunas, Check Status cocok. Pengiriman webhook perlu tes ulang | Belum terbukti | 10.000 / 2.000.000 atau 20.000.000 (KYC) | DOKU Support, konfirmasi |
| 5 | `EMONEY_SHOPEE_PAY` | Kandidat | Checkout 200, halaman hosted 503 lalu expired | Belum terbukti | 10.000 / 2.000.000 atau 20.000.000 (KYC) | DOKU Support, konfirmasi |
| 5 | `EMONEY_LINKAJA` | Kandidat | Checkout 200, Pay Now 400 sebelum redirect | Belum terbukti | 10.000 / Belum dikonfirmasi | DOKU Support, konfirmasi |
| 5 | `EMONEY_DANA` | Kandidat | Lunas, webhook dan status cocok. Redirect gagal | Belum terbukti | 10.000 / Belum dikonfirmasi | DOKU Support, konfirmasi |
| 6 | `VIRTUAL_ACCOUNT_BANK_MANDIRI` | Kandidat | Belum terbukti | Belum terbukti | 1 / 300.000.000 | DOKU Support, konfirmasi |
| 6 | `VIRTUAL_ACCOUNT_BSS` | Kandidat | Belum terbukti | Belum terbukti | Belum dikonfirmasi / Belum dikonfirmasi | DOKU Support, konfirmasi |
| 7 | `CREDIT_CARD` | Kandidat | Belum terbukti | Belum terbukti | 10.000 / Belum dikonfirmasi | Dashboard, konfirmasi |
| 7 | `GOOGLE_PAY` | Konfirmasi DOKU | Belum terbukti | Belum terbukti | Belum dikonfirmasi / Belum dikonfirmasi | Dashboard, konfirmasi |
| 7 | `KARTU_KREDIT_INDONESIA` | Kandidat | Belum terbukti | Belum terbukti | 10.000 / Belum dikonfirmasi | Dashboard, konfirmasi |
| 8 | `PEER_TO_PEER_AKULAKU` | Kandidat | Belum terbukti | Belum terbukti | Belum dikonfirmasi / Belum dikonfirmasi | DOKU Support, konfirmasi |
| — | `VIRTUAL_ACCOUNT_BCA` | Tertahan | Service aktif, lihat bukti di bawah | Belum terbukti | 10.000 / 50.000.000 | DOKU Support, konfirmasi |
| — | `PEER_TO_PEER_KREDIVO` | Tertahan | Belum terbukti | Belum terbukti | Belum dikonfirmasi / Belum dikonfirmasi | DOKU Support, konfirmasi |
| — | `PEER_TO_PEER_INDODANA` | Tertahan | Belum terbukti | Belum terbukti | 10.000 / Belum dikonfirmasi | DOKU Support, konfirmasi |
| — | `DIRECT_DEBIT_BRI` | Tertahan | Belum terbukti | Belum terbukti | 10.000 / 20.000.000 | DOKU Support, konfirmasi |
| — | `JENIUS_PAY` | Tertahan | Belum terbukti | Belum terbukti | 10.000 / Belum dikonfirmasi | DOKU Support, konfirmasi |
| Ekstra | Maybank VA | Kandidat | Belum terbukti | Tercentang | 1 / 200.000.000 antarbank | Konfirmasi |

## Prioritas QRIS dan VA BNI

- **QRIS** diajukan 28 Desember 2026 pukul 13.51 WIB. Screenshot menunjukkan `UPDATING`. Status ini dan `Approved by DOKU` belum cukup untuk menerima pembayaran. Cek **Settings → Account → Service → QRIS → See Details** untuk hasil PTEN. Jangan ajukan ulang selama proses berjalan.
- **VA BNI** sudah punya bukti pembayaran Sandbox. Uji staging terisolasi, konfirmasi biaya termasuk pajak dan refund, lalu minta persetujuan terpisah untuk uji privat. QRIS yang masih menunggu tidak menghalangi persiapan BNI.
- **E-wallet** ditunda. Hasil di bawah adalah riwayat pengujian. Semua metode tetap tertutup untuk publik.

## QRIS dan e-wallet • 28 Desember 2026

Semua request memakai satu metode, Rp149.000 IDR, `payment_due_date=15` dan email sintetis. Dashboard Sandbox dan Checkout diperiksa terpisah. Status production mengacu pada pemeriksaan sebelumnya. Sesi production berakhir dan tidak ada perubahan live. Semua konfigurasi rilis tetap tertutup.

| Metode | Bukti Sandbox dan deadline | Biaya acuan sebelum PPN | Tindakan sebelum live |
|---|---|---|---|
| QRIS | Notify URL berstatus Active. Checkout menolak channel dengan HTTP 400 sebelum halaman atau deadline terbit. DOKU tidak mendukung QRIS di Sandbox. | 0,7% untuk Rp149.000 bila memenuhi ketentuan DOKU | Pengajuan sudah masuk. Tunggu Approved by PTEN dan simpan bukti yang disamarkan. |
| DOKU Wallet | Ada skenario Success, Insufficient Fund, Failed di simulator dashboard Non SNAP. Checkout menolak metode dengan HTTP 400 sebelum halaman atau deadline terbit. | 1,5% | Konfirmasi ketersediaan kode `EMONEY_DOKU` untuk merchant dan registrasi notifikasi. Pilihan di dashboard production belum membuktikan transaksi. |
| DANA | DANA SNAP Direct Debit tampil Active. Hosted Checkout mengarah ke akun uji DANA. Deadline 15 menit diterima. Webhook asli dan Check Status memberikan `EMONEY_DANA`, SUCCESS, Rp149.000. Redirect staging menampilkan error. | 1,5% | Uji ulang redirect. Konfirmasi bahwa tipe layanan yang disetujui merchant mendukung Checkout. |
| OVO | Push Payment Non-SNAP Active. Checkout 15 menit, persetujuan aplikasi punya countdown terpisah. Simulasi Cash pertama dan Check Status `EMONEY_OVO` sukses. Callback kembali pending tanpa webhook sebelum URL didaftarkan. Tiga percobaan setelah konfigurasi berakhir expired. Rincian di bawah. | 2–3,18% | Minta DOKU memeriksa kegagalan inquiry dan riwayat HTTP Notifications. Ulangi pembayaran setelah akses tester dikonfirmasi. |
| ShopeePay | Dashboard SNAP dan Non-SNAP Active. Checkout menerima 15 menit. URL hosted mengembalikan HTTP 503 berulang sebelum Jump App. Deadline 12.16.23 WIB. Check Status masih pending setelah deadline dan mengonfirmasi expired pada 12.20.04 WIB, tanpa penjualan atau lisensi. | 2–4% | Konfirmasi mode Jump App dan akses tester. |
| LinkAja | Non-SNAP Active. Checkout menerima 15 menit (12.40.16–12.55.16 WIB). Pay Now dan satu retry di order yang sama menghasilkan HTTP 400 di halaman hosted sebelum token redirect tersedia untuk simulator Find. Check Status masih PENDING dengan channel kosong sesudah retry. Pada 13.00.17 WIB status terkonfirmasi expired tanpa reservasi, sale, receipt, atau lisensi. | 2–3,5% atau Rp2.500 | Minta DOKU memeriksa error hosted dan mengonfirmasi nomor tester serta mode redirect. |

**Riwayat OVO dalam WIB, 28 Desember 2026.** Bukti tiap order dipisahkan agar pemeriksaan webhook tidak tercampur dengan sukses sebelumnya.

| Waktu Checkout | Hasil |
|---|---|
| 11.55.39–12.10.39 | OVO Cash sukses. Hanya Check Status yang terbukti. Belum ada bukti webhook asli untuk order ini. |
| 12.20.22–12.35.22 | Simulasi berhenti sebelum ada channel di Check Status. Expired terkonfirmasi pukul 12.40.03. |
| 13.00.37–13.15.37 | Driver gagal mengenali kapitalisasi tombol Inquiry. Waktu persetujuan habis. Expired terkonfirmasi pukul 13.20.39. |
| 13.20.57–13.35.57 | Hosted sempat HTTP 503 dan berhasil dimuat ulang. Setelah perbaikan driver, simulator menolak inquiry. Hosted menampilkan Unknown Error. Check Status bertanda tangan mengonfirmasi ORDER_EXPIRED dan EXPIRED pukul 13.40.11. |

**Bukti dan batas pengujian.** Dashboard Checkout Orders tetap menunjukkan order sebelumnya lunas setelah penolakan QRIS dan DOKU Wallet. Untuk DANA, webhook yang disimpan sementara oleh ingress Sandbox diverifikasi ulang dalam database lokal baru setelah browser ditutup. Replay duplikat menghasilkan satu penjualan, satu receipt di outbox, satu grant desktop bertanda tangan selama 365 hari dan expiry yang sama saat aktivasi diulang. Pengiriman email memakai fixture. Tidak ada data pembeli, URL Checkout, token atau credential dalam laporan. Field nomor OVO dan LinkAja diisi di hosted Checkout. LinkAja memakai nomor contoh dari halaman Sandbox, yang belum dikonfirmasi sebagai akun tester aktif. Form Kembar tetap hanya mengirim email untuk enam metode.

**Konfigurasi Sandbox.** URL notifikasi yang kosong pada dua baris OVO Non-SNAP, Shopee Pay Non-SNAP dan Link Aja Non-SNAP diisi dengan endpoint Sandbox pada RUNBOOK.md. Periksa kembali riwayat HTTP Notifications per channel. Jangan ubah konfigurasi production saat menjalankan tes. Limit di tabel utama merupakan referensi per transaksi. Maksimum OVO dan ShopeePay bergantung pada status KYC. Minta limit aktual, biaya termasuk pajak, waktu settlement dan SLA refund untuk kontrak merchant sebelum persetujuan rilis.

**Refund keenam metode.** Konfirmasi kelayakan akun Personal dengan DOKU Support. Panduan akun bisnis Indonesia untuk pembayaran nonkartu meminta tiket merchant berisi Brand ID, nomor invoice, tanggal, nominal pembayaran dan refund penuh atau parsial, serta data rekening melalui kanal privat. Konfirmasi biaya transaksi awal, tujuan pengembalian dan bukti settlement. Rekonsiliasi refund penuh terhadap order, channel, nominal dan status provider sebelum mencabut akses. Refund parsial atau sengketa masuk review. Belum ada refund provider yang diuji.

**Syarat rilis tiap metode.** Dapatkan persetujuan merchant, uji staging terisolasi dan pastikan invoice, webhook asli, Check Status, deadline setelah pemilihan metode, receipt, aktivasi desktop, refund serta settlement cocok. Transaksi privat uang asli, pembukaan allowlist dan rilis publik memerlukan keputusan terpisah.

## Bukti Sandbox yang terpisah

- **BCA lama.** Satu pembayaran Sandbox Rp149.000 berhasil di simulator resmi. Check Status bertanda tangan cocok untuk invoice, nominal, dan channel. Replay di database uji membuktikan satu grant 365 hari dan satu receipt. Belum ada bukti webhook asli. BCA tetap tertahan di akun Personal.
- **BCA berikutnya.** Hosted Checkout terbuka, tetapi inquiry simulator tidak cocok. Sebelum tes BNI, dashboard pada 28 Desember menunjukkan seluruh pesanan sesudah BCA lama sudah kedaluwarsa. ID percobaan BCA ini belum cocok dengan catatan lokal. Jangan gabungkan bukti ini dengan pembayaran BCA lama.
- **BNI tidak dibayar.** Check Status bertanda tangan mengonfirmasi `ORDER_EXPIRED` dan status transaksi `EXPIRED`. Pesanan BNI yang tidak dibayar tetap terpisah dari tes sukses.
- **BNI lunas pada 28 Desember 2026.** Satu simulasi Credit Rp149.000 dengan window 15 menit di Register BNI. Webhook asli, callback dan Check Status cocok. Replay webhook di Desktop Home mengaktifkan satu lisensi 365 hari tanpa reload. Detail dan batas pengujian ada di INTEGRATION.md.
- **Rehearsal lokal.** Matriks 30 metode memakai SQLite dan fixture. Enam kategori juga diuji pada browser dengan webhook bertanda tangan dan receipt simulasi. Ini belum menguji kesesuaian payload provider, aktivasi merchant, settlement, atau refund di DOKU.
- **Maybank.** Tunggu kode Checkout dan kode channel notifikasi resmi. Tidak ada kode Maybank di allowlist Kembar.

## Bukti yang wajib dilengkapi per metode

Simpan hasil pengujian yang disanitasi, tanggal, status Sandbox dan production, skenario gagal, channel pada notifikasi dan Check Status, nominal yang berlaku untuk merchant, biaya resmi, deadline aktual, payload yang diterima, referensi settlement, dan jalur refund. Simpan hanya referensi internal ke bukti yang aksesnya dibatasi. Hindari URL checkout, nomor VA, detail pembeli, OTP, credential dan payload mentah.

| Metode | Status berikutnya | Bukti yang masih dibutuhkan |
|---|---|---|
| VA BNI | Sandbox berhasil bayar | Verifikasi staging, refund, biaya, settlement dan transaksi privat sebelum persetujuan publik |
| VA lain dan minimarket | Kelayakan dan Sandbox | Checkout yang dipilih, payload, expiry sesudah pemilihan metode, biaya, dan refund |
| QRIS | Aktivasi | Gunakan rehearsal lokal. Verifikasi merchant, pembayaran dan refund di production memerlukan persetujuan terpisah. Jangan gunakan rehearsal sebagai bukti Sandbox. |
| Kartu dan KKI | Kelayakan | Otorisasi tester, capture dan refund penuh. Refund parsial masuk review |
| Google Pay | Tertahan sementara | Konfirmasi Personal, perangkat, kartu dan Checkout |
| Akulaku | Kelayakan | Tester memenuhi syarat, nominal, field pembeli, SKU/kategori, dan persetujuan kewajiban PayLater |

Hanya 15 metode yang cocok dengan katalog tercentang pada pemeriksaan dashboard sebelumnya. Kolom pilihan mencatat 14 metode yang teridentifikasi pada gelombang 1–4 dan Maybank. Konfirmasi satu metode katalog tambahan dari dashboard sebelum memasukkannya ke bukti. Pemilihan dashboard tidak memverifikasi transaksi. Semua metode punya status rilis masing-masing. Hanya maju setelah bukti tahap sebelumnya lengkap.

Lihat [aktivasi dan batasan QRIS](https://docs.doku.com/get-started/manage-business/manage-payment-methods/qris) serta referensi DOKU untuk [metode Checkout](https://docs.doku.com/developers/accept-payments/doku-checkout/configuration/supported-payment-methods), [syarat dan limit](https://docs.doku.com/accept-payments/payment-methods/requirements-and-limitations), [payload Checkout](https://docs.doku.com/developers/accept-payments/doku-checkout/integration-guide/backend-integration), [harga](https://www.doku.com/en-US/pricing).

Panduan resmi tambahan untuk [simulator dashboard](https://docs.doku.com/get-started/manage-business/set-up-integration/simulate-transactions), [refund nonkartu Indonesia](https://docs.doku.com/get-started/manage-business/manage-finances/refund-transactions/business-account) dan [Check Status Checkout](https://docs.doku.com/developers/accept-payments/doku-checkout/order-and-notification-handling/order-status-for-checkout-page).
