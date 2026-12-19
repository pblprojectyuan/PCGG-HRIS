<!-- GENERATED FILE — do not edit.
     Source: scripts/build-endpoints.sh + docs/api/endpoints-header.md.
     Route tables are extracted from server/index.js + server/routes/. -->

# PCGG HRIS — API endpoint catalogue

Human-readable inventory of every endpoint. Companion to
[`openapi.yaml`](openapi.yaml) — that file is the contract of record for
**new or changed** endpoints (write it first); this catalogue is the answering
point for "does endpoint X exist?" and "who may call it?".

Keep both files in sync. When you add or change a route: update `openapi.yaml`
first (AGENTS.md §4), implement, then update the matching table here.
Conformance check 11 fails a change that touches routes without touching
`openapi.yaml`.

## How to read the tables

- **Path** is relative to the mount prefix in the section heading.
- **Auth** values: `bearer` = `authenticate` JWT; `bearer+<SET>` = additionally
  `requireRole(...<SET>)` (sets are defined in `server/middleware/access.js`);
  `hrddApiKey` / `crosschexSecret` = service-to-service verifiers;
  `public?` = no JWT — **only** the login/MFA/reset/verify endpoints in
  `/api/auth` and `/api/health` may be public. Anything else showing `public?`
  is a violation of AGENTS.md §4.
- Record-level endpoints (`/:id`, `/employee/:emp_id`, `/download`, `/upload`)
  additionally enforce `canAccessEmployee` or an equivalent ownership check
  inside the handler — see AGENTS.md §5 "Authorisation".

## Service-to-service and external contracts (frozen — never edit in place)

Current (3.3) → target (3.5, AGENTS.md §7.1):

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/integrations/hrdd/leave-record` | `hrddApiKey` | HRDD pushes a leave filing |
| POST | `/api/integrations/hrdd/leave-balance` | `hrddApiKey` | HRDD pushes balance changes |
| POST | `/api/integrations/hrdd/cto-balance` | `hrddApiKey` | HRDD pushes CTO balance changes |
| GET | `/api/integrations/hrdd/leave-records` | `bearer` | HRIS reads synced leave records |
| POST | `/api/integrations/crosschex/webhook` | `crosschexSecret` (shipped; accepts `?secret=`/`secret` body — drop both in the §7.1 migration) → `verifyCrosschexWebhook` | FaceDeep 3 punch push; currently mounted **after** the global limiter/parser — move per §7.1 "Mounting order" |
| GET | `/api/integrations/crosschex/status` | `bearer+HR_ROLES` | Sync health, devices, last runs |
| POST | `/api/integrations/crosschex/sync` | `bearer+HR_ROLES` | Bounded manual pull; target adds `rebuild` option |
| GET | `/api/integrations/crosschex/unmapped` | `bearer+HR_ROLES` | → `/unmatched` in 3.5 (old path kept as alias) |
| POST | `/api/integrations/crosschex/unmapped/:workno/resolve` | `bearer+HR_ROLES` | → `/unmatched/:workno/resolve` in 3.5 |

## Internal endpoints (JWT)

### `/api/administrative-cases`  (`server/routes/administrative-cases.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| GET | `/types` | bearer |
| GET | `/review-requests` | bearer |
| PUT | `/review-requests/:id` | bearer |
| GET | `/:id` | bearer |
| POST | `/` | bearer |
| PUT | `/:id` | bearer |
| DELETE | `/:id` | bearer |

### `/api/announcements`  (`server/routes/announcements.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| POST | `/:id/mark-read` | bearer |
| POST | `/` | bearer |
| PUT | `/:id` | bearer |
| DELETE | `/:id` | bearer |
| POST | `/:id/upload` | bearer |
| DELETE | `/:id/attachment/:idx` | bearer |
| GET | `/:id/download/:idx` | bearer |

### `/api/attendance`  (`server/routes/attendance.js`)

| Method | Path | Auth |
|---|---|---|
| POST | `/csv-import` | bearer+HR_ROLES |
| GET | `/` | bearer |
| GET | `/months` | bearer |
| GET | `/wfh/today` | bearer |
| POST | `/wfh/clock-in` | bearer |
| POST | `/wfh/clock-out` | bearer |
| GET | `/clock/today` | bearer |
| POST | `/clock/clock-in` | bearer |
| POST | `/clock/clock-out` | bearer |
| PUT | `/clock/records/:id` | bearer |
| POST | `/` | bearer+HR_ROLES |
| PUT | `/bulk-archive` | bearer+HR_ROLES |
| PUT | `/:id/status` | bearer+HR_ROLES |
| PUT | `/:id/archive` | bearer+HR_ROLES |

