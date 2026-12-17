# HEMA CRM — Roadmap Menuju Production

> Versi 1.0 · 16 Des 2026 · Estimasi untuk 1 orkestrator + agent sukron & litar, dengan pemilik bisnis sebagai reviewer. Setiap fase punya **Definition of Done (DoD)** dan **gerbang keamanan litar**.

## Ringkasan Fase

| Fase | Nama | Durasi | Hasil |
|---|---|---|---|
| 0 | Fondasi & Infrastruktur | 1 minggu | Repo, CI, VPS, Cloudflare, DB siap |
| 1 | Auth, Kerangka UI, Data Inti | 1–2 minggu | Login 2FA, layout dashboard, skema DB |
| 2 | MVP: Inbox WA + Lead + Follow-up dasar + AI Assist | 3 minggu | Bisa dipakai CS pilot |
| 3 | Omnichannel, AI penuh, Laporan | 3 minggu | Fitur v1.0 lengkap |
| 4 | Hardening & Go-Live Production | 1–2 minggu | Produksi stabil, aman, terpantau |
| 5 | Optimasi & Pengembangan | Berkelanjutan | Analyst, booking, RAG, dll |

Total menuju production: **± 9–12 minggu**.

---

## Fase 0 — Fondasi & Infrastruktur (Minggu 1)

| # | Tugas | Agent |
|---|---|---|
| 0.1 | Beli domain; tambahkan ke Cloudflare (DNS proxied) | Owner |
| 0.2 | Sewa **Contabo Cloud VPS 10 (Singapura)**, Ubuntu 24.04 | Owner |
| 0.3 | Hardening OS (security.md §9.1), Docker, WireGuard siap | litar |
| 0.4 | Cloudflare Tunnel + SSL Full Strict + aturan WAF dasar + Turnstile site key | litar |
| 0.5 | `pnpm create nuxt@latest` (Nuxt 4) + `@nuxt/ui` 4 + struktur `techstack.md` §4 | sukron |
| 0.6 | ESLint, typecheck, Vitest, Playwright, Husky + gitleaks | sukron |
| 0.7 | Docker Compose (app, worker, postgres, valkey, cloudflared) dev & prod | sukron + litar review |
| 0.8 | GitHub Actions: lint → typecheck → test → build image → Trivy → push GHCR | sukron |
| 0.9 | PostgreSQL 17 + role terpisah + pgBackRest ke R2 + uji restore pertama | litar |
| 0.10 | Akun Meta Business: verifikasi bisnis, buat App, nomor WA Cloud API (test number dulu) | Owner |
| 0.11 | Akun Anthropic Console + API key + batas pengeluaran | Owner |

**DoD:** `staging.crm.<domain>` menampilkan halaman Nuxt UI lewat Tunnel; CI hijau; backup & restore DB terbukti; tidak ada port publik selain SSH (terbatas).
**Gerbang litar:** audit hardening server PASS.

---

## Fase 1 — Auth, Kerangka UI, Data Inti (Minggu 2–3)

| # | Tugas | Req | Status |
|---|---|---|---|
| 1.1 | Design system: `app.config.ts`, `main.css` token, font, dark mode | design.md | ✅ |
| 1.2 | Layout dashboard (UDashboardGroup/Sidebar/Panel/Navbar) + navigasi + Ctrl+K | wireframe §0 | ✅ (Ctrl+K pindah ke Fase 2, saat ada data untuk dicari) |
| 1.3 | Skema Drizzle: workspaces, users, sessions, contacts, conversations, messages, pipelines, stages, leads, activities, audit_logs, webhook_events | blueprint §5 | ✅ |
| 1.4 | RLS policy + seed pipeline default | SEC-AZ-3 | ✅ |
| 1.5 | Login, logout, 2FA, undangan, reset password, manajemen tim | FR-AUTH-01..06 | ✅ (email reset/undangan: tautan ditampilkan ke admin sampai provider email dipasang) |
| 1.6 | RBAC util + middleware + composable `usePermissions` | FR-AUTH-06 | ✅ |
| 1.7 | Logger pino, request-id, security headers, rate limit, Sentry | NFR-04, SEC-HD | ✅ (Sentry dipasang di Fase 4 bersama monitoring) |
| 1.8 | Audit log util | SEC-AZ-5 | ✅ |

