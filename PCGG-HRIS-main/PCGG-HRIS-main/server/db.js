/**
 * PostgreSQL Connection Pool
 * 
 * This is like a connection pool in MySQL — it manages multiple connections
 * so you don't open/close a new one for every query.
 * 
 * The `pg` library is the PostgreSQL equivalent of `mysql2` in Node.js.
 */
const { Pool, types } = require('pg');
const { databasePoolOptions, createBoundedPool } = require('./utils/database-pool');
const { initializeDatabaseWithRetry, isTransientDatabaseError } = require('./utils/database-startup');
const { integerSetting } = require('./utils/resource-config');
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

// --- FIX DATE AND TIMESTAMP PARSING ---
// OID 1082 is for PostgreSQL DATE type
// By default pg converts DATE into a JS Date set to Midnight UTC, which gets timezone-shifted locally.
types.setTypeParser(1082, function(stringValue) {
  return stringValue; // Keep as exact string: 'YYYY-MM-DD'
});

// OID 1114 (TIMESTAMP) & OID 1184 (TIMESTAMPTZ)
// Format timestamps to remove '.000Z' and timezone offsets so they look nice out of the box in the UI
const parseTimestamp = (stringValue) => {
  // Usually comes in as '2024-03-31 16:30:00.000+08'
  // Let's strip the fractional seconds and timezone info to keep it clean: '2024-03-31 16:30:00'
  return stringValue.substring(0, 19);
};
types.setTypeParser(1114, parseTimestamp);
types.setTypeParser(1184, parseTimestamp);

// Managed Postgres providers (Render, Neon, Supabase, Heroku) require SSL.
// Enable it when DATABASE_SSL=true or when the connection string asks for it.
// Locally (no SSL) this stays off so nothing changes for development.
const connectionString = process.env.DATABASE_URL;
const useSSL =
  process.env.DATABASE_SSL === 'true' ||
  /[?&]sslmode=require/i.test(connectionString || '');

// Verify the server's TLS certificate by default — rejectUnauthorized:false
// would leave the database connection open to man-in-the-middle interception.
// If your provider needs a CA bundle, place it in DATABASE_SSL_CA (PEM).
// Set DATABASE_SSL_INSECURE=true ONLY for providers/self-signed setups that
// genuinely cannot present a verifiable chain.
const sslConfig = useSSL
  ? {
      rejectUnauthorized: process.env.DATABASE_SSL_INSECURE !== 'true',
      ...(process.env.DATABASE_SSL_CA ? { ca: process.env.DATABASE_SSL_CA } : {}),
    }
  : false;

if (sslConfig && sslConfig.rejectUnauthorized === false) {
  console.warn('[DB] WARNING: DATABASE_SSL_INSECURE=true — TLS certificate verification is DISABLED. ' +
    'The database connection is vulnerable to MITM. Prefer DATABASE_SSL_CA instead.');
}

const poolOptions = {
  connectionString,
  ssl: sslConfig,
  ...databasePoolOptions(),
};
const pool = createBoundedPool(Pool, poolOptions,
  integerSetting(process.env, 'DB_MAX_WAITING', 20, 1, 100));
pool.isReady = false;
pool.on('error', error => {
  console.error('[DB] An idle database connection failed:', error.message);
});

// Idempotent migrations applied on every boot so feature tables always
// exist in whichever database this server connects to (e.g. after a dump
// re-import or when pointing at a fresh database).
//
// Deliberately NOT here (AGENTS.md §6 — one-off/destructive work is run
// manually with `node server/run-migration.js <file>` after review):
//   merge-duplicate-departments.sql — one-off data fix keyed on hard-coded
//     department IDs (12/13/17); on any other database those IDs can be real,
//     different departments that it would re-parent and delete.
//   drop-cost-centers.sql — destructive table/column removal with no rollback;
//     already applied where needed and absent from database/schema.sql.
const STARTUP_MIGRATIONS = [
  'add-employment-types.sql',
  'add-password-security.sql',
  'add-license-lookups.sql',
  'add-hrdd-leave-sync.sql',
  // 'add-pds-strict-validation.sql' is intentionally NOT re-run at startup. It is
  // a one-time 2026 cleanup that blanks government IDs not matching the old
  // strict formats, resets citizenship and drops height. Its constraints were
  // superseded by the hotfix/relax migrations below (e.g. relax-pds-tin-range.sql),
  // and re-running it on current data either fails (it always did, rolling back)
  // or would erase valid records. Kept in migrations/ for history only.
  'add-pds-hotfix-father-ext-and-hours.sql',
  'add-pds-hotfix-relaxed-ids-and-ranges.sql',
  'add-sub-units-rename.sql',  // must run BEFORE add-org-structure.sql
  'add-org-structure.sql',
  'add-employment-history.sql',
  'add-employment-actions.sql',
  'seed-plantilla-from-legacy.sql',   // seats employees holding legacy position_id
  'seed-official-plantilla.sql',      // official 212-item PCGG plantilla from Employee-Plantilla.pdf
  'add-crosschex-integration.sql',    // CrossChex Cloud (Anviz FaceDeep 3) punch tables
  'rename-biometric-punches-raw.sql', // punches -> biometric_punches_raw (§7.1 target schema)
  'add-domain-outbox.sql',            // transactional event persistence for modular modules
  'add-archive-columns.sql',          // records retention: archived_at/archived_by (§5)
  'add-dtr-review-workflow.sql',
  'add-request-filers.sql',
  'add-compliance-review-requests.sql',
  'add-internal-reports.sql',
  'add-internal-report-filed-subjects.sql',
  'add-live-refresh.sql',
  'align-plantilla-reference.sql',    // source item identity and official mother offices
  'restrict-legacy-position-titles.sql', // retain obsolete titles without offering them
  'add-attendance-date-index.sql',    // date-window reads; must run AFTER add-archive-columns.sql
  'add-attendance-remarks.sql',
  'add-attendance-simulation.sql',
  'publish-attendance-simulation.sql',
  'add-holiday-auto-calendar.sql',    // calendar_key / is_auto_generated for the generated PH holiday calendar
  'add-administrative-case-types.sql', // administrative_case_types lookup + administrative_cases.case_type_id
  'link-licenses-to-pds-eligibility.sql', // stable PDS eligibility IDs and renewal metadata link
  'add-employee-document-folders.sql',    // 201-file subfolders + document archive columns (§5)
  'add-pds-supporting-documents.sql',
  'add-loan-catalog.sql',             // deduction categories, loan maximums/frequency, statutory + loan + dues seed rows
  'add-profile-photos.sql',
  'add-pds-compliance-deadlines.sql',
  'add-pds-xlsx-import-source.sql',
  'add-pds-records.sql',
  'add-pds-source-workbook.sql',
  'relax-pds-tin-range.sql',
  'allow-international-pds-mobile.sql',
  'link-pds-records-to-employees.sql',
  'add-leave-applications.sql',       // CS Form 6 leave filing/approval + VL/SL credit ledger
  'add-overtime-memo.sql',            // supporting memo attachment on overtime filings
  'add-attendance-statuses.sql',      // managed attendance status list (DTR remarks)
  'add-attendance-status-details.sql', // status code + display order
  'add-notifications.sql', // in-app notifications (+ live-refresh trigger)
  'add-document-folders-education-ids-archives.sql', // 201-file folders 5-9: education, government IDs, leave/overtime/other archives
  'add-foreign-key-indexes.sql',      // join-path FK indexes (audit 2026-12-19 D-03)
  'add-hr-record-archive-columns.sql', // cases/licences/SALN/announcements archive instead of DELETE (S-10)
];

