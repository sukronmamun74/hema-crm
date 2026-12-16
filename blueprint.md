# HEMA CRM — Blueprint

> Versi 1.0 · 16 Des 2026 · Pemilik dokumen: Orkestrator · Kontributor: sukron (arsitektur aplikasi), litar (arsitektur keamanan)

## 1. Ringkasan

HEMA CRM adalah aplikasi web **Customer Service + CRM** untuk bisnis sendiri yang:
1. **Menerima lead** dari banyak kanal (WhatsApp, Instagram DM, Facebook/Instagram Lead Ads, form website, input manual).
2. **Membalas chat** — oleh AI agent secara otomatis, oleh CS manusia, atau kombinasi (AI menyarankan, CS menyetujui).
3. **Follow-up** — terjadwal otomatis berdasarkan tahap lead dan aturan bisnis.
4. **Mencatat data lengkap** setiap pekerjaan: siapa membalas, kapan, berapa lama, hasilnya apa, dan sumber lead mana yang menghasilkan penjualan.

## 2. Dua Lapis "Agent"

Ada dua jenis agent yang berbeda, jangan tertukar:

| Lapis | Nama | Fungsi |
|---|---|---|
| **Agent pengembang** (membangun aplikasi) | `sukron` (full-stack), `litar` (security) | Didefinisikan di `.claude/agents/`, diorkestrasi oleh `CLAUDE.md` |
| **Agent di dalam produk** (bekerja untuk bisnis) | Intake, Responder, Follow-up, Analyst, Supervisor | Berjalan di server HEMA CRM memakai Claude API |

### 2.1 Agent di dalam produk

```
                  ┌──────────────────────────────┐
 pesan/lead masuk │  Supervisor (router, kode)   │  ← deterministik, bukan LLM
 ───────────────► │  - dedup, cek jam kerja,      │
                  │  - cek mode percakapan        │
                  └──────┬───────────┬───────────┘
                         │           │
             lead baru   ▼           ▼  pesan percakapan
                ┌──────────────┐ ┌──────────────────┐
                │ Intake Agent │ │ Responder Agent  │
                │ ekstrak nama,│ │ jawab pakai      │
                │ kebutuhan,   │ │ Knowledge Base,  │
                │ skor lead    │ │ tool terbatas    │
                └──────┬───────┘ └───────┬──────────┘
                       │                 │ handoff ke manusia bila
                       ▼                 ▼ confidence rendah / komplain / minta harga khusus
                ┌───────────────────────────────┐
                │ Follow-up Agent (terjadwal)   │ tulis pesan follow-up personal
                └───────────────────────────────┘
                ┌───────────────────────────────┐
                │ Analyst Agent (harian/mingguan)│ ringkasan performa, insight, saran
                └───────────────────────────────┘
```

| Agent | Pemicu | Input | Output | Tools yang diizinkan |
|---|---|---|---|---|
| Supervisor | Setiap event masuk | Event webhook | Rute ke agent / manusia | — (kode TypeScript) |
| Intake | Lead/kontak baru | Pesan pertama + metadata kanal/iklan | `name, need, budget, urgency, score 0–100, tags` (structured output) | `update_contact`, `set_stage` |
| Responder | Pesan masuk saat mode `ai` atau `assist` | 20 pesan terakhir + profil kontak + KB | Draf/balasan + `confidence` + `handoff` flag | `search_kb`, `check_slot`, `create_booking`, `handoff_to_human` |
| Follow-up | Job terjadwal jatuh tempo | Riwayat percakapan + tahap + template | Pesan follow-up (dalam jendela 24 jam) atau pilih template WA resmi (di luar 24 jam) | `get_template`, `schedule_next` |
| Analyst | Cron 07:00 WIB & Senin 07:00 | Agregat metrik (bukan data mentah PII) | Ringkasan teks + rekomendasi | — |

Model default `claude-opus-5-5` (adaptive thinking, structured output). Per agent bisa dikonfigurasi di Pengaturan → AI agar pemilik bisa memilih model lebih murah (mis. `claude-haiku-5-5`) untuk Intake bila volume besar.

**Mode percakapan** (per percakapan, bisa diubah CS):
- `ai` — AI membalas langsung.
- `assist` — AI membuat draf, CS klik kirim/ubah (default untuk awal).
- `human` — AI diam, hanya CS.

## 3. Arsitektur Sistem

```
            Pelanggan (WA / IG / FB / Web)
                       │
               Meta Cloud API / Form
                       │ HTTPS webhook
                       ▼
┌──────────────── Cloudflare (DNS, proxy, WAF, rate-limit, Turnstile, R2) ────────────────┐
└──────────────────────────────────────┬──────────────────────────────────────────────────┘
                                       │ Cloudflare Tunnel (origin tidak expose IP)
                                       ▼
┌──────────────────────── VPS App (Contabo Cloud VPS, Docker) ─────────────────────────────┐
│  caddy/cloudflared → nuxt (Nitro, SSR + API + SSE)                                       │
│                      worker (BullMQ: inbound, outbound, followup, ai, analytics)          │
│                      valkey (Redis-compatible: queue, cache, rate-limit, session pubsub)  │
└──────────────────────────────────────┬───────────────────────────────────────────────────┘
                                       │ jaringan privat / WireGuard (port 5432 TIDAK publik)
                                       ▼
┌──────────────────────── VPS Database (Contabo) ──────────────────────────────────────────┐
│  PostgreSQL 17 + pgBackRest → backup terenkripsi ke Cloudflare R2 / Contabo Object Storage│
└───────────────────────────────────────────────────────────────────────────────────────────┘
        Eksternal: Anthropic API (AI), Meta Graph API, Sentry/GlitchTip, Uptime Kuma
```

### 3.1 Alur data utama

**A. Lead masuk via WhatsApp**
1. Meta → `POST /api/webhooks/whatsapp` → verifikasi `X-Hub-Signature-256` → simpan raw event (`webhook_events`) → balas 200 < 1 detik.
2. Worker `inbound` memproses: upsert `contacts` (by nomor E.164), buat/ambil `conversations`, simpan `messages`, buat `leads` bila kontak baru.
3. Supervisor → Intake Agent (lead baru) → Responder Agent (sesuai mode).
4. Balasan masuk antrian `outbound` → Meta API → status `sent/delivered/read` diperbarui via webhook status.
5. Event ditulis ke `activities` (sumber data laporan) dan dipublikasikan via SSE ke dashboard CS.

**B. Follow-up**
1. Saat lead masuk tahap tertentu, `followup_rules` membuat `followup_tasks` (due_at).
2. Worker `followup` (delayed job) mengeksekusi: cek apakah pelanggan sudah membalas (batal jika ya) → Follow-up Agent menulis pesan → outbound.
3. Di luar jendela 24 jam WhatsApp → wajib template yang sudah disetujui Meta.

**C. Laporan**
Tabel `activities` + `messages` + `leads` → materialized view harian (`mv_daily_metrics`) di-refresh tiap 15 menit → halaman Analitik & ekspor CSV/XLSX.

## 4. Modul

| Kode | Modul | Inti |
|---|---|---|
| AUTH | Autentikasi & Tim | Login, 2FA TOTP, role, undangan |
| INBOX | Kotak Masuk Omnichannel | Daftar percakapan, chat realtime, assign, mode AI |
| LEAD | Lead & Pipeline | Kanban tahap, skor, sumber, nilai deal |
| CONT | Kontak | Profil 360°, tag, riwayat, merge duplikat |
| FUP | Follow-up | Aturan, tugas, kalender, template |
| AI | AI Agents | Konfigurasi agent, Knowledge Base, log keputusan AI |
| CHAN | Kanal | Koneksi WhatsApp Cloud API, IG, FB Lead Ads, web form |
| RPT | Analitik & Laporan | KPI, funnel, performa CS/AI, ekspor |
| SET | Pengaturan | Jam kerja, SLA, quick reply, webhook keluar, audit log |

## 5. Model Data (inti)

```
workspaces 1─* users (role: owner|admin|supervisor|agent|viewer)
workspaces 1─* channels (type: whatsapp|instagram|messenger|lead_ads|webform)
workspaces 1─* contacts 1─* conversations 1─* messages
contacts 1─* leads (stage_id, source, campaign_id, ad_id, value, score, owner_id, status)
pipelines 1─* stages
leads 1─* followup_tasks (rule_id, due_at, status, attempt)
followup_rules (trigger_stage, delay, channel, template_id, max_attempts, stop_on_reply)
templates (wa_template_name, language, body, variables, category, approved)
kb_articles (title, content, tsvector, embedding? — fase 3)
ai_runs (agent, model, input_tokens, output_tokens, latency_ms, confidence, handoff, cost_usd)
activities (actor_type: user|ai|system, actor_id, verb, object_type, object_id, meta jsonb, at)
audit_logs (user_id, action, target, ip, ua, diff jsonb, at)
webhook_events (provider, external_id UNIQUE, payload jsonb, processed_at, error)
```

