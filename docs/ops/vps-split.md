# Fase 3.10 — Memisah VPS App dan VPS Database

> **Status:** konfigurasi dan runbook siap, **belum dijalankan** (aplikasi masih lokal sesuai permintaan pemilik).
> Jalankan saat pindah ke produksi, setelah `deploy.md` (satu VPS) pernah berhasil.

## 1. Topologi

```
Internet ──► Cloudflare ──(Tunnel, koneksi keluar)──► VPS APP (Contabo, Singapura)
                                                     app · worker · valkey · cloudflared
                                                     wg0 10.10.0.1
                                                          │  WireGuard (UDP 51820, terenkripsi)
                                                          ▼
                                                     VPS DB (Contabo, Singapura)
                                                     postgres (port 5432 hanya di 10.10.0.2)
                                                     wg0 10.10.0.2
```

| VPS | Paket saran | Isi | Port masuk publik |
|---|---|---|---|
| App | Cloud VPS 10 (4 vCPU, 8 GB) | `docker-compose.app.yml` | SSH (IP admin saja) + UDP 51820 dari IP VPS DB |
| DB | Cloud VPS 10/20 (8–12 GB RAM) | `docker-compose.db.yml` | SSH (IP admin saja) + UDP 51820 dari IP VPS App |

Kenapa **WireGuard**, bukan langsung *Private Networking* Contabo: jaringan privat Contabo tidak terenkripsi dan berbagi segmen dengan pelanggan lain di region yang sama. WireGuard memberi enkripsi + autentikasi kunci di kedua sisi (security.md §9). Jika memakai Private Networking, tetap jalankan WireGuard di atasnya.

## 2. Persiapan VPS DB

1. Beli VPS kedua (region sama). Jalankan `scripts/server/harden.sh` seperti di `deploy.md` §B.
2. Pasang WireGuard di **kedua** VPS:
   ```bash
   sudo apt-get install -y wireguard
   umask 077; wg genkey | tee /etc/wireguard/priv | wg pubkey > /etc/wireguard/pub
   wg genpsk   # sekali saja, dipakai di kedua sisi
   ```
3. Salin `docker/wireguard/wg0-app.conf.example` → `/etc/wireguard/wg0.conf` di VPS App dan `wg0-db.conf.example` di VPS DB; isi kunci & IP publik. `chmod 600`.
4. Firewall (ufw) — hanya peer yang boleh masuk UDP 51820:
   ```bash
   # di VPS DB
   sudo ufw allow from <IP_APP> to any port 51820 proto udp
   # di VPS App
   sudo ufw allow from <IP_DB> to any port 51820 proto udp
   sudo systemctl enable --now wg-quick@wg0
   ping -c3 10.10.0.2   # dari VPS App
   ```
   **Urutan boot (VPS DB):** Docker harus menunggu `wg0` aktif, kalau tidak publish `10.10.0.2:5432` gagal setelah reboot dan Postgres tidak bisa dihubungi:
   ```bash
   sudo mkdir -p /etc/systemd/system/docker.service.d
   printf '[Unit]\nAfter=wg-quick@wg0.service\nWants=wg-quick@wg0.service\n' | sudo tee /etc/systemd/system/docker.service.d/after-wg.conf
   sudo systemctl daemon-reload
   sudo reboot   # uji sekali: setelah boot, `docker compose ps` harus menunjukkan postgres healthy
   ```
5. Postgres hanya di-*publish* di `10.10.0.2:5432` (lihat `docker-compose.db.yml`). Docker mem-*bypass* ufw untuk port yang dipublish, jadi **jangan** ubah menjadi `5432:5432`. Sebagai lapis kedua, di VPS DB:
   ```bash
   sudo iptables -I DOCKER-USER -p tcp --dport 5432 ! -i wg0 -j DROP
   sudo apt-get install -y iptables-persistent && sudo netfilter-persistent save
   ```
6. Siapkan secret DB dan jalankan:
   ```bash
   cd /opt/hema-db && git clone https://github.com/sukronmamun74/hema-crm.git .
   cp .env.postgres.example .env.postgres && chmod 600 .env.postgres && nano .env.postgres
   docker compose -f docker-compose.db.yml up -d
   ```
   `02-split-hba.sh` membuat `pg_hba.conf` hanya menerima `hema_app`, `hema_owner`, `hema_readonly` dari `10.10.0.1/32`; superuser `postgres` hanya lewat socket lokal (`docker exec`).

## 3. Migrasi data (downtime ± 10–15 menit)

1. Umumkan jendela pemeliharaan; set kanal ke mode **Assist** agar AI tidak membalas otomatis.
2. Di VPS lama/App: hentikan penulis data
   ```bash
   docker compose -f docker-compose.prod.yml stop app worker
   docker compose -f docker-compose.prod.yml exec -T postgres pg_dump -U postgres -Fc -d hema > /tmp/hema.dump
   ```
3. Salin dump lewat WireGuard (`scp /tmp/hema.dump deploy@10.10.0.2:/tmp/`), lalu di VPS DB:
   ```bash
   docker compose -f docker-compose.db.yml exec -T postgres pg_restore -U postgres -d hema --no-owner --role=hema_owner < /tmp/hema.dump
   docker compose -f docker-compose.db.yml exec -T postgres psql -U postgres -d hema -c "select refresh_daily_metrics();"
   shred -u /tmp/hema.dump
   ```
   Fungsi `SECURITY DEFINER` (`refresh_daily_metrics`, `expire_data_exports`) dan RLS ikut ter-restore; cek dengan `\df+` dan `select relrowsecurity from pg_class where relname='leads'`.
4. Di VPS App: ubah host di `.env.app` & `.env.migrate` menjadi `10.10.0.2`, lalu
   ```bash
   docker compose -f docker-compose.prod.yml down        # postgres lama ikut berhenti, volume disimpan
   IMAGE_TAG=<tag> docker compose -f docker-compose.app.yml up -d
   ```
5. Verifikasi: `/api/health` 200, login, kirim pesan uji WA, cek laporan. Kembalikan mode kanal.

## 4. Rollback
Volume `pgdata` lama tidak dihapus selama 7 hari. Untuk kembali: kembalikan host di `.env.app` ke `postgres`, `docker compose -f docker-compose.app.yml down`, lalu `docker compose -f docker-compose.prod.yml up -d`. Data yang masuk setelah cutover harus diekspor manual — karena itu lakukan verifikasi langkah 3.5 sebelum membuka kanal.

## 5. Backup setelah pemisahan
Backup (`backup.md`) dipindah ke **VPS DB**: pgBackRest/pg_dump terenkripsi ke object storage off-site. Monitoring (Fase 4.4) memantau kedua VPS dan status `wg0` (`wg show` → *latest handshake* < 3 menit).

## 6. Checklist litar
- [ ] `ss -tlnp` di VPS DB: 5432 hanya di `10.10.0.2`
- [ ] Dari internet: `nmap -p 5432,51820 <IP_DB>` → 5432 closed/filtered
- [ ] `psql` dari VPS App sebagai `postgres` ditolak; sebagai `hema_app` berhasil
- [ ] `/etc/wireguard/*` mode 600, kunci tidak masuk git
- [ ] Snapshot Contabo kedua VPS aktif