**DoD:** owner bisa login dengan 2FA, mengundang CS, CS hanya melihat menu sesuai role; test otorisasi negatif lulus.
**Gerbang litar:** review modul AUTH (wajib PASS).

---

## Fase 2 — MVP (Minggu 4–6)

### Sprint 2A — WhatsApp & Inbox
| # | Tugas | Req | Status |
|---|---|---|---|
| 2.1 | Koneksi kanal WhatsApp (simpan token terenkripsi, tes koneksi) | FR-CHAN-01 | ✅ (+ kanal simulasi khusus dev) |
| 2.2 | Webhook WA GET/POST + signature + idempotensi + antrian `inbound` | FR-CHAN-02..05 | ✅ |
| 2.3 | Worker inbound: upsert kontak, percakapan, pesan, auto-lead | FR-LEAD-01 | ✅ |
| 2.4 | Antrian `outbound` + status pesan + retry | FR-INBOX-04 | ✅ |
| 2.5 | Media → R2 + signed URL | FR-CHAN-09 | ✅ inbound; disimpan di storage S3-compatible, dibuka lewat proxy berotorisasi (bukan signed URL publik). Kirim media keluar → Fase 3 |
| 2.6 | UI Inbox 3 panel, SSE realtime, assign, catatan internal, quick reply, jendela 24 jam + template | FR-INBOX-01..12 | ✅ |

### Sprint 2B — Lead, Kontak, Follow-up
| # | Tugas | Req | Status |
|---|---|---|---|
| 2.7 | Kanban & tabel lead, detail lead, lost reason | FR-LEAD-02..06 | ✅ |
| 2.8 | Profil kontak 360°, normalisasi nomor, opt-out | FR-CONT-01,02,05 | ✅ |
| 2.9 | Follow-up manual + aturan sederhana (1 langkah) + BullMQ delayed + stop condition | FR-FUP-01..06 | ✅ (kirim hanya 08.00–20.00 WIB) |
| 2.10 | Web form publik + Turnstile + UTM | FR-CHAN-07 | ✅ (Turnstile wajib di produksi) |

### Sprint 2C — AI Assist & Dashboard dasar
| # | Tugas | Req | Status |
|---|---|---|---|
| 2.11 | `server/services/ai/` client Anthropic, logging `ai_runs`, anggaran | FR-AI-01,09,10 | ✅ (refusal fallback server-side aktif) |
| 2.12 | Knowledge Base CRUD + full-text search | FR-AI-11 | ✅ (Postgres FTS config `simple`, tanpa unaccent) |
| 2.13 | Responder Agent mode **Assist** (draf) + guardrail + handoff | FR-AI-03..06, FR-INBOX-09 | ✅ mode Assist saja; tool-calling & mode AI otomatis → Fase 3 |
| 2.14 | Intake Agent (skor lead) | FR-AI-02 | ✅ |
| 2.15 | Dashboard KPI dasar (lead baru, FRT, funnel, sumber) | FR-RPT-01,02,06 | ✅ |

**DoD:** CS pilot menerima & membalas chat WA nyata, lead tercatat dengan sumber, follow-up terkirim otomatis, AI membuat draf yang bisa disetujui; uji beban 50 pesan/menit lulus.
**Gerbang litar:** review CHAN, INBOX, AI (uji prompt injection dasar ≥ 15 skenario) — PASS.

**Hasil gerbang litar Fase 2:** awalnya BLOCK (1 High: satu nomor bisa menghabiskan anggaran AI). Sudah diperbaiki bersama 2 Medium & 5 Low → **PASS**. Dibawa ke Fase 4: anggaran AI bisa sedikit terlampaui saat beberapa worker AI jalan bersamaan (perlu reservasi per run), dan compose produksi wajib men-set `NODE_ENV=production` untuk worker.

