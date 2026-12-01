# Reference data for first-boot database initialization

Place **reviewed, data-only** `*.sql` files here (or point `REFERENCE_DATA_DIR` in
`.env.production` at another directory). On the very first start of an empty
database volume, `scripts/docker/db-init/01-init-database.sh` loads them in
alphabetical order, each in one transaction, as the application role, after
`database/schema.sql`. Files added later are **not** applied automatically.

Allowed content (AGENTS.md §6 "Preparing the production database", step 3):
`salary_grades`, `departments` / `divisions` / `sub_units`, `employment_types`,
`holidays`, deduction/earning types, license lookups.

**Never** put rows from tables that hold people here (`employees`, `users`,
`attendance`, `payroll_*`, `leave_*`, `saln_records`, `audit_trail`, documents,
cases, training, licenses), and never use `database/pcgg_hris_dummy.sql` or
`database/full-backup.sql`.

The official plantilla seed (`server/migrations/seed-official-plantilla.sql`)
depends on departments/divisions/sub-units and is run explicitly afterwards with
`scripts/deploy.sh seed-plantilla`.
