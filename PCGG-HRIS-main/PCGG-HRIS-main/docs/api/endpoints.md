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
| POST | `/` | bearer+HR_ROLES |
| PUT | `/bulk-archive` | bearer+HR_ROLES |
| PUT | `/:id/archive` | bearer+HR_ROLES |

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
| GET | `/me` | bearer |
| POST | `/request-reset` | public? |
| POST | `/reset-password` | public? |
| POST | `/change-password` | bearer |
| POST | `/password-change-code` | bearer |
| POST | `/verify-password-change-code` | bearer |
| GET | `/password-reset-requests` | bearer+HR_ROLES |
| POST | `/password-reset-requests/:id/review` | bearer+HR_ROLES |

Password changes require three steps: `/password-change-code` sends a code
after checking `current_password`; `/verify-password-change-code` accepts
`current_password` and the six-digit `code`, returning `verification_token`;
`/change-password` accepts `current_password`, `verification_token`,
`new_password`, and matching `confirm_password`. Raw email codes cannot be used
to change a password directly. Verification expires with the original 15-minute
challenge and is invalidated by resending a code, completing the change, or a
session-version change.

### `/api/auth`  (`server/routes/auth-mfa.js`)

| Method | Path | Auth |
|---|---|---|
| POST | `/login/mfa-verify` | public? |
| POST | `/verify-email` | public? |
| POST | `/resend-verification` | bearer |
| GET | `/mfa/setup` | bearer |
| POST | `/mfa/enable` | bearer |
| POST | `/mfa/disable` | bearer |
| GET | `/mfa/status` | bearer |

### `/api/biometric-import`  (`server/routes/biometric-import.js`)

| Method | Path | Auth |
|---|---|---|
| POST | `/upload` | bearer+HR_ROLES |
| GET | `/template` | bearer+HR_ROLES |

### `/api/deductions`  (`server/routes/deductions.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/types` | bearer |
| GET | `/types/:id` | bearer |
| POST | `/types` | bearer |
| PUT | `/types/:id` | bearer |
| DELETE | `/types/:id` | bearer |
| GET | `/employee/all` | bearer+PAYROLL_ROLES |
| GET | `/employee/:emp_id` | bearer (owner-or-HR) |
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
| GET | `/employees` | bearer+HR_ROLES |
| GET | `/employees/:emp_id/folders` | bearer |
| GET | `/employees/:emp_id/folders/:slot/documents` | bearer |
| GET | `/subfolders` | bearer |
| GET | `/` | bearer |
| GET | `/employee/:emp_id` | bearer |
| POST | `/upload` | bearer+HR_ROLES |
| GET | `/types/all` | bearer |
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
| GET | `/employee/:emp_id` | bearer (owner-or-HR) |
| POST | `/employee` | bearer |
| PUT | `/employee/:id` | bearer |
| DELETE | `/employee/:id` | bearer |

### `/api/employees`  (`server/routes/employees.js`)

| Method | Path | Auth |
|---|---|---|
| POST | `/pds-import/preview` | bearer+HR_ROLES |
| GET | `/` | bearer |
| GET | `/next-id` | bearer+HR_ROLES |
| GET | `/pds-suggestions` | bearer |
| GET | `/:id` | bearer |
| POST | `/` | bearer+HR_ROLES |
| POST | `/deploy` | bearer+HR_ROLES |
| PUT | `/:id` | bearer |
| DELETE | `/:id` | bearer+HR_ROLES |

### `/api/pds-records`  (`server/routes/pds-records.js`)

| Method | Path | Auth |
|---|---|---|
| POST | `/import` | bearer+HR_ROLES |
| GET | `/:id` | bearer+HR_ROLES |
| GET | `/employee/:empId` | bearer (owner-or-HR) |

### `/api/employment-history`  (`server/routes/employment-history.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/:emp_id` | bearer |
| POST | `/` | bearer+HR_ROLES |

### `/api/employment-actions`  (`server/routes/employment-actions.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer+HR_ROLES |
| POST | `/` | bearer+HR_ROLES |
| PUT | `/:id/checklist` | bearer+HR_ROLES |
| POST | `/:id/cancel` | bearer+HR_ROLES |

Offboarding can be scheduled for its effective date. Promotions use the 15th or
30th (February uses the 28th); the new position and salary step apply from the
next payroll period. Due actions are applied by the server worker.

### `/api/employment-types`  (`server/routes/employment-types.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| GET | `/:id` | bearer |
| POST | `/` | bearer+MANAGE_ROLES |
| PUT | `/:id` | bearer+MANAGE_ROLES |
| DELETE | `/:id` | bearer+MANAGE_ROLES |

