# Current state — this checkout (3.3/3.5, branch `backup-3.4`)

Per-checkout facts only. The **spec** (`AGENTS.md`, `docs/PRODUCT.md`,
`docs/api/openapi.yaml`) is byte-identical in every checkout; its canonical copy
lives in the 3.2 working tree — do not edit it here, run `scripts/sync-spec.sh`
to refresh. This file is the exception: it is per-repo by design and must
describe only THIS checkout. Keep it updated as state changes.

## Employee document folders - 2026-11-02

Document Repository is now an employee index; each employee's 201 file is split
into configurable subfolders on the profile's Documents tab.
- **Schema:** `server/migrations/add-employee-document-folders.sql` (startup
  migration, idempotent, applied twice on the dev DB). Adds
  `document_subfolders` (slot, name), `employee_document_folders` (one row per
  employee per slot) and `employee_documents.subfolder_slot / updated_at /
  archived_at / archived_by / archive_reason`. Existing documents were placed in
  Subfolder 1. Rename a folder with one statement:
  `UPDATE document_subfolders SET name = 'New name', updated_at = NOW() WHERE slot = 1;`
  (no code change, files do not move).
- **Storage:** private, never served statically:
  `server/uploads/documents/employees/<emp_id>/subfolder-<slot>/<unique>-<sanitised name>`
  (same git-ignored, persistent-disk root as before). Uploads are received into
  `server/uploads/documents/.incoming/`, checked (extension allow-list, 10 MB,
  leading-byte signature must match the extension, client MIME ignored) and then
  moved. Legacy flat files stay resolvable until relocated with
  `npm run migrate:documents --prefix server`, which also backfills folders for
  every employee. It never deletes; a row whose file is absent is left
  untouched and reported (the two pre-existing dev documents have no file on disk in
  this checkout).
- **Employee creation:** `employee-provisioning-service` calls
  `documentFolderService.initializeEmployeeFolders` inside the creation
  transaction (same pattern as leave balances); storage directories are
  prepared after commit and are non-fatal.
- **Roles (server-enforced, `HR_ROLES` = Super Administrator, HR Administrator):**
  index, upload, rename, archive, View Log = HR only; folder list, file list and
  download = HR or the employee for their own record. Supervisors, Payroll and
  Finance cannot open another employee's documents. This tightens the previous
  rule that let an employee upload to their own record through the API.
- **Archive, not delete:** `DELETE /api/documents/:id` is removed; the UI button
  reads "Archive" and calls `PUT /api/documents/:id/archive`. The stored file is
  kept. No unarchive UI exists (gap 6). Archived documents return 404 from
  download/view.
- **Audit:** every upload, download, view, rename and archive writes
  `document_access_log` inside the action (a logging failure fails the action);
  mutations also write `audit_trail` (`DOCUMENT_UPLOADED`, `DOCUMENT_RENAMED`,
  `DOCUMENT_ARCHIVED`). `file_path` is no longer returned to clients.
- **SQL review (static, `compliance-records/document-service.js`):** 19 query
  sites; every request value (ids, slot, search text, document type, title,
  names, reason) is a bound `$n` parameter, search wildcards are escaped, and
  sort/identifiers are fixed. Unit tests assert that `' OR 1=1 --` appears only
  in parameter arrays for the search and document-type filters. Mocked
  assertions check query construction only; nothing here was run against a
  hostile database or load-tested. Not verified: behaviour on Render's disk,
  antivirus scanning (none exists), and very large employee counts.
- **Gap changes:** gap 2 no longer lists `documents`; gap 3 no longer lists
  `documents.js` (the route has no SQL).
- **Spec drift to resolve:** `docs/api/openapi.yaml` was updated here for the
  document endpoints and three new error codes, so the canonical copy must
  receive the same change before the next `scripts/sync-spec.sh`.
  `docs/api/endpoints.md` was patched by hand for `/api/documents` because the
  generator (`scripts/build-endpoints.sh`) currently drops other sections'
  hand-written notes and the `/api/reports` section.
- **Dev data:** `server/seed-employee-documents.js` (insert-only, localhost
  databases only) adds synthetic "Sample …" files to the first three employees.

## AGENTS.md compliance audit - 2026-10-30

Full-tree static audit plus manual tracing; report and refactoring blueprint in
`docs/AUDIT-AGENTS-COMPLIANCE-2026-10-30.md`.
- **Fixed same day (owner-approved C1, C2, C3, C5, M3):** deductions/earnings
  owner-or-HR + payroll-only bulk reads; reports limited to `REPORT_ROLES` with
  supervisors pinned to their department; license reads HR-only;
  `merge-duplicate-departments.sql` and `drop-cost-centers.sql` removed from
  `STARTUP_MIGRATIONS` (manual only); WFH clock-in/out no longer return internal
  error text, and conformance check 6 catches dynamic-status leaks. Tests:
  `server/routes/authorization-routes.test.js` (fails 13/18 on pre-fix code).
- **Critical (still open, need owner decisions):** shared default password
  (`identity-service.js`); real-data dump in git (gap 1).
- **New (M12):** session JWTs carry no `department`, so seven services scope
  Department Supervisors by `department = NULL` (fail closed; supervisor views likely
  empty). Needs server-side department resolution.
- **Corrects gap 3 below:** route files now contain **no** SQL (0 `.query(` in 34
  files); remaining layering debt is SQL in `server/utils/auth-helpers.js` and
  `server/utils/wfh-attendance.js` (both `require('../db')`).
- 15 `router.delete` handlers remain (AGENTS.md §5 still says 26); 8 service
  functions hard-delete HR/reference records.
- Conformance check 6 misses `err.message` returned with a dynamic 500 status
  (`routes/attendance.js` WFH clock-in/out).
- Not verified at runtime: IDORs were established by code tracing only.

## Performance optimization for the Converge VPS - 2026-10-30

- **Owner-approved contract changes** (this checkout's `docs/api/openapi.yaml`;
  canonical copy still needs reconciliation via the spec-sync workflow):
  `GET /employees` returns a PDS summary instead of the full PDS;
  `GET /attendance` gains validated `from`/`to` (≤31 days) and a 20,000-row
  budget for date-bounded reads (open-ended reads stay at 5,000);
  new `GET /attendance/months` and `GET /payroll/summary`. All `src/` consumers
  updated (dashboards, Attendance Log, Payroll Generation, Reports).
- **Query fixes:** attendance month filters/bulk archive use date ranges instead of
  `TO_CHAR(date)`; new startup migration `add-attendance-date-index.sql`.
- **Runtime/infra:** `UV_THREADPOOL_SIZE=8`, V8 heap cap, PostgreSQL SSD/4 GB
  profile + `pg_stat_statements`, route-level code splitting, production-mode
  build guard. Four routes now return 503 + Retry-After for pool back-pressure.
- **Verified:** production-scale synthetic benchmark (424 employees, 2 years of
  attendance/payroll) before/after, Jest 63/63 suites (855 passed), Vitest 14
  files/114 tests, build, conformance 11/11 (12 skipped), browser smoke test.
  Details and numbers: `docs/PERFORMANCE-ARCHITECTURE.md`.
- **Found, not fixed:** Reports "Payroll Register — All Periods" still exceeds
  the 5,000-row payroll budget after ~8 months (needs a period selector; page now
  degrades gracefully); 140 route handlers map 503 back-pressure to 500; the local
  `.env` sets `NODE_ENV=development`, which makes local `npm run build` ship
  React's development build; Google Fonts in `index.html` is blocked by the CSP;
  `scripts/build-endpoints.sh` output has drifted from the hand-maintained
  `docs/api/endpoints.md` (regenerating would drop holiday notes), so the two new
  routes were added to `endpoints.md` by hand.

## Container deployment for Converge Cloud - 2026-10-30

- **Added (uncommitted):** `Dockerfile` (3-stage, non-root, `tini`), `.dockerignore`,
  `docker-compose.yml` (nginx proxy + app + PostgreSQL 18 + Redis 7; `backend`
  network is `internal`, only 80/443 published), `.env.production.example`,
  `scripts/deploy.sh`, `scripts/docker/{db-init,nginx,reference-data}/`, and the
  operator guide `docs/DEPLOY-CONVERGE.md`. `.gitignore` now ignores
  `.env.production`/`.env.staging`; `.gitattributes` forces LF for container files.
  This is an additional deployment target; Render/Vercel files are unchanged.
- **Verified locally (2026-10-30):** on a throwaway PostgreSQL 18.6 cluster,
  `01-init-database.sh` created a non-superuser app role and loaded
  `database/schema.sql` as that role (64 tables, all owned by it, zero user
  rows); `server/db.js` then applied every `STARTUP_MIGRATIONS` file as that role
  on first boot. `docker compose config`, `bash -n`, ShellCheck, an NGINX config
  parse (crossplane), `npm run build` and conformance (11 ok, 12 skipped) passed.
  The full stack was then built and run on Docker Desktop 29.8.1 via
  `scripts/deploy.sh` (init, deploy, redeploy, rollback, backup) with throwaway
  secrets; results are in `docs/DEPLOY-CONVERGE.md` §7. **Not verified:**
  deployment to a Converge VM, Let's Encrypt issuance, SMTP and integrations.
- **Found — startup migration not idempotent on re-run:** on the second boot,
  `add-sub-units-rename.sql` fails with `duplicate key value violates unique
  constraint "uq_sections_division_name"` (step 3 renumbers `sub_units.name` in one
  `UPDATE`, transiently colliding with the non-deferrable unique constraint once
  rows exist). It is logged and skipped by `runStartupMigrations`, so boot
  continues, but it errors on every restart in every environment. Not fixed here.
- **Gap for go-live:** no first-administrator provisioning script exists yet
  (AGENTS.md §6 step 4), and no reviewed `reference-data.sql` exists yet (step 3).

## Feature retirements and PDS-backed updates - 2026-10-23

See [HRIS Feature Retirements and Updates](FEATURE-RETIREMENTS-AND-UPDATES-2026-10-23.md)
for the recent legacy position/promotion/salary-conversion retirements, PDS-backed
Training and License Renewals, rolling holiday calendars, and announcement/case
validation changes. The report distinguishes removed workflows from retained
historical data and compatibility reads, records development verification, and
lists outstanding reconciliation and release checks. It does not establish a
production deployment or supersede unrelated historical notes below.

## Security review and documentation update - 2026-10-20

- **SQL injection scope:** static review of the user-attached
  `file_document-service.js` snapshot, not a repository-wide review or a check
  against a live database. Ten `pool.query` execution sites were examined.
  Caller-supplied values were passed in parameter arrays; the two dynamically
  assembled queries appended fixed SQL clauses only. No SQLi was identified
  within that snapshot.
- **Conceptual simulation:** a document-type value of `' OR 1=1 --` remains the
  `$2` value while the SQL retains `ed.document_type = $2`. This conclusion assumes
  PostgreSQL-compatible parameter binding by the injected pool. No payload was
  executed, no regression tests were added or run for this review, and no
  whole-system security guarantee was established.
- **HTTP availability assessment:** source/configuration inspection and tabletop
  scenarios only. No flood, slow-client, credential-stuffing or production test
  was run. After the owner requested fixes for all six reported availability
  findings, application hardening was added: shared production rate counters,
  account/resource budgets, authentication before large parsing, identity/upload/
  result limits, bounded pool/waiters/deadlines and direct-session sync exclusion
  with work/deadline caps. Deployment settings remain unverified.
- **Deployment prerequisites:** configure a private/TLS shared Redis instance and
  the separate direct database connection for CrossChex pull/manual sync. The
  Render blueprint declares the Redis secret but does not provision a service.
  Missing production Redis fails startup; runtime limiter failures return 503.
  See `.env.example` for configuration and
  `docs/SECURITY-AUDIT-2026-10-20-HTTP-RESILIENCE.md` for the threat model, limits,
  rollout prerequisites, telemetry and CI recommendations. No WAF changes or
  deployments were made; recommendations are not deployed controls.
- **Compatibility:** legacy under-limit response shapes remain intact; over-limit
  input/results now reject explicitly, rather than being silently truncated.
  Large protected JSON attachments retain their 20 MB ceiling. Existing HRDD and
  CrossChex authentication/data shapes are preserved.
- **Dependency patches:** updated HTTP/rate-limit/CSV dependencies and the
  compatible transitive proxy parser. Unrelated advisories remain in the legacy
  bcrypt installer chain, nodemailer and xlsx; these need release risk ownership.
- **Verification:** availability suite 13/13 suites and 300 tests; full backend
  suite 62/62 suites and 730 passing tests, with 20 opt-in/other tests skipped.
  JavaScript syntax and YAML/whitespace checks passed. Conformance passed with
  canonical byte-equality check 12 skipped because the canonical path is absent.
  No frontend build, live database test or deployment was performed.
- **Approved spec-sync exception:** the owner explicitly approved updating this
  checkout's `AGENTS.md` with SQLi review/simulation guardrails, then approved local
  OpenAPI/security-rule changes required by availability hardening, because the
  canonical 3.2 checkout is unavailable on this machine. The canonical copy and
  other checkouts still need reconciliation through the normal spec-sync workflow;
  this is not evidence that their copies were updated.

## Checkout

- Path: `D:\GitProjects\PCGG-HRIS-3.3\PCGG-HRIS-main\PCGG-HRIS-main`
  (git root `PCGG-HRIS-3.3/`). The checkout is nested; the outer
  `package.json`/`neon.ts` files are Neon CLI tooling only — do not add
  application dependencies there.

## 3.5 compliance — done (uncommitted, on `backup-3.4` working tree)

The 3.5 spec has now been applied to this code. All work below is **uncommitted**.

