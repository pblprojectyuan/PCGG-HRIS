# Review: AGENTS.md compliance — full repository (architecture, code standards, security, database)

Standards and targets: `AGENTS.md` (§§1–13, the project rulebook) as the primary
standard; OWASP ASVS 5.0.0 Level 2 for authentication/personal data and WCAG 2.2 AA
where §13.1 applies them. Severity uses the requested **Critical / Moderate / Minor**
tiers; the §13.3 scale is shown alongside (Critical, High, Medium, Low, Info).

Date: 2026-10-30 · Checkout: `PCGG-HRIS-main/PCGG-HRIS-main` (branch working tree,
including uncommitted changes from this session) · Reviewer: static analysis + targeted
manual tracing (method in §6).

---

## 1. Standard extraction (what AGENTS.md requires)

| # | Area | Rule (source) | Machine-checkable? |
|---|------|---------------|--------------------|
| R1 | Spec integrity | `docs/setup/AGENTS.md`, `docs/product/PRODUCT.md`, `docs/api/openapi.yaml` byte-identical to canonical; changes need owner approval (Precedence 1) | check 12 |
| R2 | Layering | Business rules + SQL only in `server/modules/<context>/` factory services; no SQL in `server/routes/` or `server/utils/` (§2–3) | check 3 (diff) |
| R3 | DI | Modules never `require('../db')`; services are `createXService(deps)` (§3 rule 3) | check 4 |
| R4 | Ownership | Only the owning context writes its tables; `users` only via identity (§3 rule 1) | check 5 |
| R5 | Tests | Every `*-service.js` has a co-located `*.test.js` (§3 rule 4) | check 7 |
| R6 | API-first | Every capability is a JSON endpoint; frontend calls only via `src/utils/api.js` (§1, §4) | checks 1–2 |
| R7 | Errors | `{ error, code }`; never `err.message` on 5xx (§4) | check 6 |
| R8 | Contract | Route changes reflected in `openapi.yaml` (§4) | check 11 |
| R9 | Lists | Lists bounded; new lists paginated `{data,page,…}`; legacy arrays grandfathered (§4) | — |
| R10 | AuthN | `authenticate` on every route; HS256 pinned; purpose-token rejection; bcrypt 12 (§5) | check 8 |
| R11 | AuthZ | Exported role sets, not ad-hoc arrays; owner-or-HR (`canAccessEmployee`) on every employee-keyed endpoint; UI mirrors server (§5) | — |
| R12 | Input | Bound `$n` params; identifiers only from compile-time whitelists; uploads via `safeFilename`/`resolveUpload`; `esc()` in HTML (§5) | partly |
| R13 | Secrets | Env only; `.env.example` documents **every** variable; never log secrets (§5) | — |
| R14 | Retention | No hard deletes of HR records; no purge jobs; archive instead (§5 Records retention) | check 9 (diff) |
| R15 | Audit | Mutations write `audit_trail`, `UPPER_SNAKE` actions (§5) | — |
| R16 | Migrations | Idempotent; in `STARTUP_MIGRATIONS` in dependency order; `seed-*` skipped; one-off fixes `<verb>-<thing>.sql`; destructive ones need paired `rollback-*.sql` + approval (§6) | — |
| R17 | Data env | Dev DBs dummy only; seed scripts guarded by `assert-dev-database.js`; no real data in git (§6) | check 10 (diff) |
| R18 | Layout | Files in the §2 tree; no new top-level folders without updating AGENTS.md (§2) | — |
| R19 | Frontend | Plain CSS + tokens, no CSS-in-JS; reuse `Pagination`/`EmployeeSelect`/`AppModals`/`Icons`; `formatDate`; money math in `src/modules/` (§8) | — |
| R20 | Quality | WCAG 2.2 AA semantics/keyboard; ASVS L2 for personal data (§13) | partly |

---

## 2. Compliance scorecard

Legend: ✅ compliant · ⚠️ partially compliant / grandfathered debt · ❌ violation found.
"Diff-based" conformance checks pass because no **new** violations were added; this
audit checks the **whole tree**.

