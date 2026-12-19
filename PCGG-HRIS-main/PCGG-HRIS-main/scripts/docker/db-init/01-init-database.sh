#!/usr/bin/env bash
# =============================================================================
# PCGG HRIS — first-boot database initialization
#
# Executed by the official postgres image ONLY when the data volume is empty
# (/docker-entrypoint-initdb.d). It never runs again on restarts/redeploys, so
# it cannot overwrite existing HR data. If the exec bit is lost (Windows
# checkout) the image "sources" this file instead, so it must not call `exit`
# or enable `set -u` (that would leak into the image's entrypoint).
#
#   1. Create the least-privilege application role (no superuser, no
#      CREATEDB/CREATEROLE).
#      - Default: the app role also owns the database, so the app's idempotent
#        STARTUP_MIGRATIONS (ALTER TABLE ... IF NOT EXISTS) work as before.
#      - Recommended (audit 2026-12-19 D-02): set POSTGRES_OWNER_USER and
#        POSTGRES_OWNER_PASSWORD. A separate owner role then owns the database
#        and schema (DDL, migrations via MIGRATION_DATABASE_URL), and the app
#        role gets data access only: SELECT/INSERT/UPDATE, no TRUNCATE and no
#        DELETE except on the few lookup tables the app maintains, so HR
#        records cannot be dropped or hard-deleted from the running app.
#   2. Load database/schema.sql (schema only, no rows) AS the app role, so the
#      app role owns every table it migrates.
#   3. Load optional reviewed reference data (*.sql, alphabetical) from
#      /opt/hris-db/reference — salary grades, departments, holidays, etc.
#      (AGENTS.md §6 "Preparing the production database", step 3).
#
# The dummy dump and full-backup.sql are never loaded here (AGENTS.md §6).
# Seeds never run automatically; the official plantilla seed is an explicit
# operator step: scripts/deploy.sh seed-plantilla
# =============================================================================
set -Eeo pipefail

: "${POSTGRES_USER:?}" "${POSTGRES_DB:?}"
: "${POSTGRES_APP_USER:?POSTGRES_APP_USER must be set}"
: "${POSTGRES_APP_PASSWORD:?POSTGRES_APP_PASSWORD must be set}"

HRIS_SCHEMA_FILE="${HRIS_SCHEMA_FILE:-/opt/hris-db/schema.sql}"
HRIS_REFERENCE_DIR="${HRIS_REFERENCE_DIR:-/opt/hris-db/reference}"

HRIS_OWNER_USER="${POSTGRES_OWNER_USER:-}"
HRIS_OWNER_PASSWORD="${POSTGRES_OWNER_PASSWORD:-}"
if [[ -n "$HRIS_OWNER_USER" && -z "$HRIS_OWNER_PASSWORD" ]]; then
  echo "[hris-init] ERROR: POSTGRES_OWNER_PASSWORD must be set with POSTGRES_OWNER_USER." >&2
  false
fi

echo "[hris-init] Creating application role '${POSTGRES_APP_USER}'"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  --set=app_user="$POSTGRES_APP_USER" \
  --set=app_password="$POSTGRES_APP_PASSWORD" \
  --set=db_name="$POSTGRES_DB" <<'SQL'
CREATE ROLE :"app_user" WITH LOGIN PASSWORD :'app_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 80;

-- Database owner => member of pg_database_owner => owns schema "public".
ALTER DATABASE :"db_name" OWNER TO :"app_user";

-- Nobody else may connect or create objects.
REVOKE ALL ON DATABASE :"db_name" FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- Backstop guard rails (the app sets tighter per-query deadlines itself).
ALTER ROLE :"app_user" SET idle_in_transaction_session_timeout = '60s';

-- Query statistics (preloaded via shared_preload_libraries in docker-compose.yml).
-- Created by the superuser; the app role can read only its own statements.
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SQL

if [[ ! -s "$HRIS_SCHEMA_FILE" ]]; then
  echo "[hris-init] ERROR: $HRIS_SCHEMA_FILE is missing or empty." >&2
  false
fi

# The role that owns the schema and loads it: the owner role when configured,
# otherwise the app role (previous behaviour).
HRIS_LOAD_USER="$POSTGRES_APP_USER"
HRIS_LOAD_PASSWORD="$POSTGRES_APP_PASSWORD"
if [[ -n "$HRIS_OWNER_USER" ]]; then
  echo "[hris-init] Creating owner role '${HRIS_OWNER_USER}' (DDL/migrations only)"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
    --set=owner_user="$HRIS_OWNER_USER" \
    --set=owner_password="$HRIS_OWNER_PASSWORD" \
    --set=db_name="$POSTGRES_DB" <<'SQL'
CREATE ROLE :"owner_user" WITH LOGIN PASSWORD :'owner_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 5;
ALTER DATABASE :"db_name" OWNER TO :"owner_user";
SQL
  HRIS_LOAD_USER="$HRIS_OWNER_USER"
  HRIS_LOAD_PASSWORD="$HRIS_OWNER_PASSWORD"
fi

echo "[hris-init] Loading schema from $(basename "$HRIS_SCHEMA_FILE") as '${HRIS_LOAD_USER}'"
PGPASSWORD="$HRIS_LOAD_PASSWORD" psql -v ON_ERROR_STOP=1 --single-transaction --quiet \
  --username "$HRIS_LOAD_USER" --dbname "$POSTGRES_DB" \
  --file "$HRIS_SCHEMA_FILE" >/dev/null

if [[ -n "$HRIS_OWNER_USER" ]]; then
  echo "[hris-init] Granting data-only access to '${POSTGRES_APP_USER}'"
  PGPASSWORD="$HRIS_OWNER_PASSWORD" psql -v ON_ERROR_STOP=1 --single-transaction \
    --username "$HRIS_OWNER_USER" --dbname "$POSTGRES_DB" \
    --set=app_user="$POSTGRES_APP_USER" --set=owner_user="$HRIS_OWNER_USER" \
    --set=db_name="$POSTGRES_DB" <<'SQL'
GRANT CONNECT ON DATABASE :"db_name" TO :"app_user";
GRANT USAGE ON SCHEMA public TO :"app_user";
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO :"app_user";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO :"app_user";
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO :"app_user";
-- Tables created later by migrations (run as the owner) get the same rights.
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_user" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE ON TABLES TO :"app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_user" IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO :"app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_user" IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO :"app_user";
-- Lookup tables the app may delete from (unused reference rows only). Tables
-- created later by migrations get this grant from server/db.js after migrating.
SELECT set_config('hris.app_user', :'app_user', false);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['salary_grades', 'employment_types', 'license_types', 'issuing_authorities'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('GRANT DELETE ON public.%I TO %I', t, current_setting('hris.app_user'));
    END IF;
  END LOOP;
END $$;
SQL
fi

shopt -s nullglob
hris_reference_files=("$HRIS_REFERENCE_DIR"/*.sql)
shopt -u nullglob
if (( ${#hris_reference_files[@]} == 0 )); then
  echo "[hris-init] No reference data in $HRIS_REFERENCE_DIR - skipping (load it before go-live)."
else
  for hris_file in "${hris_reference_files[@]}"; do
    echo "[hris-init] Loading reference data: $(basename "$hris_file")"
    PGPASSWORD="$HRIS_LOAD_PASSWORD" psql -v ON_ERROR_STOP=1 --single-transaction --quiet \
      --username "$HRIS_LOAD_USER" --dbname "$POSTGRES_DB" \
      --file "$hris_file" >/dev/null
  done
fi

echo "[hris-init] Done. The app applies STARTUP_MIGRATIONS on its first boot."
