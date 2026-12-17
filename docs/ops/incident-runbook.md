# Runbook Insiden (roadmap 4.5)

Pegangan saat ada masalah di produksi. Prinsip: **pulihkan layanan dulu, cari akar masalah kemudian**, catat semua langkah (jam WIB) di catatan insiden.

## 0. Peran & kontak

| Peran | Siapa | Tugas |
|---|---|---|
| Penanggung jawab insiden | Owner | Memutuskan, berkomunikasi ke tim CS & pelanggan |
| Teknis | sukron (developer) | Diagnosis & perbaikan |
| Keamanan | litar | Wajib dilibatkan untuk insiden keamanan / kebocoran data |

Saluran: grup WhatsApp/Telegram "HEMA Insiden". Alert otomatis dari Uptime Kuma, Beszel, Sentry/GlitchTip masuk ke sana (lihat `docs/ops/monitoring.md`).

## 1. Tingkat keparahan

| Level | Contoh | Respons |
|---|---|---|
| **SEV-1** | Aplikasi mati total, pesan WhatsApp tidak masuk, dugaan kebocoran data, akun owner diambil alih | Segera, 24/7 |
| **SEV-2** | Worker macet (pesan masuk tapi tidak muncul), AI salah kirim, backup gagal 1×, satu kanal mati | ≤ 1 jam di jam kerja |
| **SEV-3** | Laporan lambat, satu fitur error, peringatan disk 80% | Hari kerja berikutnya |

## 2. Langkah umum (semua level)

1. Akui alert di grup ("saya pegang").
2. Cek `https://crm.<domain>/api/health` → lihat bagian mana yang `error`.
3. Di VPS app: `docker compose -f docker-compose.app.yml ps` dan `... logs --tail 200 app worker`.
4. Cek apakah ada deploy dalam 2 jam terakhir → kalau ya, **rollback dulu** (`docs/ops/deploy.md`, `IMAGE_TAG=<versi sebelumnya>`).
5. Beri tahu tim CS: "sistem gangguan, balas pelanggan langsung dari aplikasi WhatsApp Business di HP sementara" (bila WA Cloud API masih jalan, pesan tetap tersimpan di Meta dan masuk lagi setelah pulih).

## 3. Skenario

### A. Aplikasi mati / 502 dari Cloudflare
- `docker compose ... ps` → container `app` restart terus? lihat log (env hilang, migrasi gagal).
- Tunnel: `docker compose ... logs cloudflared` → token salah/kadaluarsa → perbarui `.env.tunnel`.
- Disk penuh: `df -h`, `docker system df` → `docker image prune -a` (hapus image lama, bukan volume).

### B. Database tidak bisa dihubungi (split VPS)
- Dari VPS app: `ping 10.10.0.2`, `sudo wg show` → handshake terakhir > 3 menit = tunnel putus → `sudo systemctl restart wg-quick@wg0` di kedua sisi.
- Di VPS DB: `docker compose -f docker-compose.db.yml ps`, log postgres. Disk penuh di DB = **SEV-1** (Postgres berhenti menulis).
- Jangan pernah membuka port 5432 ke publik "sementara".

### C. Worker macet (pesan tidak muncul / follow-up tidak terkirim)
- Heartbeat worker hilang → `docker compose ... restart worker`.
- Valkey penuh: `docker compose ... exec valkey valkey-cli -a $VALKEY_PASSWORD info memory`.
- Webhook Meta yang gagal akan dikirim ulang Meta hingga ±7 hari; event yang sudah tersimpan diproses ulang otomatis saat worker hidup.

### D. AI mengirim jawaban salah (mode AI otomatis)
1. **Matikan dulu**: ubah percakapan ke mode *AI bantu (draf)* atau *Manusia* — atau kosongkan `NUXT_AI_API_KEY` dan restart app+worker untuk mematikan AI total.
2. Kumpulkan `ai_runs` terkait (menu AI → riwayat) untuk analisis; jangan hapus.
3. Hubungi pelanggan yang terdampak secara personal; koreksi informasi.
4. Tambahkan skenario baru ke `tests/fixtures/injection-scenarios.ts` dan perbaiki guardrail sebelum AI otomatis dinyalakan lagi.