| Rule | Status | Evidence |
|------|--------|----------|
| R1 Spec integrity | ⚠️ | Check 12 unverifiable (canonical checkout absent). `AGENTS.md` has +94 uncommitted lines (pre-existing); `openapi.yaml` edited with owner approval this session. |
| R2 No SQL in routes | ✅ | 0 `.query(` in 34 route files (the "routes only today" note in §3 and gap 3 in CURRENT-STATE are stale). |
| R2 No SQL in utils | ❌ | Runtime utils `auth-helpers.js`, `wfh-attendance.js` run SQL and import `db.js`; 5 operator tools in `server/utils/` too. |
| R3 DI / no `db.js` in modules | ⚠️ | Direct: ✅ none. Transitive: `punch-ingestion-service.js:20` imports `utils/wfh-attendance.js`, which requires `../db`. |
| R4 Table ownership / `users` | ✅ | No `users` writes outside `modules/identity`. |
| R5 Service tests | ✅ | Every `*-service.js` has a test; backend 63/63 suites green. |
| R6 API-only frontend | ✅ | No `fetch`/`axios` outside `src/utils/api.js`. |
| R7 No `err.message` on 5xx | ✅ *(fixed M3)* | WFH clock-in/out fixed; conformance check 6 widened to catch dynamic-status leaks. |
| R8 Contract | ⚠️ | Most legacy endpoints undocumented in `openapi.yaml`; `endpoints.md` drifted from its generator. |
| R9 Bounded lists | ❌ | 20 service list queries on growing tables have no LIMIT/`boundedRows`. |
| R10 AuthN | ✅ | `authenticate`/verifier on every route (check 8); HS256 pinned at all 9 `jwt` call sites; runtime bcrypt cost 12 (seeds use 10, dev-only). |
| R11 AuthZ — role sets | ❌ | 83 literal role arrays/`requireRole('…')` sites in 39 files duplicate exported sets. |
| R11 AuthZ — record level | ⚠️ *(C1–C3 fixed)* | Deductions, earnings, licenses and reports now guarded; `GET /shifts/current/:emp_id` (low sensitivity) still open. Supervisor scoping broken in 7 services (M12). |
| R11 UI mirrors server | ✅ *(fixed C2)* | `REPORT_ROLES` equals the Sidebar "Reports" set. |
| R12 Parameter binding | ✅ | 60+ dynamic SQL fragments traced: all fixed clauses, `$n` counters or whitelisted identifiers; no request data interpolated. |
| R12 Uploads | ✅ | Disk uploads (`documents`, `dtr-corrections`, `announcements`) use `safeFilename` + containment; CSV/XLSX use `memoryStorage`. |
| R12 `esc()` | ✅ | `printTemplates.js` 53 `esc()` calls; remaining interpolations are pre-escaped fragments or numbers; `email.js` uses `escHtml` for names and encodes tokens. |
| R13 `.env.example` complete | ❌ | 4 documented CrossChex vars never read; `CROSSCHEX_LOOKBACK_HOURS` read but undocumented. |
| R13 No secret logging | ✅ | Only dev seed scripts print the dev password; no tokens/keys logged. |
| R14 No hard deletes | ❌ | 8 service functions `DELETE FROM` HR/reference records; 15 `router.delete` handlers remain (AGENTS.md says 26 — stale). |
| R15 Audit actions | ✅ | All literal audit actions are `UPPER_SNAKE`. |
| R16 Migrations | ⚠️ *(C5 fixed)* | ID-based merge and destructive drop removed from `STARTUP_MIGRATIONS`; `add-sub-units-rename.sql` still non-idempotent (M7). |
| R17 Data environments | ❌ | Real-data dump still tracked; seed guard absent; shared default password in runtime code. |
| R18 Layout | ⚠️ | Operator scripts scattered in `server/` root and `server/utils/`; orphan `src/data/db.json`. |
| R19 Frontend conventions | ⚠️ | 1,874 inline `style={{}}` objects (52 files); native `alert/confirm`; hand-rolled employee selects; `toLocaleDateString` in 9 pages. |
| R20 Accessibility | ⚠️ | Clickable `div/tr/td` (no keyboard semantics) in 13 pages. |
| Schema keys | ✅ | 58/58 tables have PKs; 88 FKs; 90/92 timestamps are `timestamptz`. 3 reference columns lack FKs (Minor). |

**Overall:** the architectural core (modules, DI, parameterised SQL, API-first,
authentication) is in good shape. Non-compliance concentrates in **record-level
authorisation**, **records retention**, **data-environment hygiene** and
**migration discipline** — the areas with the highest production impact.

---

## 3. Findings (prioritised)