### `(no app.use mount found — check index.js)`  (`server/routes/attendance-simulation.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/today` | bearer |
| POST | `/clock-in` | bearer |
| POST | `/clock-out` | bearer |
| POST | `/reset` | bearer |
| PUT | `/sessions/:id` | bearer |

### `(no app.use mount found — check index.js)`  (`server/routes/attendance-statuses.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| POST | `/` | bearer+HR_ROLES |
| PUT | `/:id` | bearer+HR_ROLES |
| PUT | `/:id/active` | bearer+HR_ROLES |

### `/api/audit`  (`server/routes/audit.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer+HR_ROLES |
| POST | `/` | bearer+PAYROLL_ROLES |

### `/api/audit-trail`  (`server/routes/audit-trail.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer+HR_ROLES |
| GET | `/salary-grades` | bearer |
| GET | `/salary-grades/export` | bearer |

### `/api/auth`  (`server/routes/auth.js`)

| Method | Path | Auth |
|---|---|---|
| POST | `/login` | public? |
| POST | `/logout` | public? |
| GET | `/me` | bearer |
| POST | `/request-reset` | public? |
| POST | `/reset-password` | public? |
| POST | `/verify-password-change-code` | bearer |
| POST | `/change-password` | bearer |
| POST | `/password-change-code` | bearer |
| GET | `/password-reset-requests` | bearer+HR_ROLES |
| POST | `/password-reset-requests/:id/review` | bearer+HR_ROLES |
| POST | `/verify-email` | public? |
| POST | `/resend-verification` | bearer |

### `/api/biometric-import`  (`server/routes/biometric-import.js`)

| Method | Path | Auth |
|---|---|---|
| POST | `/upload` | bearer+HR_ROLES |
| GET | `/template` | bearer+HR_ROLES |

### `(no app.use mount found — check index.js)`  (`server/routes/dashboard.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/updates` | bearer+HR_ROLES |

### `/api/deductions`  (`server/routes/deductions.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/types` | bearer |
| GET | `/types/:id` | bearer |
| POST | `/types` | bearer |
| PUT | `/types/:id` | bearer |
| DELETE | `/types/:id` | bearer |
| GET | `/employee/all` | bearer+PAYROLL_ROLES |
| GET | `/employee/:emp_id` | bearer |
| POST | `/employee` | bearer |
| PUT | `/employee/:id` | bearer |
| DELETE | `/employee/:id` | bearer |
| POST | `/calculate` | bearer |

### `/api/departments`  (`server/routes/departments.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| GET | `/:id/employees` | bearer |
| GET | `/:id` | bearer |
| POST | `/` | bearer |
| PUT | `/:id` | bearer |
| PUT | `/:id/archive` | bearer |

### `/api/documents`  (`server/routes/documents.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/compliance` | bearer |
| GET | `/compliance/overdue` | bearer+HR_ROLES |
| GET | `/employees` | bearer+HR_ROLES |
| GET | `/employees/:emp_id/folders` | bearer |
| GET | `/employees/:emp_id/folders/:slot/documents` | bearer |
| GET | `/subfolders` | bearer |
| GET | `/` | bearer |
| GET | `/employee/:emp_id` | bearer |
| POST | `/upload` | bearer |
| GET | `/types/all` | bearer |
| GET | `/archive/:source/:request_id/:file_id/download` | bearer |
| GET | `/:id/download` | bearer |
| GET | `/:id/access-log` | bearer+HR_ROLES |
| GET | `/:id` | bearer |
| PUT | `/:id/archive` | bearer+HR_ROLES |
| PUT | `/:id` | bearer+HR_ROLES |

### `/api/dtr-corrections`  (`server/routes/dtr-corrections.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| POST | `/` | bearer |
| POST | `/:id/upload` | bearer |
| PUT | `/:id/approve` | bearer |
| GET | `/:id/document` | bearer |