**Status Fase 2 (lokal):** semua tugas selesai dan berjalan di laptop. 79 unit test + 16 e2e (termasuk 5 e2e inbox baru) lulus; uji beban 100 pesan sekaligus: diterima 0,56 dtk, selesai diproses ±1 dtk, tanpa lead ganda. Belum: uji dengan nomor WA & API key Claude asli (menunggu kredensial) dan pilot.
**Milestone:** 🚀 **Pilot internal 1 minggu** (nomor WA produksi, 1–2 CS, mode Assist).

---

## Fase 3 — v1.0: Omnichannel, AI Penuh, Laporan (Minggu 7–9)

| # | Tugas | Req | Status |
|---|---|---|---|
| 3.1 | Instagram DM & Messenger | FR-CHAN-03 | ✅ (diuji dengan webhook bertanda tangan + simulasi kirim) |
| 3.2 | Meta Lead Ads (leadgen) + atribusi kampanye/ad; referral Click-to-WhatsApp | FR-CHAN-06, FR-RPT-10 | ✅ |
| 3.3 | Chat widget website | FR-CHAN-08 | ✅ (iframe terpisah, CSP nonce, token pengunjung 30 hari) |
| 3.4 | Responder mode **AI penuh** + tools (`search_kb`, `handoff_to_human`) + prompt caching | FR-AI-04,13 | ✅ (diuji dengan API tiruan; belum dengan API key asli) |
| 3.5 | Follow-up multi-langkah + Follow-up Agent personal | FR-FUP-01..07, FR-AI-07 | ✅ (maks. 5 langkah) |
| 3.6 | Laporan lengkap: funnel, kampanye, tim CS, AI, follow-up; materialized view | FR-RPT-03..12,15 | ✅ (MV di-refresh tiap 15 menit) |
| 3.7 | Ekspor CSV/XLSX via antrian | FR-RPT-13 | ✅ (unduh sekali, kedaluwarsa 1 jam, anti formula-injection) |
| 3.8 | Merge duplikat kontak, hapus/anonimisasi data | FR-CONT-03,06 | ✅ (termasuk payload webhook mentah + purge harian 30 hari) |
| 3.9 | Pengaturan: jam kerja, SLA, template WA sync, tag, audit log viewer | FR-SET-01..07 | ✅ (balasan di luar jam kerja otomatis) |
| 3.10 | Pisah VPS: **App** dan **Database** (Contabo, private network/WireGuard) | blueprint §6.1 | ✅ konfigurasi + runbook (`docs/ops/vps-split.md`); dijalankan saat go-live |

**DoD:** semua story v1.0 di prd.md lulus AC; data laporan cocok dengan perhitungan manual sampel 50 lead.
**Gerbang litar:** review semua modul baru PASS.

**Hasil gerbang litar Fase 3:** awalnya BLOCK (2 High: sinkron template dan daftar CS di laporan membaca kanal/user workspace lain karena tabel `channels`/`users` tanpa RLS tidak difilter). Diperbaiki bersama 4 Medium & 5 Low + e2e isolasi dua workspace. Dibawa ke Fase 4: Turnstile pada widget chat, step-up TOTP untuk anonimisasi/ekspor, widget di subdomain terpisah, lint otomatis untuk query tabel tanpa RLS.

**Status Fase 3 (lokal):** semua tugas selesai di laptop. 106 unit test + e2e (auth, inbox, laporan, isolasi workspace) lulus di build produksi. Belum: uji dengan akun Meta/WA & API key Claude asli, dan pencocokan laporan dengan 50 lead nyata (butuh data pilot).

---

## Fase 4 — Hardening & Go-Live Production (Minggu 10–11)

