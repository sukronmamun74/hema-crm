#!/usr/bin/env bash
# Restore a backup into a FRESH database (staging or recovery). Never run against live production
# without the owner's explicit approval (litar rule).
# Usage: restore-postgres.sh <object-name> <target-db>
set -euo pipefail
OBJ="${1:?object name, e.g. hema-20261216T021500Z.sql.zst.age}"
TARGET_DB="${2:?target database name, e.g. hema_restore_test}"
APP_DIR="${APP_DIR:-/opt/hema-crm}"
AGE_IDENTITY="${AGE_IDENTITY:?path to the age PRIVATE key (kept offline, copied only for restores)}"
R2_REMOTE="${R2_REMOTE:-r2:hema-crm-backups/postgres}"

cd "$APP_DIR"
docker compose -f docker-compose.prod.yml exec -T postgres createdb -U postgres -O hema_owner "$TARGET_DB"
rclone cat "${R2_REMOTE}/${OBJ}" | age -d -i "$AGE_IDENTITY" | zstd -dq \
  | docker compose -f docker-compose.prod.yml exec -T postgres psql -U postgres -v ON_ERROR_STOP=1 -q -d "$TARGET_DB"
# Ownership must survive the restore, or later migrations (run as hema_owner) fail.
BAD=$(docker compose -f docker-compose.prod.yml exec -T postgres psql -U postgres -d "$TARGET_DB" -tAc \
  "select count(*) from pg_tables where schemaname='public' and tableowner <> 'hema_owner'")
[ "$BAD" = "0" ] || { echo "WARNING: $BAD table(s) not owned by hema_owner" >&2; exit 1; }
echo "restored ${OBJ} into ${TARGET_DB}; ownership ok. Verify row counts, then drop it if this was a test"
