# Go-Live — Checklist Menjadikan HEMA CRM Online

Dokumen ini merangkum **urutan lengkap** dari "jalan di laptop" sampai "dipakai CS sungguhan".
Detail teknis tiap langkah ada di `deploy.md`, `cloudflare.md`, `backup.md`, dan `monitoring.md`.

> Status saat dokumen ini ditulis: gladi deploy produksi (image produksi, Postgres 17, pemisahan
> role DB, container read-only, migrasi, worker 9 antrean, pembuatan owner, login + wajib 2FA)
> **sudah lulus di sandbox**. Belum pernah dijalankan di VPS sungguhan.
> Review litar konfigurasi deploy: **PASS-WITH-NOTES** (1 Medium: urutan pemulihan akun dibajak, sudah
> diperbaiki dengan `reset-2fa --lock`; Low: token GHCR, aturan migrasi, guard `create-owner`, sudah didokumentasikan/diperbaiki).

## 1. Yang harus disiapkan pemilik (tidak bisa dikerjakan agent)

| # | Apa | Di mana | Hasilnya dipakai untuk |
|---|---|---|---|
| 1 | Domain (mis. `hema.id`) | registrar mana saja | alamat `crm.<domain>` |
| 2 | Akun Cloudflare (gratis) + pindah nameserver domain | dash.cloudflare.com | DNS, Tunnel, WAF, Turnstile, R2 |
| 3 | VPS Contabo **Cloud VPS 10**, region Singapore, Ubuntu 24.04 | contabo.com | server aplikasi |
| 4 | Kunci SSH di laptop: `ssh-keygen -t ed25519` | laptop | login aman ke VPS |
| 5 | Cloudflare **R2** bucket + API token (Object Read & Write, hanya bucket itu) | Cloudflare → R2 | `NUXT_R2_*` (wajib: container read-only) |
| 6 | Cloudflare **Turnstile** widget untuk `crm.<domain>` | Cloudflare → Turnstile | `NUXT_*TURNSTILE*` |
| 7 | Cloudflare **Tunnel** token | Zero Trust → Networks → Tunnels | `.env.tunnel` |
| 8 | Meta: verifikasi bisnis, App tipe Business, produk WhatsApp | business.facebook.com, developers.facebook.com | `NUXT_META_APP_SECRET`, `NUXT_META_VERIFY_TOKEN` |
| 9 | Nomor WhatsApp Business khusus (belum terpakai di app WA biasa) | Meta | kanal WA |
| 10 | API key Claude + **spend limit** bulanan | console.anthropic.com | `NUXT_AI_API_KEY` |
| 11 | Identitas usaha: nama badan, alamat, email, WA | — | halaman Kebijakan Privasi & Syarat (UU PDP) |
| 12 | (Opsional) Sentry/GlitchTip DSN, URL heartbeat Uptime Kuma | — | monitoring |

**Rahasia tidak pernah dikirim lewat chat.** Semua diisi sendiri di file `.env.*` di server (chmod 600).

## 2. Kunci yang dibuat sendiri (sekali, di laptop)

```bash
openssl rand -base64 48 | tr -d '\n'       # NUXT_APP_SECRET
openssl rand -base64 32                     # NUXT_ENCRYPTION_KEY  ← simpan salinan offline!
openssl rand -base64 32 | tr -d '/+='       # 4 password DB + 1 password Valkey (jalankan 5x)
pnpm exec web-push generate-vapid-keys      # NUXT_PUBLIC_VAPID_PUBLIC_KEY + NUXT_VAPID_PRIVATE_KEY
```

`NUXT_ENCRYPTION_KEY` mengunci token kanal, rahasia 2FA, dan secret webhook. **Jika hilang, semua itu
tidak bisa dibuka lagi** (owner harus pasang ulang 2FA dan kanal). Simpan di password manager.

## 3. Kode ke `main` → image produksi

Image produksi dibangun otomatis oleh GitHub Actions **hanya dari branch `main` atau tag `v*`**
(lint, typecheck, unit, e2e, gitleaks, Trivy → push ke `ghcr.io/sukronmamun74/hema-crm`).
Semua pekerjaan saat ini ada di branch `feat/infra-foundation`, jadi langkah pertama:
gabungkan ke `main`, tunggu CI hijau, catat tag image `main-<sha7>`.

