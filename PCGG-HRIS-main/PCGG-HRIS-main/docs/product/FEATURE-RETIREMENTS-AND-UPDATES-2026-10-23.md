# HRIS Feature Retirements and Updates

**Document date:** 23 October 2026  
**Scope:** The recent legacy-module cleanup, PDS-backed overviews, calendar automation, and validation improvements in this checkout.  
**Status:** Implemented in the local working tree and exercised in development. This is not a production deployment record or a guarantee that every application feature has been regression-tested.

## 1. Executive summary

The main objective was to remove duplicate, legacy management workflows while
preserving employee information and making the existing Plantilla and PDS modules
the appropriate sources of truth.

| Feature | Change | Reason |
|---|---|---|
| Positions Manager | Management screen and write operations retired; compatibility lookup retained | Plantilla now owns active position management. Removing every legacy dependency immediately would break existing consumers. |
| Promotion Tracks | Management screen and its backend retired | It depended on the legacy positions/promotion structure rather than the current Plantilla workflow. |
| Salary Grade Migration | Feature, migration/rollback APIs, dedicated utilities, and obsolete notification retired | It converted employees to the old position structure and could conflict with Plantilla-based assignments. |
| Training Promotion Assessment | Tab and legacy requirements APIs retired | It assessed requirements against legacy positions and duplicated responsibilities outside the current model. |
| Separate Training Add/Verify workflow | Retired from the active Training page | Maintaining another editable training register would conflict with PDS as the chosen source of truth. |
| Training & Development | Converted to a read-only PDS Learning & Development overview | HR needs consolidated visibility without entering the same training twice. |
| Holidays & Suspensions | Added rolling holiday generation, year-specific views, and validated holiday/suspension forms | Annual calendars should continue beyond a fixed set of years without mixing records; manual additions need complete, valid inputs. |
| Announcements | Added required choices and date validation | Invalid date sequences and incomplete selections were being accepted. |
| Administrative Cases | Added validation, reusable case types, aligned filters, and safer numbering | Incomplete cases, repeated type names, and case-number collisions needed to be prevented. |
| License Renewals | Automatically includes PDS eligibility entries; keeps optional renewal metadata | PDS entries should appear without duplicate manual entry, while renewal-specific information still needs storage. |
| SALN Management and Audit Trail | Reviewed and retained; no functional redesign in this change set | They serve active compliance and traceability needs rather than the retired management workflows. |

**Important:** Retiring a feature does not mean deleting its historical records.
The cleanup did not drop legacy HR tables as a way of removing the screens.

## 2. What was retired and why

### 2.1 Positions Manager

**Retired**

- The dedicated Positions Manager page and its application/sidebar navigation.
- Legacy position-management create, update, and delete operations.
- Helpers and management-only code associated with those operations.

**Reason**

Plantilla is the active position-management module. Keeping a second management
screen would allow HR to maintain conflicting position structures.

**Intentionally retained**

- Authenticated, role-protected `GET /api/positions` for compatibility.
- The existing `positions` table, employee references, and read/fallback behavior
  still needed by active consumers.
- The salary-grade position lookup at
  `GET /api/salary-grades/positions/:gradeId`.
- Plantilla management and its employee assignments.

This is a management retirement, not a completed removal of every legacy
position reference. A future table-removal project must first replace those
remaining readers and review foreign keys.

### 2.2 Promotion Tracks

**Retired**

- The Promotion Tracks page, navigation, and frontend routing.
- Its promotion-management routes, service, and dedicated tests.
- Management-only references in shared application code and documentation.

**Reason**

The feature was tied to the old positions and promotion-track structure. It was
not the current Plantilla management workflow.

Historical promotion-related records were retained. No replacement automated
promotion-decision engine was introduced.

### 2.3 Salary Grade Migration and related utilities

**Retired**

- The Salary Grade Migration status/management page.
- The `/api/migration` feature routes, including the legacy migration and
  rollback capability.
- Dedicated salary-conversion scripts, readiness checking, and rollback-report
  utilities.
- The obsolete migration-related "What's New" notification and its styling.

**Reason**

