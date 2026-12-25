# Riset Harga Kembar — 21 Desember 2026

Riset ini menjawab satu pertanyaan: **berapa harga yang paling sesuai untuk Kembar saat masuk production/paid early access, dengan target utama kreator Indonesia dan pembeli internasional.**

Riset memakai data live 21 Desember 2026: halaman harga resmi kompetitor, harga lokal Indonesia, rate card Midtrans/Polar, kurs JISDOR Bank Indonesia, PPN/PMSE, plus konteks produk dari repo (`docs/kembar-phase2`, `docs/kembar-phase3`, PRD early access) dan data lokal (`usage.jsonl`, Buttondown 14 subscriber reguler, 1 akun di state lokal).

---

## 1. Rekomendasi singkat

### Harga peluncuran yang aku rekomendasikan

**Jual sebagai "Kembar Founding Pass" — sekali bayar, bukan lifetime.**

| Rail | Harga | Untuk siapa |
|---|---:|---|
| Midtrans (IDR) | **Rp99.000** | Pembeli Indonesia |
| Polar (USD) | **$19** | Pembeli luar negeri |

**Isi yang harus ditulis eksplisit sebelum checkout:**

- Sekali bayar untuk **Early Access Founding Pass**; lisensi berlaku **12 bulan sejak aktivasi** (`LICENSE_DAYS = "365"`), bukan lifetime.
- Termasuk **1 saved project + 1 master render sukses** selama early access (mengikuti keputusan PRD 17 Nov 2026), preview dan revisi wajar, 9:16 sampai 1080×1920, tanpa watermark, raw sampai 2 GB tanpa duration cap produk tambahan.
- Render gagal tidak menghabiskan jatah master.
- Refund sukarela **14 hari** (tetap menghormati hak konsumen Indonesia).
- Kalau Kembar yang menanggung API AI: tulis batas wajar pemakaian AI dan apa yang terjadi bila habis; kalau user memakai key sendiri, tulis itu juga.

### Peran waitlist

Jadikan **Rp99.000 / $19 sebagai founding price** untuk cohort waitlist/early access pertama; setelah early access dibuka lebih luas, harga publik naik ke **Rp149.000 / $29** (atau masuk ke subscription di bawah). Ini adalah waitlist concession yang paling bersih: founding price + kredit pembayaran founding pass ke invoice subscription pertama, tanpa discount permanen dan tanpa lifetime.

Jangan bikin tier tambahan dulu. Waitlist saat ini hanya **14 subscriber reguler** dan state lokal menunjukkan **1 akun, 2 master consumption**; belum ada traffic untuk mengoptimasi 3 tier atau A/B test.

### Setelah early access (saat user sudah rutin bikin video)

Baru pindah ke subscription dengan dua tier sederhana:

| Tier | Indonesia / bulan | Internasional / bulan | Isi indikatif |
|---|---:|---:|---|
| Creator | **Rp99.000** | **$19** | 1 seat, beberapa final render per bulan, style learning, 1080p, tanpa watermark |
| Pro | **Rp199.000** | **$39** | lebih banyak render/proyek, AI allowance lebih besar, batch/prioritas |
| Tahunan | **Rp990.000** (10× bulanan) | **$190** (10× bulanan) | 2 bulan gratis (16,7%) |

Itu hipotesis untuk diuji setelah repeat use terbukti, bukan harga yang harus dipasang sekarang.

### Kalau yang kamu jual adalah lisensi desktop unlimited (bukan 1 master)

Rekomendasi di atas mengikuti scope early access PRD saat ini (1 proyek + 1 master). Kalau produk yang diluncurkan adalah **aplikasi desktop penuh dengan render lokal tanpa batas jumlah video**, Rp99.000/$19 sekali bayar terlalu murah. Untuk scope itu:

- **Founding: Rp249.000–Rp299.000 / $39–$49 sekali bayar** untuk versi mayor saat ini + update 12 bulan; optional paid updates setelahnya.
- Tetap jangan janjikan “lifetime including future AI/cloud features”.

