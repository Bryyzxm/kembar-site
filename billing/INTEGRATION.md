# WP16 • Review integrasi 26 Desember 2026

Branch website dan desktop tetap terpisah. Workspace asal website di 42af131 tetap menyimpan fondasi billing dan pekerjaan situs. Tinjau perubahan landing, guard analytics, waitlist, serta schema sebelum integrasi. Hindari menimpa folder billing asal yang belum di-commit. Buat branch integrasi terpisah setelah review.

- Worker 49/49 lulus dengan D1 berbasis SQLite, termasuk migrasi 0003 sampai 0006, dua perangkat, perebutan slot, refund sebelum sukses, harga renewal, late payment dan retry email setelah renewal.
- Enam mutasi terdeteksi oleh assertion yang dituju pada scope checkout, slot terakhir, perangkat ketiga, pemilik trial, batas OTP dan grace renewal. Test bersih dijalankan kembali.
- Browser lokal di 390 dan 1440 px lulus. Home desktop, vault OS, checkout di browser, aktivasi tanpa restart dan logout lulus. Fixture video sampai export dan aktivasi lulus. DOKU dan Resend memakai simulasi di proses test.
- D1 lokal baru menghasilkan 11 baris inventory dan nol batch terbuka. Nominal atau currency yang salah menahan akses. Pembayaran terlambat memerlukan verifikasi ulang dan kapasitas. Reference berbeda pada order yang sama ditandai untuk review.
- Dashboard merchant production menunjukkan Host-to-Host API, DOKU e-Wallet dan beberapa VA aktif. Ketersediaan hosted checkout tiap channel, QRIS, kartu, waktu expiry, delivery webhook dan refund masih perlu bukti sandbox. Halaman HTTP Notification yang terlihat menunjukkan riwayat kosong. Konfigurasi URL belum terkonfirmasi. Tidak ada perubahan merchant atau transaksi production.
