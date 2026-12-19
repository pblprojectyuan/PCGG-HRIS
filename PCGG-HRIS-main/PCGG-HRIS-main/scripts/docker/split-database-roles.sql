-- =============================================================================
-- Split database roles on an EXISTING PCGG HRIS database (audit 2026-12-19 D-02).
--
-- Before: the app role owns the database (it can CREATE/DROP/ALTER and DELETE).
-- After:  an owner role owns the database and schema (DDL, migrations only);
--         the app role keeps data access only: SELECT/INSERT/UPDATE, no TRUNCATE,
--         and DELETE only on the lookup tables the app maintains.
--
-- Run ONCE as the bootstrap superuser, after a backup (scripts/deploy.sh backup):
--
--   docker compose --env-file .env.production exec -T db \
--     psql -U "$POSTGRES_SUPERUSER" -d "$POSTGRES_DB" \
--       -v owner_user=hris_owner -v owner_password='<new strong password>' \
--       -v app_user="$POSTGRES_APP_USER" -v db_name="$POSTGRES_DB" \
--       -f - < scripts/docker/split-database-roles.sql
--
-- Then add to .env.production and redeploy (scripts/deploy.sh deploy):
--   POSTGRES_OWNER_USER=hris_owner
--   POSTGRES_OWNER_PASSWORD=<same password>
--   MIGRATION_DATABASE_URL=postgresql://hris_owner:<password>@db:5432/<db>
--
-- Idempotent where possible; everything after the role creation is one
-- transaction, so a failure leaves the database as it was.
-- =============================================================================
\set ON_ERROR_STOP on

SELECT format(
  'CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5',
  :'owner_user', :'owner_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'owner_user') \gexec

BEGIN;

-- Ownership moves from the app role to the owner role.
ALTER DATABASE :"db_name" OWNER TO :"owner_user";
REASSIGN OWNED BY :"app_user" TO :"owner_user";
ALTER SCHEMA public OWNER TO :"owner_user";

-- Data access for the app role.
GRANT CONNECT ON DATABASE :"db_name" TO :"app_user";
GRANT USAGE ON SCHEMA public TO :"app_user";
REVOKE CREATE ON SCHEMA public FROM :"app_user";
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO :"app_user";
REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM :"app_user";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO :"app_user";
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO :"app_user";

-- Tables, sequences and functions created later by migrations (as the owner).
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_user" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE ON TABLES TO :"app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_user" IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO :"app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_user" IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO :"app_user";

-- The only tables the app may delete from (unused reference rows; each delete is
-- audit-logged with the full row). Must match APP_DELETABLE_TABLES in server/db.js.
SELECT format('GRANT DELETE ON public.%I TO %I', t, :'app_user')
FROM unnest(ARRAY['salary_grades', 'employment_types', 'license_types', 'issuing_authorities']) AS t
WHERE to_regclass('public.' || t) IS NOT NULL \gexec

COMMIT;

\echo 'Done. Set POSTGRES_OWNER_USER, POSTGRES_OWNER_PASSWORD and MIGRATION_DATABASE_URL, then redeploy.'
