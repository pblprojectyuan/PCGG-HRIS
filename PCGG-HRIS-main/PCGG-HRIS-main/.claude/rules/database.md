---
description: Database, migrations, schema invariants and data environments (AGENTS.md §6)
paths:
  - "server/migrations/**"
  - "server/db.js"
  - "database/**"
  - "server/seed*.js"
---
# Database

- PostgreSQL 17+ (psql 18 needed for the dummy dump). One `pg.Pool` from `db.js`. DATE columns come back as `'YYYY-MM-DD'` strings and timestamps as `'YYYY-MM-DD HH:MM:SS'`; don't `new Date()` them, use `formatDate`.
- Importing `db.js` connects **and runs `STARTUP_MIGRATIONS`**. For read-only scripts/diagnostics use a separate `pg.Client` in a `READ ONLY` transaction.

## Migrations (`server/migrations/*.sql`)
- Idempotent always (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`, guarded `DO $$`) since they run on every boot.
- Names: `add-<feature>.sql`, `seed-<thing>.sql` (skipped at startup), `rollback-<feature>.sql`, `<verb>-<thing>.sql`.
- Append to `STARTUP_MIGRATIONS` in `db.js` in dependency order; prove with `node server/run-migration.js <file>` twice locally.
- Destructive migrations need a paired rollback, explicit user approval and a throwaway DB first. Destroying HR record data is a records disposal needing written NAP authority, and user approval alone is never enough.
- `enforce-org-integrity.sql` is manual, not a startup migration.

## Schema invariants
- `employees.emp_id` is the business key (users, audit_trail, attendance, payroll). Creating an employee = employees + users + leave balances + outbox event in **one transaction** (`employee-provisioning-service`).
- Org hierarchy `departments → divisions → sub_units`; official vs deployed office (`resolveDeployment()` validates).
- `plantilla_positions`: one seat per item; `occupancy_status` VACANT|FILLED; seat with `SELECT ... FOR UPDATE`; inactive employees can't hold a seat; step 1–8 (1–2 for SG 33).
- Pay comes from `salary_grades(grade, step)` via `salary_grade_id`; `employees.salary` is retired. PDS data is nested in `employees.pds` JSONB.
- HRIS is the system of record for leave (CS Form 6). Every credit change is one transaction with a `leave_credit_ledger` row and an audit entry. Leave is archived or cancelled, never deleted. CTO balances are owned by HRDD and written only by its webhook.
- Attendance punches' primary copy is CrossChex Cloud; approved DTR corrections exist only in PostgreSQL and must survive any rebuild. All other HR data has PostgreSQL as its only copy.

## Data environments
- Every dev database is DUMMY (fictional people, shared dev password). No real employee data on any dev machine or in git. Production is a separate, never-shared database built from schema + reviewed reference data.
- `server/seed*.js`, `clean-and-reseed.js` and the dummy dump are dev-only and destructive; never run against a database holding real data.
- Only `pcgg_hris_dummy.sql`, `schema.sql` and `README.md` may change under `database/`. Regenerate the dummy dump only from a database that never held real employees (`pg_dump --no-owner --no-privileges`, PostgreSQL 18).
