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
#      CREATEDB/CREATEROLE) and make it owner of the HRIS database, so the
#      app's idempotent STARTUP_MIGRATIONS (ALTER TABLE ... IF NOT EXISTS) work.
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

echo "[hris-init] Loading schema from $(basename "$HRIS_SCHEMA_FILE") as '${POSTGRES_APP_USER}'"
PGPASSWORD="$POSTGRES_APP_PASSWORD" psql -v ON_ERROR_STOP=1 --single-transaction --quiet \
  --username "$POSTGRES_APP_USER" --dbname "$POSTGRES_DB" \
  --file "$HRIS_SCHEMA_FILE" >/dev/null

shopt -s nullglob
hris_reference_files=("$HRIS_REFERENCE_DIR"/*.sql)
shopt -u nullglob
if (( ${#hris_reference_files[@]} == 0 )); then
  echo "[hris-init] No reference data in $HRIS_REFERENCE_DIR - skipping (load it before go-live)."
else
  for hris_file in "${hris_reference_files[@]}"; do
    echo "[hris-init] Loading reference data: $(basename "$hris_file")"
    PGPASSWORD="$POSTGRES_APP_PASSWORD" psql -v ON_ERROR_STOP=1 --single-transaction --quiet \
      --username "$POSTGRES_APP_USER" --dbname "$POSTGRES_DB" \
      --file "$hris_file" >/dev/null
  done
fi

echo "[hris-init] Done. The app applies STARTUP_MIGRATIONS on its first boot."
