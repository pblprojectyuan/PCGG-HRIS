# Current state — this checkout (3.3/3.5, branch `main`)

Per-checkout facts only. The **spec** (`docs/setup/AGENTS.md`, `docs/product/PRODUCT.md`,
`docs/api/openapi.yaml`) normally stays byte-identical in every checkout; its canonical copy
lives in the 3.2 working tree — do not edit it here, run `scripts/sync-spec.sh`
to refresh. This file is the exception: it is per-repo by design and must
describe only THIS checkout. Keep it updated as state changes.

## Architecture migration (DDD modular monolith)

- Branch `ddd/identity-roles-foundation` holds the first step: Identity owns a role
  registry and hub policy (`modules/identity/access-policy.js`), `authenticate` refuses
  non-staff roles before any lookup, `requireHub` guards hub routes, and
  `server/architecture.test.js` freezes the current module boundaries. `Applicant` exists
  only as a recognised role; no applicant accounts, recruitment tables or routes exist.
- The design, decisions and ordered roadmap are in
  [`../architecture/DDD-MODULAR-MONOLITH.md`](../architecture/DDD-MODULAR-MONOLITH.md).
  Work stays on the branch until reviewed; it has not been deployed.
- `docs/setup/AGENTS.md` and `docs/product/PRODUCT.md` were edited here with the owner's
  approval and must be mirrored into the canonical spec checkout (unreachable from this
  machine; conformance check 12 is skipped).

## Navigation and page transitions

- The sidebar groups Employees, Offboarding & Promotions, Departments, and Salary
  Grades under Organization. License Renewals and Training & Development appear
  in the Employees submenu where that menu is available; other employee roles
  retain Training & Development under Development.
- Page changes inside the app shell overlap: `AnimatedOutlet`
  (`components/PageTransition.jsx`) keeps the outgoing page's own route rendered
  while it fades out (200ms) as the new page fades in (250ms, ease-out). The
  outgoing page is inert and hidden from assistive tech. Query-only changes and
  sign-in pages swap instantly.
- Motion uses framer-motion with shared tokens in `src/motion/tokens.js`:
  ease-out entrances, ease-in-out moves, exits 20% shorter, no bounce,
  dropdowns 150–250ms starting at 0.95 scale from their trigger, 30ms staggers
  and 0.97 press scale. `MotionEnhancer` applies press feedback, row/card
  staggers, success pulses and modal entrances to every page; opt an element
  out with `data-motion="off"` (print documents are skipped automatically).
  Reduced-motion users get instant changes.
- Drill-down pages show a shared `BackButton`: it returns to the previous
  in-app page, or to the parent module when the page was opened directly.
- O.B. Slips has a **Print form** button on every row (employee, supervisor and
  HR; the list is already scoped by role). It previews the PCGG Official
  Business-Going Slip (OB-GOS) — legal paper, two identical copies — filled with
  what was filed (control no. = O.B. slip ID, name, department, destination,
  purpose, date and scheduled out/in). The approver prints under "Immediate
  Supervisor" only once approved. "Excuse from", the guard's TIME OUT/IN and the
  guard signature stay blank for hand completion. Use **Print / Save as PDF**
  for a paper or file copy. Layout lives in `src/utils/obSlipForm.js`.

## Leave applications (CS Form No. 6, Revised 2020)

- **Spec change (client requirement, approved by the project owner
  2026-12-14):** HRIS is now the leave system of record. `docs/setup/AGENTS.md`
  (§1 systems of record, §3 contexts, §6 schema invariants), `docs/product/PRODUCT.md`
  (roles and forms table) and `docs/api/openapi.yaml` (`/leave/*`) were changed in
  this checkout to say so. **Action needed:** make the same edits in the canonical
  3.2 working tree. Until then, do not run `scripts/sync-spec.sh` here (it would
  restore "HRIS does not create leave applications"), and conformance check 12 will
  report drift once the canonical checkout is reachable. The same change also fixed
  three unquoted `description: Roles: …` lines that made `openapi.yaml` invalid YAML
  and added the missing `RateLimited` response component.
- Module: `server/modules/leave/leave-rules.js` (form rules),
  `leave-application-service.js`, `server/routes/leave.js` (`/api/leave/*`),
  migration `add-leave-applications.sql`, UI `src/pages/leave/LeaveApplications.jsx`,
  print `src/utils/leaveForm.js`. Details in SYSTEM-DOCUMENTATION §9.3.
- The pre-existing `leave_requests` table is extended; its legacy rows remain and
  are shown, printed and (when approved) fed to payroll like new ones.
- HRDD balance pushes (`/api/integrations/hrdd/leave-balance`) still overwrite
  `leave_balances`, including HRIS deductions; `leave_credit_ledger` only records
  HRIS movements. Monthly 1.25-day accrual and year-end forced-leave forfeiture are
  not automated; HR adjusts balances on the employee record.
- Live refresh topic `leave` (trigger on `leave_requests`) updates the page for the
  employee, HR, Payroll and same-department supervisors.

## Workforce analytics

- Workforce Analytics includes demographics, the retirement forecast and the
  compulsory-retirement employee list. The obsolete model simulation panel,
  API, Python package and runtime dependencies have been removed.
