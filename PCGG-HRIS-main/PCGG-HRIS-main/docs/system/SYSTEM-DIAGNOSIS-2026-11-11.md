# System Diagnosis - November 11, 2026

## Summary

The local HRIS frontend, backend and PostgreSQL database were functioning during
the checkup. Core read workflows passed. The findings below need attention before
production use.

This report records observations from the local test environment. It is not a
production certification or a comprehensive security review. No application
code, credentials or business records were changed during the diagnostic.

## Verified functionality

| Area | Observation |
|---|---|
| Frontend and API | Ports 5173 and 3000 responded; the frontend API proxy worked. |
| Authentication gate | Unauthenticated employee requests returned HTTP 401. |
| Database | Local PostgreSQL 18.6 connected in approximately 64 ms; database size was approximately 19 MB, with 66 public tables. |
| Connections | Five of 100 database connections were in use; none were idle in a transaction. |
| Record integrity | No orphaned logins or attendance rows, duplicate active employee/day attendance rows, or invalid indexes were found. |
| API reads | 38 read endpoints succeeded; sampled response times were approximately 10-36 ms. |
| Browser pages | All 39 sampled pages rendered under the Super Administrator account, across the initial and resumed checks. |
| Pending workflow samples | All 12 labeled requests remained Pending: three each for O.B. slips, overtime, shift changes and DTR corrections. |
| Backend tests | 1,041 passed; 21 skipped. |
| Frontend tests | 305 passed across 38 test files when scoped to `src`. |
| Production build | Passed with existing CSS warnings. |
| Conformance | Passed available checks; canonical specification comparison was skipped because the canonical checkout was unreachable. |

The database contained 25 employees (22 active), 25 login accounts and 983
attendance records at the time of inspection. Counts can change after this report.

## Findings and recommended actions

Priority denotes recommended remediation order, not an independently assessed
vulnerability severity.

### D-01: Shared default passwords remain in the test database

**Priority:** High before production use.

- A read-only password comparison found that 23 of 25 login accounts still used
  the application's shared default password.
- All 25 stored passwords were bcrypt hashes with cost 10.
- Current password creation/reset paths use cost 12; automated tests verify those
  paths. These tests do not upgrade existing database hashes.

**Impact:** A known shared password undermines account separation. Existing
cost-10 hashes do not meet the application's current hashing cost.

**Recommendation:** Replace shared credentials through the normal reset workflow.
Use unique temporary credentials or enforced first-login resets for future
provisioning. Upgrade existing hashes during a password change/reset or a reviewed
successful-login rehash flow. Do not silently reset all accounts.

**Acceptance:** No production account uses a shared default password, and updated
passwords are stored as unique salted bcrypt hashes with cost 12 or greater.

### D-02: A temporary session-check failure signs the user out

**Priority:** High for reliability.

**Evidence:** The session restoration handler in
[`src/context/AuthContext.jsx`](../../src/context/AuthContext.jsx) clears stored
authentication for every failed profile request, not only an explicit
authentication failure.

During the initial browser sweep, frequent full-page reloads triggered HTTP 429
responses from the identity request limiter. The session was then discarded.
After the user signed in again, the remaining pages passed using client-side
navigation at a slower pace.

**Impact:** Rate limiting, an API restart, or a temporary network/server failure
can unnecessarily log users out.

**Recommendation:** Distinguish invalid/expired credentials from temporary
failures. Preserve the session on transient errors, show an explicit retry state,
and keep protected data/actions unavailable until authentication is verified.
Do not bypass authentication or remove rate limits.

**Acceptance:** HTTP 401 invalidates the session; HTTP 429, network failures and
HTTP 5xx show a recoverable error without deleting the token. Add regression
tests for both cases.

### D-03: Dependency audit reports outstanding advisories

**Priority:** High before deployment.

The production-dependency audit snapshot reported:

| Dependency scope | Audit result |
|---|---|
| Frontend | Three moderate advisories, including the React Router dependency chain. |
| Backend | One critical and eight high advisories. |

Backend package entries reported by `npm audit --omit=dev`:

| Package | npm-reported severity | Reported remediation |
|---|---|---|
| `tar` | Critical | Dependency upgrade; major-version change indicated. |
| `@mapbox/node-pre-gyp` | High | Dependency upgrade; major-version change indicated. |
| `bcrypt` | High | Dependency upgrade; major-version change indicated. |
| `body-parser` | High | Compatible fix reported. |
| `brace-expansion` | High | Compatible fix reported. |
| `follow-redirects` | High | Compatible fix reported. |
| `multer` | High | Compatible fix reported. |
| `nodemailer` | High | Major-version change indicated. |
| `xlsx` | High | No fix available through the audit result. |

These are package audit entries, including transitive/metavulnerability entries;
they are not nine independently confirmed exploitable application flaws.

**Recommendation:** Review current advisory details and reachable usage before
upgrading. Apply compatible changes first, then handle major upgrades and the
unpatched spreadsheet dependency deliberately. Avoid a blind
`npm audit fix --force`. Re-run tests, build and dependency audits after changes.

**Acceptance:** Advisories are remediated or explicitly documented with a
reviewed mitigation and owner. Audit results are time-sensitive and must be
refreshed.