Harga harus mengikuti entitlement. Jangan pasang Rp99.000 untuk janji unlimited kalau belum dihitung biaya AI, support, dan update jangka panjangnya.

---

## 2. Kondisi produk dan biaya (dasar perhitungan)

- Kembar adalah editor video talking-head untuk kreator solo: memotong retake dan pause, caption satu kata, belajar gaya dari 3–6 video referensi, menampilkan halaman/blog asli saat disebut, revisi percakapan, output vertikal 1080×1920, ID/EN, approval per tahap.
- Aplikasi aktif berjalan lokal di mesin user; billing sidecar di `~/kembar-site/billing/` sudah mendukung **Midtrans (IDR)** dan **Polar (USD)**, keduanya menerbitkan lisensi `KEMBAR-XXXX-XXXX-XXXX` lewat D1.
- Keputusan user (21 Des 2026): `PRICE_IDR = "99000"`, `POLAR_PRICE_CENTS = "1900"` (USD 19), `LICENSE_DAYS = "365"` (Kembar Founding Pass).
- Biaya AI per edit dari usage nyata + harga Forge Qwen4 35B-A3B ($0,06/1M input, $0,36/1M output): **~$0,0012–$0,003 edit tipikal, ~$0,0127 edit berat**; untuk perencanaan konservatif pakai **$0,01–$0,05 per edit**. Gemini vision untuk style/visual QA menambah kecil (usage log: 131 call total, ~340k prompt + 200k completion token).
- Infrastruktur: Cloudflare Workers Paid **$5/bulan** (≈ Rp92.130 pada kurs Rp18.426/USD), D1/R2 hampir nol di skala awal. Satu penjualan Rp99.000 sudah menutup biaya tetap bulanan.
- Pembayaran (biaya resmi 21 Des 2026):

| Metode | Biaya | Net dari Rp99.000* |
|---|---:|---:|
| Midtrans QRIS | 0,7% | Rp98.307 |
| Midtrans GoPay/ShopeePay | 2% | Rp97.020 |
| Midtrans DANA/OVO | 1,5% | Rp97.515 |
| Midtrans VA | Rp4.000 | Rp95.000 |
| Midtrans kartu | 2,9% + Rp2.000 | Rp94.129 |
| Polar | 5% + $0,50 + 1,5% kartu non-US | $17,27 dari $19 (9,1% fee) |
| Polar (bandingkan) | sama | $7,92 dari $9 (12,1% fee); $26,62 dari $29 (8,2%) |

\*Belum termasuk VAT atas fee Midtrans bila berlaku; halaman Midtrans menyatakan fee di luar VAT kecuali QRIS/GoPay/ShopeePay, dan tarif kategori gaming/digital product bisa berbeda — konfirmasi rate card merchant.

**Implikasi margin:** di harga ini biaya variabel (AI + payment) sangat kecil; risiko terbesar bukan COGS, melainkan **biaya support, refund/chargeback ($15 di Polar), dan opportunity cost harga terlalu murah**. Harga $9 sekali bayar memakan 12% fee Polar dan memberi sinyal “murah”; $19 hanya 9% dan masih di bawah anchor bulanan kompetitor.

---

## 3. Ancaman harga: kompetitor global (live 21 Des 2026)