- Startup migration `remove-obsolete-model-tables.sql` deletes only the six
  retired simulation fixture/observation tables. Employee, attendance, payroll
  and CrossChex data are unaffected.

## QMODSIM test analytics

- Workforce Analytics includes a separate, HR/Super Administrator-only QMODSIM
  panel directly below the predictive retirement forecast. It combines the
  versioned `qmodsim_test_scenarios` fixture with bounded attendance aggregates,
  active headcount, and seeded model observations. It runs all seven QMODSIM
  models; M4 risk scenarios and M6 biometric entropy/ROC use generated
  synthetic samples and illustrative assumptions. The panel does not modify
  employee, attendance, payroll, or biometric records and does not load
  biometric templates or scanner samples.
- `docs/qmodsim/QMODSIM-ANALYTICS.md` documents the local Python setup, pinned model
  dependencies, container packaging, bounded model runner and test-data
  restrictions. The canonical QMODSIM package remains at the repository root;
  Docker, Compose and Render build from that root so the backend and models are
  packaged together.

## Employee updates and temporary retirements

- Live updates reconnect automatically after an outage without reloading the
  page. Temporary failures restoring a signed-in session are retried without
  clearing its token; an invalid session still signs out. Request and
  announcement workflows already refresh on reconnect. Reconnect refresh is
  also wired into dashboard summaries, employee lists and profiles, attendance and clock views,
  payslips and payroll lists/register/generation inputs, training, employment
  actions, audit, document lists, contact settings, and several compensation
  and department/organization catalogs. Open profile and contact drafts are preserved.
  Other screens and some data loaded inside open dialogs do not yet refresh
  automatically; mutations are not retried.
- All six roles have a My Payslips sidebar entry for their own released
  payslips, including archived records. Supervisor payroll navigation remains
  personal; Finance / Auditor retains read-only payroll and reports access,
  while the audit trail remains HR/Super Administrator only.
  The retired Shift Changes entry is hidden from the sidebar.
- Manual employee creation includes the complete PDS editor used in XLSX
  review. HR and Super Administrators can select any of the six account roles
  when creating or editing an employee; newly created accounts require email
  verification. Role changes, deactivation and offboarding cannot remove the
  last active Super Administrator. Previously scheduled offboarding is checked
  when applied.
- Internal Reports lets every signed-in employee submit an identified complaint or
  concern and see only their own report and processing status. Reporters must
  select every named employee for conflict exclusion; names appearing only in
  free text cannot be excluded automatically. Employee selection uses the shared
  search dropdown with a two-character minimum. Eligible HR and Super Administrators
  can directly close a report or open an administrative case. Report filers
  and selected subjects cannot review the report, see its linked case, approval
  submission or related audit entries. Selection is optional for general concerns;
  if all reviewers are named, no eligible system reviewer remains.
- Report statuses are Pending, Awaiting HR Approval, Case Opened and Closed.
  Previously submitted report-linked cases awaiting HR approval remain in the
  HR-only queue; rejection returns the report to Pending for reconsideration.
  Case details and review remarks are not shown to its filer.
  Report, review, case and dashboard updates use live cache invalidation.
  The requester’s My reports table searches report details and employees
  selected at filing, with Employees-style suggestions, sorting and scrolling.
  Those selections are stored separately from reviewer-added case subjects;
  employee search is unavailable for older reports without that snapshot.
- Administrative Cases presents reports, Super Administrator submissions and
  case records in searchable tables using the Employees-style search. Report
  search covers the reporter and selected subjects; details and review actions
  open separately. Case creation uses the shared employee search selector and
  offers Disciplinary or Non-Disciplinary as the case type, including when
  opening a case from a report. Existing case types remain available when editing.
- The Attendance Log omits its source column and uses a neutral description.
  Source provenance remains in the database and API, without synthetic labels
  appearing in the attendance table.
- The Attendance Log has separate Month and Year filters. Recorded months are
  ordered January through December within the selected year; the initial period
  remains the latest recorded month. Changing year keeps the month when available,
  otherwise selects that year's latest recorded month. These shared filters are
  available to all six employee roles, regardless of employment type; non-HR
  roles retain their personal attendance view and existing access permissions.
- Offboarding and internal promotion employee choices are sorted by surname,
  then given name and employee ID, and displayed as Last name, First name.
  Typing a name or ID shows only matching
  active employees; a result must be selected before submitting either action.
  The action form shows validation and scheduling results next to its submit
  button, including the date promotion changes will apply.
- The owner approved this checkout's API-contract changes as a temporary
  exception while the canonical spec checkout is unavailable; synchronize them
  with the canonical spec when it becomes accessible.
- Employee profiles display the current salary returned by the employee API,
  rather than requiring access to the HR-only salary schedule. Existing
  payslips remain historical records. The PDS editor caps agency numbers at
  20 characters.
- PDS reminders accept the workbook-import source and show the API error when
  loading fails. The reported failure for a manually created account has not
  been reproduced against the deployment; inspect its error and Render logs.
- WFH clock access is temporarily enabled every day for debugging. Set
  `WFH_DEBUG_DAILY=false` on the backend and restart to restore Friday-only
  access. Approved-leave and biometric conflict checks remain in force. The
  existing attendance source label is retained for compatibility.
