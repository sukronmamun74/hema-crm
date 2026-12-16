# Cloudflare — Setup (roadmap 0.4)

Semua langkah memakai paket **Free**. Ganti `crm.example.com` dengan domain kamu.

## 1. DNS & SSL
1. Tambahkan domain ke Cloudflare, ganti nameserver di registrar ke nameserver Cloudflare.
2. **SSL/TLS → Overview:** mode **Full (strict)**.
3. **SSL/TLS → Edge Certificates:** Always Use HTTPS **ON**, Minimum TLS **1.2**, TLS 1.3 **ON**, HSTS **ON** (max-age 12 bulan, include subdomains; aktifkan setelah semua subdomain HTTPS).

## 2. Cloudflare Tunnel (origin tanpa port terbuka)
1. **Zero Trust → Networks → Tunnels → Create tunnel** → tipe *Cloudflared* → nama `hema-crm-prod`.
2. Salin **token** → simpan di `.env.tunnel` di server sebagai `TUNNEL_TOKEN` (jangan di repo, jangan di chat).
3. **Public hostname:**
   | Hostname | Service |
   |---|---|
   | `crm.example.com` | `http://app:3000` |
   | `staging.crm.example.com` | `http://app:3000` (tunnel terpisah di server staging) |
4. Container `cloudflared` di `docker-compose.prod.yml` akan tersambung otomatis.

## 3. WAF — Custom rules (Security → WAF → Custom rules)
Urutan penting.

| # | Nama | Expression | Aksi |
|---|---|---|---|
| 1 | Allow Meta webhooks | `(starts_with(http.request.uri.path, "/api/webhooks/"))` | **Skip** → Bot Fight Mode, Super Bot Fight, Managed challenge (HMAC tetap diverifikasi di aplikasi) |
| 2 | Block non-API methods | `(not http.request.method in {"GET" "POST" "PATCH" "PUT" "DELETE" "HEAD" "OPTIONS"})` | Block |
| 3 | Login hanya dari ID (opsional) | `(http.request.uri.path eq "/login" and ip.geoip.country ne "ID")` | Managed Challenge |

## 4. Rate limiting (Security → WAF → Rate limiting rules — 1 aturan gratis)
- Expression: `(starts_with(http.request.uri.path, "/api/auth/"))`
- Rate: **20 request / 1 menit / IP** → Block 10 menit.

(Rate limit lain — form lead publik, AI per kontak — ditegakkan di aplikasi dengan Valkey.)

## 5. Bot & DDoS
- **Security → Bots:** Bot Fight Mode **ON** (aturan #1 di atas mengecualikan webhook).
- DDoS protection aktif otomatis.

## 6. Turnstile
1. **Turnstile → Add site** → domain `crm.example.com` (+ domain website untuk form lead) → mode *Managed*.
2. Site key → `NUXT_PUBLIC_TURNSTILE_SITE_KEY`, Secret key → `NUXT_TURNSTILE_SECRET_KEY` (keduanya di `.env.app`).

## 7. R2
1. **R2 → Create bucket:** `hema-crm-media` (media chat) dan `hema-crm-backups` (backup DB). Keduanya **private** (tanpa public access).
2. **Manage R2 API Tokens:** buat 2 token terpisah, masing-masing *Object Read & Write* hanya untuk satu bucket:
   - token app → bucket `hema-crm-media` → `NUXT_R2_*`
   - token backup → bucket `hema-crm-backups` → konfigurasi `rclone` di server (lihat `backup.md`)
3. Bucket backup: aktifkan **Bucket lock** (retensi 30 hari) dan **Object lifecycle** hapus > 35 hari. Backup tidak bisa dihapus oleh siapa pun selama 30 hari, termasuk bila token server dicuri.

## 8. Cloudflare Access (panel internal)
Untuk Uptime Kuma / Beszel bila nanti ditambahkan: **Zero Trust → Access → Applications → Self-hosted** → hostname `ops.crm.example.com` → policy: email owner saja, login One-time PIN.

## Checklist verifikasi
- [ ] `curl -I https://crm.example.com/api/health` → 200, header `x-content-type-options: nosniff`
- [ ] `nmap <IP-VPS>` dari luar → hanya port SSH terbuka (51820/udp baru dibuka di Fase 3)
- [ ] Webhook test Meta → 200 (tidak kena challenge)
- [ ] 25× POST `/api/auth/login` cepat → diblokir Cloudflare
