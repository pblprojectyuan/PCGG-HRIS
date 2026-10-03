# Verification and database safety

## Pre-production security checklist

- `server/routes/employees.js` POST `/` falls back to the shared default password `pcgg1234` (also used throughout `server/seed-*.js`). Replace with generated random temporary passwords or forced first-login reset before full-scale deployment.


- Backend syntax: `node --check server/routes/employees.js` and `node --check server/routes/organization.js`.
- Frontend build: `npm run build` at the project root.
- Backend diagnostics: from `server`, run `npm test -- --runInBand org-diagnostics.test.js`.
- PostgreSQL integration diagnostics: set `ORG_DIAGNOSTICS_DB=1` for that test command. The suite uses DATABASE_URL from the root .env, clones schema structures into a transaction-scoped diagnostic schema, uses synthetic employees, mocks authentication and email delivery, and rolls back all test data and DDL. It requires PostgreSQL 17+ and CREATE SCHEMA permission. It does not test real authentication or email delivery.
- Do not use `require('./db')` for read-only diagnostics: importing it runs startup migrations. Use a separate pg Client and a READ ONLY transaction.
- `node server/run-migration.js <filename.sql>` applies only the requested file in one transaction. It must not be used to run destructive live patches without explicit approval.
- Startup skips files whose names start with `seed-`. Run the official plantilla seed explicitly for initial provisioning; it resolves source office identifiers through department names and division/sub-unit codes. The legacy placeholder plantilla seed is historical, not an automatic assignment mechanism.
- `enforce-org-integrity.sql` is a manually applied reconciliation migration, not a startup migration. It unseats inactive employees, synchronizes seated title/grade/type/official office and occupancy, adds hierarchy safeguards, and requires PostgreSQL 17+ for the generated detached-expression update. Review the live data effects before applying.
- Cost centers are intentionally retired. PDS family, education and oath data are nested in employees.pds JSONB, not separate employee_children/employee_education tables. Sub-unit labels are stored as name plus description; display_name exposes `Sub Unit N - Description`.