- Attendance Log's Time In / Out opens a separate Regular Time Clock for every
  signed-in role. WFH punches remain on the sidebar's WFH Time Clock; its day
  restriction is not enabled. Both use server Manila time, effective shifts and
  a shared employee/day lock with biometric ingestion. Attendance and audit save
  atomically; the clocks cannot overwrite or finish each other's records, imported
  or biometric attendance. Regular clocking has no weekday restriction.
- Only HR and Super Administrators can approve overtime, with actual hours
  required at approval. Older approved unpaid records without actual hours can
  be updated by HR; paid records cannot be changed through that endpoint.
  Payroll and DTR do not substitute planned hours for missing actual hours.
  The paid-record guard relies on `is_paid`; this checkout does not set that
  flag when generating payroll, so its payroll lifecycle requires verification.
- Shift-change requests are temporarily unavailable, including direct API
  access; stored records are retained and excluded from active queue totals.
- Filing a DTR status correction offers Late, Present and Absent as dropdown
  choices; time corrections retain the AM/PM time picker.
- Authenticator MFA has been retired: enrolled users sign in without a TOTP
  challenge, and enrollment endpoints are removed. Existing MFA database
  columns and historical migration files remain untouched; email verification
  and password security remain enabled. This reduces sign-in protection.

## PDS identifiers, addresses and email delivery

- PDS government identifiers are formatted as entered and capped at their
  digit limits. Mobile and telephone numbers accept digits with an optional
  leading `+` only (no hyphens/spaces), are validated per country with
  libphonenumber-js (numbers without `+` are Philippine), and are stored in
  E.164. Emails must use a real IANA top-level domain.
- Settings contact details use `PATCH /api/employees/:id/contact`, which merges
  only `email`, `mobile_no` and `telephone_no` into the PDS.
- New or changed PhilSys Card Numbers must contain 16 digits. Unchanged legacy
  PCNs are retained; invalid imported PCNs require correction before creation.
- Manual employee creation and PDS editing allow the permanent address to be
  copied from, and synchronized with, the residential address. Unchecking the
  option retains the last copy for independent editing. The government ID
  issuance field is labeled Place of Issuance; its stored value is unchanged.
- An optional Google Apps Script HTTPS email transport avoids Render Free's
  blocked SMTP ports. The user reported that email delivery works.
  The shared-secret endpoint is a controlled-demo option, not production mail.
- Verification email resends are limited to 100 per account per hour. Other
  identity request protections and the email provider's quotas still apply.
- Account creation and HR email-address changes attempt verification delivery
  after committing; delivery failures are reported without rolling back the
  saved employee. An unverified sign-in requests a fresh link automatically,
  invalidating earlier links; manual resend remains available. New links use a
  URL fragment and the verification page removes both fragment and legacy query
  tokens before submitting. The token remains necessary in the email link.

## Announcements, dashboards and sample database - 2026-11-21

- DTR correction, overtime, O.B. slip, case/license review, password-reset review and
  announcement pages and request dashboards receive authenticated live refresh signals after commits; existing
  authorized list APIs supply the data. This uses transient PostgreSQL NOTIFY,
  not the durable domain-event outbox or a notification feed. Disconnection is
  shown, polling resumes, and reconnect reloads the visible view. (Superseded on
  2026-12-19: the notification bell and business notifications now exist; see
  `docs/system/NOTIFICATIONS.md`.)
- SALN records are retired and hidden from all users. Existing records remain
  stored; authenticated SALN API requests return 410 and SALN refresh signals
  are not delivered.
- Super Administrators may file O.B., overtime and DTR requests for themselves
  or selected employees. Only a different HR Administrator may review their
  filings. O.B./overtime requests with unknown filers also require a different
  HR reviewer. Other DTR review rules, including the Super-only handling of
  legacy DTR requests and HR/Payroll filings, remain unchanged.
- New administrative cases and license renewal records submitted by a Super
  Administrator are saved as pending requests; HR review creates the actual
  record atomically on approval. Rejection does not create a record. The
  affected employee cannot review their own submission. License eligibility
  changes after submission require a fresh request.
- Live refresh uses one direct PostgreSQL listener per API instance. Set
  `DATABASE_URL_DIRECT` to the same database's non-pooler URL when `DATABASE_URL`
  uses a transaction pooler. The listener checks a database identity marker and
  verifies the session again before emitting a signal. Streams are bounded and
  reconnect after at most 45 seconds; polling is the fallback when unavailable.
- The announcement target selector reads active departments from the API,
  refreshing that separate list once per minute while visible.
- JPEG and PNG attachments appear below the attachment list using authenticated
  downloads. The download route now applies the same publication, expiry and
  department visibility rules as the announcement list.
- Workforce Analytics uses recorded data only. HR and Super Administrators see
  the organization; Department Supervisors use the server-scoped employee list
  for their current department; other roles are redirected. Session authentication
  supplies the current department from the employee record, not the token.
- The employee dashboard wraps position titles, formats activity, and displays
  payslips to the left of attendance on wide screens. HR can edit account email
  in the PDS form using the existing email-change verification flow. Duplicate
  address headings and the PDS item 13 label were corrected.
- Focused frontend tests (37) and backend tests (58) passed, as did the frontend
  build, which reported existing CSS warnings. Conformance checks passed; the
  canonical spec comparison was skipped because that checkout was unavailable.