// With split database roles (MIGRATION_DATABASE_URL), the app role has no DELETE
// on HR tables; these lookup tables are the only ones it may delete from.
const APP_DELETABLE_TABLES = ['salary_grades', 'employment_types', 'license_types', 'issuing_authorities'];

async function runStartupMigrations() {
  const fs = require('fs');
  const path = require('path');
  // Least privilege (docs/system/2026-12-19_SYSTEM_AUDIT.md D-02): when
  // MIGRATION_DATABASE_URL is set, schema changes run as that (owner) role and
  // the app's own DATABASE_URL role only needs data access. Unset = same role
  // as the app, exactly as before.
  const migrationPool = new Pool({
    ...poolOptions,
    ...(process.env.MIGRATION_DATABASE_URL ? { connectionString: process.env.MIGRATION_DATABASE_URL } : {}),
    max: 1, statement_timeout: 120000, query_timeout: 125000,
  });
  const failed = [];
  try {
    for (const file of STARTUP_MIGRATIONS) {
      if (file.startsWith('seed-')) continue;
      try {
        const sql = fs.readFileSync(path.join(__dirname, 'migrations', file), 'utf-8');
        await migrationPool.query(sql);
        console.log(`[DB] Migration verified: ${file}`);
      } catch (err) {
        if (isTransientDatabaseError(err)) throw err;
        failed.push(file);
        console.error(`[DB] Migration ${file} failed:`, err.message);
      }
    }
    // Split roles: the app role may DELETE only from these lookup tables (unused
    // reference rows). Granted after migrating, since some are created by migrations.
    if (process.env.MIGRATION_DATABASE_URL) {
      const appRole = (await pool.query('SELECT current_user AS role')).rows[0].role;
      for (const table of APP_DELETABLE_TABLES) {
        const exists = (await migrationPool.query('SELECT to_regclass($1) AS t', [`public.${table}`])).rows[0].t;
        if (!exists) continue;
        const grant = (await migrationPool.query("SELECT format('GRANT DELETE ON public.%I TO %I', $1::text, $2::text) AS sql", [table, appRole])).rows[0].sql;
        await migrationPool.query(grant);
      }
    }
  } finally {
    await migrationPool.end();
  }
  // One clear, searchable line so a skipped migration is never silent.
  pool.failedMigrations = failed;
  if (failed.length) {
    console.error(JSON.stringify({
      ts: new Date().toISOString(), level: 'error', msg: 'startup migrations failed',
      count: failed.length, files: failed,
    }));
  }
  // Opt-in (audit B-04): MIGRATIONS_FAIL_FAST=true makes production refuse to
  // serve on a schema that differs from the spec. Off by default so a hosted
  // deploy (Render + Neon) never crash-loops over one failed migration; the
  // failure is still logged above as 'startup migrations failed'. The Docker
  // Compose stack turns it on explicitly.
  if (failed.length && process.env.NODE_ENV === 'production' && process.env.MIGRATIONS_FAIL_FAST === 'true') {
    throw new Error(`Startup migrations failed: ${failed.join(', ')}`);
  }
}

// Transient database startup outages should not terminate the HTTP process.
// `pool.ready` remains pending with bounded exponential backoff until Postgres
// accepts connections and the idempotent migrations have completed.
pool.ready = initializeDatabaseWithRetry({
  initialize: async () => {
    const result = await pool.query('SELECT NOW()');
    await runStartupMigrations();
    pool.isReady = true;
    console.log('Connected to PostgreSQL at:', result.rows[0].now);
    return result;
  },
  onRetry: (error, delay) => {
    pool.isReady = false;
    console.error(`[DB] PostgreSQL is unavailable (${error.code || error.message}); retrying in ${Math.round(delay / 1000)}s.`);
  },
}).catch(error => {
  console.error('[DB] Database startup failed due to a non-retryable error:', error.message);
  process.exit(1);
});

module.exports = pool;