This was a one-time conversion into the old position/salary-grade assignment
structure, not an ongoing Plantilla feature. Leaving it available risked
reintroducing legacy assignments or running an inappropriate rollback.

**Not retired**

- Salary Grade management and the salary information still used by active
  payroll and employee workflows.
- Generic schema migration tooling, including
  [run-migration.js](../../server/run-migration.js).
- Historical migration SQL, records, and audit history.

The retired business conversion must not be confused with the schema migrations
that the application still needs to start and evolve safely.

### 2.4 Training Promotion Assessment and the separate training workflow

**Retired**

- The Promotion Assessment tab.
- The training promotion-requirements endpoints and their legacy dependencies.
- Separate Add Training and Verify Training actions in the active Training page.
- Training write endpoints; the active Training API is now read-only.

**Reason**

Promotion Assessment depended on legacy positions and promotion requirements.
The independent training register also duplicated information already held in
PDS Learning & Development.

The replacement is a PDS-backed overview, not two-way synchronization.
The old `training_records` data was retained rather than deleted.

## 3. What was updated and why

### 3.1 Training & Development: PDS-backed overview

**Current behavior**

- Reads `employees.pds.learning_development`, corresponding to PDS Section VI.
- Searches training title, provider, employee information, and certificate number
  when that optional metadata exists.
- Supports employee, department, L&D type, and date-range filtering, sorting,
  and summary information.
- Date-range filtering uses overlap with the training period.
- Links entries to the employee's PDS for editing.
- Does not label an entry "Verified" merely because it is present in PDS.

Super Administrators, HR Administrators, and Payroll Officers can view the
cross-employee overview. Other users are scoped to their own entries by the
backend; changing an employee filter does not bypass that scope.

**Reason**

This provides HR-wide visibility with one authoritative record instead of
maintaining competing training registers.

**Transition and data quality**

- The development reconciliation copied six standalone training records,
  totaling 142 hours, into PDS L&D.
- The pre-existing PDS training entry was retained.
- Source identifiers and available certificate numbers were preserved.
- A repeated reconciliation dry-run found no additional entries to copy.
- The one-off reconciliation is not an automatic startup migration. Another
  database requires its own inventory, matching, and verification before
  switching to the PDS-only overview.

**Required follow-up:** Some copied training start dates were inferred from
completion dates and hours using an eight-hour-day assumption. These are not
independently confirmed attendance dates. HR should verify and correct them in
PDS against supporting records.

The standard PDS workflow does not replace an evidence-backed certificate
verification register. Preserved certificate metadata is not proof of
verification, and the standard PDS form does not provide the old register's
complete verification/certificate-number workflow.

### 3.2 Holidays & Suspensions: rolling annual calendar

**Current behavior**

- Generates a baseline Philippine holiday calendar for the current Manila year
  and the next two years.
- Runs after database startup initialization and every six hours while the
  backend is running.
- Advances the rolling window as years change; there is no hardcoded 2028 cutoff.
- Uses fixed-date rules, Gregorian Easter calculations, and the last Monday of
  August for the applicable baseline holidays.
- Marks generated holidays with an `Auto` indicator.
- Preserves existing manual records and does not overwrite HR changes or
  recreate recognized archived generated holidays.
- Uses year-specific holiday and suspension views and constrains the UI date
  pickers to the year being edited.
- The holiday list defaults to the current Manila year when no year or explicit
  date range is supplied. Explicit API date ranges can intentionally span years.

For example, the normal window is 2026-2028 during 2026 and becomes 2027-2029
during 2027. It continues advancing in later years; the system does not populate
an infinite calendar in advance.

**Reason**

HR should not have to rebuild the predictable calendar every January, and a
holiday should not appear in another year's normal calendar view.

**Manual holiday form**

- Corrected field spacing and the stretched Nationwide checkbox; labels are
  associated with their controls and validation errors appear beside each field.
- New forms start with an empty date and a holiday-type placeholder so HR must
  supply the date, name, and type rather than silently accept defaults.
- The date must be a real calendar date within the year being edited in the UI.
  Historical dates remain allowed; holidays do not have a future-only rule.
- The name is trimmed, cannot be blank/whitespace, and has a 200-character limit.
- The type must be one of Regular Holiday, Special Non-Working Holiday,
  Special Working Holiday, or Local Holiday.