### `/api/holidays`  (`server/routes/holidays.js`)

`GET /` defaults to the current year when no `year` or `date_from`/`date_to` is given. Rule-based Philippine holidays for the current year and the next two are generated automatically at startup and every 6 hours (`modules/attendance/holiday-calendar-sync.js`); lunar and proclamation-only holidays (Eid'l Fitr, Eid'l Adha, Chinese New Year) are entered manually.

Manual holiday writes require a real `holiday_date` (`YYYY-MM-DD`), a trimmed
nonblank `holiday_name` (maximum 200 characters), and a supported `holiday_type`:
`Regular Holiday`, `Special Non-Working Holiday`, `Special Working Holiday`, or
`Local Holiday`. Creation no longer defaults a missing type. Dates may be
historical; the UI limits date selection to the year being edited.
`description` is optional: blank/whitespace or null clears it, and omission on
update preserves it. `is_nationwide` accepts a boolean, defaults to true on
creation, and permits false for local coverage. Updates remain partial but
explicitly blank/null required fields are invalid. Invalid input returns 400;
duplicate dates return 409. Writes require Super Administrator or
HR Administrator authorization.

`POST /suspensions` requires a real `suspension_date` (`YYYY-MM-DD`), an explicit
`suspension_type` (`Weather`, `Emergency`, `Government Order`, or `Other`), and
nonblank text for both `reason` and `affected_areas`. Text is trimmed before
saving; missing, null, non-text, and whitespace-only values are rejected with
HTTP 400. Dates may be historical; the form restricts them to the year being
viewed. Existing suspension records and archiving are unchanged.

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
| GET | `/pds-eligibility/:empId` | bearer+HR_ROLES |
| GET | `/:id` | bearer+HR_ROLES |
| POST | `/` | bearer+HR_ROLES |
| PUT | `/:id` | bearer+HR_ROLES |
| DELETE | `/:id` | bearer+HR_ROLES |

`GET /api/licenses` automatically includes named PDS Section IV eligibility entries,
even when no renewal metadata has been saved. These rows have `id: null`,
`pds_linked: true`, and `status: null` (shown as "Not tracked"); they are not
assumed active or verified. Use `status=Untracked` to show only these entries.
Saving renewal details with `POST /api/licenses` and the employee's
`pds_eligibility_id` adds metadata to that entry; the list still returns it once.
Linked name, number, validity, expiry classification, date filters and ordering
use the current PDS fields, including blank validity dates. Edits to the PDS
are reflected on the next list request; the read endpoint does not create records.
Existing unlinked renewal records remain visible until HR reconciles them.
Deleting renewal metadata does not delete or hide the PDS entry.

**Renewal input validation:** New records require `emp_id`,
`pds_eligibility_id`, `issuing_authority`, `issue_date`, and a selected `status`
(`Active`, `Expired`, `Suspended`, or `Revoked`). The PDS entry supplies license
type, number, and expiry; clients cannot override those linked fields through
the renewal payload. Issuing authority and any unlinked legacy license type must
be recognized lookup choices. Existing inactive choices may be retained.

Dates must be real `YYYY-MM-DD` dates. Issue date may be in the past. Expiry is
optional for non-expiring entries; when supplied for new/changed date pairs it
must be strictly after both the Manila current date and issue date. Unchanged
historical date pairs may be kept on edits to the same source entry, but expiry
must still follow issue date. Changing the linked PDS entry revalidates dates.
Partial updates retain omitted fields; explicit blank/null required selections
are invalid. `notes` accepts string or null; empty/whitespace notes normalize to
null, explicit null clears existing notes, and omitted update notes stay intact.
Invalid selections/dates return HTTP 400 with `{ error }`.

### `/api/overtime`  (`server/routes/overtime.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
| POST | `/` | bearer |
| GET | `/payroll-pending` | bearer |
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

### `/api/positions`  (`server/routes/positions.js`)

Read-only legacy lookup used by the employee pages; position management is in `/api/plantilla`.

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer+POSITION_LIST_ROLES |

### `/api/reports`  (`server/routes/reports.js`)

| Method | Path | Auth |
|---|---|---|
| GET | `/salary-distribution` | bearer+REPORT_ROLES |
| GET | `/position-assignments` | bearer+REPORT_ROLES |
| GET | `/payroll-cost` | bearer+REPORT_ROLES |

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

Read-only overview of Learning & Development entries from employee PDS (`pds.learning_development`). Non-HR users only receive their own entries.

| Method | Path | Auth |
|---|---|---|
| GET | `/` | bearer |