| # | Tier (§13.3) | Rule | Location | Issue | Recommended fix |
|---|---|---|---|---|---|
| **C1** | **Critical** (Critical) | R11 owner-or-HR, ASVS L2 | `server/routes/deductions.js:80,90`; `server/routes/earnings.js:80,90`; `deduction-service.js:120,135`; `earning-service.js:123,138` | Any authenticated user (incl. Regular Employee) can read **every** employee's active deductions/earnings (`/employee/all`) or any single employee's (`/employee/:emp_id`). Services receive no caller. | ✅ **Fixed (§8).** §4.1 — `PAYROLL_ROLES` on `/employee/all`; `canAccessEmployee` inside the service for `/:emp_id`. |
| **C2** | **Critical** (Critical) | R11, UI mirror | `server/routes/reports.js:18,28,38,48`; `reporting-service.js:165-229` | `GET /reports/step-increment-eligibility` returns every employee's name, department and current salary to any logged-in user; other reports expose departmental pay aggregates. Sidebar shows Reports to 5 roles only. | ✅ **Fixed (§8).** §4.2 — `REPORT_ROLES` route guard; supervisors forced to own department. |
| **C3** | **Critical** (High) | R11 | `server/routes/licenses.js:25,48`; `license-service.js:265` | License list and `/:id` (PRC numbers, validity, names) readable by any user; only writes are HR-gated. UI is HR-only (`HROnlyRoute`). | ✅ **Fixed (§8).** §4.3 — `requireRole(...HR_ROLES)` on reads. |
| **C4** | **Critical** (Critical) | R17, RA 10173 | `database/full-backup.sql` (tracked, 3.36 MB) | Real employee PII and password hashes remain in the repository and its history (known gap 1). | §4.4 — owner-approved history rewrite + credential rotation. **Not executed** (requires approval). |
| **C5** | **Critical** (High) | R16 | `server/migrations/merge-duplicate-departments.sql:31-44`; `server/db.js` `STARTUP_MIGRATIONS` | One-off data fix with **hard-coded surrogate IDs** (12→1, 13→4, 17→3) runs on **every boot of every database**. On the future production DB (built from schema + reference data) IDs 12/13/17 can be different real departments → silent re-parenting of divisions, plantilla seats and employees, then `DELETE`. | ✅ **Fixed (§8).** §4.5 — remove from startup; run manually as a reviewed one-off. |
| **C6** | **Critical** (High) | §5 known deferred risk, ASVS L2 | `server/modules/identity/identity-service.js:7` | New employee accounts default to the shared password `pcgg1234`. | §4.6 — random one-time password + forced change (AGENTS §6 step 4). |
| M1 | Moderate (High) | R14 Records retention | `saln-service.js:310`, `administrative-case-service.js:363`, `document-service.js:218`, `license-service.js:477`, `announcement-service.js:218`, `salary-grade-service.js:228`, `employment-type-service.js:162`, `license-lookup-service.js:155` | Hard `DELETE` of HR records (SALN, cases, documents, licenses, announcements) and reference data. 15 `router.delete` handlers remain. | §4.7 — archive columns + `PUT /:id/archive`; readers filter `archived_at IS NULL`. |
| M2 | Moderate (High) | R17 | `server/seed*.js`, `server/clean-and-reseed.js` | Destructive seed scripts have no `assert-dev-database.js` guard (required before a production DB exists). | §4.8 — guard module, first line of every script. |
| M3 | Moderate (Medium) | R7 | `server/routes/attendance.js:76,87` | WFH clock-in/out return `err.message` with `err.status \|\| 500` — DB error text reaches clients. Conformance check 6 regex (`scripts/check-conformance.sh:77`) only matches a literal `status(500)`. | ✅ **Fixed (§8).** §4.9 — generic 500; widen check 6. |
| M4 | Moderate (Medium) | R2, R3 | `server/utils/auth-helpers.js:5,17,66`; `server/utils/wfh-attendance.js:4,65,91,104`; `punch-ingestion-service.js:20` | Runtime SQL in `utils/` bound to the global pool; a module depends on it transitively, defeating fake-pool testing. | §4.10 — move into `identity` / `attendance` services. |
| M5 | Moderate (Medium) | R9 | 20 list functions (e.g. `overtime-service.js:13`, `hrdd-integration-service.js:96`, `dtr-correction-service.js:25`, `pass-slip-service.js:12`, `document-service.js:40`) | Unbounded reads on growing tables; Payroll Generation downloads all overtime and HRDD leave records. | §4.11 — `boundedRows` + date-window filters. |
| M6 | Moderate (Medium) | R13 | `.env.example` vs `crosschex-integration-service.js:84-98` | `CROSSCHEX_SYNC_ENABLED`, `_TIMEZONE`, `_COMPANY_ID`, `_SYNC_LOOKBACK_MINUTES` documented but never read (`SYNC_ENABLED=false` does **not** stop polling); `CROSSCHEX_LOOKBACK_HOURS` read but undocumented. | §4.12. |
| M7 | Moderate (Medium) | R16 | `server/migrations/drop-cost-centers.sql` (startup), `add-sub-units-rename.sql` | Destructive `DROP TABLE … CASCADE` in startup without `rollback-*.sql`; `add-sub-units-rename.sql` fails on every boot after the first (not idempotent). | §4.5 / §4.13. |
| M8 | Moderate (Medium) | R11 role sets | 83 sites / 39 files (e.g. `routes/salary-grades.js`, `routes/deductions.js`, `modules/attendance/overtime-service.js:1-2,75`) | Literal role arrays drift from `access.js` exports (e.g. `payroll-record-service.js:3` redefines `PAYROLL_ROLES`). | §4.14. |
| M9 | Moderate (Medium) | R7 / availability | 140 hand-written 500 handlers in 35 route files | Pool back-pressure (503) reported as 500 without `Retry-After`. | §4.9 shared `sendError`. |
| M10 | Moderate (Medium) | R20 WCAG 2.2 (keyboard) | 13 pages, e.g. `ShiftManager.jsx` (11), `PlantillaList.jsx` (6), `OvertimeManager.jsx` (6) | `onClick` on `div/tr/td` without role/tabIndex/key handlers. | Use `<button>` or add `role="button"`, `tabIndex=0`, Enter/Space handlers. |
| M11 | Moderate (Medium) | §5 deferred risk | `server/package.json` `xlsx ^0.18.5` | Known unfixed CVEs (HR-only import). | Replace before production (track in §11). |
| M12 | Moderate (High) | R11 supervisor scoping | `server/utils/auth-helpers.js:52` signs `{ emp_id, role }` only; `auth.js:42` sets `req.user = decoded`; `user.department` read in `employee-directory-service.js:43`, `attendance-service.js:32`, `announcement-service.js:91`, `dtr-correction-service.js:43`, `overtime-service.js:31`, `pass-slip-service.js:30`, `shift-change-service.js:26` | Session tokens carry no `department`, so Department Supervisor queries bind `department = NULL`: fails closed (no leak) but supervisors likely see empty team lists and approval queues. Found while fixing C2 (code tracing; confirm with a supervisor login). | Resolve the department server-side as `payroll-record-service` / `reportingService.scopeFilters` do (`SELECT department FROM employees WHERE emp_id = $1`), in one shared helper; do not put it in the JWT (stale after transfers). |
| m1 | Minor (Low) | R19 | 1,874 `style={{}}` in 52 files (top: `Dashboard.jsx`, `ShiftManager.jsx` 133 each) | Inline style objects instead of plain CSS; also forces CSP `style-src 'unsafe-inline'`. | Migrate per page to `.css` classes using `index.css` tokens; then drop `'unsafe-inline'`. |
| m2 | Minor (Low) | R19 reuse | `Reports.jsx` (5), `DTRCorrection.jsx` (1) native `alert/confirm`; hand-rolled employee `<select>` in `DocumentRepository.jsx`, `LicenseManager.jsx`, `SALNManager.jsx` | Bypasses `AppModals` / `EmployeeSelect` (accessibility + consistency). | Replace with `useModal()` and `<EmployeeSelect>`. |
| m3 | Minor (Low) | R19 | `toLocaleDateString` ×16 in 9 pages | Inconsistent date display. | `formatDate` from `src/utils/api.js`. |
| m4 | Minor (Low) | R19 money math | `PayrollPreviewSection.jsx` (4 reductions), `Reports.jsx:46-52` | Money totals computed in components. | Move to `src/modules/compensation/` with Vitest tests. |
| m5 | Minor (Low) | R18 | `server/{init-tables,apply-mfa-migration,run-phase2-migration,clear-legacy-salaries}.js`; `server/utils/{create-positions-table,generate-biometric-sample,payroll-validation-setup,seed-employment-history}.js`; orphan `src/data/db.json` (0 imports) | Operator tools outside the §2 layout; `payroll-validation-setup.js:66,70` deletes attendance; dead data file. | §4.15. |
| m6 | Minor (Low) | Schema | `deduction_types.created_by`, `earning_types.created_by`, `leave_requests.approved_by`; 2 `timestamp without time zone` columns | Missing FKs / tz-naive timestamps. | `NOT VALID` FK + `VALIDATE` migration after data check. |
| m7 | Minor (Info) | R1 / docs | `AGENTS.md` §2 "the 11 checks" (12 exist), §5 "26 router.delete" (15), §3 "(routes only today)"; `CURRENT-STATE.md` gap 3; `docs/api/endpoints.md` vs `build-endpoints.sh` | Documentation drift. Spec edits need owner approval. | Update CURRENT-STATE now; batch spec corrections through the canonical copy. |
| m8 | Minor (Low) | R4 semantics | `server/routes/employees.js:218-220` | `DELETE /employees/:id` toggles active status (can re-activate). | `PUT /:id/deactivate` + `/reactivate`; keep `DELETE` as alias until clients migrate. |
| m9 | Minor (Info) | R7 | 15 services without the local `createError` helper (e.g. `deduction-service.js`, `earning-service.js`, `training-service.js`) | Inconsistent error construction. | Add helper when touched. |