- The Neon `sample-data` branch's `pcgg_hris_demo` database was updated without
  restoring `full-backup.sql`. All 24 existing user accounts were preserved; 22
  are enabled. All primary keys in the 37 populated dummy-dump tables were
  already present, so the dump was not reimported or used to overwrite records.
- The sample database has six active official departments, 27 active divisions,
  five active sub-units and 212 official plantilla items. All 24 employees have
  sample division assignments; 21 active employees occupy sample plantilla items.
  Three inactive employees remain unseated. Assigning sample items changed the
  relevant sample job titles, salary grades and employment types. The reviewed
  organization-integrity migration was applied to enforce assignment and
  occupancy consistency. These counts were verified after reconnecting.
- A `hris-merge-verification` Neon branch remains from testing the merge. No
  deployment or authenticated end-to-end verification was performed; the
  localhost and deployed backend database targets have not been verified.
- The attendance CSV row-count error occurs before database access for an empty
  CSV or one with more than 5,000 data rows. The reported CSV was not available,
  so the specific cause was not confirmed.

## PDS supporting-document deadlines - 2026-11-14

- The owner approved a local API-contract update for this feature while the
  canonical checkout is unavailable. Canonical synchronization remains pending.
- `add-pds-compliance-deadlines.sql` initializes existing employee accounts with
  source `legacy` and a fresh **3-working-day** grace period at first rollout.
  Re-running it does not replace existing start dates, deadlines or origins.
- New employee provisioning initializes the reminder and audit entry in the
  account transaction. `creation_source` defaults to `manual`; CSV and PDS XLSX
  imports use `csv_import` and `pds_xlsx_import`. Invalid origins are rejected;
  origin cannot be changed through employee updates. Existing accounts keep
  their `legacy` source rather than having historical origin guessed.
- Deadlines are persisted in `employee_compliance_deadlines`. The creation day
  does not count; the third following Monday-Friday ends at the same time of day
  in Asia/Manila. Weekends are excluded, not holidays. API times retain UTC
  offsets explicitly despite the legacy global database timestamp parser.
- The regular employee dashboard prompts manual users to complete/save their
  PDS and upload proof; CSV-origin and existing users see missing repository
  proof and the due date there. The header now has a notification bell (2026-12-19); there is no
  page-wide reminder. HR and Super Administrators can filter overdue records in
  the incomplete PDS certification proof table on Workforce Updates.

  proof and the due date there. There is no header notification link or
  page-wide reminder. HR and Super Administrators retain a separate overdue
  follow-up panel on Updates and Document Repository.
- Missing/complete follows the existing per-entry proof rules in all four
  repository sections, including the existing empty-section proof requirement.
  An unrelated file, outdated key, archived file or missing private file does
  not fulfill an entry. This adds no new mandatory-field validation or HR
  certification of the whole PDS; the existing PDS sanitizer is unchanged.
- HR and Super Administrator Updates and Document Repository display a separate,
  paginated overdue list for active employees. It does not inflate approval
  queue totals. Other roles cannot retrieve other employees' overdue details.
- Reads, logins, edits and late uploads never reset the deadline. New or archived
  proof requirements use the original account deadline. Late uploads remain
  allowed, and accounts are never blocked for an overdue requirement.
- The employee dashboard reminder refreshes after relevant record mutations,
  dashboard navigation and focus, and at the deadline using server time. Errors
  are visible/retryable.
  Overdue reads are bounded at 1000 candidates and 10000 supporting documents.

## Account profile photos and Settings spacing - 2026-11-14

- The user explicitly approved adding a profile-photo API and updating the local
  API contract while the canonical checkout is unavailable. This is a temporary
  exception to the normal byte-identical spec policy above; sync the approved
  `docs/api/openapi.yaml` changes with the canonical checkout when it is available.
- Settings has separate, spaced contact fields and a right-aligned action group
  below a divider, rather than buttons touching the last input.
- **Change profile photo** accepts a JPEG/PNG of up to 2 MiB inclusive, with a
  preview, Cancel and explicit Save. Photos belong to the signed-in account and
  appear in Settings, the header and sidebar; they persist across sessions/devices.
- The new authenticated `/api/profile-photo` GET/PUT and
  `/api/profile-photo/image` GET do not accept a target account ID. The server
  validates real image content, caps decoded inputs at 16 million pixels,
  applies orientation, strips metadata and stores a JPEG of at most 512 x 512.
- `add-profile-photos.sql` runs at startup. Metadata is in `profile_photos`;
  private files are under `server/uploads/profile-photos`. Back up that directory
  with the database and put `server/uploads` on persistent storage in production.
  Replacement versions are archived, not deleted, and changes are audited.
- Image reads use the authenticated API helper and browser object URLs, never
  public file URLs. Failed reads are visible and retryable; a committed upload
  with a failed display is not reported as a failed write. Object URLs are
  released on replacement/unmount, and stale account reads are ignored.

## Personal Settings and profile management - 2026-11-14

- `/settings` is available to every signed-in role through **Settings >
  Profile Management**. It shows only the signed-in employee's profile, with
  editable PDS contact email, mobile number and telephone/landline.