- Description is optional. Blank/whitespace descriptions are stored as null;
  editing can clear a description, while an omitted API field preserves it.
- Nationwide defaults to checked but may be unchecked for local coverage.
  It is not a required-to-check confirmation.
- Required fields and supported types are also validated by the API, returning
  HTTP 400 for invalid input. Duplicate dates retain their HTTP 409 response.
- Automatic generation is unchanged by this form update. No additional database
  migration is required for these validations.

**Work-suspension form**

- Applies the same aligned field spacing and accessible inline validation.
- Requires Date, an explicitly selected Type, Reason, and Affected Areas.
  Reason and Affected Areas are required by HR's confirmed policy, not optional
  descriptions.
- Uses the supported types Weather, Emergency, Government Order, and Other;
  new forms no longer silently default to Weather.
- Rejects missing, null, non-text, or whitespace-only Reason/Affected Areas;
  valid text is trimmed before saving.
- Requires a real calendar date within the selected year in the UI. Historical
  dates are still permitted; no future-only rule was added.
- Mirrors these checks in the API with HTTP 400 responses before inserts.
  Existing records and archiving are preserved; no migration is required.

**Limits and HR responsibilities**

- This is rule-based generation, not a live government-proclamation feed.
- Eid holidays, Chinese New Year, local holidays, one-off declarations, and
  proclamation-dependent changes still require authoritative review and manual
  maintenance.
- Even baseline dates/classifications must be checked against the official
  proclamation for the year, including moved dates and changed classifications.
- Work suspensions remain manually entered; the application does not predict or
  automatically announce them.
- The UI year selector exposes a rolling five-year window: current year minus
  two through current year plus two. Older records are not deleted when they
  leave this selector; authorized API year queries can still retrieve them.
- The backend must be running for scheduled generation. After a rollover,
  allow the next scheduled run or restart; refresh an already-open browser page
  to pick up the new view/data.

### 3.3 Announcements: selections and date validation

**Current behavior**

- Requires a recognized Type, Priority, and Target Audience.
- Requires a department when the audience is Department.
- Rejects malformed/nonexistent calendar dates.
- Rejects newly entered or changed effective/expiry dates earlier than today.
- Rejects expiry earlier than the effective date.
- Applies validation in both the frontend and backend, using Philippine dates
  for the today comparison.

**Reason**

An announcement should not accept an invalid combination such as a 2026
effective date with a 2025 expiry date, or missing dropdown selections.

**Exact policy**

- Today is allowed; the rule is "today or later," not strictly tomorrow onward.
- Equal effective and expiry dates are allowed.
- The dates are optional; when supplied, they must pass validation.
- An unchanged historical date can be retained during editing, but a supplied
  effective/expiry pair must still be in the correct order.
- Validation does not automatically rewrite historical announcements or
  inconsistent dates mentioned inside their free-text content.
- These changes are input validation, not a new publication scheduler.

### 3.4 Administrative Cases: input, type reuse, filters, and numbering

**New-case validation**

| Field | Implemented rule |
|---|---|
| Employee | Must be selected and must exist in the database. |
| Case type | Required; normalized name, maximum 100 characters. Reuse an existing type ID or create a new type. |
| Severity | Must be Minor, Moderate, Serious, or Grave. |
| Description | Must contain non-whitespace text. |
| Status | Must be a recognized status: Under Investigation, Hearing Scheduled, Hearing Completed, Resolved, Closed, or Dismissed. |
| Filed date | Required valid date, today or later using the Manila calendar date. |

Case types use the new `administrative_case_types` lookup and
`administrative_cases.case_type_id`. Name matching is case-insensitive with
whitespace normalization. Existing case-type text is preserved for compatibility,
and existing cases were backfilled with matching IDs.

The new-case future-date rule applies to the filing date, not a newly introduced
incident-date field. Historical cases remain editable; do not assume the same
today-or-later restriction applies to all edit operations.

**Other improvements**

- Filter labels, widths, and control heights were aligned. The layout wraps on
  narrow screens rather than forcing all controls onto one line.