| Produk | Entry bulanan | Entry tahunan (per bulan) | Meteran / yang dikunci |
|---|---:|---:|---|
| OpusClip | $15 Starter / $29 Pro | $14,50 (Pro $174/thn) | credit = menit upload; Pro 2 seat; free watermark, 3 hari |
| Descript | $24 Hobbyist / $35 Creator | $16 / $24 | jam media + AI credits; 4K di Creator |
| Submagic | $19 Starter / $39 Pro / $69 Business | $12 / $23 / $41 | credit; cap video 2/5/30 menit; tanpa watermark di paid |
| Kapwing | $24 Pro | $16 | credit + cap ekspor 4/120 menit; free watermark |
| Vizard | $29 Creator / $39 Business | $14,50 / $19,50 | 1 credit = 1 menit upload; free 720p 3 hari |
| Klap | $29 Basic / $59 Pro / $189 Pro+ | $14,50 / $29,50 / $94,50 | per klip (100/300/1000); update 7 Des 2026 |
| CapCut Pro | $19,99 | $15 ($179,99/thn) | AI credits + 1 TB; region-dependent |
| Canva Pro (US) | $18 | $12 | desain, bukan editor talking-head |
| Lua | $30 Creator / $79 Pro / $199 Studio | $25 / $66 / $166 | per reel (12/32/85); Mac Apple silicon; dekat secara positioning |
| Dollop (dulu Cutprint) | $24 Creator / $59 Pro / $149 Studio (tampilan tahunan) | $24 / $59 / $149 | footage + export + AI credits; belajar gaya dari video sendiri; penantang paling dekat |
| Gling | $20 / $40 / $100 | $10 / $20 / $50 | jam media; rough cut talking-head |
| Cutroom | $19 / $49 / $99 | — | video per bulan approx 4–12/10–12/20–25 |
| Recut desktop | $19 (atau $149 one-time di halaman alternatif) | — | edit lokal, unlimited jam |
| CueFrame | lokal gratis; cloud $0,50/menit export 1080p | — | prepaid credit |
| ChatCut / Captions / Eddie | $25 / $29,99 / $25–$69 | $21 / — / — | credits/edit; export 4K/agent di tier atas |

**Pola Des 2026:**

1. Band entry kreator solo **$15–$30/bulan**; tier lebih mampu **$35–$79/bulan**; tim/agensi $99+.
2. Diskon tahunan **33–50%** (2–6 bulan gratis). Bukan baseline bulanan.
3. Dua meter makin umum: **menit footage + AI credits**. “Unlimited” hampir selalu bersyarat.
4. **1080p tanpa watermark = standar paid entry**, bukan pembeda. Yang dijual di atas: 4K, jumlah output, kualitas agentik, style learning, lokal bahasa.
5. Tidak ada pemain besar yang terbukti memberi **PPP discount Indonesia** yang transparan; harga lokal sering lewat App Store/currency/region atau bukan PPP resmi.
6. Harga kategori cenderung stabil; tidak ada perang harga. Menang lewat packaging dan hasil, bukan termurah.

**Implikasi Kembar:** $19 sekali bayar berada **di bawah anchor bulanan $24–$30** dan terasa “coba dulu” untuk pembeli global; Rp99.000 berada di bawah CapCut Pro Indonesia dan satu video editor manusia.

---

## 4. Ancaman harga: pasar Indonesia (live 21 Des 2026)

### SaaS/tool lokal

| Produk | Harga IDR | Catatan |
|---|---|---|
| CapCut Pro (App Store ID) | **Rp144.000/bulan** (Pro); Standard Rp75.000/bulan, Rp455.000/thn | kanal web menampilkan USD $19,99/$179,99; reseller melaporkan Rp188.000/bln — cek checkout |
| Canva Pro | **Rp95.000/bulan**, Rp769.000/thn; Pro Lite Rp33.000/bln; harian Rp14.000; mingguan Rp39.000 | resmi lokal, ada paket sekali pakai |
| NgeHit | Rp49.000 Basic / Rp149.000 Pro / Rp599.000 Agency per bulan | editing + subtitle + scheduling; Basic 60 menit/bln |
| BuatKonten | Rp49.000 / Rp99.000 / Rp249.000 / Rp499.000 (credit pack) | credit tidak kedaluwarsa; 160 credit ≈ klip 10 detik |
| Kapibara Studio | Rp5.000/50 credits; Rp40.000/500; Rp99.000/1.500; Unlimited Rp99.000/30 hari (dari Rp250.000) | credit sekali beli; promo unlimited bersyarat |
| ClipperStudio | Rp25.000/20; Rp50.000/45; Rp100.000/100 per bulan | 1 credit = 1 video sumber直到 15 jam; top-up Rp1.500/credit |
| KlipKlip | Rp25.000/10 token (30 hari); Rp100.000/50 token (60 hari) | 1 token = 25 menit sumber |
| VideoClipper | promo Rp149.000 lifetime (dari Rp299.000) | promo, bukan bukti harga berkelanjutan |
| VIDTO | Rp29.900/bln; Rp99.900/thn; Rp149.900 lifetime | sebagian fungsi pakai API key Gemini user |
| Flave Studio / Jostar | Rp500/menit; Rp25.000/100 credits (5 credits/menit) | caption saja, bukan editor penuh |