- Contact edits use the existing authenticated employee GET/PUT API. The latest
  full PDS is read before saving so other sections are retained; an existing
  PDS that would trigger sanitizer corrections blocks the contact-only save
  with an explicit review message instead of silently clearing unrelated values.
- Name, role, employment details and registered account email are read-only.
  PDS contact email does not change account email or email verification.
- Full PDS, Account Security and Appearance remain on their existing routes,
  linked from Settings. Existing permissions and security behavior are unchanged.
- Validation preserves drafts; loading and saving failures are explicit and
  retryable. If a write succeeds but its reload fails, editing is disabled until
  Reload profile retrieves the saved record.
- The page uses appearance variables and responsive cards; its page guide
  documents the contact update and recovery workflow.

## Analytics appearance theming and chart scrolling

- Analytics cards and canvases follow the selected appearance palette: wave
  charts, gender/plantilla pies, the retirement forecast, the compulsory
  retirement employee list, and the attendance & absence section (filters,
  averages, demo banner). Canvas colors come from `src/utils/chart-theme.js`
  because canvas drawing does not resolve CSS variable references.
- Dark mode also themes the attendance date picker and its selected dates;
  retirement explanation text no longer uses opacity that reduces contrast.
- Vertical scrolling over a chart reaches the page; horizontal chart scrolling
  remains available for narrower screens.
- The attendance chart omits the redundant "Shown by day" control and uses
  abbreviated dates such as "Nov 11"; dates after a year change include the
  new year. The date picker and underlying attendance dates remain unchanged.
- Attendance & Absence is on `/attendance`, not Workforce Analytics. Only
  HR Administrators and Super Administrators see it, using authorized recorded
  attendance rather than the Analytics demo data. Other roles retain their
  existing attendance log without the organization-wide chart.

## Password and HTTPS checks - 2026-11-11

- Automated Identity tests use real bcrypt, not just mocked hash functions:
  creation, HR reset, self-service change/reset, salt uniqueness, cost 12,
  successful login and wrong-password rejection. These are synthetic tests;
  they do not audit existing database passwords.
- With `FORCE_HTTPS=true`, plaintext GET/HEAD redirects use 308; plaintext
  POST and other write methods return 426 before authentication/body parsing.
  Configure the browser/API base URL as HTTPS from the outset: rejecting HTTP
  cannot undo disclosure if a client already sent credentials over plaintext.
  HSTS is sent on HTTPS responses. The backend trusts one proxy hop; only the
  trusted TLS terminator may reach the backend, and it must overwrite forwarded
  protocol headers. Localhost HTTP development remains unchanged and is NOT
  encrypted. Proxy-header tests do not certify a deployed site's certificate.
- A separate synthetic TLS test creates a one-day local certificate in a temporary
  directory, uses certificate verification (never `rejectUnauthorized:false`),
  verifies actual GET/POST TLS sockets on both ends, rejects an untrusted
  certificate, and removes its key/certificate afterward. Requires OpenSSL on
  PATH on Unix, Git for Windows' OpenSSL, or `OPENSSL_BIN` pointing to OpenSSL.
  This verifies the test server, not the running localhost or production site.
- JWT and CrossChex webhook verification accept only their currently configured
  secrets. Replacing either secret immediately invalidates tokens or webhook
  credentials signed with the former value. Query/body webhook secrets remain
  disallowed.
- For outbound CrossChex Cloud, obtain a replacement pair from the provider,
  replace `CROSSCHEX_API_KEY` and `CROSSCHEX_API_SECRET` together, restart all
  backend instances, test synchronization, then revoke the old pair at the
  provider. A changed pair or API base invalidates the in-memory token cache.
  Old keys are not retried on authentication failure. Only HTTPS API URLs are
  accepted and redirects are disabled to prevent credential forwarding.
  Provider-side issuance/revocation is not automated or live-tested here.

## Consolidated system documentation - 2026-11-09

See the [Complete System Guide](SYSTEM-DOCUMENTATION.md) for a checkout-specific
overview of users, requirements, technology, features, workflows, database,
integrations, setup, operations, and production-readiness gaps. It is based on
static repository review, not live-system acceptance. Older entries below retain
their historical paths and status; the guide distinguishes those notes from
current code and does not replace the canonical specifications.

## Bottom Settings and browser-local appearance - 2026-11-09

- Account Security is no longer in HR Management. The final Settings section,
  above the sidebar user/logout footer, contains Account Security and Appearance
  for all signed-in roles. Existing security URL and MFA/password behavior remain.
- Appearance (`/settings/appearance`) provides Classic, Soft Navy and Deep Navy:
  similar navy/gold palettes with light reading surfaces, not dark mode.
- Selection uses browser-local `hris_appearance` storage, restores before app
  rendering and synchronizes other tabs. This is a shared-browser preference,
  not an account/server/device-synced setting. Blocked storage is logged and shown
  on Appearance; selecting the theme again retries saving.