| # | Tugas | Agent | Status |
|---|---|---|---|
| 4.0 | Bawaan Fase 2–3: reservasi anggaran AI per run, Turnstile + persetujuan di widget chat, kode 2FA ulang (step-up) untuk ekspor & anonimisasi | sukron + litar | ✅ |
| 4.1 | Pentest internal ASVS L2 + ≥ 30 skenario prompt injection + ZAP baseline | litar | 🟡 51 skenario injeksi otomatis (CI) + skrip uji langsung `pnpm eval:injection` (belum dijalankan: butuh API key asli). Review keamanan per modul selesai; pentest ASVS/ZAP di staging belum |
| 4.2 | Perbaiki semua temuan Critical/High | sukron | ✅ (lihat hasil gerbang di bawah) |
| 4.3 | Uji beban: 300 pesan/menit burst, 20 CS concurrent | sukron | ✅ lokal (build produksi): ack p95 10 ms, 0 error 5xx, 300/300 tersimpan, CS p95 23 ms. Skrip `pnpm load:test`; ulangi di staging |
| 4.4 | Monitoring: Uptime Kuma, Beszel, Sentry/GlitchTip alert, alert backup & anggaran AI | litar | ✅ konfigurasi (`docker-compose.monitoring.yml`, `docs/ops/monitoring.md`); dipasang & diuji saat go-live |
| 4.5 | Uji restore penuh (RTO ≤ 1 jam) & drill insiden | litar | 🟡 drill lokal lulus (`docs/ops/restore-log.md`), runbook insiden siap; drill staging dengan backup R2 asli & Postgres 17 belum |
| 4.6 | Kebijakan privasi & syarat layanan dipublikasi; consent di form | Owner + litar | 🟡 halaman `/privacy` & `/terms` + consent di form & widget selesai; tinggal isi identitas usaha (`NUXT_PUBLIC_LEGAL_*`) & publikasi |
| 4.7 | Template WA follow-up diajukan & disetujui Meta | Owner | ⬜ tugas owner di Meta Business Manager |
| 4.8 | Dokumentasi pengguna singkat (CS & owner) + pelatihan 1 jam | sukron | ✅ `docs/panduan-pengguna.md`; pelatihan saat pilot |
| 4.9 | Migrasi kontak lama (jika ada) | sukron | ⬜ menunggu data dari owner |
| 4.10 | Cutover: arahkan iklan CTWA & form ke sistem baru; freeze 48 jam pemantauan ketat | Semua | ⬜ saat go-live |

**Hasil gerbang litar Fase 4:** awalnya BLOCK (1 High: filter link AI bisa dilewati dengan TLD tak dikenal, `user@host`, angka lebar penuh, `[.]`; 3 Medium: variasi harga/janji/nomor, brute force kode 2FA ulang, teks kebijakan privasi belum sesuai sistem). Semua diperbaiki bersama 7 Low → review ulang menemukan sisa 1 High (karakter tak terlihat & titik Unicode bisa meloloskan link/nomor) + 3 Medium (variasi angka/harga/janji, AI diam tanpa handoff saat budget tipis) → diperbaiki, 74 skenario injeksi → **PASS-WITH-NOTES**.

**Catatan litar sebelum go-live (wajib):** override `minimatch` (2 advisory moderate, jalur build) atau diterima tertulis; peringatan saat startup jika `NUXT_PUBLIC_LEGAL_*` kosong atau kunci Turnstile tidak berpasangan; gitleaks + semgrep sekali (lebih baik di CI); pentest ASVS L2 + fuzzing Unicode guardrail sebelum AI otomatis dinyalakan untuk chat website.
**Tiket 1 sprint (Low):** proxy Docker lewat unix socket + allowlist path (R-5); spasi braille / titik berspasi / `(titik)` di link (R-7, R-8); angka diselingi huruf atau kata; backlog skenario (`murah`, `20% off`, `kode akses`, foto KTP/selfie, IP tanpa skema).

