# Monitoring & Alert (roadmap 4.4)

Tujuan: owner tahu **sebelum pelanggan komplain** kalau aplikasi mati, worker macet, backup gagal, error melonjak, atau budget AI hampir habis.

| Yang dipantau | Alat | Cara kerja | Alert ke |
|---|---|---|---|
| Aplikasi hidup (HTTPS) | Uptime Kuma — monitor HTTP | `GET https://crm.<domain>/api/health` tiap 60 dtk, harus 200 + `"status":"ok"` | Telegram + email |
| Database & Valkey | sama (endpoint health memeriksa keduanya) | `checks.database` / `checks.redis` = `error` → 503 | Telegram + email |
| Worker (antrean) | Uptime Kuma — monitor **Push** | Worker mengirim heartbeat tiap 60 dtk (`NUXT_MONITORING_WORKER_HEARTBEAT_URL`). Tak ada ping 5 menit = alert | Telegram |
| Backup harian | Uptime Kuma — monitor **Push** | `backup-postgres.sh` ping `status=up` saat sukses, `status=down` saat gagal (`BACKUP_HEARTBEAT_URL`). Interval 26 jam | Telegram + email |
| Error server (5xx, job gagal permanen) | Sentry **atau** GlitchTip self-host | Reporter tanpa SDK (`server/services/monitoring.ts`), pesan disensor dulu | Email (aturan alert di Sentry/GlitchTip) |
| Budget AI ≥ 80% | Notifikasi di aplikasi + event `warning` tag `alert:ai_budget` ke Sentry/GlitchTip | Sekali per workspace per bulan | Banner di app + email |
| CPU / RAM / disk / container | Beszel (hub + agent tiap VPS) | Agent di VPS app & VPS DB | Alert Beszel: disk > 80%, RAM > 90% 10 menit |
| Sertifikat & domain | Uptime Kuma (monitor HTTP otomatis cek masa berlaku TLS) | Alert 14 hari sebelum habis | email |

## 1. Pasang stack (VPS app)

```bash
cd /opt/hema-crm
docker compose -f docker-compose.app.yml up -d          # membuat network hema-crm_edge
BESZEL_AGENT_KEY=dummy docker compose -f docker-compose.monitoring.yml up -d uptime-kuma beszel
```

**Cloudflare Tunnel** (Zero Trust → Networks → Tunnels → tunnel yang sama → Public Hostname):

| Hostname | Service |
|---|---|
| `kuma.<domain>` | `http://uptime-kuma:3001` |
| `metrics.<domain>` | `http://beszel:8090` |

Lalu **Zero Trust → Access → Applications → Self-hosted** untuk kedua hostname: policy *Include → Emails → email owner*, login *One-time PIN*, session 24 jam. Tanpa ini dashboard terbuka ke internet — **wajib** (security.md §6).

Tidak ada port yang di-publish: kedua dashboard hanya bisa dicapai lewat tunnel.

## 2. Uptime Kuma

1. Buka `https://kuma.<domain>`, buat akun admin (password manager, 2FA di Settings → Security).
2. **Notifications** → tambah Telegram (bot token + chat id owner) dan SMTP email. Centang *Default enabled*.
3. Monitor:
   - **HTTP(s) – Keyword**: URL `https://crm.<domain>/api/health`, keyword `"status":"ok"`, interval 60, retries 2.
   - **Push** "Worker": heartbeat interval 300 dtk → salin Push URL ke `.env.app` sebagai `NUXT_MONITORING_WORKER_HEARTBEAT_URL`. Karena URL ini dipanggil dari container worker, pakai URL publik `https://kuma.<domain>/api/push/<token>` dan buat **Access → Service Auth bypass** khusus path `/api/push/*` (atau policy *Bypass* untuk path itu saja).
   - **Push** "Backup harian": interval 93600 dtk (26 jam) → URL ke `/etc/hema/backup.env` sebagai `BACKUP_HEARTBEAT_URL`, dan cron backup memuatnya: `15 19 * * * . /etc/hema/backup.env; /opt/hema-crm/scripts/server/backup-postgres.sh >> ...`.
4. **Status page** (opsional, untuk tim): Status Pages → hanya monitor "Aplikasi", jangan tampilkan URL internal.

## 3. Beszel (resource)

1. Buka `https://metrics.<domain>`, buat akun admin.
2. *Add System* → nama `app-vps`, host `host.docker.internal`, port `45876` → salin **public key** → jalankan agent:
   ```bash
   BESZEL_AGENT_KEY='ssh-ed25519 AAAA...' docker compose -f docker-compose.monitoring.yml up -d beszel-agent
   sudo ufw allow from 172.16.0.0/12 to any port 45876 proto tcp comment 'beszel agent (docker bridge only)'
   ```
3. VPS DB: jalankan agent saja (binary atau container `henrygd/beszel-agent`, `network_mode: host`, `LISTEN=10.10.0.2:45876`) lalu *Add System* host `10.10.0.2`. Izinkan hanya dari WireGuard: `ufw allow in on wg0 from 10.10.0.1 to any port 45876 proto tcp`.
4. Alerts per sistem: Disk > 80%, Memory > 90% selama 10 menit, CPU > 90% selama 10 menit, *Status down*. Notifikasi lewat Settings → Notifications (Telegram/email).

## 4. Error tracking (Sentry atau GlitchTip)

- **Sentry Cloud** (gratis 5k error/bulan) atau **GlitchTip** self-host (kompatibel Sentry, data tetap di server sendiri).
- Region Sentry: pilih **EU/US** sadar bahwa yang dikirim hanya jenis error, pesan yang sudah disensor, dan stack trace — **tanpa** body request, cookie, header, nomor HP, email, atau token (lihat `scrub()`; diuji di `tests/unit/monitoring.test.ts`).
- Isi di `.env.app` (dibaca app **dan** worker):
  ```
  NUXT_MONITORING_SENTRY_DSN=https://<key>@<host>/<project>
  NUXT_MONITORING_ENVIRONMENT=production
  NUXT_MONITORING_RELEASE=v1.0.0          # samakan dengan IMAGE_TAG
  ```
- Yang dilaporkan: error 5xx di server, job antrean yang gagal **setelah semua retry**, error koneksi worker, dan peringatan budget AI. Error 4xx (validasi, login salah) tidak dilaporkan. Satu error yang sama maksimal sekali per menit, total maksimal 30 event/menit per proses.
- Aturan alert di Sentry/GlitchTip: *A new issue is created* → email owner; *Issue frequency > 20 dalam 5 menit* → email + Telegram (integrasi webhook).

## 5. Ambang & respons

| Alert | Artinya | Langkah pertama |
|---|---|---|
| Health 503 / down | App, DB, atau Valkey mati | `docker compose -f docker-compose.app.yml ps`, lihat log app; runbook `docs/ops/incident-runbook.md` |
| Worker heartbeat hilang | Worker crash / Valkey penuh | `docker compose ... logs worker --tail 100`; restart worker; cek `INFO memory` Valkey |
| Backup down / tidak ada ping | Backup gagal | Jalankan manual skrip backup, lihat `/home/deploy/hema-backup.log`; jangan tunda > 24 jam |
| Budget AI 80% | Pemakaian AI tinggi | Cek Laporan → AI; ubah chat dari AI otomatis ke AI bantu (draf) bila perlu; naikkan budget di env |
| Disk > 80% | Log/media/backup lokal menumpuk | `docker system df`, rotasi log, pindahkan media ke R2 |