- Theme switches use the View Transitions API: the new snapshot fades in
  (opacity 0.35 to 1) behind a feathered radial mask that expands from the
  selected control over 700ms (`cubic-bezier(0.22, 1, 0.36, 1)`, no delay).
  The animation retains its final frame until the snapshot is removed, avoiding
  a zero-radius mask flash during the handoff back to the live page.
  The mask animates a registered `--theme-ripple-r` length with a feather of
  max(160px, 35% of the radius). Browsers that cannot register/animate it use
  a clip-path circle with the same fade. The snapshot layer has
  `pointer-events: none`. Without View Transitions, every element (sidebar,
  topbar, portals, content) cross-fades with the same 700ms timing and easing
  and zero delay, cleaned up after 750ms. Reduced-motion requests apply
  instantly, and view-transition pseudo animations are disabled in CSS; rapid
  switches/unmount clear pending cleanup. The sidebar and topbar share the
  `--chrome-bg` token in every theme. Screen-only palette overrides leave print
  tokens unchanged.
- Native radio cards, keyboard focus, responsive previews, reset and the page
  guide are included. Automated coverage checks initialization, invalid saved
  values, persistence, reset, storage errors, cross-tab updates, motion cleanup
  and bottom Settings placement.
- Validation: 191 frontend tests passed; production build and available
  conformance checks passed (canonical spec comparison skipped because that
  checkout is unreachable). Existing print-CSS build warnings remain. Synthetic
  browser checks confirmed real color changes, reload persistence, reduced-motion
  behavior and no Appearance page overflow at 360px and 1366px; print media retained
  the original color tokens with Deep Navy selected.

## Cross-device / file portability baseline - 2026-11-09

The browser UI now has a shared responsive baseline for phones, tablets,
laptops and desktop displays. This is not certification of every device, OS,
browser or screen-specific workflow.

### Frontend quality baseline

- At 1023 CSS pixels and below, navigation becomes an off-canvas drawer rather
  than consuming the page's width. It closes on navigation, backdrop click,
  close button or Escape, traps keyboard focus, restores the trigger's focus,
  and makes closed navigation / background content inert as appropriate.
- Content, headers, filters, cards and shared form/stat grids reflow; wide data
  tables and profile tabs scroll within their own containers instead of forcing
  the entire page sideways. Desktop space remains fully used.
- Login no longer requires a 450px-wide column on phones. Shared modals account
  for dynamic viewport height; short/landscape windows can scroll their contents.
- Coarse-pointer controls have 44px minimum targets. Text-entry controls use
  16px on touch devices to avoid iOS focus zoom; desktop typography is unchanged.
  Keyboard focus indicators and reduced-motion preferences are respected.
- Print-specific layouts/sizes remain separate from screen breakpoints. Actual
  printer/PDF rendering across operating systems still requires acceptance tests.

### Backend and file-transfer quality baseline

- Existing authenticated access, ownership checks, file-size limits and private
  storage are retained. No public links, new recipients or native OS sharing
  service were added.
- Document, announcement, DTR, salary CSV, report CSV and biometric-template
  downloads share `src/utils/download.js`: attach the download link to the DOM,
  remove it after activation, and delay object-URL revocation for mobile/Safari.
  Portable suggested names strip either path separator and invalid/reserved
  Windows filename characters/names while preserving usable Unicode.
- DTR review shows JPEG/PNG evidence inline and offers an authenticated download
  for images and PDFs without relying on a popup. Errors are shown to the user.
- Announcement/DTR frontend checks use allowed extensions, not browser-supplied
  MIME. The backend checks extension plus content signature and stores canonical
  MIME; empty/generic/misleading client MIME no longer rejects valid supported
  files. DTR evidence accepts PDF, JPEG and PNG up to 10 MiB; HEIC and other
  unsupported formats still need conversion to a supported format.
- Upload staging is created before receiving document bytes, including on clean
  storage installations. File/directory errors remain visible, not silent success.
- Salary CSV accepts uppercase `.CSV` names. Report CSV uses UTF-8 BOM, escaped
  quotes and CRLF records for spreadsheet interoperability.
- Content signatures are shallow format checks, not malware scanning or full
  Office/PDF verification. Production needs writable persistent private storage,
  backups and HTTPS. Deployment portability is not a tested Windows-to-Linux
  migration of existing uploaded files.

### Compatibility targets and evidence

Target current/previous stable Chrome, Edge, Firefox and Safari on supported
Windows, macOS, Linux, Android and iOS/iPadOS releases. Support follows browser
capabilities, not OS-name detection. Do not label an OS/browser verified without
testing it; obsolete browsers and embedded webviews are outside this baseline.

- Synthetic browser measurements: Dashboard, Employee Profile, Salary Grade
  Manager and Announcements at 360, 768, 1024, 1366 and 1920 CSS pixels: no
  document-level horizontal overflow. Animations disabled during measurements
  because the embedded browser can pause animations in a background tab.
- Additional checks: PDS at 360px (four internal table scrollers), phone
  communication upload modal (329px wide / 784px max height at 360x800), mobile
  drawer focus/Escape behavior, uppercase PDF selection with empty client MIME,
  and login at 320, 360, 768 and 1366px.
- Automated coverage: layout/drawer behavior, delayed download cleanup and portable
  names, supported uppercase file selection despite missing/misleading MIME,
  signature mismatch rejection, fresh staging storage, size bounds, and salary
  CSV extension handling. Real HTTP document upload/download regression uses
  synthetic connection-local PostgreSQL tables and temporary private storage.