Semua tabel bisnis memiliki `workspace_id` (siap multi-bisnis di masa depan) dan Row Level Security PostgreSQL sebagai lapis kedua.

## 6. Rekomendasi Infrastruktur

### 6.1 VPS (murah & cukup)

| Opsi | Spek kira-kira | Harga kira-kira* | Catatan |
|---|---|---|---|
| **Contabo Cloud VPS 10** (rekomendasi awal, region Singapura) | 4 vCPU, 8 GB RAM, 75 GB NVMe | ± €5–7/bulan (+ biaya region Asia) | Paling murah per GB RAM; satu provider dengan DB → jaringan privat mudah |
| Contabo Cloud VPS 20 | 6 vCPU, 12 GB RAM | ± €8–11/bulan | Saat chat > ~20 rb pesan/hari |
| Hetzner Cloud CPX/CX (Singapura) | 2–4 vCPU, 4–8 GB | ± €5–15/bulan | CPU & jaringan lebih konsisten, harga sedikit lebih mahal |
| Biznet Gio / IDCloudHost (Jakarta) | 2 vCPU, 4 GB | ± Rp150–300 rb/bulan | Latensi terendah ke pelanggan Indonesia, data tetap di Indonesia |

\* Harga berubah — cek situs resmi sebelum membeli.

**Saran bertahap:**
- **Fase 1–2 (MVP, < 5 CS):** 1× Contabo Cloud VPS 10 Singapura menjalankan semua (app + worker + valkey + PostgreSQL) dengan Docker Compose. Total ± €6–8/bulan.
- **Fase 3+ (produksi serius):** pisah menjadi **VPS App** + **VPS Database** (keduanya Contabo, terhubung Private Network/WireGuard). Total ± €12–18/bulan.
- Aktifkan **snapshot Contabo** + backup pgBackRest ke object storage (Contabo kadang lambat merespons tiket; backup off-site wajib).

### 6.2 Perlu Cloudflare? **Ya, sangat disarankan (paket Free cukup).**

| Kebutuhan | Fitur Cloudflare | Gratis? |
|---|---|---|
| Sembunyikan IP VPS & tutup semua port masuk | **Cloudflare Tunnel** (`cloudflared`) | Ya |
| SSL otomatis, HTTP/3 | Proxy + Universal SSL (mode Full Strict) | Ya |
| Tahan DDoS & bot | DDoS protection, Bot Fight Mode | Ya |
| Lindungi form lead dari spam | **Turnstile** | Ya |
| Batasi brute force login / API | WAF custom rules + Rate Limiting (1 aturan gratis) | Ya (terbatas) |
| Simpan media chat (gambar, PDF, voice note) | **R2** (tanpa biaya egress) | 10 GB gratis |
| Backup DB off-site | R2 | Ya (dalam kuota) |
| Login aman ke panel admin internal (Uptime Kuma, pgAdmin) | **Cloudflare Access** (Zero Trust, ≤ 50 user) | Ya |

Catatan: webhook Meta harus bisa menjangkau `/api/webhooks/*` — buat aturan WAF *skip* bot challenge untuk path ini (signature tetap diverifikasi di aplikasi).

## 7. Lingkungan

| Env | Domain contoh | Tujuan |
|---|---|---|
| local | `localhost:3000` | Pengembangan, ngrok/cloudflared untuk uji webhook |
| staging | `staging.crm.<domain>` | Uji sebelum rilis, nomor WA test Meta |
| production | `crm.<domain>` | Operasional |

## 8. Prinsip Desain Sistem

1. **Webhook cepat, kerja berat di antrian** — tidak ada panggilan AI/Meta di request handler.
2. **Idempoten di mana-mana** — event bisa terkirim ulang oleh Meta.
3. **Manusia tetap memegang kendali** — AI bisa di-override per percakapan; semua keputusan AI tercatat di `ai_runs`.
4. **Data adalah produk** — setiap aksi menghasilkan `activities`; laporan dibangun dari sana.
5. **Aman secara default** — lihat `security.md`.
