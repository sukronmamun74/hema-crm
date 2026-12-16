# HEMA CRM — Panduan Orkestrasi Multi-Agent

File ini dibaca otomatis oleh Claude Code setiap sesi di folder ini. Isinya aturan main untuk **dua agent pengembang** dan urutan dokumen yang wajib dibaca.

## 1. Tim Agent

| Agent | Peran | File definisi | Wewenang |
|---|---|---|---|
| **sukron** | Full-stack engineer (frontend Nuxt 4 + Nuxt UI 4, backend Nitro, database, integrasi WhatsApp/Meta/AI) | `.claude/agents/sukron.md` | Menulis & mengubah kode aplikasi, migrasi DB, test, Dockerfile |
| **litar** | Security engineer (AppSec, infra hardening, review, compliance UU PDP) | `.claude/agents/litar.md` | Review kode, menulis kebijakan keamanan, konfigurasi hardening, **berhak memblokir merge/deploy** |

Orkestrator (sesi Claude utama) membagi tugas, menjalankan agent sesuai fase, dan menggabungkan hasilnya.

## 2. Urutan Baca Dokumen (Source of Truth)

1. `blueprint.md` — gambaran besar sistem & arsitektur
2. `brd.md` — kebutuhan bisnis (kenapa)
3. `prd.md` — kebutuhan produk (apa)
4. `frd.md` — kebutuhan fungsional detail (bagaimana perilakunya)
5. `techstack.md` — teknologi & versi yang dikunci
6. `design.md` — design system & token Nuxt UI 4
7. `wireframe.md` — layout tiap halaman
8. `security.md` — kontrol keamanan wajib
9. `roadmap.md` — fase & definisi selesai

Jika ada konflik: **security.md > frd.md > prd.md > design.md > wireframe.md**.

## 3. Alur Kerja Standar (per fitur / per tiket)

```
[Orkestrator] ambil item dari roadmap.md
     │
     ├─► litar : threat-model singkat fitur (STRIDE 5 menit) → daftar kontrol wajib
     │
     ├─► sukron: implementasi (schema → server/api → composable → UI → test)
     │
     ├─► litar : security review diff (checklist security.md §14) → PASS / BLOCK
     │        └─ BLOCK → kembali ke sukron dengan temuan spesifik (file:baris)
     │
     └─► [Orkestrator] update roadmap.md (centang) + changelog
```

Aturan:
- Tidak ada fitur yang menyentuh **auth, webhook, data pelanggan, file upload, atau AI tool-calling** yang boleh di-merge tanpa status `PASS` dari litar.
- sukron tidak boleh menonaktifkan kontrol keamanan untuk "sementara". Kalau kontrol menghalangi, minta litar memberi alternatif.
- Satu tiket = satu branch `feat/<modul>-<ringkas>`; commit kecil dan deskriptif.

## 4. Konvensi Wajib

- Nuxt 4 struktur `app/`, `server/`, `shared/` (lihat `techstack.md` §4).
- Komponen UI **hanya** dari Nuxt UI 4 kecuali benar-benar tidak tersedia; warna **hanya** lewat token semantik (`text-muted`, `bg-elevated`, `color="primary"`), dilarang hard-code hex di komponen.
- Semua input server divalidasi Zod (`readValidatedBody`, `getValidatedQuery`).
- Semua query DB lewat Drizzle, dilarang string SQL mentah dengan interpolasi.
- Bahasa UI: Bahasa Indonesia. Bahasa kode & commit: Inggris.
- Zona waktu tampilan: `Asia/Jakarta`; simpan di DB dalam UTC (`timestamptz`).

## 5. Perintah Umum

```bash
pnpm dev            # jalankan lokal
pnpm lint           # eslint
pnpm typecheck      # nuxi typecheck
pnpm test           # vitest
pnpm db:generate    # drizzle-kit generate
pnpm db:migrate     # drizzle-kit migrate
docker compose up -d
```
