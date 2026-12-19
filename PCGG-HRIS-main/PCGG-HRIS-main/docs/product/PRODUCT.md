# PCGG HRIS — Product Requirements (End-User Side)

Companion to [the agent instructions](../setup/AGENTS.md). AGENTS.md says **how** to build the system
safely; this file says **what users need from it**. When a feature is built or
changed, it must satisfy both.

Status markers: **[exists]** in the app today · **[partial]** exists but incomplete ·
**[not built]** · **[to confirm]** needs sign-off from the owning PCGG office (HR,
Payroll/Accounting, Records Officer, ICT). Items marked *proposed* are starting
targets, not agreed commitments.

---

## 1. Roles and their main tasks

Login is by **Employee ID**. Every user also has the Regular Employee self-service
tasks for their own record.

### Regular Employee (all staff)
| Task | Where | Status |
|------|-------|--------|
| View and update own PDS (contact, education, work experience — not name/birth/sex, which HR corrects) | My Profile | [exists] |
| See own attendance and print own DTR (CS Form No. 48) for a month | Attendance → DTR | [exists] |
| Clock in/out on approved WFH days | WFH Time Clock | [exists] |
| File O.B. slips, overtime, shift-change requests and DTR corrections, and track their status | Sidebar → each module | [exists] |
| Apply for leave on CS Form No. 6 (all 16 leave types), attach the required documents, track HR action and print the form | Leave | [exists] |
| Submit an identified internal report and track its status without access to confidential case details | Internal Reports | [exists] |
| Know when a FaceDeep 3 punch is missing or unmatched, and how to fix it | Attendance | [not built] — nothing is shown to employees; server-side sync varies by checkout (docs/system/CURRENT-STATE.md, AGENTS.md §7.1) |
| View own payslip | Payroll → Payslip | [partial] — Payroll menu is not visible to Regular Employees today [to confirm] |
| View own training (Learning & Development from own PDS) | Training & Development | [exists] |
| Access SALN records | — | Retired and hidden from all users; existing records are preserved. |
| See VL/SL leave credits, yearly usage and forced-leave progress (HRIS) and the CTO balance (owned by HRDD) | Leave, Dashboard, My Profile | [exists] for VL/SL; CTO [partial] |
| Read announcements | Announcements | [exists] |
| Manage password and MFA | Account Security | [exists] |

### Department Supervisor
| Task | Status |
|------|--------|
| View the employees of own department (not other departments) | [exists] |
| Approve or reject overtime, O.B. slips and shift changes for own staff | [exists] [to confirm which approvals are the supervisor's vs HR's] |
| See leave applications of own department (read-only; HR approves leave) | [exists] |
| See who is present / late / absent today in own department | [not built] |
| Run department reports | [exists] |

### HR Administrator
| Task | Status |
|------|--------|
| Onboard a new hire end to end: create employee, seat on a plantilla item, set deployment, set Biometric ID to match the FaceDeep 3 `workno`, issue account | [exists] — Biometric ID ↔ CrossChex matching [not built] |
| Maintain PDS identity fields, employment type, status, separation | [exists] |
| Maintain org structure: departments, divisions, sub units, plantilla, positions, salary grades | [exists] |
| Manage shifts, holidays and work suspensions | [exists] |
| Certify leave credits, then approve or disapprove leave applications (CS Form No. 6 items 7.A–7.D) with required documents checked, adjust days with pay, cancel approved leave and restore credits; not their own leave | [exists] — monthly credit accrual and year-end forced-leave forfeiture [not built] |
| Approve or reject other users' DTR corrections, except requests filed by HR or Payroll; resolve unmatched biometric punches | [partial] — unmatched queue is API-only where implemented, no screen (docs/system/CURRENT-STATE.md) |
| Monitor CrossChex sync | [partial] — status API only where implemented, no screen (docs/system/CURRENT-STATE.md) |
| Monitor the CrossChex 5-year notice / 6-year expiry and archive reconciliation | [not built] |
| Manage documents, licenses, administrative cases, trainings | [exists] |
| Review internal reports and close them or initiate administrative cases, excluding reports that name the reviewer or were filed by them | Internal Reports / Admin Cases | [exists] |
| Post announcements | [exists] |
| Review the audit trail | [exists] |
| Prepare NAP Form No. 3 disposal requests with the Records Officer | [not built] |

### Payroll Officer
| Task | Status |
|------|--------|
| Generate payroll for a period from attendance, salary grade/step, earnings and deductions | [exists] |
| Review, adjust and finalise payroll; print payslips | [exists] |
| Maintain employee deductions/earnings and tax distributions | [exists] |
| Approve or reject other users' DTR corrections, except requests filed by HR or Payroll | [exists] |
| Know before generating payroll that attendance for the period is complete (no unsynced devices, no unmatched punches, no pending DTR corrections) | [not built] |