### Jasa editor manusia

- Jasa edit short TikTok/Reels: **Rp50.000–Rp150.000/video** untuk 15–60 detik (banyak listing Rp50.000, Rp75.000, Rp100.000–Rp150.000; premium Rp200.000–Rp500.000).
- Fastwork 21 Des 2026: **Rp120.000** video 30–60 detik; **Rp200.000** video 1–2 menit; paket **Rp600.000/5 video, Rp1.000.000/10, Rp1.700.000/20**; retainer bulanan **Rp1–1,5 juta untuk 8 video**.
- Paket murah lain: **Rp125.000/video** (8 video Rp1 juta), **Rp35.000–Rp75.000/video** untuk basic di Threads.
- Ini menunjukkan **batas atas nilai persepsi**: satu video siap upload bernilai sekitar Rp100–150 ribu.

### Kreator Indonesia

- Google/Oxford Economics: **>600.000 kreator & partner Indonesia** mendapat penghasilan dari YouTube (data 2022); Des 2024 Google melaporkan **3.000 channel >1 juta subscriber dan 30.000 channel >100 ribu**.
- Studi kecil 60 kreator termonetisasi (Jan–Feb 2025): 21,7% berpenghasilan **<Rp1 juta/bulan**, 48,3% **Rp1–5 juta**, 30% **>Rp5 juta**. Sampel terbatas, tapi cukup untuk mengingatkan bahwa banyak kreator sangat sensitif harga.
- Studi Impact/CUBE (2024, 400 responden Indonesia): 81% pernah subscribe minimal satu kategori online — familiar dengan subscription, belum tentu mau bayar tool editing.
- Komunitas menunjukkan pasar akses murah/share akun CapCut Rp20.000–50.000/bulan; ini bukan pesaing legal yang harus ditiru, tapi indikator sensitivitas harga.

**Implikasi Indonesia:**

- **Rp99.000** pas: di bawah ambang psikologis Rp100 ribu, setara Canva Pro Rp95.000, ~69% dari CapCut Pro Rp144.000, dan di bawah satu video editor manusia Rp100–150 ribu. Tool lokal lain memasang Rp49.000 (entry) dan Rp149.000 (pro); Rp99.000 ada di tengah.
- **$19 = Rp350.094** (kurs 21 Des Rp18.426/USD). Tanpa harga lokal, pembeli Indonesia membayar ~3,5× lipat dibanding harga yang mampu mereka bayar. Rp99.000 adalah **28% dari nominal $19** — masuk rasio PPP World Bank 2024 (price level Indonesia ≈ 30% AS; PPP/FX 29,9%). Ini bukan bukti willingness-to-pay, tapi dasar defensible untuk regional pricing.
- Harga $19 internasional vs Rp99.000 lokal memberi **arbitrase**; karena itu pisahkan rail (Midtrans untuk Indonesia, Polar untuk internasional) dan jangan iklankan harga IDR ke audiens global.

---

## 5. Model bisnis: sekali bayar, pilot, atau subscription?

**Temuan:** model ideal mengikuti tahap produk.

