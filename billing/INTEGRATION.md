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

# WP18 • Pembelian dan pengujian Sandbox • 27 Desember 2026

**Status rilis tetap ditahan.** Ketiga tab merchant Sandbox menampilkan sesi kedaluwarsa dan permintaan login BrowserOS berakhir tanpa handoff. Simulator VA BNI resmi terbuka. Kedua mode Sandbox berhenti di pengecekan credential lokal sebelum membuat order. Belum tersedia bukti transaksi DOKU Sandbox, webhook eksternal, Check Status, expiry tiap channel, perpindahan metode maupun refund dari provider. Lihat prosedur di RUNBOOK.md.

- Worker lulus 57/57 dan config lulus 2/2. Sepuluh mutasi terdeteksi. Empat kasus gagal di versi awal mencakup link ke environment salah, expiry provider 60 menit, slot checkout tanpa channel yang tertahan, dan pembayaran terlambat yang masih memperlihatkan opsi bayar lagi. Worker sekarang mencocokkan expiry Jakarta dalam toleransi 60 detik terhadap reservasi 15 menit dan menyimpan deadline provider pada order dan reservasi. Hasil pembayaran yang belum final tetap ditahan.
- Browser 390 dan 1440 px serta desktop Home lulus dengan fixture. Cakupan meliputi routing staging, checkout ditolak, respons hilang, notifikasi terlambat, status belum pasti, polling terputus dan aktivasi otomatis. Rehearsal lokal memeriksa webhook lewat HTTP, penolakan payload yang berubah, duplikasi, satu slot, satu receipt, login desktop API dan grant 365 hari. Resend memakai inbox lokal.
- D1 lokal baru berisi 11 batch dengan 0 terbuka, terjual atau direservasi. Tiga Wrangler dry-run lulus. Template production menggunakan host DOKU production untuk rekonsiliasi, dengan sales dan checkout ditutup dan daftar metode kosong. Belum ada deployment, perubahan dashboard, transaksi production atau merge.
- E2E desktop lokal lulus dari import hingga export, pembatasan trial, checkout dan aktivasi. Media uji H.264 1080 × 1920 dan AAC berdurasi 6,13 detik. Caption revisi FOX terlihat pada frame hasil export.
- Desktop 39a8529 lulus packaging 18/18, commercial 6/6, AI 8/8, direct 15/15 dan Tauri 14/14. ZIP macOS arm64 dengan signing ad-hoc dan key fixture diuji install, uninstall dan reinstall di home sementara. Jangan distribusikan ZIP uji. Tiga temuan baseline check_plugins.py tetap ada pada KLIPIN-STYLE-RESEARCH.md, skill-improver dan visual_taste.py.
- Gate lanjutan mencakup pengujian Sandbox dengan credential merchant, staging terpisah dan Resend nyata, konfirmasi R2 dan DNS, key rilis yang cocok, signing, notarization, clean install pada mesin terpisah serta uji Windows sebelum platform tersebut ditawarkan. Transaksi production terkendali memerlukan persetujuan terpisah.