### Finance / Auditor
| Task | Status |
|------|--------|
| View payroll records and reports read-only | [exists] |
| Trace any payroll figure back to its inputs (attendance, grade/step, adjustments) and the audit trail | [partial] |

### Super Administrator
| Task | Status |
|------|--------|
| Manage roles and accounts, reset passwords | [exists] |
| Approve or reject eligible DTR corrections from other users, including HR and Payroll | [exists] |
| Watch system health: migrations, integrations, last CrossChex sync | [partial] |
| Run NAP-authorised disposal (AGENTS.md §5) — the only permanent-delete path | [not built] |

DTR reviewers may revise the proposed value when approving; the original request
and approved value remain visible. HR and Payroll cannot review their own
requests. Super Administrators may file O.B., overtime and DTR requests for
themselves or a selected employee. Their filings require an HR Administrator
other than the employee concerned to approve or reject them. Existing O.B. and
overtime requests without filer information also require a different HR reviewer.
New administrative cases and license renewal records submitted by a Super
Administrator remain pending until another HR Administrator approves them.

Open DTR correction, overtime, O.B. slip, case/license review, password-reset review,
announcement and request dashboard views receive live refresh signals without
reloading the page.
When the connection is unavailable, the user is informed and the views fall
back to periodic refresh. [exists] A role-based notification bell and Notifications
page tell each user about requests to review, decisions on their own requests and
new announcements; the sidebar marks modules that hold unread notifications.

### Records Officer (not a system role today) [to confirm]
Owns the GRDS/RDS retention periods and NAP Form No. 3 submissions. Needs a
read-only report of record series and dates eligible for disposal review. [not built]

### Applicant (planned role; not a staff role) [not built] [to confirm]
Creates an account, enters personal data in the PDS structure, applies to a vacant
position and uploads supporting documents. HR reviews the application and decides
whether the applicant is eligible for the position. Interviews and examinations happen
outside the system, and current employees do not apply through it. Applicants have no
access to any staff or admin screen. Design: [DDD-MODULAR-MONOLITH.md](../architecture/DDD-MODULAR-MONOLITH.md).

---

## 2. Usability and accessibility standards

Apply to every page. A page that fails one of these is not done.

### Language and messages
- Plain English, in the vocabulary PCGG staff already use (DTR, O.B. slip, plantilla,
  SALN, step increment). Filipino labels are not required unless HR requests them
  [to confirm].
- Error messages say **what happened and what to do next**, e.g. "This plantilla item
  is already filled. Choose a vacant item or unseat the current holder first." Never
  show raw server text, error codes or "Request failed".
- Validation happens on the form, next to the field, before submitting where
  possible. The user's input is never cleared because of an error.
- Every action that saves data shows a clear success confirmation.

### Safety
- Irreversible or high-impact actions (finalise payroll, archive an employee, unseat
  from plantilla, approve/reject a request, rebuild attendance) require a
  confirmation dialog that names the record affected.
- Users only see the menu items and buttons their role can actually use; nothing
  shows a button that then fails with "Insufficient permissions".
- Records are archived, never permanently deleted, from normal screens (AGENTS.md §5).
  The wording says "Archive", not "Delete".

### States
- Every list and dashboard has a loading state, an empty state that explains why it is
  empty and what to do, and an error state with a retry.
- Long-running actions (payroll generation, biometric import, CrossChex sync) show
  progress and do not freeze the page; leaving the page does not cancel them silently.

### Accessibility (target: WCAG 2.1 Level AA) *proposed*
- Everything works with keyboard only; visible focus outline; logical tab order;
  dialogs trap and return focus.
- Text contrast at least 4.5:1 (3:1 for large text and icons that carry meaning).
  Status is never shown by colour alone (Present/Late/Absent also has a label).
- All form fields have visible labels; icons-only buttons have accessible names.
- Usable at 200% browser zoom without horizontal scrolling on content pages.
- Tables have header cells; pagination is announced to screen readers.

### Devices and browsers *proposed*
- Desktop first for HR, Payroll and Finance work: current Chrome and Edge on Windows,
  1366×768 and up.
- Self-service pages (My Profile, Attendance/DTR, O.B. slips, overtime, DTR
  corrections, announcements, WFH clock) must be usable on a phone (360 px wide).
- Works on the PCGG office network and over the public internet.

---

## 3. Speed and availability targets *proposed*