- Case numbers now follow the highest currently recorded matching number for
  the current Manila year instead of using the row count.
- A case-number unique-key collision is retried with a fresh number, up to five
  attempts, rather than immediately failing the normal create flow.

**Reason**

These changes reduce incomplete records, inconsistent type labels, and the
duplicate-number failure encountered after earlier record deletion.

### 3.5 License Renewals: automatic PDS visibility with optional metadata

**Current behavior**

- Named PDS Section IV eligibility entries with stable IDs appear automatically,
  even if no `employee_licenses` renewal record exists.
- The page reads current PDS eligibility name, license number, and validity date.
  Users do not need to add a second copy just to make the entry visible.
- PDS-only entries have no persisted renewal ID or recorded renewal status.
  They display "Not tracked" and offer **Add Renewal Details**.
- HR can add authority, actual issue date, status, and notes while existing
  document metadata remains supported by the renewal service.
- A saved renewal is joined to the PDS entry using both employee and eligibility
  ID, so the linked entry appears once.
- Linked name, number, and validity are edited in PDS, not independently in the
  renewal form.
- Lists and expiry filtering use the current PDS validity, including when it is
  cleared. They do not fall back to an obsolete saved expiry for a valid link.
- Existing unlinked renewal records remain visible and are labeled accordingly.
- A PDS entry referenced by a renewal cannot be removed until that renewal is
  unlinked. Duplicate renewal links are rejected with a conflict response.
- Deleting renewal metadata does not delete the underlying PDS entry; it remains
  visible as a PDS-only entry.

**Reason**

The first integration only allowed manual linking to existing renewal records,
which left PDS-only entries invisible. The follow-up corrected the list to
include the PDS source directly.

Automatic visibility is not the same as guessing a match between an older
unlinked renewal and a PDS row. HR must still reconcile those older records.
Reads do not create renewal rows or invent authority, issue date, or status.

**Renewal form validation added on 23 October 2026**

| Field | Rule |
|---|---|
| Employee | Required for a new renewal, must exist, and cannot be changed on an existing renewal. |
| PDS eligibility | Required for new renewal details; must belong to the selected employee. Existing unlinked legacy records retain their compatibility edit/unlink workflow. |
| License type | Derived from the selected PDS entry when linked. Otherwise a recognized dropdown type is required. |
| Issuing authority | Required recognized dropdown choice. An existing inactive choice can be retained, but cannot be newly assigned to another record. |
| Issue date | Required valid calendar date; a past issue date is allowed. No today-or-later restriction is imposed on this field. |
| Expiration date | Optional for non-expiring entries. When supplied on a new record, or when dates change, it must be strictly after today in Manila and strictly after the issue date. |
| Status | Required recognized dropdown choice; new forms start with no status selected rather than assuming Active. |
| Notes | Optional. Omitted notes on creation, null, empty text, and whitespace-only text are stored as null. Explicitly clearing existing notes also saves null; omitting the field on an update preserves the current note. |

The non-expiring and historical-date exceptions were explicitly chosen during
the validation follow-up. Existing unchanged historical date pairs can be
retained when editing metadata; this does not allow an expiry on/before the
issue date. Changing the date pair or linking to a different PDS entry
revalidates the future-expiry rule. A blank validity date still does not certify
that an entry is legally non-expiring.

For linked entries, expiry validation uses the PDS validity rather than a
caller-supplied replacement date. Correct an invalid validity date in PDS.
Validation runs in both the form and API; lookup-load failures are shown
explicitly instead of being treated as an empty successful list. No schema
migration or historical-data rewrite was needed for these input rules.

**Meaning of labels**

- **Not tracked:** no separate renewal details have been saved; the PDS entry
  itself is connected and visible.
- **No validity date:** no expiry date is supplied; this does not prove a license
  is active indefinitely.
- **Expiry badge:** date classification, separate from HR-recorded status.
  Expired means before today; Expiring Soon is 0-30 days away; Due Soon is
  31-90 days away; Active is more than 90 days away.
- **Suspended/Revoked:** recorded renewal statuses, not inferred from PDS.
- Presence in PDS is not a certificate-verification or authenticity decision.