---

## 4. Refactoring blueprint (code + rationale)

All snippets follow the existing patterns: factory services receiving `pool`, role
sets from `server/middleware/access.js`, `{ error, code }` responses, co-located tests.

### 4.1 C1 — Deductions/earnings record-level authorisation

```js
// server/modules/compensation/deduction-service.js
const { canAccessEmployee } = require('../../middleware/access');

// AGENTS.md §5: every employee-keyed read needs an owner-or-HR check. The
// caller is passed in so the rule lives in the service (testable with a fake pool).
async function listEmployeeDeductions(user, empId) {
  if (!(await canAccessEmployee(pool, user, empId))) throw createError('Access denied.', 403);
  const result = await pool.query(
    `SELECT ed.*, dt.name, dt.deduction_code, dt.calculation_method, dt.rate, dt.fixed_amount
     FROM employee_deductions ed
     JOIN deduction_types dt ON ed.deduction_type_id = dt.id
     WHERE ed.emp_id = $1 AND ed.status = 'Active'
     ORDER BY ed.created_at DESC LIMIT 501`,
    [empId]
  );
  return boundedRows(result.rows, 500, 'Employee deductions');
}
```

```js
// server/routes/deductions.js (same shape for earnings.js)
const { PAYROLL_ROLES } = require('../middleware/access');

// Bulk read feeds Payroll Generation only — payroll roles (AGENTS.md §5).
router.get('/employee/all', authenticate, requireRole(...PAYROLL_ROLES), async (req, res) => { /* unchanged */ });

router.get('/employee/:emp_id', authenticate, async (req, res) => {
  try {
    res.json(await deductionService.listEmployeeDeductions(req.user, req.params.emp_id));
  } catch (err) {
    if (err.status === 403) return res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
    console.error('GET /deductions/employee/:emp_id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.', code: 'INTERNAL' });
  }
});
```