- PRD early access (17 Nov 2026) menetapkan: akses berbayar, waitlist, **1 saved project + 1 master sukses per akun sepanjang early access**, preview/revisi termasuk, render gagal tidak dihitung. Billing saat ini one-time per order. Dengan scope itu, **subscription bulanan tidak cocok** karena user tidak mendapat nilai berulang tiap bulan.
- Karena itu peluncuran paling jujur adalah **one-time Founding Early Access Pass** dengan masa berlaku terbatas dan scope tertulis. Ini juga memberi sinyal pembayaran nyata (bukan klik waitlist) tanpa menjanjikan subscription yang belum ada.
- **Jangan jual lifetime** untuk fitur AI/update. Contoh risiko: Screen Studio menarik opsi one-time untuk pelanggan baru (2025), TypingMind bisa hidup karena tidak menanggung biaya API (BYOK); Kembar yang menanggung AI/update/support punya kewajiban tak terbatas kalau “lifetime”.
- Setelah user terbukti bikin video berulang (mis. pengguna minta slot proyek kedua, master kedua, atau pakai mingguan), baru jual subscription. Preseden desktop lokal: Recut $19/bln atau $149 one-time; CleanShot X $35 one-time + $19/thn update opsional; TypingMind $39–$99 one-time BYOK — tapi produk-produk itu tidak menanggung inferensi AI berkelanjutan.
- Annual prepay belum perlu sekarang. Kalau nanti dipakai, mulai **10× harga bulanan untuk 12 bulan** (2 bulan gratis, diskon 16,7%); kompetitor memberi 33–50%, tapi itu untuk komitmen tahunan produk yang sudah matang.

---

## 6. Waitlist, refund, dan pajak

- **Waitlist saat ini:** 14 subscriber reguler (Buttondown, dicek 21 Des 2026). Terlalu kecil untuk A/B test bermakna: 1 pembeli mengubah konversi 5–7 poin persentase. Dengan <60 lead, pakai **satu harga + interview**, bukan tiga sel.
- **Waitlist concession:** founding price Rp99.000/$19 (vs publik Rp149.000/$29), plus kredit penuh pembayaran founding pass ke invoice subscription pertama. Satu benefit utama; jangan stack dengan discount tahunan.
- **Refund:** publikasikan kebijakan 14 hari (Bahasa Indonesia), syarat hardware/OS, definisi “master sukses”, dan kontak. Jangan tulis “digital goods — no refunds”: UU 8/1999 Pasal 18/19 dan PP 80/2019 membatasi klausul yang menolak pengembalian dana; Polar juga bisa refund proaktif dan menagih dispute $15.
- **Pajak Indonesia:** PPN tarif 12% dengan dasar 11/12 (efektif 11% dari harga sebelum PPN) berlaku bagi PKP; ambang wajib PKP umumnya >Rp4,8 miliar/tahun, jadi di skala early access kemungkinan belum wajib, tapi konfirmasi ke konsultan. Polar adalah Merchant of Record yang menangani VAT/sales tax global; untuk pembeli Indonesia, Midtrans lebih aman karena status PMSE Polar di DJP belum terverifikasi (Paddle tercantum di daftar PMSE DJP). PPh penghasilan tetap kewajiban sendiri (UMKM 0,5% final punya syarat).
- **Pembayaran:** di Rp99.000, QRIS (0,7%) paling murah dan paling familiar; kartu/VA biaya Rp2.000–4.000 masih wajar. Di $19, Polar memotong ~9,1% (termasuk kartu non-US); masih sehat dibanding biaya akuisisi.

---

## 7. Metrik dan rencana validasi harga

Jangan menilai dari klik halaman harga. Ukur:

> **Kontribusi bersih per qualified prospect** = (kas masuk − refund − fee payment/dispute − biaya AI variabel − biaya support variabel) ÷ jumlah prospect qualified yang diekspos.

Langka awal:

1. **Satu harga selama cohort pertama** (Rp99.000 / $19) minimal 30 hari atau 50 prospect qualified; jangan ganti harga di tengah tes.
2. Catat terpisah: DM/email waitlist vs traffic organik; Indonesia vs internasional; pembeli vs yang minta fitur gratis.
3. Follow-up pembeli: apakah menyelesaikan master, apakah minta render kedua, apakah akan bayar lagi. Itu sinyal kapan subscription boleh diluncurkan.
4. Setelah 60–100 prospect baru, baru boleh uji satu variabel (mis. Rp79.000 vs Rp99.000 atau $19 vs $29). Untuk mendeteksi 5% vs 10% konversi butuh ~434 orang per arm — jadi jangan buang waktu mengoptimasi selisih kecil.
5. Van Westendorp (4 pertanyaan) berguna untuk memahami rentang dan objection, bukan untuk menentukan harga optimum; lakukan wawancara 10–20 orang bila ingin data kualitatif.

**Break-even rasio yang berguna:** $19 hanya butuh **47,4%** jumlah pembeli dibanding $9 untuk pendapatan sama; $29 butuh **65,5%** jumlah pembeli dibanding $19. Jadi menaikkan harga dua kali lipat lebih penting daripada mengejar konversi mentah — selama value proposition jelas.

---

## 8. Konfigurasi yang disarankan untuk `~/kembar-site/billing/wrangler.toml`

Untuk rekomendasi utama (Founding Pass, one-time, 12 bulan):

```toml
PRICE_IDR = "99000"
PLAN_NAME = "Kembar Founding Pass"
LICENSE_DAYS = "365"
# Polar
POLAR_PRICE_CENTS = "1900"
POLAR_CURRENCY = "usd"
```

Catatan implementasi:

- Harga dan entitlement harus konsisten di halaman buy (ID/EN), email pembayaran, dan aplikasi. Saat ini halaman buy masih draft dan tidak di-link dari landing.
- Kalau nanti harga publik naik: ubah kedua rail sekaligus (Rp149.000 / $29) dan jangan ubah untuk pembeli yang sudah punya lisensi.
- Untuk payment fee, pastikan kategori merchant Midtrans (digital product/gaming vs regular) dan tarif QRIS yang berlaku; minta quote tertulis.
- Verifikasi ulang harga kompetitor dan kurs sebelum publish; harga di laporan ini adalah snapshot 21 Des 2026.

---

## 9. Sumber utama

**Kompetitor global (dicek 21 Des 2026):**

- OpusClip — https://www.opus.pro/pricing
- Descript — https://www.descript.com/pricing
- Submagic — https://www.submagic.co/pricing
- Vizard — https://vizard.ai/pricing
- Klap — https://klap.app/pricing
- Kapwing — https://www.kapwing.com/pricing
- VEED (harga tabel tidak terekspos penuh) — https://www.veed.io/pricing
- CapCut — https://www.capcut.com/pricing dan https://www.capcut.com/id-id/pricing
- Canva — https://www.canva.com/learn/canva-pro-vs-canva-enterprise/
- Lua — https://www.trylua.com/ dan https://www.trylua.com/compare/descript
- Dollop/Cutprint — https://cutprint.app/
- Gling — https://www.gling.ai/pricing
- Cutroom — https://cutroom.so/pricing
- Recut — https://getrecut.com/
- CueFrame — https://cueframe.ai/pricing
- ChatCut — https://chatcut.io/pricing
- Captions — https://captions.ai/pricing
- Eddie — https://www.heyeddie.ai/pricing

**Indonesia:**