### `/api/earnings`  (`server/routes/earnings.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/types` | bearer |
| GET | `/types/:id` | bearer |
| POST | `/types` | bearer |
| PUT | `/types/:id` | bearer |
| DELETE | `/types/:id` | bearer |
| GET | `/employee/all` | bearer+PAYROLL_ROLES |
| GET | `/employee/:emp_id` | bearer |
| POST | `/employee` | bearer |
| PUT | `/employee/:id` | bearer |
| DELETE | `/employee/:id` | bearer |

### `/api/employees`  (`server/routes/employees.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| GET | `/next-id` | bearer+HR_ROLES |
| GET | `/pds-suggestions` | bearer |
| POST | `/pds-import/preview` | bearer+HR_ROLES |
| GET | `/:id` | bearer |
| POST | `/` | bearer+HR_ROLES |
| POST | `/deploy` | bearer+HR_ROLES |
| PATCH | `/:id/contact` | bearer |
| PUT | `/:id` | bearer |
| DELETE | `/:id` | bearer+HR_ROLES |

### `(no app.use mount found — check index.js)`  (`server/routes/employment-actions.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer+HR_ROLES |
| POST | `/` | bearer+HR_ROLES |
| PUT | `/:id/checklist` | bearer+HR_ROLES |
| POST | `/:id/cancel` | bearer+HR_ROLES |

### `/api/employment-history`  (`server/routes/employment-history.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/:emp_id` | bearer |
| POST | `/` | bearer+HR_ROLES |

### `/api/employment-types`  (`server/routes/employment-types.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| GET | `/:id` | bearer |
| POST | `/` | bearer+MANAGE_ROLES |
| PUT | `/:id` | bearer+MANAGE_ROLES |
| DELETE | `/:id` | bearer+MANAGE_ROLES |

### `/api/holidays`  (`server/routes/holidays.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| GET | `/suspensions` | bearer |
| GET | `/check/:date` | bearer |
| POST | `/` | bearer |
| POST | `/suspensions` | bearer |
| PUT | `/suspensions/:id/archive` | bearer |
| PUT | `/:id` | bearer |
| PUT | `/:id/archive` | bearer |

### `(no app.use mount found — check index.js)`  (`server/routes/integrations-crosschex.js`)

| Method | Path | Auth |
|---|---|---|
| POST | `/sync` | bearer+HR_ROLES |
| GET | `/status` | bearer+HR_ROLES |

### `/api/integrations/hrdd`  (`server/routes/integrations-hrdd.js`)

| Method | Path | Auth |
|---|---|---|
| POST | `/leave-balance` | hrddApiKey |
| POST | `/cto-balance` | hrddApiKey |
| POST | `/leave-record` | hrddApiKey |
| GET | `/leave-records` | bearer |

### `/api/internal-reports`  (`server/routes/internal-reports.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/subjects` | bearer |
| GET | `/review` | bearer |
| GET | `/` | bearer |
| POST | `/` | bearer |
| PUT | `/:id/review` | bearer |

### `(no app.use mount found — check index.js)`  (`server/routes/leave.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/policy` | bearer |
| GET | `/summary` | bearer |
| GET | `/ledger` | bearer |
| POST | `/validate` | bearer |
| GET | `/payroll-records` | bearer+PAYROLL_ROLES |
| GET | `/` | bearer |
| POST | `/` | bearer |
| GET | `/:id` | bearer |
| POST | `/:id/documents` | bearer |
| GET | `/:id/documents/:documentId` | bearer |
| PUT | `/:id/review` | bearer+HR_ROLES |
| PUT | `/:id/cancel` | bearer |

### `/api/license-types` and `/api/issuing-authorities`  (`server/routes/license-lookups.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| POST | `/` | bearer+MANAGE_ROLES |
| PUT | `/:id` | bearer+MANAGE_ROLES |
| DELETE | `/:id` | bearer+MANAGE_ROLES |

### `/api/licenses`  (`server/routes/licenses.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer+HR_ROLES |
| GET | `/pds-eligibility/:empId` | bearer |
| GET | `/review-requests` | bearer+HR_ROLES |
| PUT | `/review-requests/:id` | bearer |
| GET | `/:id` | bearer+HR_ROLES |
| POST | `/` | bearer |
| PUT | `/:id` | bearer |
| DELETE | `/:id` | bearer |

