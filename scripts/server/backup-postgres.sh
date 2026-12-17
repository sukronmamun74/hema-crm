#!/usr/bin/env bash
# Nightly logical backup (Fase 0–2): pg_dump -> zstd -> age encryption -> Cloudflare R2.
# Fase 3 (dedicated DB VPS) replaces this with pgBackRest + WAL archiving for PITR (RPO ≤ 15 min).
#
# Requirements on the host: docker, zstd, age, rclone (remote "r2" configured, see docs/ops/backup.md)
# Cron (as deploy; server clock is UTC, 19:15 UTC = 02:15 WIB):
#   15 19 * * *  /opt/hema-crm/scripts/server/backup-postgres.sh >> /home/deploy/hema-backup.log 2>&1
#
# Retention is enforced by R2 (Bucket Lock 30 days + lifecycle delete after 35 days), NOT by this
# script: the server's R2 token should not be able to delete backups (security review M-3).
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/hema-crm}"
AGE_RECIPIENT_FILE="${AGE_RECIPIENT_FILE:-/etc/hema/backup-recipient.txt}"   # public key only
R2_REMOTE="${R2_REMOTE:-r2:hema-crm-backups/postgres}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="/tmp/hema-${STAMP}.sql.zst.age"

# Optional BACKUP_HEARTBEAT_URL (Uptime Kuma push URL): a missing ping within ~26 h raises an
# alert, and a failed run pings status=down at once (roadmap 4.4).
ping() { [ -n "${BACKUP_HEARTBEAT_URL:-}" ] && curl -fsS -m 10 -o /dev/null "${BACKUP_HEARTBEAT_URL}?status=$1&msg=$2" || true; }
on_exit() {
  rc=$?
  rm -f "$OUT"
  [ "$rc" -eq 0 ] || ping down backup-failed
}
trap on_exit EXIT

cd "$APP_DIR"
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U postgres --format=plain --quote-all-identifiers hema \
  | nice -n 10 zstd -q -T2 -10 \
  | age -R "$AGE_RECIPIENT_FILE" > "$OUT"

# A dump smaller than 1 KB means something went wrong.
[ "$(stat -c%s "$OUT")" -gt 1024 ] || { echo "backup too small, aborting" >&2; exit 1; }

rclone copyto "$OUT" "${R2_REMOTE}/hema-${STAMP}.sql.zst.age" --s3-no-check-bucket
echo "$(date -u +%FT%TZ) backup ok: hema-${STAMP}.sql.zst.age"
ping up ok
