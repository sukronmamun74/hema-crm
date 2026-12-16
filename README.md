# HEMA CRM

Tools Customer Service & CRM: menerima lead, membalas chat (AI + CS), follow-up otomatis, dan laporan lengkap.
Dibangun dengan Nuxt 4 + Nuxt UI 4, PostgreSQL (Contabo), Cloudflare, dan Claude API.

## Dokumen

| File | Isi |
|---|---|
| [blueprint.md](blueprint.md) | Arsitektur sistem, agent di dalam produk, rekomendasi VPS & Cloudflare |
| [brd.md](brd.md) | Business Requirements |
| [prd.md](prd.md) | Product Requirements |
| [frd.md](frd.md) | Functional Requirements (ID requirement) |
| [techstack.md](techstack.md) | Stack, versi, struktur direktori Nuxt 4 |
| [design.md](design.md) | Design system & token Nuxt UI 4 |
| [wireframe.md](wireframe.md) | Wireframe tiap halaman |
| [security.md](security.md) | Kontrol keamanan, hardening, UU PDP |
| [roadmap.md](roadmap.md) | Fase menuju production |

## Agent pengembang

- **sukron** — full-stack (`.claude/agents/sukron.md`)
- **litar** — security (`.claude/agents/litar.md`)

Alur kerja keduanya ada di [CLAUDE.md](CLAUDE.md).

## Jalankan di laptop (lokal, belum online)

Butuh: [Node.js 22](https://nodejs.org), [pnpm](https://pnpm.io/installation), dan Git.
Docker Desktop untuk database & Valkey (sejak Fase 1 login butuh database).

```bash
git clone https://github.com/sukronmamun74/hema-crm.git
cd hema-crm
git checkout feat/infra-foundation
pnpm install
cp .env.example .env
```

Isi dua rahasia di `.env` (masing-masing hasil `openssl rand -base64 32`):
`NUXT_APP_SECRET` (mengunci cookie sesi) dan `NUXT_ENCRYPTION_KEY` (mengenkripsi secret 2FA). Lalu:

```bash
docker compose up -d   # Postgres + Valkey lokal
pnpm db:migrate        # buat tabel, RLS, aturan audit log
pnpm db:seed           # akun demo (khusus lokal)
pnpm dev
```

Buka http://localhost:3000 dan masuk dengan akun demo (password keduanya `Demo-Hema-2026!`):

| Akun | Role | 2FA |
|---|---|---|
| `owner@hema.test` | Owner | Aktif — tambahkan secret `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP` ke aplikasi authenticator |
| `cs@hema.test` | Agen CS | Tidak wajib |

Akun demo dan secret di atas **hanya untuk laptop**; skrip seed menolak jalan saat `NODE_ENV=production`.
Untuk server sungguhan, buat owner pertama dengan `pnpm user:create-owner` (password & 2FA milik kamu sendiri).

### Fase 2: worker, simulasi WhatsApp, dan AI

Pesan masuk/keluar, follow-up, dan AI diproses oleh **worker** terpisah. Jalankan di terminal kedua:

```bash
pnpm worker:dev
```

**Tanpa nomor WhatsApp asli:** masuk sebagai owner → Pengaturan → Kanal → *Buat kanal simulasi*, lalu kirim
"pesan pelanggan" dari form simulasi di halaman yang sama. Pesan muncul di Inbox secara realtime, lead otomatis dibuat.
Simulator hanya ada di mode dev; build produksi tidak memuatnya.

**Nomor WhatsApp asli:** isi `NUXT_META_APP_SECRET` dan `NUXT_META_VERIFY_TOKEN`, pasang webhook Meta ke
`https://<domain>/api/webhooks/whatsapp`, lalu tambah kanal (Phone number ID, WABA ID, token) di Pengaturan → Kanal.

**AI (opsional):** isi `NUXT_AI_API_KEY` (API key Claude). Opsi lain: `NUXT_AI_MODEL` (default `claude-opus-5-5`),
`NUXT_AI_MONTHLY_BUDGET_USD` (default 50), `NUXT_AI_ALLOWED_DOMAINS` (domain yang boleh muncul sebagai link di draf AI,
dipisah koma). Tanpa API key aplikasi tetap jalan normal; tombol AI menampilkan "AI belum dikonfigurasi".
Isi basis pengetahuan (harga, layanan, area, FAQ) di menu **AI** — draf yang menyebut harga di luar artikel otomatis ditahan.

**Form lead di website:** `POST /api/public/leads`. Atur `NUXT_LEAD_FORM_ORIGINS` (domain website, dipisah koma),
`NUXT_LEAD_FORM_WORKSPACE_ID`, dan kunci Turnstile (wajib di produksi).

Perintah lain: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `E2E_DB=1 pnpm test:e2e` (butuh DB yang sudah di-seed).
Panduan server produksi: [docs/ops/deploy.md](docs/ops/deploy.md).