| Measure | Target |
|---------|--------|
| Page load after login (typical page) | ≤ 2 s on the office network |
| List / search / filter response | ≤ 1 s for up to 1,000 rows |
| Save a form | ≤ 1 s |
| Print preview of DTR / payslip / PDS | ≤ 3 s |
| Payroll generation, whole agency, one period | ≤ 60 s, with progress shown |
| CrossChex punch visible in HRIS attendance | ≤ 15 min (webhook: ≤ 2 min) |
| Availability during office hours (Mon–Fri 07:00–19:00 PHT) | ≥ 99.5% per month |
| Planned maintenance | Outside office hours, announced in-app at least 1 working day ahead |
| Data loss on failure (recovery point) | ≤ 15 min — managed DB point-in-time restore |
| Time to restore service (recovery time) | ≤ 4 h |

Notes:
- **The current Render free tier cannot meet these.** It sleeps when idle, so the first
  request can take 30 s or more, and it misses CrossChex webhooks while asleep. Production
  needs an always-on paid instance (AGENTS.md §10).
- Payroll cut-off days are peak load; schedule no maintenance in the 3 working days
  before a payroll cut-off [to confirm dates with Payroll].

---

## 4. Official forms and print requirements

General rules for every printable form:
- Matches the **current official template** exactly: field order, labels, numbering,
  form number and revision date in the footer. Not "inspired by".
- Paper size and margins are those of the official form; printing at 100% scale fills
  the page without clipping or extra blank pages. Paper size per form is
  [to confirm with HR] — the app currently uses 8.5×11 in for print templates.
- Prints from Chrome and Edge without the user changing print settings beyond
  choosing the printer; no browser header/footer text on the form.
- Shows "nothing to declare" markers (e.g. N/A) where the official instructions
  require them, instead of blank cells.
- User data is HTML-escaped (AGENTS.md §5). Printing works under the CSP (no inline
  scripts).
- Names on the form come from the HRIS employee record, never from device or import
  data.
- Each printed form shows when it was generated and by whom where the official form
  allows a reference or control number.

| Form | Used for | Who prints | Status / notes |
|------|----------|------------|----------------|
| **CS Form No. 212 (Revised 2025)** — Personal Data Sheet, with Work Experience Sheet attachment | Appointments, promotions, 201 file | Employee (own), HR (any) | [exists] `printTemplates.generatePDSForm`. Verify page breaks, all 4 pages, Work Experience Sheet [to confirm]. |
| **CS Form No. 48** — Daily Time Record | Monthly attendance, payroll basis, COA audit | Employee (own), HR, Supervisor (own dept) | [exists] `DTRView.jsx`. Must show both halves (1st–15th / 16th–end) as on the official form, the certification and verification signature blocks, undertime totals, and use FaceDeep 3 punches once §7.1 ships. |
| **CS Form No. 6 (Revised 2020)** — Application for Leave, with Instructions and Requirements | Leave filing and approval | Employee (own), HR, Supervisor (own dept) | [exists] `leaveForm.js` (A4, 2 pages; items 1–7.D, with 7.A–7.D filled once HR acts). |
| **Payslip** | Per pay period | Employee (own) [to confirm], Payroll | [exists] `Payslip.jsx`. Layout per PCGG Accounting's current payslip [to confirm]. |
| **SALN** — CSC-prescribed form (as revised) | Annual filing | — | Retired; existing records are preserved but inaccessible through the application. Official print form not built. |
| **Authority to Travel / O.B. Slip** (PCGG internal format) | Official business outside office | Employee, approver | [partial] — confirm PCGG's current template [to confirm]. |
| **Overtime authority / accomplishment report** (PCGG internal format) | OT approval and payment | Employee, Supervisor, Payroll | [not built] as a print form [to confirm template]. |
| **Service Record** | Employment history certification | HR | [not built] [to confirm template]. |
| **Certificate of Employment** | On request | HR | [not built] [to confirm template]. |
| **NAP Form No. 3** — Request for Authority to Dispose of Records (revised 2012) | Records disposal requests (AGENTS.md §5) | Records Officer / HR | [not built]. Items must cite GRDS/RDS item numbers and list only records past retention. |
| Formal reports (lists, summaries) | Management and audit | HR, Payroll, Finance, Supervisors | [exists] `printTemplates.generateFormalReport`. |

---

## 5. Definition of done (end-user side)

A feature is done when:
1. It covers the role tasks above that it touches, for every role that uses it.
2. It meets §2 (usability/accessibility) and, where measurable, §3 (speed).
3. Any printable output passes a side-by-side check against the official form (§4).
4. A person from the owning office (HR, Payroll/Accounting, Records, ICT) has tried it
   with dummy data and accepted it. Record who and when in the PR description.
5. The page guide (`src/data/guideContent.json`) explains the new or changed workflow.