```js
// deduction-service.test.js — regression for the IDOR
test('rejects a regular employee reading another employee', async () => {
  pool.query.mockResolvedValue({ rows: [] });
  await expect(service.listEmployeeDeductions({ emp_id: 'E1', role: 'Regular Employee' }, 'E2'))
    .rejects.toMatchObject({ status: 403 });
});
```

Consumers (`EmployeeDeductions.jsx`, `EmployeeEarnings.jsx`, Payroll Generation)
remain compatible: they run as payroll/HR roles or for the user's own record.

### 4.2 C2 — Reports guarded and scoped

```js
// server/middleware/access.js — one exported set, mirrored by the Sidebar entry
const REPORT_ROLES = [...PAYROLL_ROLES, 'Finance / Auditor', 'Department Supervisor'];
module.exports = { /* …existing… */ REPORT_ROLES };
```

```js
// server/routes/reports.js
const { REPORT_ROLES } = require('../middleware/access');
router.use(authenticate, requireRole(...REPORT_ROLES));   // every report, one guard

// Supervisors see their own department only (same rule as GET /employees).
const scoped = (req) => req.user.role === 'Department Supervisor'
  ? { ...req.query, department: req.user.department }
  : req.query;

router.get('/step-increment-eligibility', async (req, res) => {
  try { res.json(await reportingService.stepIncrementEligibility(scoped(req))); }
  catch (err) { /* generic 500 */ }
});
```

Document the role set and supervisor scoping on the four operations in
`openapi.yaml` (check 11).

### 4.3 C3 — License reads

```js
// server/routes/licenses.js — UI is HROnlyRoute; the server must match (AGENTS.md §5)
const { HR_ROLES } = require('../middleware/access');
router.get('/', authenticate, requireRole(...HR_ROLES), /* … */);
router.get('/:id', authenticate, requireRole(...HR_ROLES), /* … */);
```

If employees later get a "my licenses" view, add `GET /licenses/mine` scoped to
`req.user.emp_id` rather than relaxing these guards.

### 4.4 C4 — Real data in git (owner action; not executed)

Requires explicit project-owner approval (AGENTS.md §6). Outline:

```bash
# 1. Freeze pushes; mirror-clone for the rewrite
git clone --mirror <remote> hris.git && cd hris.git
# 2. Remove the file from all history
git filter-repo --path PCGG-HRIS-main/PCGG-HRIS-main/database/full-backup.sql --invert-paths
# 3. Force-push all refs; every collaborator re-clones
git push --force --mirror
# 4. Rotate: all user passwords (force reset), JWT_SECRET, DB credentials of the source DB
# 5. Record the incident and access review in docs/system/CURRENT-STATE.md
```

### 4.5 C5 / M7 — Startup migrations: only idempotent, ID-independent schema work

```js
// server/db.js — one-off data fixes are not startup migrations (AGENTS.md §6 naming:
// <verb>-<thing>.sql = one-off fix, run with run-migration.js after review).
const STARTUP_MIGRATIONS = [
  // …
  'add-org-structure.sql',
  // 'merge-duplicate-departments.sql',  REMOVED: hard-coded surrogate IDs; run manually
  //                                      once per database after verifying the pairs.
  // 'drop-cost-centers.sql',            REMOVED: destructive; already applied. Needs a
  //                                      rollback-cost-centers.sql if ever re-run.
  // …
];
```

If the merge must stay automatic, key it on **names**, never IDs, and make it a
no-op unless both rows exist with the expected names:

```sql
-- merge-duplicate-departments.sql (name-keyed, safe on any database)
FOR pair IN SELECT d.id AS dup_id, k.id AS keep_id
            FROM (VALUES ('Executive Offices','Executive Office'),
                         ('Legal Department','Legal'),
                         ('Finance and Administration Department','Finance')) AS m(dup_name, keep_name)
            JOIN departments d ON d.name = m.dup_name AND d.archived_at IS NULL
            JOIN departments k ON k.name = m.keep_name AND k.archived_at IS NULL
LOOP
  -- re-parent as today, then ARCHIVE instead of DELETE (AGENTS.md §5):
  UPDATE departments SET archived_at = NOW(), archived_by = 'MIGRATION' WHERE id = pair.dup_id;   -- fits VARCHAR(20)
END LOOP;
```

For `add-sub-units-rename.sql`, make the renumbering collision-free (two-phase
update) so it is idempotent:

```sql
-- Phase 1: move every name out of the way; Phase 2: assign final numbers.
UPDATE sub_units SET name = '__tmp_' || id WHERE name LIKE 'Sub Unit %';
WITH numbered AS (SELECT id, ROW_NUMBER() OVER (PARTITION BY department_id, division_id ORDER BY id) rn FROM sub_units)
UPDATE sub_units s SET name = 'Sub Unit ' || n.rn FROM numbered n WHERE s.id = n.id AND s.name LIKE '__tmp_%';
```

### 4.6 C6 — No shared default password

```js
// server/modules/identity/identity-service.js
const crypto = require('crypto');

// AGENTS.md §6 step 4 / §11: no shared or documented production passwords.
// When the caller supplies no password, generate a random one-time password,
// return it once to the HR caller, and force a change at first login
// (users.must_change_password via a new idempotent migration).
async function createEmployeeUser(client, { emp_id, password, role }) {
  const temporaryPassword = password ? null : crypto.randomBytes(12).toString('base64url');
  const passwordHash = await hashPassword(password || temporaryPassword, 12);
  await client.query(
    `INSERT INTO users (emp_id, password_hash, role, email_verified, must_change_password)
     VALUES ($1, $2, $3, FALSE, $4)`,
    [emp_id, passwordHash, role || 'Regular Employee', temporaryPassword !== null]
  );
  return { temporaryPassword };   // shown once by the HR UI; never logged or stored
}
```

```sql
-- server/migrations/add-user-must-change-password.sql (STARTUP_MIGRATIONS)
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
```

`authenticate` (or the login response) then routes `must_change_password` users to
`/account/security` until changed.

### 4.7 M1 — Archive instead of delete (pattern)

```sql
-- server/migrations/add-archive-columns-compliance.sql (append to STARTUP_MIGRATIONS)
-- Same column types as add-archive-columns.sql for consistency.
ALTER TABLE saln_records         ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
ALTER TABLE administrative_cases ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
                                 ADD COLUMN IF NOT EXISTS archived_by VARCHAR(20);
-- … employee_documents, employee_licenses, announcements
```

```js
// saln-service.js — archive, audit, never DELETE (AGENTS.md §5 Records retention)
async function archiveRecord(user, id) {
  const result = await pool.query(
    `UPDATE saln_records SET archived_at = NOW(), archived_by = $2
     WHERE id = $1 AND archived_at IS NULL RETURNING *`, [id, user.emp_id]);
  if (!result.rows[0]) throw createError('SALN record not found.', 404);
  await audit({ action: 'SALN_ARCHIVED', entity_id: id, performed_by: user.emp_id });
  return result.rows[0];
}
// Every reader adds: AND archived_at IS NULL
```

Route: `PUT /api/saln/:id/archive` (documented in `openapi.yaml`); keep
`DELETE /:id` as a deprecated alias that calls `archiveRecord` until the UI migrates.
Uploaded files stay on disk (they are part of the record).

### 4.8 M2 — Seed guard

```js
// server/utils/assert-dev-database.js — first statement of every seed/reset script
module.exports = function assertDevDatabase() {
  const url = new URL(process.env.DATABASE_URL || 'postgres://invalid');
  const allowed = new Set(['localhost', '127.0.0.1',
    ...(process.env.DEV_DATABASE_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean)]);
  const problems = [];
  if (process.env.NODE_ENV === 'production') problems.push('NODE_ENV=production');
  if (!allowed.has(url.hostname)) problems.push(`host ${url.hostname} not in DEV_DATABASE_HOSTS`);
  if (process.env.ALLOW_DESTRUCTIVE_SEED !== 'true') problems.push('ALLOW_DESTRUCTIVE_SEED!=true');
  if (problems.length) {
    console.error(`[seed] Refusing to run: ${problems.join('; ')}`);   // never print the URL
    process.exit(1);
  }
};
// server/seed.js (and every seed*.js, clean-and-reseed.js):
require('./utils/assert-dev-database')();
```

Document `DEV_DATABASE_HOSTS` and `ALLOW_DESTRUCTIVE_SEED` in `.env.example`.

### 4.9 M3 / M9 — One error mapper; close the check-6 gap

```js
// server/utils/http-errors.js — no SQL, no db.js (allowed in utils)
// Maps service errors to AGENTS.md §4 shapes in one place.
function sendError(res, err, label) {
  if (err.status === 503) {
    res.set('Retry-After', '5');
    return res.status(503).json({ error: 'Service temporarily unavailable. Please try again.', code: 'UNAVAILABLE' });
  }
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.message, code: err.code || codeFor(err.status) });
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.', code: 'INTERNAL' });
}
const codeFor = s => ({ 400: 'VALIDATION_FAILED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 413: 'RESOURCE_LIMIT', 429: 'RATE_LIMITED' })[s] || 'VALIDATION_FAILED';
module.exports = { sendError };

// server/routes/attendance.js — WFH clock-in/out (M3)
} catch (err) { sendError(res, err, 'POST /attendance/wfh/clock-in'); }
```

```bash
# scripts/check-conformance.sh — check 6 also catches dynamic statuses
git grep --untracked -nE "status\((500|code|status|err\.status \|\| 500)\)\.json\(\{ *error: *err(or)?\.message" -- server/
```

### 4.10 M4 — SQL out of `server/utils`

| From | To (owning context, factory + test) |
|------|-------------------------------------|
| `utils/auth-helpers.js` user lookup, `INSERT email_verification_tokens` | `modules/identity/identity-mfa-service.js` (`getSessionUser`, `issueEmailVerification`) |
| `utils/wfh-attendance.js` attendance/leave/shift queries | `modules/attendance/wfh-attendance-service.js` = `createWfhAttendanceService(pool)`; keep the pure time/policy helpers in `utils/wfh-attendance.js` without `require('../db')` |

```js
// server/modules/attendance/punch-ingestion-service.js
// before: const wfh = require('../../utils/wfh-attendance');   // pulls in db.js
function createPunchIngestionService({ pool, wfhAttendance = createWfhAttendanceService(pool) }) { /* … */ }
```

### 4.11 M5 — Bound growing lists

```js
// overtime-service.js listRequests (same pattern for the other 19)
query += ` ORDER BY o.created_at DESC LIMIT ${OVERTIME_MAX_ROWS + 1}`;   // compile-time constant
return boundedRows(result.rows, OVERTIME_MAX_ROWS, 'Overtime list');
// Payroll Generation: GET /overtime?from=&to= and GET /integrations/hrdd/leave-records?from=&to=
// with the same ≤31-day window validation used by GET /attendance.
```

### 4.12 M6 — Environment contract

Either implement the documented names in `readCrosschexConfig()` (preferred — they
are in the spec, §7.1):

```js
syncEnabled: envVar('CROSSCHEX_SYNC_ENABLED') === 'true',          // gates startPoller()
timezone: envVar('CROSSCHEX_TIMEZONE') || 'Asia/Manila',
companyId: envVar('CROSSCHEX_COMPANY_ID') || null,                 // status page only
lookbackMinutes: boundedInteger('CROSSCHEX_SYNC_LOOKBACK_MINUTES', 180, 31 * 24 * 60),
```

and treat `CROSSCHEX_LOOKBACK_HOURS` as a deprecated fallback in `RENAMED_ENV`, or
document `CROSSCHEX_LOOKBACK_HOURS` in `.env.example`. `server/index.js` should call
`startPoller()` only when `isEnabled() && syncEnabled`.

### 4.13 Migration review gate (process)

Add to the PR template / CI: every new `server/migrations/*.sql` in
`STARTUP_MIGRATIONS` must (a) run twice on a fresh DB in CI, (b) contain no literal
surrogate IDs, (c) contain no `DELETE`/`DROP` unless a `rollback-*.sql` exists.

### 4.14 M8 — Role sets

```js
// server/middleware/access.js — add the missing named sets once
const PAYROLL_VIEW_ALL_ROLES = [...PAYROLL_ROLES, 'Finance / Auditor'];
const APPROVER_ROLES = [...HR_ROLES, 'Department Supervisor'];   // overtime, pass slips, shift changes
const REPORT_ROLES = [...PAYROLL_ROLES, 'Finance / Auditor', 'Department Supervisor'];

// routes: requireRole('Super Administrator', 'HR Administrator')  →  requireRole(...HR_ROLES)
// modules: const HR_ROLES = ['Super Administrator', …]            →  require('../../middleware/access')
```

Mechanical, behaviour-preserving; verify with the existing role tests.

### 4.15 m5 — Corrected structure

```
server/
├── index.js, db.js, run-migration.js, package.json
├── seed*.js, clean-and-reseed.js            # dev-only, guarded (§4.8)
├── middleware/  routes/  modules/  migrations/  uploads/
└── utils/                                   # pure helpers only: no SQL, no db.js
    ├── email.js, mfa.js, pdsValidation.js, manila-date.js, resource-*.js, http-errors.js
    └── wfh-attendance.js                    # pure policy helpers (SQL moved, §4.10)
scripts/
├── check-conformance.sh, sync-spec.sh, build-endpoints.sh, deploy.sh, docker/
└── operator/                                # one-off/maintenance tools (moved here)
    ├── system-audit.js, init-tables.js, apply-mfa-migration.js, run-phase2-migration.js,
    ├── clear-legacy-salaries.js, create-positions-table.js, seed-employment-history.js,
    └── generate-biometric-sample.js, payroll-validation-setup.js   # guarded (§4.8)
src/data/db.json                             # delete (no imports)
```

`scripts/operator/` is inside an existing top-level folder (no new top-level folder,
§2); add it to the §2 tree in the canonical AGENTS.md with owner approval.

---

## 5. What looks good

- **Layering achieved:** 0 SQL statements in 34 route files; every service is a
  factory with a co-located test; no module imports `db.js` directly; `users` is
  written only by `modules/identity`.
- **Injection resistance:** all 60+ dynamically assembled SQL fragments trace to fixed
  clauses, `$n` counters or compile-time identifier whitelists (license lookups,
  department type ternary); no request value is interpolated.