| Area | State |
|------|-------|
| Backend structure | `server/modules/<context>/` services own all ported domains; routes are thin (auth → validate → service → errors). Outbox + `domainEventBus` wired (`modules/outbox`, `modules/events`, `add-domain-outbox.sql` in `STARTUP_MIGRATIONS`) |
| Frontend pure logic | `src/modules/compensation/*`; payroll uses the ported components |
| CrossChex (§7.1) | `modules/integrations/crosschex-integration-service.js` (config, polling, webhook logging, admin ops) + `modules/attendance/punch-ingestion-service.js` (transactional ingest + outbox events + device allow-list). Webhook mounted before the global limiter with its own 256 kB parser; secret is header-only (`X-CrossChex-Secret`/`X-Api-Key`/`Bearer`), query/body placements dropped; verifier renamed `verifyCrosschexWebhook` (`verifyCrosschexSecret` kept as alias). `/unmatched` is canonical; `/unmapped` kept as alias. Env fallbacks read old names |
| `biometric_punches_raw` | `server/migrations/rename-biometric-punches-raw.sql` renames in place, adds `check_type` to the dedupe key, `vendor_record_id`, `source_conflict`; `integration_sync_state` + `crosschex_webhook_log` kept in use (payloads logged with auth headers redacted) |
| Archive/soft-delete | `server/migrations/add-archive-columns.sql` adds `archived_at`/`archived_by`/`is_archived` to `attendance`, `dtr_corrections`, `holidays`, `work_suspensions`, `employee_shifts`, `shift_change_requests`, `shift_templates`, `payroll_adjustments`, `departments`, `divisions`, `plantilla_positions` (`payroll_records` already had it). All former hard deletes are `PUT …/archive` (or `POST /api/payroll/:id/archive`); every reader of those tables filters `archived_at IS NULL`; approved `dtr_corrections` now survive rebuilds |
| Frontend API use | Every call goes through `src/utils/api.js`; new `apiBlob` covers downloads; **zero** direct `fetch(` outside `api.js`; delete buttons call `…/archive` |

Verification run 2026-10-10: Jest **37/37 suites, 278 tests**;
`node --check` clean on every touched file;
`scripts/check-conformance.sh origin/backup-3.3` **12/12 pass**.

## Remaining gaps vs the spec

1. **`database/full-backup.sql` still in history** — real employee PII + password
   hashes (commit `f4d3789`, `backup-3.3`/`backup-3.4`, pushed to the private
   GitHub remote). Until it is removed: do not open, grep, copy, restore or
   attach it; do not push it elsewhere. Removal = history rewrite + force-push
   + password rotation + access review — destructive, needs explicit owner
   approval. The live Neon database it came from holds real data — treat as
   production under AGENTS.md §6.
2. **`DELETE` routes still exist on tables outside the archive set** —
   `employees`, `licenses`, `administrative_cases`,
   `announcements`, `salary_grades`, `positions`, `deductions`/`earnings`,
   `employment_types`, `license_lookups`, `promotions`. Under §5 these are HR
   records too: archive semantics still required (add columns, convert
   endpoints, filter readers).
3. **Routes-only contexts still hold SQL** — `dtr-corrections.js`,
   `pass-slips.js`, `saln.js`, `licenses.js`,
   `announcements.js`, `administrative-cases.js`, `employees.js`,
   `employment-history.js`, `employment-types.js`, `license-lookups.js`,
   `positions.js`, `promotions.js`, `salary-grades.js`, `audit*.js`,
   `auth*.js`, `migration.js`. Spec allows this until the route is touched —
   then extract into the owning context first (Compliance & Records and
   Communications still have no context folders).
4. **`crosschex_sync_runs` not built** — spec wants the run table + advisory
   lock; the shipped `integration_sync_state` row covers single-instance
   watermark state. Rebuild/archive-reconciliation/retention-handover jobs
   remain unbuilt.
5. **No CrossChex UI** — unmatched-punch review and sync-status screens exist
   as API endpoints only (`/unmatched`, `/status`, `/devices`,
   `PUT /employees/:emp/crosschex-id`); PRODUCT.md marks the features partial.
6. **No archive-restore UI** — archived rows are invisible everywhere; an
   "archived" filter/list + unarchive action is spec-compliant but unbuilt
   (payroll has archive/unarchive APIs; other contexts have no unarchive).
7. **`.env.example`** documents the new `CROSSCHEX_*` names with the old names
   marked deprecated — remove the fallbacks after one release, together with
   the `/unmapped` aliases and `verifyCrosschexSecret`.
8. **`docs/SECURITY-AUDIT-*.md`** predates the refactor — regenerate the route
   audit against the current inventory.

## Database dumps in `database/`

- `pcgg_hris_dummy.sql` — sanitised, dev only.
- `schema.sql` — schema-only production starting point (commit `d8b42f0`);
  regenerate after the new migrations land (`add-archive-columns.sql`,
  `rename-biometric-punches-raw.sql`, `add-domain-outbox.sql`) and confirm no
  `COPY`/`INSERT` rows.
- `full-backup.sql` — real data; see gap 1.
