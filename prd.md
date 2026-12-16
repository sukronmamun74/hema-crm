# HEMA CRM — Product Requirements Document (PRD)

> Versi 1.0 · 16 Des 2026 · Turunan dari `brd.md`

## 1. Visi Produk

"Satu layar untuk semua calon pelanggan: dibalas dalam hitungan detik, di-follow-up tanpa lupa, dan setiap rupiah iklan bisa dilacak sampai closing."

## 2. Persona

| Persona | Deskripsi | Pekerjaan utama (Jobs-to-be-done) | Frustrasi |
|---|---|---|---|
| **Pemilik (Owner)** | Mengelola bisnis, memasang iklan Meta | "Saya ingin tahu iklan mana yang menghasilkan uang dan apakah tim saya bekerja baik" | Data tersebar, laporan manual |
| **Supervisor** | Mengatur 2–10 CS | "Saya ingin semua chat terbagi rata dan tidak ada yang telat" | Tidak tahu siapa pegang apa |
| **CS / Sales** | Membalas chat seharian | "Saya ingin membalas cepat dengan konteks lengkap tanpa pindah aplikasi" | Ganti-ganti HP, lupa follow-up |

## 3. User Stories (Epic → Story)

### E1. Kotak Masuk Omnichannel (INBOX)
- US-1.1 Sebagai CS, saya melihat semua percakapan dari WA/IG/FB/web dalam satu daftar, diurutkan pesan terbaru, dengan penanda kanal.
- US-1.2 Sebagai CS, saya membalas teks, gambar, dokumen, dan memakai quick reply (`/` shortcut).
- US-1.3 Sebagai CS, saya melihat panel profil kontak (lead, tahap, tag, catatan, riwayat) di samping chat.
- US-1.4 Sebagai supervisor, saya meng-assign percakapan ke CS atau mengaktifkan auto-assign round-robin.
- US-1.5 Sebagai CS, saya mengganti mode percakapan `AI / Assist / Manusia`.
- US-1.6 Sebagai CS, saya melihat draf balasan AI dan bisa kirim, ubah, atau tolak.
- US-1.7 Sebagai CS, saya mendapat notifikasi realtime pesan baru dan SLA hampir lewat.

### E2. Lead & Pipeline (LEAD)
- US-2.1 Sebagai sistem, setiap kontak baru otomatis menjadi lead dengan sumber (kanal, kampanye, iklan, UTM).
- US-2.2 Sebagai CS, saya memindahkan lead antar tahap di Kanban (drag & drop).
- US-2.3 Sebagai CS, saya mengisi nilai deal dan alasan kalah (lost reason).
- US-2.4 Sebagai owner, saya mengatur tahap pipeline sendiri.
- US-2.5 Sebagai CS, saya melihat skor lead (0–100) dari Intake Agent beserta alasannya.

### E3. Kontak (CONT)
- US-3.1 Profil 360°: identitas, semua percakapan lintas kanal, lead, follow-up, aktivitas.
- US-3.2 Deteksi & merge duplikat (nomor/email sama).
- US-3.3 Import CSV kontak lama dengan pemetaan kolom.

### E4. Follow-up (FUP)
- US-4.1 Sebagai owner, saya membuat aturan: "Jika lead di tahap X dan tidak membalas Y jam, kirim follow-up ke-n".
- US-4.2 Sebagai CS, saya membuat follow-up manual dengan tanggal & catatan.
- US-4.3 Sebagai CS, saya melihat daftar & kalender follow-up hari ini/terlambat.
- US-4.4 Follow-up otomatis berhenti jika pelanggan membalas atau lead closing/lost.
- US-4.5 Sistem memilih template WA resmi otomatis jika di luar jendela 24 jam.

### E5. AI Agents (AI)
- US-5.1 Sebagai owner, saya mengisi Knowledge Base (layanan, harga, FAQ, kebijakan) yang dipakai AI.
- US-5.2 Sebagai owner, saya mengatur persona AI (nama, gaya bahasa, batasan) dan jam aktif.
- US-5.3 Sebagai owner, saya melihat log setiap keputusan AI (input ringkas, output, confidence, biaya).
- US-5.4 AI menyerahkan ke manusia bila: komplain, minta bicara manusia, pertanyaan di luar KB, confidence < ambang.
- US-5.5 Sebagai owner, saya menetapkan batas biaya AI bulanan.

### E6. Analitik & Laporan (RPT)
- US-6.1 Dashboard KPI: lead baru, FRT, resolution time, konversi, pendapatan pipeline, lead per sumber.
- US-6.2 Funnel per tahap & per kampanye iklan.
- US-6.3 Leaderboard CS & perbandingan AI vs manusia.
- US-6.4 Laporan follow-up: terjadwal, terkirim, dibalas, menghasilkan closing.
- US-6.5 Ekspor CSV/XLSX semua tabel dengan filter tanggal.
- US-6.6 Ringkasan harian otomatis dari Analyst Agent di dashboard (dan opsional dikirim ke WA owner).

### E7. Kanal (CHAN) & Pengaturan (SET)
- US-7.1 Hubungkan WhatsApp Cloud API (Embedded Signup atau token manual), IG, FB Page, Lead Ads.
- US-7.2 Web form & chat widget yang bisa ditempel di website (dengan Turnstile).
- US-7.3 Jam kerja, SLA, auto-reply di luar jam kerja.
- US-7.4 Manajemen tim, role, 2FA wajib untuk owner/admin.
- US-7.5 Audit log.

## 4. Prioritas (MoSCoW) & Rilis

| Rilis | Isi |
|---|---|
| **MVP (Fase 1–2)** | AUTH, INBOX (WA + web form), LEAD Kanban, CONT dasar, FUP manual + aturan sederhana, AI Responder mode Assist, Dashboard dasar |
| **v1.0 (Fase 3–4)** | IG/FB/Lead Ads, AI mode penuh + Intake + Follow-up Agent, laporan lengkap & ekspor, KB, audit log, hardening produksi |
| **v1.1 (Fase 5)** | Analyst Agent, booking, notifikasi push, import CSV, webhook keluar, RAG embedding |

## 5. Kebutuhan Non-Fungsional (ringkas, detail di `frd.md` §10)

| Kategori | Target |
|---|---|
| Kinerja | Halaman inbox tampil < 2 dtk (P75, 4G); webhook ack < 500 ms; pesan muncul realtime < 2 dtk |
| Ketersediaan | 99,5% / bulan |
| Skala awal | 10 user, 5 rb kontak/bulan, 50 rb pesan/bulan |
| Keamanan | OWASP ASVS L2, lihat `security.md` |
| Aksesibilitas | WCAG 2.2 AA (bawaan Nuxt UI + kontras token) |
| Perangkat | Desktop utama, responsif mobile untuk CS di lapangan |
| Bahasa | Indonesia (i18n siap untuk Inggris) |

## 6. Metrik Produk

- **North Star:** jumlah lead yang mencapai tahap *Closing* per minggu.
- Pendukung: FRT median, % percakapan selesai oleh AI, % follow-up tepat waktu, % jawaban AI yang diedit CS (indikator kualitas AI), biaya AI per lead.

## 7. Kriteria Rilis MVP

- [ ] Semua story MVP lolos acceptance criteria di `frd.md`.
- [ ] Status litar `PASS` untuk semua modul.
- [ ] Uji beban 50 pesan/menit stabil.
- [ ] Backup & restore teruji.
- [ ] 1 minggu pilot dengan 1–2 CS tanpa bug Critical/High.