Repo publik → image di GHCR boleh dibuat publik (Packages → hema-crm → visibility) **setelah** job Trivy hijau;
rahasia tidak pernah masuk image (`.dockerignore` membuang `.env.*`). Kalau tetap privat: buat token GitHub
yang **hanya** `read:packages`, login di server dengan `docker login ghcr.io -u <user> --password-stdin`
(tersimpan di `~deploy/.docker/config.json`, chmod 600), dan ganti token setahun sekali.

## 4. Server (urutan)

1. **Hardening VPS** — `deploy.md` §B (`scripts/server/harden.sh`: user `deploy`, SSH key saja, ufw, fail2ban, update otomatis).
2. **Cloudflare** — `cloudflare.md` §1–7 (DNS, Tunnel ke `http://app:3000`, WAF, rate limit, Turnstile, R2).
3. **Isi `.env.*`** — salin dari `*.example` di repo. `.env.app.example` sudah memuat semua variabel beserta keterangannya.
   `NUXT_SITE_URL=https://crm.<domain>`.
4. **Jalankan** — `deploy.md` §D:
   ```bash
   export IMAGE_TAG=main-<sha7>
   docker compose -f docker-compose.prod.yml pull
   docker compose -f docker-compose.prod.yml up -d postgres valkey
   docker compose -f docker-compose.prod.yml --profile migrate run --rm migrate
   docker compose -f docker-compose.prod.yml up -d
   docker compose -f docker-compose.prod.yml run --rm app node .output/server/cli/create-owner.mjs
   ```
5. **Periksa log startup** — `docker compose -f docker-compose.prod.yml logs app | grep startup`.
   Setiap baris adalah konfigurasi yang belum lengkap (R2, Turnstile, identitas usaha, API key AI, VAPID, URL https).
   Target: **tidak ada baris**.
6. **Backup** — `backup.md`, lalu **uji restore sekali** dan catat di `restore-log.md`.
7. **Monitoring** — `monitoring.md` (Uptime Kuma ke `/api/health`, heartbeat worker, alert backup & anggaran AI).

## 5. Di aplikasi (login sebagai owner)

1. Pasang 2FA (wajib) dan simpan kode cadangan.
2. Pengaturan → **Bisnis**: jam buka, SLA, booking (bila dipakai).
3. Pengaturan → **Kanal**: hubungkan WhatsApp (token permanen System User), lalu Instagram/Messenger bila perlu.
   Di Meta App, isi Callback URL per produk dan Verify Token yang sama dengan `.env.app`:
   WhatsApp `https://crm.<domain>/api/webhooks/whatsapp`, Instagram `/api/webhooks/instagram`,
   Messenger `/api/webhooks/messenger`, Lead Ads `/api/webhooks/leadads`.
4. Pengaturan → **Balasan & template**: sinkron template WA yang sudah disetujui Meta.
5. Menu **AI**: isi basis pengetahuan, mulai dengan mode **draf** (CS menyetujui) sebelum mode otomatis.
6. Pengaturan → **Tim**: undang CS (mereka pasang password sendiri).
7. Uji end-to-end dengan nomor pribadi: kirim WA → muncul di Inbox → balas → lead tercatat.

## 6. Pilot (2 minggu, roadmap Fase 4)

- 1–2 CS, mode AI draf, pantau dashboard & laporan kualitas AI harian.
- Kriteria naik ke mode otomatis: ≥80 % draf diterima tanpa banyak edit, nol pelanggaran guardrail.
- Mingguan: checklist owner di `docs/panduan-pengguna.md` §B.8.

## 7. Rilis berikutnya & rollback

`deploy.md` §F. Rollback = set `IMAGE_TAG` ke tag sebelumnya lalu `up -d app worker`.
Migrasi database tidak ikut mundur, jadi aturannya **expand lalu contract**: kolom/tabel baru boleh
langsung, tetapi kolom lama baru dihapus satu rilis **setelah** kode berhenti memakainya. Selalu ambil
backup (`backup.md`) sebelum menjalankan migrasi.

## 8. Perintah admin di server

```bash
C="docker compose -f docker-compose.prod.yml run --rm app node .output/server/cli"
$C/create-owner.mjs            # workspace + owner pertama (sekali; menolak jika sudah ada)
$C/unlock-user.mjs <email>     # buka kunci login setelah salah password berulang
$C/reset-2fa.mjs <email>       # HP hilang: hapus 2FA + cabut semua sesi orang itu
$C/reset-2fa.mjs <email> --lock  # akun dibajak: + password lama tidak berlaku (lalu "Lupa password")
```
