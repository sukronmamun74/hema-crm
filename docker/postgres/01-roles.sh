#!/bin/sh
# Runs once on first start of an empty data directory (docker-entrypoint-initdb.d).
# Creates separate roles (security.md §9.3):
#   hema_owner    — owns the schema, used only for migrations
#   hema_app      — the application: SELECT/INSERT/UPDATE/DELETE, no DDL
#   hema_readonly — reporting / BI
set -eu
: "${HEMA_OWNER_PASSWORD:?}" "${HEMA_APP_PASSWORD:?}" "${HEMA_READONLY_PASSWORD:?}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v owner_pw="$HEMA_OWNER_PASSWORD" -v app_pw="$HEMA_APP_PASSWORD" -v ro_pw="$HEMA_READONLY_PASSWORD" <<'SQL'
CREATE ROLE hema_owner    LOGIN PASSWORD :'owner_pw';
CREATE ROLE hema_app      LOGIN PASSWORD :'app_pw' CONNECTION LIMIT 50;
CREATE ROLE hema_readonly LOGIN PASSWORD :'ro_pw'  CONNECTION LIMIT 5;
CREATE DATABASE hema OWNER hema_owner;
REVOKE ALL ON DATABASE hema FROM PUBLIC;
GRANT CONNECT ON DATABASE hema TO hema_app, hema_readonly;
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname hema <<'SQL'
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO hema_app, hema_readonly;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
CREATE EXTENSION IF NOT EXISTS unaccent;
-- Tables created later by hema_owner automatically get these grants.
ALTER DEFAULT PRIVILEGES FOR ROLE hema_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hema_app;
ALTER DEFAULT PRIVILEGES FOR ROLE hema_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO hema_app;
ALTER DEFAULT PRIVILEGES FOR ROLE hema_owner IN SCHEMA public
  GRANT SELECT ON TABLES TO hema_readonly;
SQL

# Superuser may only log in through the local socket (docker exec / backups), never
# over the network: a compromised app container cannot even try the postgres password.
# First matching line wins, so prepend the reject rule.
{ echo "host all postgres all reject"; echo "hostssl all postgres all reject"; cat "$PGDATA/pg_hba.conf"; } > "$PGDATA/pg_hba.conf.new"
mv "$PGDATA/pg_hba.conf.new" "$PGDATA/pg_hba.conf"
