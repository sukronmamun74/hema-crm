# Backup & Restore (roadmap 0.9)

## Strategi per fase
| Fase | Metode | RPO | Catatan |
|---|---|---|---|
| 0–2 (1 VPS) | `pg_dump` harian → zstd → **age** (enkripsi kunci publik) → R2 | 24 jam | `scripts/server/backup-postgres.sh` |
| 3+ (VPS DB terpisah) | **pgBackRest** full mingguan + diff harian + WAL archiving → R2 | ≤ 15 menit | Sesuai `security.md` §12 |
| Semua | Snapshot VPS Contabo mingguan | 7 hari | Tambahan, bukan pengganti |

## Setup sekali (di server, user `deploy`)

1. **Kunci enkripsi** — buat di **laptop owner**, bukan di server:
   ```bash
   age-keygen -o hema-backup.key     # SIMPAN offline (password manager + flashdisk)
   age-keygen -y hema-backup.key     # cetak public key → salin ke server
   ```
   Di server: `sudo sh -c 'echo "age1...publickey" > /etc/hema/backup-recipient.txt'`.
   Server hanya punya public key, jadi backup yang dicuri dari server/R2 tidak bisa dibuka.

2. **rclone remote R2** (token khusus bucket `hema-crm-backups`):
   ```bash
   rclone config create r2 s3 provider=Cloudflare \
     access_key_id=<R2_BACKUP_KEY_ID> secret_access_key=<R2_BACKUP_SECRET> \
     endpoint=https://<ACCOUNT_ID>.r2.cloudflarestorage.com acl=private
   chmod 600 ~/.config/rclone/rclone.conf
   ```

3. **Cron** (`crontab -e` sebagai deploy):
   ```
   15 19 * * * /opt/hema-crm/scripts/server/backup-postgres.sh >> /home/deploy/hema-backup.log 2>&1
   ```
   Jam server UTC → 19:15 UTC = **02:15 WIB**.

4. **Lindungi backup dari penghapusan** (penting bila server diretas / ransomware):
   - R2 → bucket `hema-crm-backups` → **Settings → Bucket lock rules** → retensi **30 hari** untuk prefix `postgres/`.
   - **Object lifecycle**: hapus objek > 35 hari.
   - Skrip backup tidak menghapus apa pun; retensi diurus R2.

## Uji restore (wajib sebelum Fase 0 dianggap selesai, lalu bulanan)
```bash
rclone ls r2:hema-crm-backups/postgres | tail -1           # pilih backup terbaru
AGE_IDENTITY=/tmp/hema-backup.key \
  /opt/hema-crm/scripts/server/restore-postgres.sh hema-<STAMP>.sql.zst.age hema_restore_test
docker compose -f docker-compose.prod.yml exec postgres psql -U postgres -d hema_restore_test -c '\dt'
docker compose -f docker-compose.prod.yml exec postgres dropdb -U postgres hema_restore_test
shred -u /tmp/hema-backup.key                               # hapus private key dari server lagi
```
Skrip restore otomatis memeriksa semua tabel tetap dimiliki `hema_owner` (supaya migrasi berikutnya tidak gagal).
Lakukan uji restore bulanan di **server staging**, bukan produksi, agar private key age tidak pernah menyentuh produksi.
Catat tanggal & durasi restore di `docs/ops/restore-log.md`.