### `(no app.use mount found — check index.js)`  (`server/routes/notifications.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/unread-count` | bearer |
| GET | `/` | bearer |
| PUT | `/read-all` | bearer |
| POST | `/broadcast` | bearer+HR_ROLES |
| PUT | `/:id/read` | bearer |
| PUT | `/:id/unread` | bearer |
| PUT | `/:id/dismiss` | bearer |

### `/api/overtime`  (`server/routes/overtime.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| POST | `/` | bearer |
| GET | `/payroll-pending` | bearer |
| GET | `/:id/memo` | bearer |
| PUT | `/:id/approve` | bearer |
| PUT | `/:id/actual-hours` | bearer |

### `/api/pass-slips`  (`server/routes/pass-slips.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| POST | `/` | bearer |
| PUT | `/:id/approve` | bearer |

### `/api/payroll`  (`server/routes/payroll.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/mine` | bearer |
| GET | `/` | bearer |
| GET | `/summary` | bearer |
| GET | `/archived` | bearer+PAYROLL_ROLES |
| GET | `/:id` | bearer |
| POST | `/` | bearer+PAYROLL_ROLES |
| POST | `/archive-period` | bearer+PAYROLL_ROLES |
| POST | `/batch-by-type` | bearer+PAYROLL_ROLES |
| PUT | `/:id` | bearer+PAYROLL_ROLES |
| POST | `/:id/archive` | bearer+PAYROLL_ROLES |
| POST | `/:id/unarchive` | bearer |

### `/api/payroll-adjustments`  (`server/routes/payroll-adjustments.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer+HR_ROLES |
| POST | `/` | bearer+HR_ROLES |
| PUT | `/:id` | bearer+HR_ROLES |
| PUT | `/:id/archive` | bearer+HR_ROLES |

### `/api/pds-records`  (`server/routes/pds-records.js`)

| Method | Path | Auth |
|---|---|---|
| POST | `/import` | bearer+HR_ROLES |
| GET | `/employee/:empId` | bearer |
| GET | `/:id/source.xlsx` | bearer |
| GET | `/:id` | bearer |

### `/api/positions`  (`server/routes/positions.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer+POSITION_LIST_ROLES |

### `(no app.use mount found — check index.js)`  (`server/routes/profile-photo.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| GET | `/image` | bearer |
| PUT | `/` | bearer |

### `/api/salary-grades`  (`server/routes/salary-grades.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| GET | `/export` | bearer |
| GET | `/by-grade/:grade` | bearer |
| GET | `/positions/:gradeId` | bearer |
| GET | `/:id` | bearer |
| PUT | `/:id` | bearer |
| DELETE | `/:id` | bearer |
| POST | `/import` | bearer |

### `/api/saln`  (`server/routes/saln.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| GET | `/compliance/:year` | bearer |
| GET | `/:id` | bearer |
| POST | `/` | bearer |
| PUT | `/:id` | bearer |
| DELETE | `/:id` | bearer |

### `/api/shift-changes`  (`server/routes/shift-changes.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| POST | `/` | bearer |
| PUT | `/:id/approve` | bearer |

### `/api/shifts`  (`server/routes/shifts.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/templates` | bearer |
| POST | `/templates` | bearer+ADMIN_ROLES |
| PUT | `/templates/:id` | bearer+ADMIN_ROLES |
| PUT | `/templates/:id/archive` | bearer+ADMIN_ROLES |
| GET | `/assignments` | bearer |
| POST | `/assignments` | bearer+ADMIN_ROLES |
| PUT | `/assignments/:id` | bearer+ADMIN_ROLES |
| PUT | `/assignments/:id/archive` | bearer+ADMIN_ROLES |
| GET | `/unassigned` | bearer+ADMIN_ROLES |
| POST | `/assignments/batch` | bearer+ADMIN_ROLES |
| GET | `/calendar` | bearer+ADMIN_ROLES |
| GET | `/current/:emp_id` | bearer |

### `/api/tax-distributions`  (`server/routes/tax-distributions.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/settings` | bearer |
| GET | `/` | bearer |
| GET | `/:id` | bearer |
| POST | `/` | bearer |
| PUT | `/:id` | bearer |
| DELETE | `/:id` | bearer |
| POST | `/settings/:id` | bearer |
| PUT | `/settings/:id` | bearer |
| POST | `/calculate` | bearer |

### `/api/training`  (`server/routes/training.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |

