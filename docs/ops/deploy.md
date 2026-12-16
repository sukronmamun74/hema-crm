# Fase 0 — Panduan Setup Server & Deploy Pertama

Urutan lengkap dari VPS kosong sampai `staging.crm.<domain>` hidup. Langkah bertanda **[Owner]** butuh akun/pembayaran pemilik.

## A. Akun & pembelian [Owner]
- [ ] **0.1 Domain** — beli domain, tambahkan ke Cloudflare (lihat `cloudflare.md` §1).
- [ ] **0.2 VPS** — Contabo **Cloud VPS 10**, region **Singapore**, image **Ubuntu 24.04**. Pilih login dengan SSH key jika ditawarkan.
- [ ] **0.10 Meta** — Meta Business Suite: verifikasi bisnis → developers.facebook.com: buat App (tipe *Business*) → tambah produk WhatsApp → pakai **test number** dulu. Catat App Secret (nanti `NUXT_META_APP_SECRET`).
- [ ] **0.11 Anthropic** — console.anthropic.com: buat workspace `hema-crm`, API key, dan **spend limit** bulanan.
- [ ] Buat kunci SSH di laptop bila belum ada: `ssh-keygen -t ed25519 -C "hema-admin"`.

## B. Hardening server (0.3)
```bash
# di laptop: salin skrip, lalu tampilkan public key untuk ditempel di langkah berikut
scp scripts/server/harden.sh root@<IP>:/root/
cat ~/.ssh/id_ed25519.pub

# di server (sebagai root):
ssh root@<IP>
ADMIN_PUBKEY="ssh-ed25519 AAAA... hema-admin" ADMIN_IP="<IP-rumah/kantor>" bash /root/harden.sh
```
Uji login baru `ssh deploy@<IP>` **sebelum** menutup sesi root.

## C. Cloudflare (0.4)
Ikuti `cloudflare.md` §2 (Tunnel), §3–6.

## D. Deploy aplikasi
```bash
ssh deploy@<IP>
cd /opt/hema-crm
git clone https://github.com/sukronmamun74/hema-crm.git .
cp .env.example .env && chmod 600 .env
nano .env        # isi semua nilai; generate rahasia: openssl rand -base64 32
# GHCR: image privat? login dulu dengan token read:packages
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d postgres valkey
docker compose -f docker-compose.prod.yml --profile migrate run --rm migrate
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml ps
```

Isi `.env` untuk database di compose produksi:
```
NUXT_DATABASE_URL=postgres://hema_app:<HEMA_APP_PASSWORD>@postgres:5432/hema
NUXT_DATABASE_OWNER_URL=postgres://hema_owner:<HEMA_OWNER_PASSWORD>@postgres:5432/hema
NUXT_REDIS_URL=redis://:<VALKEY_PASSWORD>@valkey:6379/0
```
(Koneksi DB berada di network Docker `backend` yang internal; TLS DB wajib saat Fase 3 ketika DB pindah ke VPS lain.)

## E. Backup (0.9)
Ikuti `backup.md`, lalu **uji restore** sekali.

## F. Update / rilis berikutnya
```bash
cd /opt/hema-crm && git pull
export IMAGE_TAG=v0.1.0        # atau main-<sha>
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml --profile migrate run --rm migrate
docker compose -f docker-compose.prod.yml up -d app worker
```
Rollback: set `IMAGE_TAG` ke tag sebelumnya lalu `up -d app worker`.

## DoD Fase 0
- [ ] `https://staging.crm.<domain>` menampilkan halaman "HEMA CRM — Fase 0" dengan status database & redis **ok**
- [ ] CI hijau di GitHub (lint, typecheck, test, build, e2e, gitleaks, Trivy)
- [ ] Backup harian berjalan + restore teruji
- [ ] Dari luar hanya port SSH terbuka (`nmap`)
- [ ] Review litar: PASS