The eligibility-choice endpoint and renewal writes require Super Administrator
or HR Administrator. The UI now mirrors those write permissions. This work did
not redesign the application's existing authenticated license-read scope.

**Keep the two PDS areas distinct**

| Information | Authoritative PDS area | Overview |
|---|---|---|
| Civil service eligibility / professional license details | Section IV: `pds.eligibility` | License Renewals |
| Training, seminars, L&D interventions, and related training-certificate metadata | Section VI: `pds.learning_development` | Training & Development |

Training certificates are not automatically converted into professional licenses.
No two-way synchronization between these two PDS areas was introduced.

### 3.6 Supporting employee/PDS changes

- New and existing eligibility entries receive stable IDs so renewal links do
  not depend on mutable names or array positions.
- Employee PDS updates protect eligibility entries referenced by renewal records.
- Employee details support `?tab=pds` links from both overview pages.
- Shared date helpers support the Manila-based announcement and case validation.

These changes support the requested PDS integration; they are not a redesign
of Plantilla, employee deployment, payroll, or organizational hierarchy.

## 4. What was retained or only reviewed

| Area | Decision and clarification |
|---|---|
| Plantilla | Remains the active position-management workflow. It was not retired or intentionally redesigned in this cleanup. |
| Departments, divisions, and sub-units | Preserved; removing legacy management screens was not an organizational restructuring. |
| Employee records and PDS | Preserved, with the targeted linkage/deep-link changes described above. |
| Salary Grades and payroll | Retained. Retiring Salary Grade Migration did not retire salary tables, payroll calculations, or active compensation workflows. |
| SALN Management | Retained as an annual assets/liabilities/net-worth disclosure and HR compliance/review register. No direct payroll/accounting/Finance posting integration was found or added. Financial subject matter does not make it an accounting ledger. |
| Audit Trail | Retained because it records activity across active modules. The existence of historical salary/position events is not a reason to remove the audit feature. |
| Generic database migration runner | Retained for active schema upgrades. |
| Historical tables and audit records | Retained; UI/API retirement is not authorization for record disposal. |

Audit Trail was reviewed, not redesigned. The general UI loads the default latest
100 `audit_trail` records and paginates that loaded set; a separate legacy
`audit_logs` store also exists. This work did not consolidate those stores or
prove complete, immutable coverage of every system action.

## 5. Database and API impact

### Additive schema migrations

| Migration | Purpose |
|---|---|
| [add-holiday-auto-calendar.sql](../../server/migrations/add-holiday-auto-calendar.sql) | Adds holiday generation metadata and an index; retains existing holidays. |
| [add-administrative-case-types.sql](../../server/migrations/add-administrative-case-types.sql) | Creates the reusable case-type lookup, adds the case-type reference, and backfills missing links. |
| [link-licenses-to-pds-eligibility.sql](../../server/migrations/link-licenses-to-pds-eligibility.sql) | Adds the renewal/PDS reference, assigns missing eligibility IDs, and prevents duplicate employee/eligibility links. |

These migrations are registered in [db.js](../../server/db.js). The case-type and
license/PDS migrations were applied twice successfully in development to check
idempotence. Existing licenses were not automatically matched during migration.
PDS JSON entries cannot have a normal relational foreign key, so the application
validates link targets and guards PDS entry removal.

On another approved development/staging database, apply the relevant migrations
before exercising the changed services. From the application root:

```powershell
node .\server\run-migration.js add-holiday-auto-calendar.sql
node .\server\run-migration.js add-administrative-case-types.sql
node .\server\run-migration.js link-licenses-to-pds-eligibility.sql
```

Confirm the database target and backup/change-control requirements first.
Do not run seed/reset scripts or the retired salary-conversion workflow as a
substitute for applying these additive migrations.

### Contract changes

- Legacy promotion-management and Salary Grade Migration endpoints are retired.
- `GET /api/positions` remains a compatibility lookup; its management writes
  are no longer supported.
- `GET /api/training` reads PDS L&D. Training writes and promotion-assessment
  endpoints are no longer supported.
- `GET /api/administrative-cases/types` supplies the reusable case types.
- `GET /api/licenses` includes both saved renewals and PDS-only entries.
  Consumers must handle `id: null` and `status: null` on PDS-only rows.
