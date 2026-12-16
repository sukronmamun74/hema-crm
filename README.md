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
Docker Desktop **opsional** (hanya untuk database & Valkey; tanpa Docker aplikasi tetap jalan, status DB "skipped").

```bash
git clone https://github.com/sukronmamun74/hema-crm.git
cd hema-crm
git checkout feat/infra-foundation
pnpm install
cp .env.example .env
```

Isi `NUXT_SESSION_PASSWORD` di `.env` dengan teks acak minimal 32 karakter, lalu:

```bash
docker compose up -d   # opsional: Postgres + Valkey lokal
pnpm dev
```

Buka http://localhost:3000.

Perintah lain: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
Panduan server produksi: [docs/ops/deploy.md](docs/ops/deploy.md).
