# HEMA CRM — Tech Stack

> Versi 1.0 · 16 Des 2026 · Kunci versi mayor; minor/patch boleh naik lewat Renovate setelah CI hijau dan review litar untuk paket yang menyentuh keamanan.

## 1. Referensi Standar (wajib dibaca sukron)

| Topik | URL |
|---|---|
| Nuxt 4 (LLM docs) | https://nuxt.com/raw/docs/4.x/guide/ai/llms-txt.md |
| Nuxt 4 Directory Structure | https://nuxt.com/raw/docs/4.x/directory-structure.md |
| Nuxt UI 4 (LLM docs) | https://ui.nuxt.com/docs/getting-started/ai/llms-txt |
| Nuxt UI Design System | https://ui.nuxt.com/raw/docs/getting-started/theme/design-system.md |
| Nuxt UI CSS Variables (Design Token) | https://ui.nuxt.com/raw/docs/getting-started/theme/css-variables.md |

## 2. Stack

| Lapisan | Pilihan | Alasan |
|---|---|---|
| Runtime | Node.js 22 LTS | Didukung Nuxt 4, stabil |
| Bahasa | TypeScript **6.x** (dikunci < 7 sampai typescript-eslint mendukung TS 7) | |
| Font & ikon | Self-hosted dari npm: `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, `@iconify-json/lucide`, `@iconify-json/simple-icons` (`ui.fonts: false`, `icon.fallbackToApi: false`) | Build reproducible, tanpa request ke CDN pihak ketiga |
| Package manager | pnpm 10 | Cepat, lockfile ketat |
| Framework | **Nuxt 4** (Vue 3.5, Vite, Nitro) | Full-stack satu repo: SSR + API + server routes |
| UI | **Nuxt UI 4** (+ Tailwind CSS v4, Reka UI) | Komponen dashboard, chat, tabel, form lengkap & gratis (termasuk komponen ex-Pro) |
| Ikon | `@iconify-json/lucide` via Nuxt Icon | Bawaan Nuxt UI |
| State | `useState` + composables; Pinia hanya jika state lintas halaman kompleks | Sederhana |
| Utilitas | VueUse (`@vueuse/nuxt`) | |
| Validasi | **Zod 4** (shared client/server) | Satu sumber kontrak |
| ORM | **Drizzle ORM** + drizzle-kit | Type-safe, SQL-like, migrasi jelas |
| Database | **PostgreSQL 17** (Contabo VPS) | Relasional, JSONB, full-text search, RLS, pgvector nanti |
| Cache/Queue | **Valkey 8** (Redis-compatible) + **BullMQ 6** (ioredis 6) | Delayed job untuk follow-up, retry, rate-limit |
| Auth | **nuxt-auth-utils** (sealed cookie session) + Argon2id (`@node-rs/argon2`) + TOTP (`otplib`) | Ringan, tanpa vendor |
| Realtime | Server-Sent Events (Nitro `createEventStream`) + Valkey pub/sub | Cukup untuk satu arah server→client, lewat Cloudflare tanpa konfigurasi khusus |
| AI | **Claude API** via `@anthropic-ai/sdk` (model default `claude-opus-5-5`) | Structured output, tool use, prompt caching |
| Meta | WhatsApp Cloud API, Instagram Messaging, Messenger, Lead Ads — Graph API (versi dikunci di config, mis. `v2x.0`) | Resmi, tidak berisiko blokir |
| Storage | Cloudflare R2 (S3 API via `aws4fetch` 1.x — ringan, tanpa AWS SDK; folder lokal saat dev) | Tanpa biaya egress |
| Email | Resend / Brevo SMTP (transaksional: undangan, reset) | |
| Chart | `nuxt-charts` / Unovis (`@unovis/vue`) | Cocok dengan Nuxt UI |
| Ekspor | `exceljs` (XLSX), `csv-stringify` | Streaming, aman memori |
| Tanggal | `date-fns` + `date-fns-tz` (Asia/Jakarta) | |
| Nomor telp | `libphonenumber-js` 1.13 | Normalisasi E.164 |
| Logging | pino (Nitro plugin) | JSON terstruktur |
| Error tracking | Sentry (`@sentry/nuxt`) atau GlitchTip self-host | |
| Test | Vitest + `@nuxt/test-utils`, Playwright | |
| Lint/format | `@nuxt/eslint` (flat config), Prettier opsional | |
| CI/CD | GitHub Actions → build image → GHCR → deploy SSH/Watchtower | |
| Container | Docker + Docker Compose | |
| Reverse proxy | Cloudflare Tunnel (`cloudflared`) → Nuxt; Caddy opsional untuk header/static | Tanpa port publik |
| Backup | Fase 0–2: `pg_dump` harian + age → R2. Fase 3+: pgBackRest (full mingguan + diff harian + WAL) → R2, terenkripsi | RPO 24 jam → ≤ 15 menit |
| Monitoring | Uptime Kuma, Netdata/Beszel (resource), `pg_stat_statements` | Ringan |

## 3. Modul Nuxt

```ts
// nuxt.config.ts (ringkas)
export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  modules: ['@nuxt/ui', '@nuxt/eslint', '@vueuse/nuxt', 'nuxt-auth-utils', '@sentry/nuxt/module'],
  css: ['~/assets/css/main.css'],
  runtimeConfig: {
    databaseUrl: '',            // NUXT_DATABASE_URL
    redisUrl: '',               // NUXT_REDIS_URL
    encryptionKey: '',          // NUXT_ENCRYPTION_KEY (32 byte base64) untuk token kanal
    // sesi: nuxt-auth-utils membaca NUXT_APP_SECRET (≥ 32 char) langsung dari env
    meta: { appSecret: '', verifyToken: '', graphVersion: 'v23.0' },
    ai: { apiKey: '', model: 'claude-opus-5-5', monthlyBudgetUsd: 50 },
    r2: { accountId: '', accessKeyId: '', secretAccessKey: '', bucket: '' },
    turnstile: { secretKey: '' },
    public: { appName: 'HEMA CRM', turnstileSiteKey: '' }
  },
  routeRules: {
    '/api/**': { cors: false },
    '/widget/**': { headers: { 'X-Frame-Options': 'ALLOWALL' } }
  },
  nitro: { experimental: { tasks: true } }
})
```

## 4. Struktur Direktori (Nuxt 4)

```
hema-crm/
├─ app/                              # srcDir Nuxt 4
│  ├─ app.vue
│  ├─ app.config.ts                  # warna semantik Nuxt UI (lihat design.md)
│  ├─ error.vue
│  ├─ assets/css/main.css            # @import "tailwindcss"; @import "@nuxt/ui"; @theme
│  ├─ components/
│  │  ├─ inbox/  (ConversationList.vue, ChatThread.vue, ChatComposer.vue, AiDraftBar.vue, ContactPanel.vue)
│  │  ├─ leads/  (LeadKanban.vue, LeadCard.vue, LeadTable.vue, LeadForm.vue)
│  │  ├─ contacts/ followups/ ai/ reports/ settings/
│  │  └─ shared/ (KpiCard.vue, ChannelBadge.vue, EmptyState.vue, DateRangePicker.vue)
│  ├─ composables/ (useInbox.ts, useStream.ts, useLeads.ts, useFollowups.ts, useReports.ts, usePermissions.ts)
│  ├─ layouts/ (default.vue → UDashboardGroup, auth.vue)
│  ├─ middleware/ (auth.global.ts, role.ts)
│  ├─ pages/
│  │  ├─ index.vue                   # Dashboard
│  │  ├─ login.vue  two-factor.vue  accept-invite.vue
│  │  ├─ inbox/index.vue  inbox/[id].vue
│  │  ├─ leads/index.vue  leads/[id].vue
│  │  ├─ contacts/index.vue  contacts/[id].vue
│  │  ├─ followups/index.vue
│  │  ├─ reports/index.vue  reports/[report].vue
│  │  ├─ ai/index.vue  ai/knowledge.vue  ai/logs.vue
│  │  └─ settings/ (index.vue, team.vue, channels.vue, pipeline.vue, followup-rules.vue, templates.vue, audit.vue)
│  ├─ plugins/
│  └─ utils/
├─ server/
│  ├─ api/
│  │  ├─ auth/ team/ conversations/ messages/ leads/ contacts/ followups/
│  │  ├─ ai/ kb/ reports/ exports/ settings/ channels/
│  │  ├─ public/leads.post.ts        # web form
│  │  ├─ webhooks/ (whatsapp.get.ts, whatsapp.post.ts, instagram.post.ts, messenger.post.ts, leadads.post.ts)
│  │  └─ stream.get.ts               # SSE
│  ├─ db/ (index.ts, schema/*.ts, migrations/)
│  ├─ services/
│  │  ├─ ai/ (client.ts, intake.ts, responder.ts, followup.ts, analyst.ts, guardrails.ts, prompts/*.md)
│  │  ├─ channels/ (whatsapp.ts, instagram.ts, messenger.ts, leadads.ts)
│  │  ├─ leads.ts conversations.ts followups.ts reports.ts storage.ts crypto.ts
│  ├─ queues/ (index.ts, inbound.ts, outbound.ts, followup.ts, ai.ts, exports.ts, analytics.ts)
│  ├─ middleware/ (request-id.ts, security-headers.ts, rate-limit.ts)
│  ├─ plugins/ (logger.ts, queues.ts, sentry.ts)
│  ├─ tasks/ (refresh-metrics.ts, daily-summary.ts, purge-retention.ts)
│  └─ utils/ (rbac.ts, session.ts, signature.ts, phone.ts, audit.ts)
├─ shared/                            # dipakai app & server (auto-import Nuxt 4)
│  ├─ schemas/ (lead.ts, contact.ts, message.ts, followup.ts, ...)  # Zod
│  ├─ types/
│  └─ utils/ (permissions.ts, constants.ts)
├─ public/ (favicon.ico, robots.txt, widget.js)
├─ tests/ (unit/, e2e/)
├─ worker.ts                          # entry proses worker BullMQ (image sama, command beda)
├─ docker/ (Dockerfile, docker-compose.yml, docker-compose.prod.yml, cloudflared/config.yml)
├─ drizzle.config.ts  nuxt.config.ts  eslint.config.mjs  tsconfig.json  package.json
└─ .env.example
```

## 5. Proses Runtime

| Container | Command | Replika |
|---|---|---|
| `app` | `node .output/server/index.mjs` | 1 (2 di fase 4 bila perlu) |
| `worker` | `node .output/worker.mjs` (concurrency per queue) | 1 |
| `valkey` | `valkey-server --appendonly yes --requirepass …` | 1 |
| `postgres` | PostgreSQL 17 (di VPS DB pada fase 3+) | 1 |
| `cloudflared` | `tunnel run` | 1 |

## 6. Estimasi Biaya Bulanan (perkiraan)

| Item | Biaya |
|---|---|
| VPS Contabo (1 server MVP / 2 server produksi) | €6–8 / €12–18 |
| Cloudflare Free + R2 (≤ 10 GB) | Rp0 |
| Domain | ± Rp15 rb/bulan |
| Email transaksional (free tier) | Rp0 |
| Meta WhatsApp | Percakapan service (balasan dalam 24 jam) umumnya gratis; template marketing/utility berbayar per pesan sesuai tarif Meta Indonesia |
| Claude API | Bergantung volume — pantau di halaman AI; atur anggaran; gunakan prompt caching; Intake bisa diarahkan ke model lebih murah bila disetujui owner |

## 7. Kebijakan Dependensi

- Renovate mingguan, auto-merge patch untuk devDependencies saja.
- `pnpm audit --prod` di CI; High/Critical gagal build.
- Paket baru wajib: ≥ 1 rb unduhan/minggu, dirawat aktif, lisensi MIT/Apache/BSD — disetujui litar.