- CapCut Pro App Store Indonesia — https://apps.apple.com/id/app/capcut-video-photo-editor/id1500855883 (Rp144.000/bulan, dicek 20 Des 2026)
- Canva Pro Indonesia — https://www.canva.com/id_id/belajar/canva-pro-murah/ (Rp95.000/bln, Rp769.000/thn, Rp33.000 Lite, Rp14.000 harian, Rp39.000 mingguan)
- NgeHit — https://ngehit.com/
- BuatKonten — https://buatkonten.com/
- Kapibara Studio — https://studio.kapibara.ai.id/
- ClipperStudio — https://clipperstudio.id/
- KlipKlip — https://klipklip.id/
- VideoClipper — https://videoclipper.id/
- VIDTO — https://vidto.id/
- Fastwork Richsandy — https://fastwork.id/user/richsandy/video-editing-44335977
- Fastwork Afakriza — https://fastwork.id/user/afakriza/content-creator-27228661
- Fastwork Fhrzdani — https://fastwork.id/user/fhrzdani/social-media-management-43127264
- Urusin — https://urusin.co/jasa-edit-video/
- AISAJA harga edit video 2026 — https://aisaja.com/harga-pasaran-edit-video-2026/
- Google/Oxford Economics YouTube Indonesia — https://blog.google/intl/id-id/products/explore-get-answers/2023_10_youtube-impact-report-2023/
- Studi penghasilan kreator — https://jurnal.stie-aas.ac.id/index.php/jie/article/view/17999

**Pembayaran, pajak, kurs:**

- Midtrans pricing — https://midtrans.com/id/pricing
- Midtrans docs (mata uang, limit, legal dokumen, payout) — https://docs.midtrans.com/
- Polar fees — https://polar.sh/docs/merchant-of-record/fees
- Polar supported countries/payout — https://polar.sh/docs/merchant-of-record/supported-countries
- Paddle pricing — https://www.paddle.com/pricing
- Lemon Squeezy wind-down — https://docs.lemonsqueezy.com/migration/faq
- DJP pajak digital/PMSE — https://www.pajak.go.id/id/tentang-pajak/digital
- DJP PPN 2025 — https://pajak.go.id/id/siaran-pers/ppn-2025-kebijakan-baru-beban-pajak-tetap-ringan-untuk-masyarakat
- DJP PKP — https://www.pajak.go.id/en/node/34250
- UU 8/1999 — https://peraturan.bpk.go.id/Download/33784/UU%20Nomor%208%20Tahun%201999.pdf
- PP 80/2019 — https://peraturan.bpk.go.id/Download/117172/PP%20Nomor%2080%20Tahun%202019.pdf
- Cloudflare Workers pricing — https://developers.cloudflare.com/workers/platform/pricing/
- D1 pricing — https://developers.cloudflare.com/d1/platform/pricing/
- R2 pricing — https://developers.cloudflare.com/r2/pricing/
- Bank Indonesia JISDOR — https://www.bi.go.id/en/statistik/informasi-kurs/jisdor/default.aspx (21 Des 2026: Rp18.426/USD)

**Strategi harga:**

- World Bank WDI PPP/FX 2024 — https://wdi.worldbank.org/table/4.16?tableNo=4.16
- Troll et al. (2023) charm pricing meta-analysis — https://doi.org/10.1002/jcpy.1353
- HBR good-better-best — https://hbr.org/2018/09/the-good-better-best-approach-to-pricing
- Paddle annual plans — https://www.paddle.com/resources/annual-plans
- ChartMogul/ProductLed SaaS conversion report (2026) — https://chartmogul.com/reports/saas-conversion-report/

**Konteks internal:**

- PRD early access — `~/ai-video-editor-cooked-kembar-legacy-20261220-105840/_bmad-output/planning-artifacts/prds/prd-ai-video-editor-cooked-2026-11-17/prd.md`
- Billing README — `~/kembar-site/billing/README.md`
- Usage log — `~/.ai-video-editor/usage.jsonl`
- Phase 3 AI cost report — `docs/kembar-phase3/REPORT.md`

---

## 10. Update: jika semua pembayaran lewat Polar (Indonesia + internasional)

Keputusan: satu rail Polar untuk pembeli Indonesia dan internasional.

### Polar mendukung harga multi-currency pada satu produk

