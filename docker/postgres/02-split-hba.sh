#!/bin/sh
# Split topology only (docker-compose.db.yml): accept network logins from the app VPS
# WireGuard peer and nothing else. Runs once on an empty data directory, after 01-roles.sh
# (which already rejects the superuser over the network).
set -eu
: "${DB_ALLOWED_PEER:?}"
case "$DB_ALLOWED_PEER" in
  */32) ;;
  *) echo "DB_ALLOWED_PEER must be a single /32 address" >&2; exit 1 ;;
esac
# Keep local socket rules, drop the image's "host all all all scram-sha-256" catch-all.
grep -v '^host[[:space:]]\+all[[:space:]]\+all[[:space:]]\+all' "$PGDATA/pg_hba.conf" > "$PGDATA/pg_hba.conf.new"
{
  echo "host hema hema_app,hema_owner,hema_readonly $DB_ALLOWED_PEER scram-sha-256"
  echo "host all all all reject"
} >> "$PGDATA/pg_hba.conf.new"
mv "$PGDATA/pg_hba.conf.new" "$PGDATA/pg_hba.conf"