- `GET /api/licenses/pds-eligibility/:empId` supplies eligibility choices for HR.
- New renewal metadata is posted with employee and PDS eligibility ID; updates
  to a saved renewal still use its persisted ID.
- Manual holiday creation now requires an explicit supported `holiday_type`
  instead of defaulting a missing type to Regular Holiday. Holiday updates
  remain partial, but explicitly empty required fields are rejected.
- Work-suspension creation requires a recognized type plus nonblank `reason`
  and `affected_areas`; clients that previously omitted those text fields must
  now provide them.

External clients must stop calling retired endpoints and must not send a
PDS-only row to an update/delete URL with a null ID. Full endpoint details are
in [the API endpoint inventory](../api/endpoints.md).

## 6. Practical workflow for HR

1. Manage active positions and staffing through Plantilla, not the retired
   Positions Manager or Promotion Tracks pages.
2. Add or edit employee training in PDS Section VI; use Training & Development
   for consolidated search and reporting.
3. Add or edit eligibility/license information in PDS Section IV; it appears
   in License Renewals on the next load.
4. Use **Add Renewal Details** only for additional renewal-specific information.
   Use **Edit** on an older unlinked record to reconcile it to the correct PDS
   entry rather than entering another copy.
5. Review each year's generated holidays against the official proclamation and
   enter missing holidays and work suspensions.
6. Complete the required announcement/case choices and supply valid dates.
7. Retain supporting documents. An overview entry is not proof of verification,
   an official promotion decision, or a replacement for legal recordkeeping.

## 7. Verification evidence and release checks

The following are recorded development results, not a new production audit:

| Check | Recorded result |
|---|---|
| Legacy position/promotion and salary-migration retirements | Targeted suites and frontend builds passed; removed APIs and preserved active endpoints were smoke-checked during implementation. |
| Training transition | Reconciliation dry-run reported no further copies; the PDS-backed overview and ownership scope were checked. |
| Holiday generation | Rollover/idempotence checks passed, including a simulated new year; later-year rule calculations were checked beyond 2028. |
| Holiday form/service follow-up | 48 backend tests across 3 holiday suites passed, covering validation, optional descriptions, partial updates, calendar rules, and synchronization. |
| Holiday/shared-date frontend follow-up | 48 tests across 4 files passed, covering the holiday form/rules and regression checks for the renewal form/shared date validator. |
| Holiday browser/API smoke checks | Confirmed equal-width fields, a 16-pixel Nationwide checkbox, inline required/whitespace errors, and optional Description. Ten invalid POST/PUT requests returned HTTP 400; all 17 existing holidays in the selected year were unchanged, with no test records added. |
| Work-suspension validation follow-up | 46 frontend tests across 2 files and 75 backend tests across 3 suites passed, including holiday regressions, all four required suspension fields, valid types/dates, trimming, error handling, and the page guide. Frontend build and backend syntax checks passed. |
| Work-suspension browser/API checks | Confirmed all four required controls have equal width and 16-pixel field spacing; blank, whitespace-only, and out-of-year form input is blocked inline. Ten invalid API requests returned HTTP 400; the existing suspension record was unchanged and no test records were added. |
| Case-type and license/PDS migrations | Each applied twice successfully in the configured local development database. |
| Latest focused license/PDS backend run | 63 tests across 3 suites passed, including selections, dates, nullable notes, PDS sanitization, and linked-entry deletion protection. |
| Latest backend module run | 713 tests across 54 suites passed after the renewal-validation follow-up. |
| Latest renewal frontend run | 29 tests across 2 files passed, covering the component workflow and pure date-validation rules. |
| License SQL checks | Read-only live aggregates and synthetic SQL fixtures passed for current PDS fields, duplicate avoidance, employee scoping, filters, and cleared validity. |
| Browser verification | Confirmed the formerly missing PDS entry appeared alongside preserved legacy renewals; prefilled renewal form and Untracked filter worked. No real renewal was created by these browser checks. |
| Renewal validation smoke checks | Confirmed required form controls and optional expiry/notes; six invalid API submissions returned HTTP 400, with renewal counts unchanged. |
| Latest frontend production build | Passed, with existing CSS/import/chunk warnings. |
| Conformance | Not fully green: the service/test check flags the retired promotion and migration paths still listed in the Git index. The canonical spec comparison was skipped because its checkout was unavailable. |