- These checks run in the available Windows/browser environment. Physical
  Android/iOS, macOS/Linux browser engines, software keyboards, OS file pickers,
  actual download save/open behavior, orientation and 200% zoom need release
  acceptance on those devices. Never equate viewport emulation with OS testing.
- Validation: `npm test -- --run src` passed 183 tests; targeted server transfer,
  communications, DTR, salary and biometric suites passed 208 tests; the isolated
  PostgreSQL/HTTP proof-upload integration passed. Backend syntax checks,
  production frontend build, conformance and whitespace checks passed.
  Canonical-spec comparison was skipped because its checkout is inaccessible.
  Existing print-CSS build warnings remain. The updated local API was restarted
  and its health endpoint returned HTTP 200.

The canonical specification checkout is unavailable here; this checkout-specific
baseline is documented here and in the system guide rather than changing the
shared `AGENTS.md`/`PRODUCT.md` rules without canonical synchronization.

## Salary grade / plantilla display - 2026-11-09

- Salary Grade Manager expands each grade into active Plantilla registry items
  from the existing `/api/plantilla` endpoint, instead of legacy positions tied
  to one salary-grade/step ID. Both filled and vacant items appear with item
  number, office, appointment type and occupancy.
- The expanded section shows each step's current monthly salary, shared by all
  items in that grade. Rates use the same schedule state as the editable cells;
  edits and CSV imports (including partial imports) refresh the displayed rates.
  Missing steps are explicitly marked "Not configured"; SG 33 has two steps.
- No duplicate salary is stored on plantilla items, and employee salary/step
  assignments are not modified. Registry failures display a retryable error,
  not an empty-list success message.

## Application typography and dashboard palette - 2026-11-09

- **Module layout:** pages fill the available workspace rather than stopping at
  a 1280px centered cap. Responsive 16-32px side gutters leave more room for
  cards and tables; profile fields use wider 280px minimum tracks that wrap on
  narrow screens. Shared list-table rows and controls are roomier, without
  globally enlarging fonts or using CSS/browser zoom. Extra list-cell padding
  is screen-only; official print sizing remains unchanged.

- The application bundles Mulish through `@fontsource-variable/mulish`, removing
  the external Google Fonts import. Global controls, login/recovery pages, and
  chart text use the same family. Official standalone print-template fonts are
  unchanged to preserve prescribed layouts.
- All role dashboards use navy `#002366` cards and gold `#E1AD01` accents.
  Categorical charts use coordinated navy/gold tints for distinction on navy
  surfaces; badges retain explicit status/risk labels with contrasting text.
- Regression coverage: `src/pages/Dashboard.test.jsx` checks all six role views,
  chart colors and data, badge contrast colors, and redraw after font loading.
- **Retirement forecast (HR/Super Administrator dashboard):** estimates compulsory
  retirement at age 65 from `pds.date_of_birth` (exact 65th birthday, not a
  calendar-year difference) for active employees, from this calendar year through
  the fifth year, and lists every such employee. Employees already past 65 are
  flagged. Optional/early retirement and service extensions are deliberately
  excluded, and employees without a valid birth date are counted but cannot be
  estimated. Logic: `src/modules/core-hr/retirement-forecast.js`. This is an
  estimate for succession planning, not a legal determination of separation dates.
- **Forecast layout:** retirement and tenure charts use equal-height, aligned
  cards. Retirement counts and the full employee list appear in a separate
  full-width card immediately below both charts. The list stays in a
  keyboard-focusable, bounded scroll region with semantic table headers that
  remain opaque above scrolling rows; long values wrap within their columns.

## System-wide readable UI scale - 2026-11-09

- The whole web UI was enlarged for comfortable reading on laptops at 100%
  browser zoom, with no `zoom`, CSS `transform`, or browser-zoom workarounds.
- Shared screen typography in `src/index.css` was scaled up ~30% (body 14 to
  18px; table header/cell 12/13 to 16/17px; buttons and inputs 14 to 18px), and
  the spacing scale, control heights (search/filter/select 44 to 50px), button
  and table-cell padding, and the content max-width (1280 to 1440px) were
  enlarged to match. No blanket `!important` or hierarchy-changing rules were
  added; the enlargement rides the existing design tokens and component rules.
- Extensive JSX inline pixel `fontSize` values (which defeat root font scaling)
  were scaled by the same factor across all pages, with a 12px readability floor.
- Preserved: Mulish family and navy `#002366` / gold `#E1AD01`; the official
  standalone print templates (`src/utils/printTemplates.js`) and the `@media
  print` DTR/payslip rules keep their prescribed dimensions and compact fonts.
  The on-screen DTR and payslip print previews (`DTRView.jsx`, `Payslip.jsx`)
  intentionally keep their print-calibrated sizes and are excluded from scaling.
- Regression coverage: `src/ui-scale.test.js` asserts the enlarged screen sizes,
  taller control targets, enlarged spacing, the preserved print font sizes, and
  that no inline `fontSize` on any page drops below 12px.

## Employee document folders - 2026-11-02