Polar Product dapat punya beberapa harga sekaligus (USD, IDR, dan lainnya). Polar memilih currency dari lokasi pembeli saat checkout; jika currency tidak tersedia, fallback ke default organization. Jadi tidak perlu memilih satu angka global yang mengorbankan salah satu pasar.

Rekomendasi tetap:

| Polar price (satu produk yang sama) | Nominal |
|---|---:|
| IDR (Indonesia) | **Rp99.000** |
| USD (default/internasional) | **$19** |

- Set default payment currency organisasi = **USD**, tambahkan **IDR** di produk yang sama.
- Produk: one-time **Kembar Founding Pass**, tanpa recurring.
- Harga sebaiknya tax-inclusive supaya pembeli melihat Rp99.000 / $19 all-in; cek tampilan checkout dengan IP Indonesia di sandbox. Polar adalah Merchant of Record dan menangani sales tax/VAT.
- Jangan pakai satu harga USD untuk semua pasar: $19 = Rp350.094 (kurs 21 Des 2026), sekitar 2,4× CapCut Pro Indonesia (Rp144.000) dan di atas jasa edit manusia per video; untuk scope 1 master, pembeli Indonesia bisa lebih memilih jasa editor. Sebaliknya Rp99.000 saja untuk global meninggalkan ARPU dan terlihat terlalu murah.

### Jika benar-benar harus satu angka global

Untuk scope early access 1 proyek + 1 master, satu-satunya kompromi yang masih masuk akal untuk Indonesia adalah sekitar **$9** (≈Rp166.000). Di atas itu, harga mendekati/melampaui jasa editor manusia per video. Tapi $9 membuat fee Polar ~12,1% dan harga internasional terlalu rendah; karena itu dua harga lokal tetap lebih baik.

### Biaya Polar di harga ini (Starter: 5% + $0,50 + 1,5% kartu non-US)

| Transaksi | Gross | Fee Polar | Net |
|---|---:|---:|---:|
| IDR Rp99.000 (kartu non-US) | $5,37 | $0,85 (15,8%) | $4,52 ≈ Rp83.300 |
| USD $19 (kartu non-US) | $19,00 | $1,735 (9,1%) | $17,26 |
| USD $19 (kartu US) | $19,00 | $1,45 (7,6%) | $17,55 |

Catatan: fee dihitung dari total yang dibayar pembeli termasuk tax. Untuk transaksi IDR, biaya tetap $0,50 terasa besar karena tiket kecil; margin tetap sehat karena biaya AI per edit ~$0,001–$0,05, tapi withdrawal sebaiknya di-batch (minimal bulanan) karena payout ke bank Indonesia kena fee Stripe 0,25% + $0,25, cross-border 0–1,25%, dan $2 bila tidak ada payout dalam 30 hari sebelumnya. Polar didukung untuk payout ke Indonesia (Stripe Connect Express).

### Dua hal yang wajib dicek sebelum live

1. **Payment method Indonesia:** Polar saat ini hanya menampilkan kartu kredit/debit, Apple Pay, Google Pay, dan Link untuk pembeli Indonesia — **tidak ada QRIS, VA, GoPay, DANA, OVO, atau ShopeePay**. Ini risiko konversi terbesar untuk target Indonesia. Tetap bisa dipakai, tapi catat bahwa pembeli tanpa kartu akan drop. Jika konversi Indonesia ternyata rendah, Midtrans (kode sudah ada) tetap jalur terbaik untuk QRIS/e-wallet.
2. **Worker billing (sudah diperbarui):** `POST /api/checkout/polar` sekarang mengirim `currency: "usd"` dan `customer_ip_address` ke Polar checkout, dan order menyimpan `amount_minor`/`currency` yang sesuai (USD 1900). Produk Polar production punya harga IDR + USD dengan org default IDR. Sebelum live, verifikasi satu `order.paid` nyata membawa `currency:"usd"` dan `net_amount:1900`.