### E. Dugaan kebocoran data / akun diambil alih (SEV-1, libatkan litar)
1. **Kunci akun terdampak**: di server `docker compose -f docker-compose.prod.yml run --rm app node .output/server/cli/reset-2fa.mjs <email> --lock`. Sekaligus: password lama tidak berlaku, 2FA dihapus, semua sesi dicabut. Tanpa `--lock`, penyerang yang tahu password bisa masuk lebih dulu dan memasang 2FA miliknya sendiri. Lalu minta pemilik akun memakai "Lupa password" (pastikan email-nya sendiri tidak ikut dibobol), lalu pasang 2FA ulang. `unlock-user.mjs <email>` hanya membuka kunci login, bukan reset.
   - Cabut sesi satu orang tanpa skrip (jalankan dengan role app):
     ```sql
     UPDATE sessions SET revoked_at = now()
     WHERE user_id = (SELECT id FROM users WHERE email = 'orang@bisnis.com') AND revoked_at IS NULL;
     ```
   - Cabut **semua** sesi semua orang: ganti `NUXT_APP_SECRET` dan restart app. (Jangan ganti `NUXT_ENCRYPTION_KEY` sembarangan: kunci itu mengenkripsi token kanal & rahasia 2FA di database; rotasinya butuh re-enkripsi.)
2. Rotasi rahasia yang mungkin bocor: token Meta, `NUXT_META_APP_SECRET`, API key AI, kunci R2, password DB — langkah per rahasia ada di bagian **Rotasi rahasia** di bawah dan `security.md` §10.
3. Simpan bukti: `audit_logs` (menu Pengaturan → Log Audit, ekspor), log Cloudflare, log container. Jangan matikan server sebelum log disalin.
4. **UU PDP**: bila data pribadi terdampak, beri tahu subjek data dan lembaga pelindungan data **paling lambat 3 × 24 jam** sejak diketahui. Isi pemberitahuan: data apa, kapan & bagaimana terjadi, upaya penanganan. Owner yang menandatangani.

### Rotasi rahasia (dipakai skenario E, atau terjadwal tiap 6–12 bulan)
Selalu: buat nilai baru → simpan di `.env` server (bukan di git/chat) → restart → cek `/api/health` + kirim pesan uji → baru cabut nilai lama.

| Rahasia | Cara rotasi | Dampak |
|---|---|---|
| `NUXT_APP_SECRET` | `openssl rand -base64 48`, restart app & worker | Semua orang keluar dan harus masuk ulang |
| `NUXT_META_APP_SECRET` | Meta App Dashboard → Settings → Basic → Reset App Secret | Webhook ditolak sampai `.env` diperbarui — lakukan cepat |
| Token akses kanal (WA/IG/Messenger) | Business Manager → System User → buat token baru → Pengaturan → Kanal → hubungkan ulang; cabut token lama | Kanal mati sebentar |
| `NUXT_AI_API_KEY` | Console Anthropic → buat key baru → `.env` → restart → hapus key lama | AI nonaktif beberapa detik |
| Kunci R2 (backup/media) | Cloudflare → R2 → Manage API tokens → buat token baru (izin bucket yang sama) → hapus token lama | Cek backup malam berikutnya jalan |
| Password DB (`hema_app`, `hema_owner`) | `ALTER ROLE hema_app PASSWORD '…'` sebagai superuser → perbarui `NUXT_DATABASE_URL` → restart | Koneksi terputus sebentar |
| Kunci Turnstile | Cloudflare → Turnstile → Rotate secret → perbarui **pasangan** site key + secret | Form/widget gagal verifikasi sampai diperbarui |
| `NUXT_ENCRYPTION_KEY` | **Jangan** diganti langsung: kunci ini mengenkripsi token kanal & rahasia 2FA di DB. Rotasi butuh re-enkripsi (minta sukron + litar), atau hubungkan ulang semua kanal dan reset 2FA semua orang | Tinggi |

### F. Backup gagal
- Jalankan manual `scripts/server/backup-postgres.sh`, baca error. Penyebab umum: kredensial rclone kadaluarsa, disk `/tmp` penuh, container postgres mati.
- Dua kali gagal berturut-turut = SEV-2.

### G. Pemulihan dari backup (data rusak / server hilang)
1. Siapkan VPS baru (`scripts/server/harden.sh`, `docs/ops/deploy.md`).
2. Ambil private key age dari penyimpanan offline owner.
3. `restore-postgres.sh <backup terbaru> hema` ke Postgres baru → verifikasi kepemilikan & jumlah baris (lihat `restore-log.md`).
4. Jalankan app & worker, cek health, kirim pesan uji dari HP sendiri.
5. Target **RTO ≤ 1 jam**. Hapus private key dari server setelah selesai (`shred -u`).

## 4. Setelah insiden
- Tulis ringkasan (≤ 1 halaman): kronologi, dampak, akar masalah, perbaikan, pencegahan. Simpan di `docs/ops/incidents/AAAA-MM-DD-judul.md`.
- Tindak lanjut jadi tiket dengan pemilik & tenggat.
- Drill: latih skenario A, C, dan G setiap 3 bulan di staging.
