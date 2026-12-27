# WP16 • Review integrasi 26 Desember 2026

Branch website dan desktop tetap terpisah. Workspace asal website di 42af131 tetap menyimpan fondasi billing dan pekerjaan situs. Tinjau perubahan landing, guard analytics, waitlist, serta schema sebelum integrasi. Hindari menimpa folder billing asal yang belum di-commit. Buat branch integrasi terpisah setelah review.

- Worker 49/49 lulus dengan D1 berbasis SQLite, termasuk migrasi 0003 sampai 0006, dua perangkat, perebutan slot, refund sebelum sukses, harga renewal, late payment dan retry email setelah renewal.
- Enam mutasi terdeteksi oleh assertion yang dituju pada scope checkout, slot terakhir, perangkat ketiga, pemilik trial, batas OTP dan grace renewal. Test bersih dijalankan kembali.
- Browser lokal di 390 dan 1440 px lulus. Home desktop, vault OS, checkout di browser, aktivasi tanpa restart dan logout lulus. Fixture video sampai export dan aktivasi lulus. DOKU dan Resend memakai simulasi di proses test.
- D1 lokal baru menghasilkan 11 baris inventory dan nol batch terbuka. Nominal atau currency yang salah menahan akses. Pembayaran terlambat memerlukan verifikasi ulang dan kapasitas. Reference berbeda pada order yang sama ditandai untuk review.
- Dashboard merchant production menunjukkan Host-to-Host API, DOKU e-Wallet dan beberapa VA aktif. Ketersediaan hosted checkout tiap channel, QRIS, kartu, waktu expiry, delivery webhook dan refund masih perlu bukti sandbox. Halaman HTTP Notification yang terlihat menunjukkan riwayat kosong. Konfigurasi URL belum terkonfirmasi. Tidak ada perubahan merchant atau transaksi production.

# WP17 • Staging dan release verifier • 27 Desember 2026

- Runbook diselaraskan ke account OTP, checkout dengan sesi terbatas, DOKU method allowlist 15 menit, reconciliation, backup D1, R2 manifest dan release gates.
- Ditambahkan `wrangler.staging.example.toml` dengan database dan bucket placeholder, DOKU Sandbox, sales paused, checkout disabled, serta method allowlist kosong. Config staging berhasil melewati Wrangler dry-run. Tidak ada Cloudflare resource atau Worker yang dibuat atau dideploy.
- Config production worktree sekarang secara eksplisit mem-pause sales, disable checkout dan mengosongkan daftar metode. Perubahan ini hanya ada di branch lokal dan belum dideploy.
- Di BrowserOS, dashboard Sandbox menunjukkan merchant yang telah login dan terverifikasi. Saat membuka Integrations, DOKU menampilkan timeout 30 menit. Tab dikembalikan ke Dashboard. Hosted method availability, 15-minute expiry, notification URL, check-status dan webhook delivery masih belum terverifikasi. Tidak ada secret dibaca, setting diubah atau transaksi dibuat.
- Test Worker 49/49 lulus. Enam mutation checks untuk scope checkout, slot, device, trial ownership, OTP limit dan renewal grace terdeteksi. Wrangler dry-run berhasil pada config lokal.
- Desktop packaging unit suite mencatat 14 dari 15 test lulus. Satu real-artifact check dilewati karena release app tidak ada. Commercial test 6/6 lulus dan exact offline-grant expiry mutation terdeteksi. Windows script dan real signed release belum dijalankan pada Windows.
- DOKU credential tidak tersedia di `.dev.vars`. Hosted checkout Sandbox belum dapat dijalankan dari Worker lokal.