- **Authentication hygiene:** HS256 pinned at all 9 `jwt.sign/verify` sites; purposed
  tokens rejected; runtime bcrypt cost 12; identity endpoints have 32 KiB bodies,
  shared Redis budgets and a bounded password-work gate.
- **Uploads:** containment checks on all three disk-backed upload types; parsers use
  in-memory storage with size limits.
- **Audit trail:** every literal action name is `UPPER_SNAKE`; audit writes are
  non-fatal as specified.
- **Schema:** all 58 tables have primary keys; 88 foreign keys; 90 of 92 timestamps are
  `timestamptz`; archive columns already cover attendance, payroll and org tables.
- **Frontend boundary:** no direct `fetch`/`axios` outside `src/utils/api.js`; pages are
  route-split; `esc()` used consistently in print templates.

## 6. Method and needs-manual-verification

Method: whole-tree static scripts over `git ls-files` (SQL location, `err.message`
leaks, hard deletes, `users` writes, JWT/bcrypt settings, role literals, SQL
interpolation tracing, upload handling, `esc()` coverage, audit naming, file naming,
unbounded lists, env-var cross-reference, migration idempotency/destructiveness,
schema PK/FK/timestamp coverage, frontend conventions, a11y signals), followed by
manual reading of every flagged site. `database/full-backup.sql` was **not** opened.

Needs manual verification:
- IDOR findings C1–C3 were established by code tracing, not by requests against a
  running system; confirm with an authorised test account on a synthetic database.
- Business-record classification of reference tables (salary grades, employment types,
  license lookups) for retention — confirm with PCGG's Records Officer.
- WCAG findings are heuristic (clickable non-buttons); keyboard, screen-reader, zoom and
  reflow testing is still required (§13.2).
- Whether `drop-cost-centers.sql` and `merge-duplicate-departments.sql` had owner
  approval when added; whether the merge has already run on any shared database.
- Check 12 (spec byte-equality) — the canonical checkout is not reachable here.

## 7. Suggested next steps (by impact)

1. ~~**C1–C3** authorisation fixes~~ — done (§8).
2. ~~**C5** remove the ID-based merge and the destructive drop from `STARTUP_MIGRATIONS`~~ — done (§8).
3. **M12** server-side supervisor department resolution (restores supervisor views).
4. **C6 + M2** random first passwords and the seed guard — both prerequisites for real data.
5. **C4** owner-approved history rewrite and credential rotation.
6. **M9** shared `sendError`; **M4** SQL out of utils.
7. **M1** archive conversion for SALN, cases, documents, licenses, announcements.
8. **M5/M6/M7** bounded lists, env contract, migration CI gate.
9. Minor items opportunistically when the files are touched (§3 "touching a file" rule).

## 8. Remediation applied (2026-10-30, owner-approved: C1, C2, C3, C5, M3)

| Finding | Change | Verification |
|---|---|---|
| C1 | `deduction-service.js` / `earning-service.js`: `listEmployee*(user, empId)` enforces `canAccessEmployee` (403 otherwise); routes pass `req.user` and map 403 → `{ error, code: 'FORBIDDEN' }`; `/employee/all` requires `PAYROLL_ROLES`. | Service tests (IDOR, self, supervisor same/other department); route tests with real JWT + `requireRole`. |
| C2 | `access.js` exports `REPORT_ROLES` (= Sidebar Reports set); all four report routes use it; `reportingService.scopeFilters` pins supervisors to the department on their employee record and refuses when none exists. | Service + route tests (regular employee 403; payroll org-wide; supervisor pinned to own department despite `?department=`). |
| C3 | `GET /licenses` and `GET /licenses/:id` require `HR_ROLES` (page is `HROnlyRoute`). | Route tests (regular employee and payroll officer 403; HR 200). |
| C5 | `merge-duplicate-departments.sql` and `drop-cost-centers.sql` removed from `STARTUP_MIGRATIONS` with an explanatory comment in `db.js`; both file headers now state MANUAL ONLY. Existing databases are unaffected (already applied); fresh databases no longer risk ID-based re-parenting/deletion. | Full backend suite; review of `schema.sql` (no cost-center objects). |
| M3 | WFH clock-in/out: 4xx policy messages pass through, 503 → `Retry-After`, everything else generic 500; conformance check 6 also matches `res.status(<var>).json({ error: err.message })`. | Route tests (500 hides DB text; 409 preserved); check 6 run. |

Contract: `docs/api/openapi.yaml` documents the seven affected operations and their
role sets; `docs/api/endpoints.md` auth column updated. Tests: new
`server/routes/authorization-routes.test.js` (18 tests) fails 13/18 against the
pre-fix code (mutation check) and passes 18/18 after; backend Jest 64/64 suites (880
passed, 20 opt-in skipped); frontend Vitest 14 files / 114 tests; conformance 11/11
(check 12 skipped). Not done (needs decisions): C4, C6; all Moderate/Minor items
except M3.