Document Repository is now an employee index; each employee's 201 file is split
into configurable subfolders on the profile's Documents tab.
- **Schema:** `server/migrations/add-employee-document-folders.sql` (startup
  migration, idempotent, applied twice on the dev DB). Adds
  `document_subfolders` (slot, name), `employee_document_folders` (one row per
  employee per slot) and `employee_documents.subfolder_slot / updated_at /
  archived_at / archived_by / archive_reason`. Existing documents were placed in
  Subfolder 1. The subsequent `add-pds-supporting-documents.sql` startup migration
  names slots 1-4 Civil Service Eligibility, Work Experience, Learning and
  Development (L&D) Interventions / Training Programs, and Voluntary Work or
  Involvement in Civic / Non-Government Organizations. Files do not move.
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
  index, unlinked upload, rename, archive, View Log = HR only; folder list, file list and
  download = HR or the employee for their own record. Supervisors, Payroll and
  Finance cannot open another employee's documents. This tightens the previous
  rule that let an employee upload unlinked files to their own record through the API.
- **PDS supporting documents (2026-11-09):** employees can upload proof for their
  own saved PDS entries; HR can upload for any employee. The four PDS sections
  and Documents folder list display the same server-calculated Complete/Incomplete
  status. Every entry requires its own active, available linked file; an empty
  section requires a section supporting document. Unlinked legacy files remain
  available but do not automatically prove an entry. Completeness is upload
  presence, not HR verification. Archived or missing files do not count.
  `employee_documents.pds_entry_key` links proof by a SHA-256 content key plus a
  duplicate occurrence discriminator: row reordering retains proof, edited
  content needs a new upload, and duplicate rows need separate uploads.
  Uploads validate the current saved entry under a row lock; stale keys return
  409. Save PDS edits before uploading. The API contract was updated with owner
  approval; sync the canonical contract when that checkout becomes available.
  New L&D selections omit Others in PDS and the training filter; previously
  saved values are preserved rather than silently rewritten.
  The opt-in `pds-proof.integration.test.js` runs the real document routes and
  private storage against connection-local PostgreSQL temporary tables (never
  real HR rows). From `server/`, set `PDS_PROOF_DB_TEST=1` and run
  `npm test -- --runInBand modules/compliance-records`; it uses the local database
  connection from `.env`. Verified upload, ownership denial, per-entry counts,
  identical HR/employee status, download, archive, and idempotent migration.
- **Archive, not delete:** `DELETE /api/documents/:id` is removed; the UI button
  reads "Archive" and calls `PUT /api/documents/:id/archive`. The stored file is
  kept. No unarchive UI exists (gap 6). Archived documents return 404 from
  download/view.
- **Audit:** every upload, download, view, rename and archive writes
  `document_access_log` inside the action (a logging failure fails the action);
  mutations also write `audit_trail` (`DOCUMENT_UPLOADED`, `DOCUMENT_RENAMED`,
  `DOCUMENT_ARCHIVED`). `file_path` is no longer returned to clients.
- **SQL review (static, `compliance-records/document-service.js`):** query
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
`docs/security/AUDIT-AGENTS-COMPLIANCE-2026-10-30.md`.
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
  Details and numbers: `docs/architecture/PERFORMANCE-ARCHITECTURE.md`.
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
  operator guide `docs/deployment/DEPLOY-CONVERGE.md`. `.gitignore` now ignores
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
  secrets; results are in `docs/deployment/DEPLOY-CONVERGE.md` §7. **Not verified:**
  deployment to a Converge VM, Let's Encrypt issuance, SMTP and integrations.
- **Sub-unit migration:** the previously observed duplicate-key failure on restart
  was addressed by limiting renumbering to legacy conversion. Existing sub-unit
  labels are preserved on subsequent boots.
- **Gap for go-live:** no first-administrator provisioning script exists yet
  (AGENTS.md §6 step 4), and no reviewed `reference-data.sql` exists yet (step 3).

## Feature retirements and PDS-backed updates - 2026-10-23

See [HRIS Feature Retirements and Updates](../product/FEATURE-RETIREMENTS-AND-UPDATES-2026-10-23.md)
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
  `docs/security/SECURITY-AUDIT-2026-10-20-HTTP-RESILIENCE.md` for the threat model, limits,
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

1. **`database/full-backup.sql` still in history** — documented as containing
   employee PII and password hashes (commit `f4d3789`, `backup-3.3`/`backup-3.4`, pushed to the private
   GitHub remote). Until it is removed: do not open, grep, copy, restore or
   attach it; do not push it elsewhere. Removal = history rewrite + force-push
   + password rotation + access review — destructive, needs explicit owner
   approval. The owner described the data as sample, but the backup file matched
   the tracked version on 2026-11-21 and `docs/setup/DATABASE-DEMO-DATA.md` still identifies
   it as real data. The historically documented source database must be treated
   as production under AGENTS.md §6.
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
8. **`docs/security/SECURITY-AUDIT-*.md`** predates the refactor — regenerate the route
   audit against the current inventory.

## Database dumps in `database/`

- `pcgg_hris_dummy.sql` — sanitised, dev only.
- `schema.sql` — schema-only production starting point (commit `d8b42f0`);
  regenerate after the new migrations land (`add-archive-columns.sql`,
  `rename-biometric-punches-raw.sql`, `add-domain-outbox.sql`) and confirm no
  `COPY`/`INSERT` rows.
- `full-backup.sql` — potentially sensitive data; see gap 1.