The conformance script enumerates cached service paths without excluding missing
service files in that check. Both retired services and their tests are removed
in the working tree; this result is not evidence that those features remain
active. Retirement handling/staging and the check must be resolved before a
fully green release gate is claimed.

A broad Jest invocation also picked up frontend ESM tests and failed to load
those suites. Backend Jest and frontend Vitest should be run in their respective
scopes; a successful module run is not a claim that that broad invocation passed.
The counts above overlap and must not be added together.

### Suggested release/UAT checklist

- [ ] Inspect the target database and take an approved backup before migration.
- [ ] Reconcile training records in each target environment; do not assume the
      local one-off copy happened elsewhere.
- [ ] Confirm copied training dates and source metadata against evidence.
- [ ] Verify Plantilla assignment, employee PDS saves, department/division/sub-unit
      selection, salary lookup, and a representative payroll flow.
- [ ] Confirm retired screens are absent and retired APIs are unsupported.
- [ ] Confirm a new PDS entry appears automatically and appears once after
      renewal details are saved.
- [ ] Confirm PDS edits and blank validity propagate to the renewal overview.
- [ ] Reconcile old unlinked renewals and check permissions with each relevant
      role; do not infer whole-system access-control certification from UI tests.
- [ ] Validate announcement selections/date ordering and new-case validation,
      case-type reuse, and numbering.
- [ ] Check annual holiday rules against the official proclamation and test
      selected-year isolation.
- [ ] Resolve the conformance/runner issues and rerun the intended release checks.

## 8. Remaining limitations and recommended follow-up

1. **Legacy compatibility remains.** Inventory and replace remaining legacy
   position readers before considering table removal.
2. **Historical cleanup is separate.** New validation does not automatically fix
   old announcements, training dates, or unlinked renewals.
3. **Verification is separate from aggregation.** If HR requires evidence-backed
   certificate verification, design a dedicated verification/metadata workflow;
   do not reintroduce competing editable records without clear ownership.
4. **Holiday maintenance remains partly manual.** Automatic baseline generation
   cannot substitute for official yearly declarations.
5. **Audit coverage is not consolidated.** Review `audit_trail` versus
   `audit_logs`, paging, and coverage separately if a complete audit view is
   required.
6. **Record disposal is not solved by this cleanup.** Some pre-existing routes
   still hard-delete records, including renewal metadata. Archive/retention
   conversion is a separate task; do not interpret these changes as a blanket
   guarantee of soft-delete or legal retention compliance.
7. **No production rollout or Finance integration is implied.** Deployment,
   target-environment data reconciliation, legal validation, and broader UAT
   still require explicit release ownership.

## 9. Implementation references

- [Read-only legacy positions route](../../server/routes/positions.js)
- [Training service](../../server/modules/learning-development/training-service.js)
  and [Training overview](../../src/pages/training/TrainingList.jsx)
- [Holiday rules](../../server/modules/attendance/philippine-holiday-calendar.js),
  [holiday service](../../server/modules/attendance/holiday-service.js), and
  [calendar scheduler](../../server/modules/attendance/holiday-calendar-sync.js)
- [Announcement validation](../../server/modules/communications/announcement-service.js)
- [Administrative case service](../../server/modules/compliance-records/administrative-case-service.js)
- [License service](../../server/modules/compliance-records/license-service.js) and
  [License Renewals page](../../src/pages/licenses/LicenseManager.jsx), with
  [frontend renewal date validation](../../src/modules/compliance-records/license-validation.js)
- [Employee update protections](../../server/modules/core-hr/employee-update-service.js)
  and [PDS sanitization](../../server/utils/pdsValidation.js)
- [SALN service](../../server/modules/compliance-records/saln-service.js) and
  [Audit Trail service](../../server/modules/reporting/audit-trail-service.js)
- [Current checkout notes](../system/CURRENT-STATE.md) and [API inventory](../api/endpoints.md)