**Checklist Go-Live**
- [ ] Status litar PASS seluruh modul, nol temuan Critical/High terbuka
- [ ] Backup otomatis berjalan 7 hari berturut-turut + restore teruji
- [ ] Alert diuji (sengaja dipicu) dan sampai ke owner
- [ ] 2FA aktif untuk semua owner/admin
- [ ] Anggaran AI & rate limit aktif
- [ ] Runbook insiden & kontak darurat tersedia
- [ ] Rollback plan: image versi sebelumnya ter-tag, migrasi DB reversible/forward-fix

**Milestone:** 🎉 **Production Go-Live**

---

## Fase 5 — Optimasi & Pengembangan (setelah Go-Live)

| Prioritas | Fitur | Status |
|---|---|---|
| Tinggi | Analyst Agent ringkasan harian (FR-AI-08, FR-RPT-14) | ✅ ringkasan tampil di dashboard. Kirim ke WA owner **ditunda**: butuh template Meta yang disetujui |
| Tinggi | Evaluasi kualitas AI: % draf diterima, % handoff, guardrail | ✅ laporan kualitas AI. Iterasi prompt menunggu data percakapan nyata |
| Sedang | Booking jadwal dari chat (`check_slot`, `create_booking`) | ✅ halaman Booking, pengaturan slot, AI membuat booking |
| Sedang | Notifikasi web push (handoff, chat masuk, booking baru) | ✅ terikat ke sesi login, isi notifikasi generik |
| Sedang | Import CSV kontak | ✅ preview, pemetaan kolom, laporan baris gagal |
| Sedang | Webhook keluar (FR-SET-08) | ✅ HMAC, retry, nonaktif otomatis, riwayat kiriman |
| Sedang | RAG embedding (pgvector) untuk KB besar | ⏳ ditunda (KB saat ini masih kecil) |
| Rendah | PWA installable untuk CS mobile | ⏳ |
| Rendah | Integrasi pembayaran/invoice, broadcast tersegmentasi (patuh kebijakan Meta) | ⏳ |

**Hasil gerbang litar Fase 5:**
- 5B (booking): **PASS-WITH-NOTES**. 2 Medium (kunci idempotensi bisa balapan, batas harian AI bisa terlewati saat paralel) dan 2 Low diperbaiki. Sisa Low: e2e IDOR dengan booking milik CS lain, dan uji batas tengah malam.
- 5C (webhook keluar, import CSV, web push): **PASS-WITH-NOTES**, tanpa Critical/High. 3 Medium di import diperbaiki: rumus di judul kolom laporan gagal, import macet mengunci workspace dan menyimpan file selamanya, dan kontak yang sudah dianonimkan bisa muncul lagi lewat import (kini dicegah dengan hash HMAC). 5 Low juga diperbaiki (alasan gagal tidak lagi dikirim ke webhook, blokir rentang IPv6 tambahan, lease kiriman webhook, push mengikuti aturan sesi idle/ganti password, banjir pesan tidak membuat banjir job push). Sisa Low: parser CSV belum streaming, kontak hasil import belum menyimpan asal import.

**Status Fase 5 (lokal):** semua fitur di atas berjalan di laptop. 303 unit test + 24 e2e lulus di build produksi. Belum diuji: kiriman webhook HTTPS ke server sungguhan dan notifikasi push di browser sungguhan (sandbox tanpa internet keluar), AI hanya diuji dengan server tiruan.

---

## Ritme Kerja

- **Harian:** orkestrator memilih tiket → litar threat-model → sukron implementasi → litar review → merge.
- **Mingguan:** demo ke owner di staging, update centang roadmap ini, review metrik (setelah pilot).
- **Bulanan (setelah go-live):** uji restore, review akses, review biaya (VPS, Meta, AI), update dependensi.

## Strategi Deploy

```
feature branch → PR (CI + review litar) → main → auto deploy STAGING
                                            └─ tag vX.Y.Z → deploy PRODUCTION (manual approve)
Deploy: pull image → jalankan migrasi (role hema_owner) → restart app & worker (zero-downtime: start baru, health check, stop lama)
```