### D-04: External integrations are not configured or live-verified

**Priority:** Required before relying on the affected features.

| Integration | Observed state | Consequence |
|---|---|---|
| CrossChex Cloud | Disabled; API credentials, webhook secret and device allow-list were unset. Sync timestamps were empty and no raw punches existed. | No live device synchronization was demonstrated. |
| Email | `SMTP_HOST` and `SMTP_USER` were unset. No test email was sent. | Email delivery remains unverified; inspect supported email configuration before concluding that sending is unavailable. |
| HRDD | `HRDD_API_KEY` was unset. | The service-key integration was not ready for live acceptance testing. |

**Recommendation:** Configure approved credentials outside source control.
For CrossChex, configure the correct region, device allow-list and webhook
authentication, then verify a known test punch through ingestion and attendance.
For email, verify delivery of a synthetic reset/verification message. Coordinate
an authorized HRDD test with the consuming service.

**Acceptance:** Each required integration completes an authorized end-to-end
test with explicit success/failure visibility and no exposed secrets.

### D-05: Local traffic is not encrypted

**Priority:** High before access outside the local development environment.

- Frontend and API were reached over HTTP.
- Configuration had `FORCE_HTTPS=false` and `NODE_ENV=development`.
- The local PostgreSQL connection did not use TLS.

**Impact:** The local environment does not demonstrate encrypted browser/API or
database transport. The earlier synthetic TLS tests verify the test server, not
the running app or a deployed certificate.

**Recommendation:** For deployment, configure a valid HTTPS terminator, trusted
proxy boundaries, HTTPS frontend/API URLs and HTTPS enforcement. Require
certificate-verified database TLS where traffic crosses an untrusted network.
HTTP redirects cannot undo exposure of credentials already sent over HTTP.

**Acceptance:** The actual deployed GET/POST flow uses verified TLS; plaintext
writes are rejected, certificate validation succeeds, and remote database
transport is protected as required by the deployment architecture.

### D-06: Recorded attendance data ends in June

**Priority:** Medium for test completeness.

**Evidence:** Active recorded attendance spanned March 2 through June 15, 2026.

**Impact:** Recorded-mode analytics for later dates can be empty even while the
database and chart are working. Analytics demo mode is separate from stored
attendance.

**Recommendation:** In an explicitly isolated synthetic database, add an
authorized, clearly labeled attendance test set through the supported workflow,
or validate live CrossChex ingestion. Do not infer absences from missing records.

**Acceptance:** A selected recorded period with known test data shows matching
attendance counts and averages; genuinely empty periods retain an explicit
empty state.

### D-07: Validation and operational coverage gaps

**Priority:** Medium.

- Live writes, approvals and payroll generation were not performed.
- Browser testing used only the Super Administrator role; other roles still need
  live permission and workflow acceptance checks.
- Twenty-one backend tests were skipped and their integration coverage was not
  exercised.
- The backend process could not be identified reliably through the available
  process inspection. Its restart after the preceding security changes was not
  confirmed.
- The public health endpoint returns liveness without querying the database.
  Database connectivity was verified separately; a healthy liveness response
  alone is not proof of database readiness.

**Recommendation:** Schedule an isolated test run for supported role workflows
and controlled writes. Review skipped-test prerequisites. Restart the intended
backend instance deliberately and verify its version/configuration before
deployment. Keep liveness lightweight; use a separate bounded readiness check
if operational monitoring needs database availability.

**Acceptance:** Required roles and write workflows pass against synthetic data,
the running release is identifiable, and monitoring distinguishes process
liveness from dependency readiness.

### D-08: Test discovery and build warnings need cleanup

**Priority:** Low.

- Unscoped `vitest run` also discovered backend Jest tests, causing runner errors
  such as `describe is not defined`. The correctly scoped frontend command
  passed all 305 tests.
- Production build emitted existing CSS `@page` warnings.

**Recommendation:** Explicitly separate frontend Vitest and backend Jest test
discovery in configuration or scripts. Investigate the CSS warnings separately
without changing print behavior unintentionally.

**Acceptance:** Standard frontend test commands do not collect Jest files, and
print-related CSS changes preserve required printed output.

## Verification commands

Run from the application root unless otherwise noted:

```powershell
# Frontend tests
npx vitest run src --maxWorkers=2

# Backend tests
Set-Location server
npx jest --silent
# Return to the application root before subsequent commands.
Set-Location ..

npm run build
npm run check:conformance

# Dependency audit snapshots; repeat inside server for backend dependencies.
npm audit --omit=dev
```

The backend test summary reported 1,041 passes and 21 skips. The shell wrapper
used during the checkup reported a nonzero exit while piping Jest stderr; no
backend test suite failures appeared in the runner summary. CI should execute
Jest directly and retain its native exit code.

## Suggested remediation order

1. Fix recoverable session restoration errors (D-02).
2. Resolve dependency advisories and shared credentials before production
   (D-03 and D-01).
3. Configure and verify deployment TLS and required external integrations
   (D-05 and D-04).
4. Complete recorded-data, role and write-workflow acceptance tests
   (D-06 and D-07).
5. Separate test discovery and address build warnings (D-08).

No findings in this document were automatically remediated as part of the
diagnostic or report creation.
