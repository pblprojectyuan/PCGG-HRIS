# PCGG HRIS - Complete System Guide

**Documentation date:** 9 November 2026  
**System:** Presidential Commission on Good Government Human Resource Information System  
**Audience:** Employees, supervisors, HR, Payroll, Finance/Audit, ICT administrators, developers, and project evaluators  
**Basis:** Static review of this repository's application code, schema, migrations, configuration, and existing specifications.

This guide explains what the system is for, who uses it, its requirements,
technology, data, workflows, installation, and operational responsibilities.
It is a description of this checkout, not evidence that a production deployment
is running or that all requirements have been accepted.

No live employee database, real-data backup, cloud account, or biometric device
was accessed to prepare this guide. No application behavior was changed.

## Contents

1. [System overview and scope](#1-system-overview-and-scope)
2. [Users, stakeholders, and permissions](#2-users-stakeholders-and-permissions)
3. [System requirements](#3-system-requirements)
4. [Technology stack and its purpose](#4-technology-stack-and-its-purpose)
5. [Architecture and data ownership](#5-architecture-and-data-ownership)
6. [Feature and screen catalogue](#6-feature-and-screen-catalogue)
7. [User workflows](#7-user-workflows)
8. [Database design and data dictionary](#8-database-design-and-data-dictionary)
9. [External integrations](#9-external-integrations)
10. [API guide](#10-api-guide)
11. [Installation and configuration](#11-installation-and-configuration)
12. [Deployment and infrastructure](#12-deployment-and-infrastructure)
13. [Security, privacy, and records management](#13-security-privacy-and-records-management)
14. [Operations, backup, and troubleshooting](#14-operations-backup-and-troubleshooting)
15. [Testing and acceptance](#15-testing-and-acceptance)
16. [Limitations and production-readiness checklist](#16-limitations-and-production-readiness-checklist)
17. [Glossary](#17-glossary)
18. [Source documentation and maintenance](#18-source-documentation-and-maintenance)

## Reading the status labels

| Label | Meaning |
|---|---|
| Implemented | A corresponding implementation is present in this checkout; this is not a claim of live acceptance testing. |
| Partial | Some functionality exists, but an interface, integration verification, or required workflow is missing. |
| API-only | Backend operations exist without a dedicated user-facing screen. |
| Planned | Specified or proposed, but not a delivered workflow in this checkout. |
| Retired | Removed from active workflows; historical tables or compatibility reads may remain. |
| Target | A proposed requirement, not a measured result or contractual service level. |

The engineering rules in [AGENT instructions](../setup/AGENTS.md) and end-user
requirements in [PRODUCT.md](../product/PRODUCT.md) remain authoritative. Where older documents disagree with
current code, this guide identifies the difference rather than silently treating
the desired behavior as implemented.

## 1. System overview and scope

### 1.1 Purpose

PCGG HRIS is a browser-based personnel administration and employee self-service
application. It connects employee records, organizational assignments, attendance,
payroll preparation, compliance records, and reporting in one system.

Its main objectives are to:

- Maintain an employee's electronic personnel record and Personal Data Sheet.
- Track official plantilla appointments separately from actual deployment.
- Consolidate attendance from biometric devices, WFH clocking, and approved corrections.
- Support O.B. slips, overtime, and shift-change requests and approvals.
- Prepare payroll using salary grades, attendance, earnings, and deductions.
- Organize private employee documents and compliance information.
- Provide role-scoped reports, announcements, and an audit history.
- File and approve leave on CS Form No. 6 (Revised 2020) with VL/SL credit deduction; receive CTO and legacy leave information from HRDD.

### 1.2 Scope boundaries

| In scope | Not a delivered capability of this checkout |
|---|---|
| Personnel records, PDS, organizational structure, plantilla, employment history | Recruitment portal or applicant tracking |
| Attendance, DTR, WFH clocking, time-related requests | Face recognition performed by the HRIS itself |
| Payroll preparation, stored payroll records, adjustments, payslips | Bank payment execution or a complete general ledger |
| Leave filing/approval (CS Form No. 6), VL/SL credits, CTO balance display and HRDD integration | CTO filing and approval |
| Documents, administrative cases, licenses, PDS-based training overview | Fully automated compliance certification or legal determination; SALN records module is retired |
| Reporting, audit, and announcements | A complete NAP-authorized records-disposal system |
| CrossChex push/pull integration code | A complete CrossChex monitoring and unmatched-punch user interface |

This is a React single-page application with an Express API, not a native mobile
application. Mobile-browser usability is a product target, especially for self-service.

### 1.3 Main information lifecycle

```text
HR establishes organization, plantilla, employment types, and salary grades
  -> HR creates employee, account, deployment, and applicable plantilla seat
  -> Employee maintains permitted PDS information
  -> Devices / WFH / HR corrections produce attendance
  -> Supervisors and HR review time-related requests
  -> Payroll reviews attendance, HRIS-approved and HRDD leave, earnings, and deductions
  -> Payroll generates, checks, adjusts, and releases payroll records
  -> Authorized users print forms and review reports and audit history
  -> Records are preserved, archived, backed up, and reviewed for retention
```

## 2. Users, stakeholders, and permissions

### 2.1 Application roles

There are six named application roles. Login uses **Employee ID**, not a public
self-registration workflow. Privileged users also have their own employee
self-service responsibilities.

| Role | Main responsibilities | Important restrictions or caveats |
|---|---|---|
| Regular Employee | Maintain permitted parts of own PDS; inspect own attendance/DTR; use WFH clock; file O.B., overtime and DTR corrections; view own training, released payslips and announcements; manage password/MFA | Cannot change official identity, appointment, salary, role, or other employees' protected records. My Payslips lists only the signed-in employee's released records. Shift changes are retired. |
| Department Supervisor | Review department employees; approve/reject time-related requests; run department reports; perform own self-service tasks | My Payslips is personal; the sidebar does not offer a department payroll module. Not authorized to manage another employee's document folders. |
| HR Administrator | Employee onb oarding and official-record correction; organization, plantilla, salary grades, shifts, holidays; document and compliance administration; announcements; audit review | HR authority is not blanket authority for every endpoint. Some operations, such as payroll unarchive, require Super Administrator specifically. |
| Payroll Officer | Prepare and review payroll; maintain employee earnings/deductions and tax distributions; adjust and release payroll; print payslips | Does not receive HR-only document management, license administration, or organizational maintenance permissions. |
| Finance / Auditor | Read payroll and reports for financial review and traceability | Financial visibility is not payroll mutation authority or access to private personnel document folders. Complete figure-to-input tracing remains partial. |
| Super Administrator | Broad HR and payroll administration; elevated recovery operations such as payroll unarchive; account/role-related administration through available workflows | Not proof of a separate account-management console. NAP disposal is not implemented, and privileged actions must still follow approved records rules. |

Permission evidence:
[backend access helpers](../../server/middleware/access.js),
[authentication middleware](../../server/middleware/auth.js),
[frontend role helpers](../../src/context/AuthContext.jsx),
[sidebar navigation](../../src/components/Sidebar.jsx), and
[application routes](../../src/App.jsx).

### 2.2 Permission model

Access is checked at more than one level:

1. **Authentication:** Is the session token valid?
2. **Role:** May this category of user perform the action?
3. **Ownership:** Is this the user's own employee record?
4. **Department:** For applicable supervisor operations, is the employee in scope?
5. **Record state:** Is the record active, archived, released, vacant, or otherwise eligible?

The sidebar is a navigation aid, not a security boundary. An API can expose a
role-scoped read even if the corresponding sidebar item is hidden. Conversely,
opening a URL does not grant authorization.

### 2.3 Stakeholders outside the six roles

| Stakeholder | Responsibility |
|---|---|
| HRDD | Owns CTO balances; may still push leave balances and externally decided leave records |
| Records Officer | Confirms retention schedules and disposal authority; not a separate implemented application role |
| ICT / infrastructure administrator | Hosting, TLS, databases, Redis, SMTP, device integration, backup, recovery, monitoring, and incident response |
| Accounting / Payroll policy owner | Confirms salary, contribution, tax, overtime, holiday, and payroll-release rules |
| Anviz / CrossChex administrator | Cloud account access, developer capability, device enrollment, employee work numbers, and vendor payload verification |
| Management / auditors | Consume authorized reports and review process traceability |

## 3. System requirements

### 3.1 Functional requirements

These identifiers are a reading aid for this guide, not replacements for the
canonical product requirements.

| ID | Requirement | Current coverage |
|---|---|---|
| FR-01 | Authenticate by Employee ID and password; support MFA, password change/reset, and email verification | Implemented; working SMTP is needed for mail-dependent flows |
| FR-02 | Restrict actions by role, ownership, and applicable department | Implemented controls; department-scoping caveats require validation |
| FR-03 | Create and maintain employee records, PDS, employment type, status, and history | Implemented |
| FR-04 | Maintain departments, divisions, sub-units, official plantilla, deployment, salary grade, and step | Implemented |
| FR-05 | Permit employee self-service edits while preserving HR-controlled identity and employment fields | Implemented |
| FR-06 | Capture attendance through supported imports, CrossChex, and eligible WFH clocking | Implemented code; live CrossChex behavior requires verification |
| FR-07 | Show attendance and print monthly DTR | Implemented; official-template acceptance still required |
| FR-08 | Submit and review O.B. slips, overtime, and DTR corrections | Implemented; Super Administrator filings require another HR Administrator's review. Shift changes are retired. |
| FR-09 | Maintain shifts, holiday calendars, and work suspensions | Implemented; generated holidays require official-calendar review |
| FR-10 | File, certify and approve leave (CS Form No. 6) and use approved leave in attendance and payroll | Implemented; HR Administrator/Super Administrator approve; HRDD leave records are still merged into payroll |
| FR-11 | Prepare payroll from salary and period inputs, save drafts, apply adjustments, release, and print payslips | Implemented workflow; computation and input-completeness caveats below |
| FR-12 | Configure earnings, deductions, and tax distribution records | Implemented |
| FR-13 | Organize employee document folders with authenticated access and action logging | Implemented; no general restore UI or antivirus scanning |
| FR-14 | Maintain administrative cases and license renewal metadata | Implemented; SALN module retired and prescribed SALN printing not built |
| FR-15 | Display learning and development from PDS | Implemented read-only overview |
| FR-16 | Publish announcements and generate authorized reports and audit views | Implemented |
| FR-17 | Review unmatched biometric punches and sync health | API-only; no dedicated operational screen |
| FR-18 | Reconcile attendance before CrossChex retention expiry and perform authorized disposal | Planned |

### 3.2 Business and data requirements

- Each employee has a stable Employee ID connecting personnel, attendance, payroll,
  documents, and other employee-specific records.
- Official identity and appointment corrections belong to HR, not employee self-service.
- A plantilla item represents an authorized position. Official assignment and
  actual deployment are distinct.
- Payroll eligibility depends on usable salary-grade data; a position title alone
  does not guarantee a computable salary.
- Approved DTR corrections must survive attendance reconstruction.
- HRIS is the system of record for leave applications and VL/SL deductions (client requirement, 2026-12); HRDD remains authoritative for CTO.
- Uploaded personnel files are private and require durable storage.
- Historical HR records must be retained under the approved records policy.
- A demo database and a real-employee production database must remain separate.

### 3.3 Non-functional requirements

The following are **proposed product targets**, not performance measurements:

| Area | Target or requirement |
|---|---|
| Typical post-login page load | At most 2 seconds on the office network |
| List/search/filter | At most 1 second for up to 1,000 rows |
| Form save | At most 1 second |
| Print preview | At most 3 seconds |
| Agency-wide payroll generation | At most 60 seconds with progress feedback |
| Biometric visibility | Within 15 minutes by polling; within 2 minutes by webhook |
| Office-hours availability | At least 99.5% monthly, Monday-Friday, 07:00-19:00 PHT |
| Recovery point / recovery time | Proposed RPO of 15 minutes and RTO of 4 hours |
| Accessibility | Proposed WCAG 2.1 AA; keyboard use, visible focus, labels, contrast, accessible dialogs |
| Browsers and devices | Proposed current Chrome/Edge on Windows; desktop-first, with self-service usable at 360 px width |
| Safety and usability | Clear loading/empty/error states, understandable validation, success feedback, and confirmation for high-impact actions |
| Security | Server-side authorization, bounded requests, TLS, parameterized SQL, private file access, and secret management |

See [PRODUCT.md](../product/PRODUCT.md) for the full targets and items requiring office sign-off.

### 3.4 Software, hardware, and external prerequisites

| Environment | Requirements |
|---|---|
| User workstation | Supported browser, network access to the application, and printer/PDF capability if forms are needed |
| Local development | Node.js 20 as declared by the project, npm 10, PostgreSQL 17+, PostgreSQL 18 `psql` client for dump imports, and Git Bash for shell-based checks |
| Container deployment | Docker Engine and Compose; the operator guide proposes Ubuntu 22.04/24.04, 2 vCPU, 4 GB RAM, and 40 GB SSD minimum |
| Production API | Always-on runtime, production Redis rate-limit store, strong secrets, TLS, and correctly configured public URLs |
| Persistent data | PostgreSQL backup/PITR arrangement and durable upload storage with a separate backup |
| Email flows | Working Gmail SMTP credentials for the current mail helper |
| CrossChex | Supported terminal/cloud setup, enabled developer access, region endpoint, API credentials, device serial allow-list, and employee work-number mapping |
| HRDD sync | Shared integration key, agreed identifiers and data contract, and network reachability |

Node.js 20 is the repository's declared baseline, not a statement that its
maintenance/security support remains adequate indefinitely. ICT must review
runtime support before production approval.

### 3.5 Cross-device and cross-platform compatibility baseline

The application is accessed through a browser; no Windows-only client is needed
for employee self-service. The compatibility target is modern Chrome, Edge,
Firefox and Safari (current and previous stable releases) on supported Windows,
macOS, Linux, Android and iOS/iPadOS versions. This target is not certification
of every operating system or browser.

Implemented shared behavior:

- Phone/tablet navigation uses a dismissible drawer; desktop retains the sidebar.
- Forms, filters, cards and page headers reflow. Wide tables/profile tabs scroll
  inside their own areas instead of widening the entire page.
- Touch controls are roomier, input focus does not require disabling zoom,
  reduced-motion preferences are respected, and modal content can scroll on
  short screens. Screen breakpoints do not resize prescribed printed forms.
- Existing signed-in upload/download flows remain private and permission-based.
  Downloads use a shared browser helper with portable suggested filenames and
  delayed cleanup. DTR review displays attached JPEG/PNG images inline and
  offers a download for images and PDFs without opening a popup.
- Browser MIME labels are not treated as authoritative file types. Supported
  filename extensions and server content signatures determine acceptance;
  DTR supporting files are limited to 10 MiB. Files such as HEIC must first be
  converted to an allowed format. This is not a malware-scanning service.
- CSV exports/imports account for common cross-platform spreadsheet behavior.

Users select files using their browser's normal file picker and save/open them
using that device's download controls. The system does **not** create public
sharing links, bypass ownership checks or add recipients to a record.

Release acceptance must test login, navigation, a long form, table scrolling,
file upload/download, errors, 200% zoom, rotation and print/PDF on real target
devices. Viewport emulation alone cannot verify Safari/Firefox rendering, OS file
pickers, virtual keyboards or filesystem behavior.

The initial synthetic browser checks cover representative pages at 360, 768,
1024, 1366 and 1920 CSS pixels without document-level horizontal overflow, plus
phone upload/PDS and login checks. Automated frontend/backend tests cover
transfer validation and cleanup. See
[the checkout compatibility evidence](CURRENT-STATE.md#cross-device--file-portability-baseline---2026-11-09)
for the exact tested scope, deployment requirements and remaining device checks.

## 4. Technology stack and its purpose

Versions below are dependency ranges declared in the manifests, not a guarantee
of the exact versions installed on a deployed host.

| Layer / technology | Declared range or baseline | Purpose in this system |
|---|---|---|
| JavaScript / JSX | Frontend ES modules; backend CommonJS | Primary application language and module formats |
| React / React DOM | 18.3.x | Component-based browser interface |
| React Router DOM | 6.28.x | SPA navigation, nested routes, and route guards |
| Vite / React plugin | 5.4.x / 4.3.x | Local development server, API proxy, and optimized frontend build |
| Plain CSS | Project styles | Shared design tokens and component/page styling; no general UI framework is declared |
| Mulish / Fontsource | Self-hosted variable font | Application-wide typography including chart text; bundled locally rather than requested from Google Fonts |
| Chart.js / react-chartjs-2 | 4.5.x / 5.3.x | Charts in dashboards and reports |
| React Context | Built into React | Session state and shared application data through AuthContext and DataContext |
| Node.js | 20 | Backend JavaScript runtime |
| Express | 4.22.x | HTTP API routing, middleware, and optional built-SPA hosting |
| PostgreSQL / `pg` | PostgreSQL 17+ / `pg` 8.13.x | Relational records, JSONB fields, constraints, transactions, and connection pooling |
| Redis / redis client | Redis 7 in Compose; client 5.x | Shared production rate-limit counters, not the primary HR database |
| `jsonwebtoken` / `bcrypt` | 9.x / 5.x | Signed JWT session credentials and password hashing |
| `speakeasy` / `qrcode` | 2.x / 1.5.x | TOTP MFA and authenticator enrollment QR codes |
| `helmet` / `cors` | 8.x / 2.8.x | HTTP security headers and cross-origin policy |
| `express-rate-limit` / `rate-limit-redis` | 8.x / 4.x | Request and identity/resource protection |
| `multer` / `form-data` | 2.x / 4.x | Multipart upload handling and form-data support |
| `axios` | 1.20.x | Backend HTTP client capability, including external integration work |
| `nodemailer` | 8.x | Verification/reset email delivery |
| `csv-parse`, `csv-stringify`, `xlsx` | 7.x, 6.x, 0.18.x | Tabular import/export and spreadsheet handling |
| `dotenv` | 16.x | Loading local application configuration |
| Vitest / Testing Library / jsdom | Frontend development dependencies | Frontend and pure-domain tests |
| Jest / Supertest | Backend development dependencies | Service and HTTP-route tests |
| `fast-check` | 4.x | Property-based tests |
| Docker Compose / NGINX | Repository deployment tooling | Single-VM orchestration, reverse proxy, TLS, persistent volumes, and network isolation |
| Vercel / Render / Neon | Alternative split-hosting configuration | Static frontend, API runtime, and managed PostgreSQL respectively |

The application is not a Next.js project. The outer repository's package files
and [Neon helper](../../../../neon.ts) are tooling, not the HRIS application root.
Use the [application manifest](../../package.json) and
[server manifest](../../server/package.json) for application dependencies.

## 5. Architecture and data ownership

### 5.1 Logical architecture

```mermaid
flowchart TD
    U[Employee / Supervisor / HR / Payroll / Finance] --> B[Browser: React SPA]
    B --> A[Shared API helper and Bearer session]
    A --> E[Express authentication, authorization, validation, budgets]
    E --> S[Domain services]
    S --> P[(PostgreSQL)]
    E --> R[(Redis rate counters)]
    S --> F[Private upload storage]
    D[Anviz FaceDeep 3] --> C[CrossChex Cloud]
    C --> I[CrossChex webhook / polling]
    I --> S
    H[HRDD leave system] --> HAPI[API-key authenticated integration]
    HAPI --> S
    S --> M[SMTP email delivery]
```

Normal browser requests follow:

```text
React page -> src/utils/api.js -> /api/resource
  -> route authentication / role checks / validation
  -> domain service -> PostgreSQL or private storage
  -> JSON or authenticated file response -> page
```

### 5.2 Backend domains

| Domain | Responsibility |
|---|---|
| Identity | Accounts, login, passwords, MFA, email verification, and reset operations |
| Core HR | Employees, PDS, employee lifecycle, deployment, organization, plantilla, and employment history |
| Attendance | Daily records, punches, shifts, time-related requests, holidays, and corrections |
| Compensation | Payroll records/adjustments, salary grades, earnings, deductions, and tax distribution |
| Leave | CS Form No. 6 applications, rules, documents, HR approval, VL/SL credits and credit ledger |
| Learning and development | Read-only overview of PDS learning/development entries |
| Compliance and records | Employee documents/folders, licenses, and administrative cases; SALN records retained but module retired |
| Communications | Announcements |
| Reporting | Report queries and audit-trail services |
| Integrations | HRDD synchronization and CrossChex coordination |
| Events and outbox | Internal event publication and durable queued event delivery |

The backend is a **modular monolith**, not a set of independently deployed
microservices. Services receive dependencies such as the database pool. Some
legacy helper-level database access remains; the layering rules are stronger than
all existing legacy implementation.

### 5.3 Systems of record

| Information | Authoritative source | Implication |
|---|---|---|
| Employee/PDS, accounts, organization, payroll, compliance, audit | PostgreSQL | Database loss cannot be repaired from CrossChex |
| Original terminal attendance punches | CrossChex Cloud, with a durable HRIS copy | Cloud re-pull is only an attendance recovery option while vendor records remain available |
| Daily attendance | Derived HRIS records | Rebuild must respect shifts/WFH and preserve approved DTR corrections |
| Approved DTR corrections | PostgreSQL | They do not exist in CrossChex |
| Leave applications and VL/SL credits | HRIS leave module | HRDD leave pushes still upsert balances and external records |
| Uploaded file bytes | Private server storage | SQL metadata alone is not a file backup |
| Rate counters | Redis | Redis is an operational dependency, not an employee record repository |

### 5.4 Events and background work

The [outbox migration](../../server/migrations/add-domain-outbox.sql) adds durable
internal events. A transaction can persist a domain change and its event together.
When enabled, the relay delivers events at least once; consumers must be
idempotent. Do not enable the relay before handlers are registered.

Other background work includes CrossChex polling when configured and holiday
calendar generation at startup and periodically, currently every six hours.
Background code existing in the repository does not establish that it is enabled
on a deployed host.

## 6. Feature and screen catalogue

Routes below are browser routes, not API endpoints. Visibility and permitted
actions depend on role and record ownership.

| Area | Browser route(s) | Use / current behavior |
|---|---|---|
| Login and recovery | `/login`, `/password-reset`, `/verify-email` | Session establishment, recovery, and email verification |
| Dashboard | `/dashboard` | Role-relevant overview; the HR view includes a retirement forecast listing active employees reaching the CSC compulsory age of 65 within five calendar years (an estimate from PDS birth dates) |
| Employees | `/employees`, `/employees/:id` | Search/filter employees; HR onboarding and official profile maintenance |
| My Profile | `/my-profile` | Own personnel record, PDS, permitted edits, and related employee information |
| Settings: Profile Management | `/settings` | Own profile photo with preview/save, profile summary and editable PDS contact email/mobile/telephone; links to full PDS, security and appearance. Official identity/employment and registered account email remain read-only. |
| Settings: Account Security | `/account/security` | Password and MFA management; moved to the bottom Settings section |
| Settings: Appearance | `/settings/appearance` | Classic, Soft Navy and Deep Navy workspace palettes; saved in this browser only |
| Attendance | `/attendance` | Attendance lists and employee/month navigation; Attendance & Absence chart for HR Administrators and Super Administrators only |
| DTR | `/attendance/dtr/:empId/:month` | Monthly daily time record and print view |
| Biometric import | `/attendance/simulator` | Import/simulation utility; the legacy URL is not a CrossChex monitoring screen |
| WFH Time Clock | `/attendance/wfh-clock` | Eligible WFH time-in/time-out |
| O.B. Slips | `/pass-slips` | Official-business requests and review |
| Overtime | `/overtime` | Overtime filing and review |
| Shift Changes | `/shift-changes` | Shift-change requests and review |
| DTR Corrections | `/dtr-corrections` | Attendance correction requests and HR action |
| Shift Management | `/shifts` | Shift templates and employee assignments |
| Holidays and Suspensions | `/holidays` | Year-specific holiday calendars and official work suspensions |
| Payroll | `/payroll`, `/payroll/generate` | Stored payroll records, preparation, preview, and release workflow |
| Payslip and adjustment | `/payroll/payslip/:payrollId`, `/payroll/adjust/:payrollId` | Record-specific output and authorized adjustment |
| Earnings | `/earning-types`, `/employee-earnings` | Earning definitions and employee-specific assignments |
| Deductions | `/deduction-types`, `/employee-deductions` | Deduction definitions and employee-specific assignments |
| Tax Distribution | `/tax-distributions` | Scheduled/distributed tax-related deductions |
| Departments and structure | `/departments`, `/org-structure` | Departments, divisions, and sub-unit organization |
| Plantilla | `/plantilla` | Authorized items, vacancies, occupancy, and assignment |
| Salary Grades | `/salary-grades` | Salary schedules and grade/step maintenance |
| Employment Types | `/employment-types` | Employment-type reference data |
| Document Repository | `/documents` | HR employee index; documents are organized under profile subfolders |
| License Renewals | `/licenses`, `/licenses/reference-data` | PDS eligibility-linked overview, renewal metadata, and lookup maintenance |
| Administrative Cases | `/administrative-cases` | Case records and case-type references |
| SALN | `/saln` | Retired and hidden; direct links redirect to the dashboard. Existing records are preserved. |
| Training and Development | `/training` | Read-only overview sourced from PDS learning/development |
| Announcements | `/announcements` | Employee communications and authorized publishing |
| Reports | `/reports` | Role-scoped formal reports and analytics |
| Audit Trail | `/audit` | Authorized review of recorded actions |

The dedicated Positions Manager, Promotion Tracks, salary-conversion screen,
training promotion assessment, and separate training-entry/verification workflow
are **retired**. Salary Grade management and Plantilla remain active. See
[feature retirements](../product/FEATURE-RETIREMENTS-AND-UPDATES-2026-10-23.md).

## 7. User workflows

### 7.1 First login and account security

1. Obtain the Employee ID and initial credentials from the authorized administrator.
2. Open the application and enter the Employee ID and password.
3. Complete the MFA challenge if MFA is enabled.
4. Complete email verification if the account requires it.
5. If required, request a verification code by email and change the initial password before accessing the application. Sign in again with the new password.
6. Optionally configure an authenticator app under **Account Security**. Sign out when finished, especially on a shared workstation.

The verification email is sent when an employee account is created. Signing in
before verification sends the same still-valid link again, rather than
invalidating the first email. A manually requested replacement link invalidates
the previous link; each link expires 24 hours after it is first issued.

The frontend keeps its session token in browser `sessionStorage` and restores the
session through `GET /api/auth/me`. Invalid/expired API sessions normally redirect
to login. This is not a cookie-based session implementation.

For forgotten passwords, submit a request on the recovery page. HR reviews it
under **Account Security > Password Reset Requests**; an approved request
sends a six-digit code valid for 15 minutes. Enter the code on the recovery page.
Five incorrect codes invalidate the request; submit a new request after expiry.
For ordinary password changes, request an emailed code from Account Security.
All existing sessions are invalidated after a password change or reset.
Only HR can change an account email address. After a change, the employee must
sign in and request a verification email for the new address; existing sessions
and pending password verification codes are invalidated.
If the employee cannot sign in, completing an HR-approved password reset with
the emailed code also verifies the current address.
If mail does not arrive, contact ICT; do not assume SMTP is configured merely
because the recovery screen exists.

#### Personal profile photo

Open **Settings > Profile Management > Change profile photo**. Choose a JPEG or
PNG up to 2 MB, drag and zoom it inside the square (1:1) crop frame, then select
**Save profile photo**; only the cropped square is uploaded. Cancel
discards the crop without changing the saved photo. The photo follows your
account across browsers/devices and updates the header and sidebar. Photos are
resized for avatars; image metadata is removed. A failed upload keeps the
crop for retry; if saving succeeded but display failed, use **Retry profile
photo**, not another upload.

The API serves only the signed-in account's photo through authenticated reads.
Private files live in `server/uploads/profile-photos`; keep that directory on
persistent, backed-up storage together with the `profile_photos` database table.
Replacements retain archived versions and an audit entry. This feature does not
change PDS contact details, account email, roles or biometric device enrollment.

#### Browser-local appearance

Open **Settings > Appearance** and select **Classic**, **Soft Navy** or
**Deep Navy**. These are similar navy/gold variants with light reading areas,
not dark-mode themes; **Dark** is a low-glare dark workspace. Changes gently
fade in with a soft ripple from the selected option (a synchronized color fade
in browsers without View Transitions); reduced-motion preferences apply changes
instantly. The sidebar and top bar always share the
same color. **Restore Classic theme** returns the original palette. Official
print colors remain unchanged.

The preference persists in this browser's local storage and synchronizes between
open tabs on this origin. It is not account-specific and does not follow users
to other browsers/devices; people sharing the same browser also share this
preference. When storage is blocked, the page displays an error and applies the
theme for the current visit only. Allow storage and select the option again to
retry. No personnel records, permissions or backend settings are changed.

### 7.2 HR setup and employee onboarding

**Before onboarding:** Confirm departments/divisions/sub-units, salary grades,
employment types, and applicable vacant plantilla items.

1. Open **Employees** and choose **Add Employee**.
2. Review the proposed Employee ID and biometric identifier.
3. Enter official identity and contact information.
4. Set deployment: department, division, and applicable sub-unit.
5. Select an eligible vacant plantilla item, or enter the position and employment
   type for an employee without a plantilla item.
6. Confirm applicable salary grade/step, role, status, hire date, and initial
   credentials. Do not accept a shared default password for real use.
7. Save and review the created employee and account.
8. Complete/check the PDS and upload the required 201-file documents.
9. Assign the appropriate shift and verify relevant reference/balance data.
10. Enroll the person in the device/CrossChex system separately and verify work-number mapping.

Provisioning coordinates the employee record, account, leave-balance
initialization, document folders, and employee-created outbox event. Folder
storage preparation and verification email happen after the transaction.

Changing deployment is not the same as changing the employee's official plantilla
seat. Review both values when someone is detailed or reassigned.

Sources: [employee creation UI](../../src/pages/employees/EmployeeList.jsx) and
[provisioning service](../../server/modules/core-hr/employee-provisioning-service.js).

### 7.3 Employee PDS and training maintenance

1. Open **My Profile**.
2. Review personal information, family, education, eligibility, work experience,
   voluntary work, learning/development, and other available PDS sections.
3. Edit permitted fields and resolve validation messages before saving.
4. Ask HR to correct locked official identity or employment fields.
5. Review the generated PDS print output where needed.
6. Open **Training & Development** to inspect the read-only overview.

Training entries are maintained in PDS Learning & Development, not through the
retired standalone training-entry page. License Renewals similarly uses PDS
eligibility entries plus optional renewal metadata.

### 7.4 Attendance and monthly DTR

1. Clock through the assigned biometric terminal on office days.
2. On eligible WFH days, use **WFH Time Clock** for time in and out.
3. Web time-in opens five minutes before the assigned shift, but never before 6:55 AM. Time-out is available one minute after time-in; these limits apply to both regular and WFH web clocks.
4. Open **Attendance**, select the relevant employee/month within your scope, and review entries.
5. If a record is wrong or missing, file a **DTR Correction** with the required details/evidence.
6. Track the request; an employee filing does not itself approve the correction.
7. After review, open the monthly **DTR** and print only after checking completeness.

Super Administrators can check **Enable Simulation Mode** on either web
time-clock page. Edit the separate **Simulated Time In** and **Simulated Time Out**
date/time fields in Asia/Manila before their respective punches. Defaults are
08:00 and 17:00; select the next date for an overnight time-out.
Simulation permits split sessions, weekends, early hours, equal-time punches,
and overnight clock-out. Only one test session can remain open across both
clocks. Older open test sessions display `INCOMPLETE` until closed.
Only the **Super Administrator** role has attendance testing access. In Live Mode
it can clock in at any hour and clock out immediately, including the same recorded
minute. After completing both punches, editable **Saved Time In / Saved Time Out**
fields and **Save Live Attendance Times** update its own real web attendance.
Edits recalculate shift-based status and audit original/new times plus the actual
edit timestamp. Biometric/imported records, other employees' records and attendance
with active DTR corrections cannot be edited this way. Other roles retain their
normal clock-in window, minimum wait and WFH rules. Leave/source conflicts, double
clock-in, clock-out without clock-in and invalid time ordering remain protected.

The simulation log preserves effective and actual server timestamps, labels
all entries `SIMULATED`, and splits confirmed duration across Manila dates.
Admin simulation punches now also write one real attendance row per employee/day,
tagged `SIMULATED`, visible in Attendance Log, reports and subsequent payroll
previews. Split sessions are aggregated without counting break gaps; overnight
work is split at Manila midnight (a daily end at midnight displays `24:00:00`).
Existing ordinary attendance and active DTR corrections block publication, rather
than being overwritten. Existing payroll records are not recalculated.
Unchecking the checkbox returns to the normal server-timed clock immediately.
Earlier isolated simulation sessions remain unpublished until saved or clocked out.
Saved Simulation Log rows have editable Time In/Time Out fields and a **Save**
button. Saving recalculates durations, retains original actual punch timestamps,
and writes an audit entry. Time-out must not precede time-in, and edits cannot
overlap other test sessions. Closed sessions cannot be reopened by clearing
time-out; supplying time-out for an open test session closes it. Saving also
synchronizes real daily attendance and cleans up the previous date when moving a
session. A published session may span at most 31 Manila dates, with at most 100
sessions across both modes per date.
To rerun an earlier test date/time, select **Reset Simulation** and confirm
**Reset Test Logs**. This archives all your Regular and WFH test sessions,
including open sessions, and resets simulation totals. Linked real simulation
attendance rows are archived too, changing subsequent payroll previews.
Original timestamps remain stored and the reset is audited. Ordinary attendance
and existing payroll records are unchanged. Attendance with active DTR corrections
must be reviewed before resetting; at most 5000 linked daily rows can be reset.

HR can download the attendance CSV template, import records, and export the
selected attendance view. The template columns are
`emp_id,date,time_in,time_out`; dates use `YYYY-MM-DD` and times use `HH:MM` or
`HH:MM:SS`. The system derives status from the clock-in time: no punches means
`Absent`, clock-in after 10:00 means `Late`, and clock-in at or before 10:00
means `Present`. Present/late rows require both clock-in and clock-out times.
Imports reject duplicate employee/date entries rather than overwrite existing attendance.
Imported entries are included in subsequent payroll previews for their period;
existing payroll records are not automatically recalculated.

A missing attendance row can indicate an unmatched work number, a cloud-sync
problem, a missing punch, or a schedule issue. The app does not yet provide a
complete employee-facing explanation or unmatched-punch screen.

### 7.5 O.B., overtime, shift-change, and correction requests

1. Open the corresponding menu and create the request for the correct dates.
2. Enter purpose, time/schedule information, and supporting data required by that form.
3. Submit and monitor the recorded status.
4. The authorized supervisor/HR reviewer checks the request and approves or rejects
   it according to the agreed office workflow.
5. Confirm the outcome in attendance or payroll inputs where applicable.

For approved or rejected O.B., overtime and DTR correction requests, the
employee concerned and Super and HR Administrators can select **View result**
for read-only request and decision details. Existing list and approval access
remain unchanged. DTR correction results also preview attached JPEG, PNG and
PDF documents and allow them to be downloaded, subject to existing document
access rules. Administrative-case and license submissions and internal
reports have their own detail views and retain their existing confidentiality
restrictions; their review lists include up to 100 recent processed entries.
O.B. and overtime use one remarks field for filing and review, so the recorded
remarks cannot always be attributed to the reviewer.
These views do not provide an appeal or a way to change the decision.

For planned overtime, select a duration in hours and minutes, up to 3 hours;
the system stores it as decimal hours rounded to two decimal places. The limit
applies to new requests, not existing records or actual hours. An overtime request is not
automatically evidence of payable overtime. Payroll
must check approval, period, hours, and applicable policy.

### 7.6 Payroll preparation, checking, release, and archive

**Responsible roles:** Super Administrator, HR Administrator, Payroll Officer.
Finance / Auditor has read access, not generation/release authority.

1. Confirm employees are active and have valid salary-grade/step information.
2. Check attendance for the period, pending DTR corrections, shift assignments,
   holidays, approved overtime, and HRDD leave/CTO synchronization.
3. Review employee earnings, deductions, and tax distribution settings.
   The Tax Distribution page's Active Distributions section lists non-archived
   draft and released payroll records and their saved tax distribution deduction.
   The payroll list is read-only and links to payslips. It does not change
   payroll amounts, the separate bonus distribution schedules, or tax calculations.
4. Open **Payroll Generation**, choose the period and applicable employee filters.
5. Generate and review the preview, including exclusions and missing salary data.
6. Inspect basic pay, earnings, attendance deductions, contributions, tax, and net pay.
7. Save the payroll records and reconcile the number saved with the intended employee set.
8. Make authorized adjustments and check the resulting payslips.
9. Release only after the Payroll/Accounting approval process is complete.
10. Archive eligible historical records when required. Payroll unarchive is restricted
    to Super Administrator.

**Computation model in this checkout:**

- Standard payroll starts with semi-monthly basic pay of monthly salary divided by two.
- A separate Casual branch uses daily-rate logic.
- Dynamic earnings, attendance-related deductions, approved overtime, employee
  deductions, and tax distributions contribute to the calculation.
- The current calculator includes SSS, PhilHealth, Pag-IBIG, and withholding-tax logic.
  Their presence is not certification that they are the correct contribution
  scheme/rates for every PCGG appointment.
- Net pay is calculated from gross earnings less deductions.
- Accounting must validate actual rates, effective dates, rounding, contribution
  scheme, holiday treatment, and employee-type rules before production acceptance.

**Important implementation limitations:**

- Payroll preview/calculation lives in
  [frontend compensation modules](../../src/modules/compensation/).
  The [payroll API service](../../server/modules/compensation/payroll-record-service.js)
  persists submitted calculated amounts; it is not an independent server-side
  recalculation of every payroll component. This differs from the API-first
  architectural goal.
- [Input loading](../../src/modules/compensation/payroll-generation-service.js)
  catches several supporting-data failures and substitutes empty arrays. A visible
  preview alone does not establish that leave, deductions, earnings, holidays,
  or overtime loaded successfully.
- Saving a batch sends records sequentially; do not assume the whole period is
  one all-or-nothing transaction.
- There is no complete pre-generation gate proving all devices are synced, all
  unmatched punches resolved, and all corrections approved.

### 7.7 Document management

1. HR opens **Document Repository**, expands an employee folder, and selects a
   subfolder to open it in the profile's **Documents** tab.
2. Use **Quick Upload** in the selected subfolder.
3. Choose the saved PDS entry the file supports, confirm its category/title,
   and choose an allowed file.
4. Upload, then verify the folder contents and file count.
5. Use authorized download/view, rename, and **View Log** actions as needed.
6. Use **Archive**, not permanent deletion, when removing a file from active use.

Allowed types are PDF, DOC, DOCX, JPG/JPEG, and PNG, with a 10 MB per-file limit.
The service checks the extension and leading file signature; client MIME alone
is not trusted. This is not antivirus scanning.

The four folders are **Civil Service Eligibility**, **Work Experience**,
**Learning and Development (L&D) Interventions / Training Programs**, and
**Voluntary Work or Involvement in Civic / Non-Government Organizations**.
Employees can upload proof directly in each of these PDS sections after saving
their entries, or use Quick Upload in their Documents tab. Both HR and employees
see **Incomplete** until every entry has an active, available supporting file.
Empty sections require a section supporting document. Unlinked legacy files
do not automatically prove an entry. Editing an entry requires proof for the
updated content; reordering unchanged rows keeps their proof. Completeness
indicates uploaded evidence, not HR verification.

#### Three-working-day reminder

Existing accounts receive three working days from the feature's first rollout.
New accounts receive three working days from creation. Count the three following
Monday-Friday days in Philippine time, retaining the creation time of day;
weekends are excluded, but holidays are not. The deadline is stored and does not
reset on login, restart, PDS edits or uploads.

The regular employee **My Updates** dashboard prominently lists missing
supporting documents in all four sections and the due date.
Manually created users are also prompted to complete/save the necessary PDS
information before attaching proof. Employee creation records whether the
account came from manual entry, CSV import, or the Revised 2026 PDS XLSX import.
Existing accounts have unknown historical origin and receive a general
supporting-document reminder.

After the deadline, reminders say **Overdue**, but users retain normal access
and can still upload. HR and Super Administrators can filter the incomplete PDS
certification proof table on Workforce Updates to show overdue active employees.
Complete entries stop appearing in the overdue list; archived, missing or stale
proof can make the original obligation incomplete again. These checks track
supporting evidence, not certification that every PDS field is complete.

HR manages files; employees can read their own folders/files and upload proof
for their own saved entries. Supervisors,
Payroll, and Finance do not gain access to someone else's personnel files merely
through their roles. Archived documents are not available through normal
view/download and have no general restore UI.

See [document routes](../../server/routes/documents.js) and
[document service](../../server/modules/compliance-records/document-service.js).

### 7.8 Compliance, announcements, and reporting

- **SALN:** Retired and hidden from all users. Existing records are preserved,
  but cannot be accessed through the application.
- **Administrative cases:** HR maintains case details, case type, status, and
  applicable resolution information. New cases submitted by Super Administrators
  require approval by a different HR Administrator.
- **Licenses:** Review PDS-linked eligibility and maintain renewal metadata and
  lookups. New renewals submitted by Super Administrators require approval by a
  different HR Administrator; changed eligibility requires a new submission.
- **Announcements:** Authorized publishers enter the required audience/category/date
  information; employees read applicable posts.
- **Reports:** Select an authorized report, scope, and available filters, inspect the
  result, then print/export where offered.
- **Audit:** HR/Super Administrator review recorded actions; audit coverage is
  implementation-specific and not a guarantee that every action is transactionally logged.

### 7.9 Print outputs

| Output | Coverage / acceptance caveat |
|---|---|
| PDS, CS Form No. 212 Revised 2025 | Generator exists; confirm all pages, work-experience attachment, margins, and current official template |
| DTR, CS Form No. 48 | Monthly print view exists; confirm halves, totals, certification, and signature blocks |
| Payslip | Exists; Accounting must approve the layout and figures |
| Formal reports | Existing report print templates |
| O.B./travel format | Partial; current PCGG template requires confirmation |
| Prescribed SALN, overtime authority/accomplishment, service record, certificate of employment, NAP Form No. 3 | Not delivered as complete official print workflows |

Check print output at 100% scale in supported browsers against the current
office-approved paper template. A print button does not establish form compliance.

## 8. Database design and data dictionary

### 8.1 Storage approach

PostgreSQL stores the business records. The schema combines:

- Relational tables for identities, organization, requests, balances, and transactions.
- `JSONB` for structured PDS information and flexible payroll components.
- Numeric columns for monetary values.
- Date/time columns and string-oriented API formatting.
- Foreign keys, unique indexes, checks, and transactions for integrity.
- Archive fields on selected record families.

The schema-only [database schema](../../database/schema.sql) currently declares 58
base tables. That is **not the final running table count**: startup migrations
add/rename tables and add columns. A deployment's effective schema is the base
schema plus successfully applied migrations.

### 8.2 Main entity relationships

The following is a conceptual view; it is not a complete physical ERD or a claim
that every connection below is a foreign-key constraint.

```mermaid
erDiagram
    DEPARTMENTS ||--o{ DIVISIONS : contains
    DEPARTMENTS ||--o{ SUB_UNITS : contains
    DIVISIONS o|--o{ SUB_UNITS : groups
    PLANTILLA_POSITIONS o|--o| EMPLOYEES : official_seat
    SALARY_GRADES o|--o{ EMPLOYEES : salary_basis
    EMPLOYEES ||--o| USERS : account
    EMPLOYEES ||--o{ ATTENDANCE : daily_records
    EMPLOYEES ||--o{ PAYROLL_RECORDS : payroll
    EMPLOYEES ||--o{ EMPLOYEE_DOCUMENT_FOLDERS : folders
    EMPLOYEE_DOCUMENT_FOLDERS ||--o{ EMPLOYEE_DOCUMENTS : organizes
    EMPLOYEES ||--o{ EMPLOYEE_SHIFTS : assignments
    SHIFT_TEMPLATES ||--o{ EMPLOYEE_SHIFTS : schedule
    EMPLOYEES o|--o{ BIOMETRIC_PUNCHES_RAW : resolves_to
    EMPLOYEES ||--o{ DTR_CORRECTIONS : requests
```

### 8.3 Key entities and fields

| Entity | Important fields / contents | Meaning |
|---|---|---|
| `employees` | Internal `id`, business `emp_id`, `biometric_id`, identity/contact, status, type, `pds`, grade/step, official/deployed references | Central personnel record; PDS is not a separate table per section |
| `users` | Employee linkage, credential hash, role, authentication/security fields | Login identity distinct from the personnel record |
| `departments`, `divisions`, `sub_units` | Hierarchical names, IDs, parent relationships, applicable active/archive state | Actual organization |
| `plantilla_positions` | Item identity, position title, official location, grade, occupancy | Authorized position and seat |
| `salary_grades` | Grade/step salary schedule and related effective metadata | Payroll salary reference |
| `attendance` | Employee, date, time in/out, status, applicable archive fields | Daily attendance, not the raw device event stream |
| `biometric_punches_raw` | Device/work number, timestamp, check type, employee match, raw/source metadata | Durable imported punch copy, including unmatched records |
| `payroll_records` | `payroll_id`, employee, period, basic pay, allowances/deductions JSONB, net/adjusted net, status, computation details, archive fields | Stored payroll result and supporting snapshot |
| `employee_documents` | Employee, document category/title, filename/storage reference, folder slot, archive metadata | File metadata; file bytes remain on private disk |
| `document_subfolders`, `employee_document_folders` | Configured slot/name and employee-folder association | Consistent employee 201-file organization |
| `audit_trail` | Employee/entity, action, actor, old/new values, details, timestamp | Business action trace |
| `domain_outbox` | Event identity, payload, delivery/lease/retry state | Durable internal event handoff |

`employees.id`, `employees.emp_id`, and `employees.biometric_id` are different
identifiers. The first is an internal row key, the second is the HR business/login
identifier, and the third matches a terminal work number where configured.

### 8.4 Table inventory by purpose

This includes the base schema and important migration additions. A table existing
does not imply an active page or maintained workflow.

| Group | Tables |
|---|---|
| Identity | `users`, `password_reset_tokens`, `email_verification_tokens` |
| Core personnel and organization | `employees`, `departments`, `divisions`, `sub_units`, `plantilla_positions`, `positions`, `employment_types`, `employment_history` |
| Attendance and schedules | `attendance`, `attendance_flags`, `shift_templates`, `employee_shifts`, `shift_change_requests`, `dtr_corrections`, `overtime_requests`, `pass_slips`, `holidays`, `work_suspensions` |
| Biometric integration additions | `biometric_punches_raw` (renamed from `biometric_punches`), `integration_sync_state`, `crosschex_webhook_log` |
| Leave / CTO | `leave_requests` (CS Form 6 applications), `leave_credit_ledger`, `leave_balances`, `cto_balances`, `external_leave_records`, `cto_requests` |
| Payroll and compensation | `payroll_records`, `payroll_adjustments`, `payroll_schedules`, `salary_grades`, `earning_types`, `employee_earnings`, `deduction_types`, `employee_deductions`, `tax_distribution_settings`, `tax_distributions`, `recalculation_queue` |
| Documents and compliance | `employee_documents`, `document_access_log`, `employee_licenses`, `license_types`, `issuing_authorities`, `saln_records`, `administrative_cases` |
| Document/case migration additions | `document_subfolders`, `employee_document_folders`, `administrative_case_types` |
| Communications and audit | `announcements`, `announcement_reads`, `audit_logs`, `audit_trail` |
| Historical/support tables, not a feature commitment | `training_records`, `credential_uploads`, `performance_reviews`, `onboarding_tasks`, `migration_log`, `promotion_calculations`, `promotion_list_candidates`, `promotion_lists`, `promotion_requirements`, `promotion_thresholds` |
| Event infrastructure addition | `domain_outbox` |

Legacy training and promotion tables remain for preservation/compatibility.
Active training reads PDS. `leave_requests` again holds live CS Form No. 6
applications; rows filed before 2026-12 are retained legacy records.

### 8.5 Integrity and interpretation

- The schema has foreign keys with different deletion policies, including
  `CASCADE` on some legacy relationships. This is a reason to avoid hard deletion,
  not permission to erase personnel history.
- PDS uses database checks as well as application validation for structure,
  selected identifiers, and value ranges.
- Employee step checks exist; higher-grade special cases also require application rules.
- Punch deduplication uses device, work number, timestamp, and check type.
- Archive state is not represented identically everywhere: payroll uses
  `is_archived`, while other families also use `archived_at` and related fields.
- The database helper preserves SQL `DATE` as `YYYY-MM-DD` strings. Its timestamp
  parsers strip offsets/fractional text; clients must not assume every API timestamp
  is an explicit UTC instant.
- CrossChex normalization separately interprets explicit offsets and currently
  treats naive vendor timestamps as Manila-local time. Verify vendor behavior.

### 8.6 Schema changes and data environments

[server/db.js](../../server/db.js) maintains the startup migration list and applies
eligible files on boot through a separate bounded migration connection.
Files beginning with `seed-` are currently skipped by that startup runner.
Reference-data seeding is therefore not guaranteed by the presence of a filename
in the list.

Migration errors are logged individually and boot can continue. Successful
process startup or a green liveness response does not prove that every migration
completed. Check startup logs for individual failures.

Use the data files only for their intended purposes:

| File | Permitted purpose |
|---|---|
| [schema.sql](../../database/schema.sql) | Schema-only starting point; apply required migrations and reviewed reference data |
| [pcgg_hris_dummy.sql](../../database/pcgg_hris_dummy.sql) | Sanitized local/demo development data only |
| Real-data backup identified in the [database safety notes](../setup/DATABASE-DEMO-DATA.md) | Restricted historical issue; do not open, copy, restore, or redistribute it |

Do not run development reset/seed scripts against real employee data.

## 9. External integrations

### 9.1 Anviz FaceDeep 3 and CrossChex Cloud

```text
Terminal punch
  -> CrossChex Cloud
  -> authenticated webhook OR scheduled/manual pull
  -> normalize, allow-list, and deduplicate
  -> store durable raw punch and event
  -> match work number to employee
  -> recompute affected Manila-local attendance day
  -> attendance/DTR and payroll inputs
```

Current employee resolution checks the work number against `biometric_id` as text,
with an Employee ID fallback. Unmatched punches remain available for HR resolution.
Names supplied by devices are not authoritative employee names.

| Capability | State |
|---|---|
| Header-authenticated webhook | Implemented |
| Scheduled and manual cloud pull | Implemented; requires enabled configuration and credentials |
| Direct-session advisory lock for pull/manual sync | Implemented; requires `DATABASE_URL_DIRECT` |
| Duplicate protection and unmatched handling | Implemented |
| HR status, unmatched list, and work-number resolution | API-only |
| Dedicated device/status/reconciliation UI | Not delivered |
| Specified `crosschex_sync_runs` run-history model and archive reconciliation | Not delivered; current state uses `integration_sync_state` |

The current router exposes webhook, sync, status, unmatched, and resolution
operations; do not assume every endpoint described in the cross-checkout
specification exists here.

**Configuration groups:** `CROSSCHEX_ENABLED`, API base/key/secret, webhook
secret, allowed device serials, timezone, polling enable/interval/lookback/page
size, record/page/deadline limits, and direct database connection.
See [`.env.production.example`](../../.env.production.example) for names and defaults.

Webhook authentication is header-only; query/body secret placement is not a
supported recommendation. Production requires a device serial allow-list.
Never put cloud credentials in frontend build variables.

The project specification describes a five-year notice and six-year cloud
retention boundary. Confirm the actual account/vendor policy before relying on
these dates. Automated expiry monitoring and archive reconciliation are not built.
Face images and biometric templates are not intended HRIS data.

### 9.2 HRDD leave and CTO integration

HRDD pushes information using `X-HRDD-Api-Key`:

| API | Main payload fields |
|---|---|
| `POST /api/integrations/hrdd/leave-balance` | `emp_id`, `vacation_leave` and/or `sick_leave` |
| `POST /api/integrations/hrdd/cto-balance` | `emp_id`, `balance_hours` |
| `POST /api/integrations/hrdd/leave-record` | `external_id`, `emp_id`, date range, leave type, paid/unpaid days, status |

Balances are upserted by employee. Leave records are upserted by external ID, and
approved records are reshaped for payroll's leave-without-pay inputs. Leave filed in
HRIS (section 9.3) is merged with these records for payroll. A leave-balance push
overwrites the current VL/SL figures, including deductions HRIS made; coordinate
which system sends balances.

Without a configured HRDD key, inbound writes reject. Coordinate identifier
mapping, retries, corrections/cancellations, freshness checks, and ownership with HRDD.
Source: [HRDD service](../../server/modules/integrations/hrdd-integration-service.js).

### 9.3 Leave applications (CS Form No. 6, Revised 2020)

Employees file leave at **Leave** (`/leave`); HR may file on an employee's behalf.
The form follows CS Form No. 6 items 1–7.D. Rules from the form's Instructions and
Requirements are enforced by `server/modules/leave/leave-rules.js`:

| Rule | Enforcement |
|---|---|
| Working days | Weekdays minus non-archived holidays; maternity, study, rehabilitation, special leave for women and adoption count calendar days |
| Caps | Maternity 105 days, paternity 7, study/rehabilitation 6 months, special leave for women 2 months per application; SPL 3, solo parent 7, VAWC 10, calamity 5 and forced leave 5 per year |
| Notice | SPL needs one week unless an emergency is described (blocking); VL/solo parent/special leave for women short notice and rehabilitation filed over a week after the accident are flagged for HR |
| Calamity | Dates within 30 days of the calamity |
| Documents | Medical certificate/affidavit (sick leave in advance or over 5 days), proof of pregnancy, proof of delivery + marriage contract, solo parent ID, study contract, VAWC proof, rehabilitation letter + medical certificate, special-leave medical certificate, DSWD placement authority, monetization letter (50% or more), proof of separation, and a clearance for 30+ calendar days or terminal leave |

Supporting documents (PDF/JPG/PNG, 10 MB) are viewable only by the employee and HR.
HR Administrators and Super Administrators approve or disapprove; reviewers cannot act
on their own or self-filed leave, and a Super Administrator's leave needs an HR
Administrator. Approval needs every required document and no attendance on the leave
dates. VL-charged (Vacation, Forced) and SL-charged leave are with pay up to whole
available credits and the rest without pay (HR may lower the paid days); monetization
deducts requested credits and terminal leave commutes all credits. Each deduction and
its 7.A certification are written with a `leave_credit_ledger` entry in one
transaction. HR can cancel approved leave (e.g. recalled in the exigency of the
service), restoring HRIS-deducted credits. Approved dated leave blocks web clock-in
and feeds payroll through `GET /api/leave/payroll-records` with exact with-pay and
without-pay dates. **Print form** produces the two-page A4 CS Form No. 6.
Forced-leave forfeiture at year end and monthly credit accrual are not automated.

### 9.3 Email

The mail helper uses Nodemailer with `SMTP_HOST`, `SMTP_PORT`, and `SMTP_TLS`
(`starttls`, `tls`, or `none`). For Gmail, use port 587 and `starttls`, and set
`SMTP_USER`, `SMTP_PASS` (a Gmail app password), and `SMTP_FROM` locally as
authorized by the organization. Never commit or share the app password.
Messages use the authorized `SMTP_FROM` address without an application-supplied
display name.
Alternatively, `EMAIL_TRANSPORT=apps-script` uses HTTPS for a deployed Google
Apps Script mail web app. Set `APPS_SCRIPT_MAIL_URL` to its `/exec` URL and
`APPS_SCRIPT_MAIL_SECRET` to the same secret as its `MAIL_SECRET` script
property. The web app must run as its authorized owner, accept POST JSON
(`secret`, `to`, `subject`, `text`, `html`), and return `{ "ok": true }` only
after `MailApp.sendEmail` succeeds. Google redirects the response to a one-time
URL; the server follows only a Google content-service redirect. Keep the secret
server-side, use a unique strong secret, and rotate it in both locations if
exposed. The endpoint is publicly reachable and the shared secret allows sending
as its owner; this setup is intended for a controlled demo, not production.
Google account quotas apply, and a successful send is not proof of inbox delivery.
Render Free blocks common SMTP ports; this option uses HTTPS instead.
Set `APP_URL` to the browser-facing URL; replace the local development value
when the application is deployed.
Missing or invalid email configuration is a functional problem for these flows,
not merely an optional notification issue.

## 10. API guide

### 10.1 API behavior

- Base path: `/api`.
- Normal protected requests use `Authorization: Bearer <session-token>`.
- HRDD and CrossChex have separate service authentication.
- Health and public authentication entry points are exceptions to session auth.
- Most endpoints return JSON; authenticated downloads return file bytes.
- Errors generally contain an `error` field; some also include a machine-readable
  `code`. Do not assume one uniform error envelope across every legacy route.
- Frontend requests use the [shared API helper](../../src/utils/api.js), including
  FormData and blob support.

### 10.2 Resource map

| API family | Purpose |
|---|---|
| `/api/health` | Process liveness; does not query PostgreSQL or Redis |
| `/api/auth` | Login, session identity, password, email verification, and MFA operations |
| `/api/employees`, `/api/employment-history`, `/api/employment-types` | Personnel records and employment references/history |
| `/api/departments`, `/api/divisions`, `/api/sub-units`, `/api/organization`, `/api/plantilla` | Organizational structure and authorized positions |
| `/api/positions` | Read-only legacy position compatibility |
| `/api/attendance`, `/api/biometric-import` | Daily attendance, month lookup, WFH operations, and supported imports |
| `/api/shifts`, `/api/shift-changes`, `/api/pass-slips`, `/api/overtime`, `/api/dtr-corrections`, `/api/holidays` | Time rules, requests, and calendars |
| `/api/payroll`, `/api/payroll-adjustments`, `/api/salary-grades` | Payroll records, adjustments, and salary schedules |
| `/api/earnings`, `/api/deductions`, `/api/tax-distributions` | Compensation components |
| `/api/documents` | Folder/file metadata, uploads, authenticated downloads, archive, and access logs |
| `/api/licenses`, `/api/license-types`, `/api/issuing-authorities`, `/api/administrative-cases` | Compliance records and references |
| `/api/saln` | Retired; authenticated requests return 410, existing records are preserved |
| `/api/training` | PDS-based training read model |
| `/api/announcements` | Communications |
| `/api/reports`, `/api/audit`, `/api/audit-trail` | Reporting and recorded actions |
| `/api/integrations/hrdd`, `/api/integrations/crosschex` | Service-to-service synchronization and HR integration operations |

Consult [OpenAPI](../api/openapi.yaml), the
[endpoint catalogue](../api/endpoints.md), and the corresponding
[route implementations](../../server/routes/) for exact methods, parameters,
authorization, and response shapes. Historical generated notes may lag code;
verify integration changes against the actual route/service before connecting a client.

### 10.3 Error handling and resource budgets

| Status | Typical interpretation / response |
|---|---|
| 400 | Invalid input; correct fields or request format |
| 401 | Missing/expired/invalid authentication; sign in again |
| 403 | Role/ownership/department policy rejects the action |
| 404 | Record/route unavailable; archived documents also appear unavailable |
| 409 | Conflict with current record state or another operation |
| 413 | Body, file, or result set exceeds a supported budget |
| 429 | Rate budget exceeded; wait rather than retrying rapidly |
| 500 | Internal failure; ICT should inspect server logs |
| 502 / 503 | Upstream or temporary availability problem; respect `Retry-After` where returned |

Examples of current bounds include a 256 KB CrossChex webhook body, 20 MB
authenticated JSON ceiling, 10 MB document uploads, and bounded connection/query
budgets. Attendance date-bounded reads support windows up to 31 days and a
20,000-row ceiling; unbounded attendance and payroll lists have 5,000-row budgets.
These are rejection limits, not guaranteed pagination or silently truncated results.

Several legacy handlers still map temporary database back-pressure to 500 rather
than 503. See [performance notes](../architecture/PERFORMANCE-ARCHITECTURE.md).

## 11. Installation and configuration

### 11.1 Find the application root

The Git repository has an extra nesting level. Run application commands from the
folder containing the frontend manifest and the `server` and `src` directories:

```powershell
Set-Location 'C:\Git repos\jewelry-web-project\PCGG-HRIS-CROSSCHEX-IMPLEMENTATION\PCGG-HRIS-main\PCGG-HRIS-main'
```

Adapt this path for another checkout. Do not install application dependencies in
the outer tooling package.

### 11.2 Install dependencies and prepare configuration

```powershell
npm install
if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency installation failed.' }
npm install --prefix server
if ($LASTEXITCODE -ne 0) { throw 'Backend dependency installation failed.' }
if (-not (Test-Path '.env')) { Copy-Item '.env.example' '.env' }
```

Edit the local environment file securely. Do not overwrite an existing
configuration or commit credentials.

| Variable / group | Purpose / requirement |
|---|---|
| `DATABASE_URL` | Application PostgreSQL connection |
| `DATABASE_SSL`, optional CA settings | Verified database TLS where required |
| `JWT_SECRET` | Required strong random session-signing secret |
| `PORT` | API port; default 3000 |
| `APP_URL` | Public frontend URL, also used in email links/CORS fallback |
| `CORS_ORIGINS` | Allowed browser origins for split hosting |
| `NODE_ENV` | Deployment mode; production changes runtime protections |
| `FORCE_HTTPS` | Enable behind a correctly configured TLS proxy |
| `RATE_LIMIT_REDIS_URL`, `RATE_LIMIT_NAMESPACE` | Shared protection store; Redis is mandatory in production |
| `DB_*`, `HTTP_*` | Connection, queue, request, and timeout budgets |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_TLS`, `SMTP_FROM` | SMTP relay, TLS mode and authorized sender |
| `SMTP_USER`, `SMTP_PASS`, `MFA_ISSUER` | Email credentials and authenticator label |
| `EMAIL_TRANSPORT`, `APPS_SCRIPT_MAIL_URL`, `APPS_SCRIPT_MAIL_SECRET` | Optional Google Apps Script HTTPS mail transport and server-only secret |
| `HRDD_API_KEY` | Inbound leave-system integration secret |
| `CROSSCHEX_*`, `DATABASE_URL_DIRECT` | Optional biometric integration and direct lock connection |
| `DOMAIN_OUTBOX_*` | Optional event relay and retry configuration |
| `VITE_API_BASE` | Build-time API base only for a separately hosted API; include `/api` |

Use [`.env.production.example`](../../.env.production.example) as the detailed configuration reference.
For local Vite development, `APP_URL` should identify the browser-facing URL,
normally `http://localhost:3000`. For same-origin built hosting on the API server,
it normally identifies that public server URL.

### 11.3 Initialize an isolated demo database

Only run these commands against a newly created, isolated development database:

```powershell
psql -U postgres -c "CREATE DATABASE pcgg_hris;"
if ($LASTEXITCODE -ne 0) { throw 'Database creation failed; check the target before continuing.' }
psql -U postgres -d pcgg_hris -v ON_ERROR_STOP=1 -f '.\database\pcgg_hris_dummy.sql'
if ($LASTEXITCODE -ne 0) { throw 'Demo import failed; inspect the error before starting the API.' }
psql -U postgres -d pcgg_hris -c "\dt"
```

Use PostgreSQL 18 `psql` for the dump's meta-commands. Point the application
connection at this database. Demo account details are documented in the
[database guide](../setup/DATABASE-DEMO-DATA.md); they must never become production credentials.

For a real-employee environment, use schema-only initialization, successful
schema migrations, reviewed reference data, and controlled first-administrator
provisioning instead. Do not restore the demo dump into production. First-admin
automation/reference-data gaps are listed in section 16.

### 11.4 Run development services

On Windows, run `START-DEV.bat` from the repository root to open the backend
and frontend in separate windows. Close those windows to stop the services.

In the first terminal, from the application root:

```powershell
node .\server\index.js
```

In a second terminal at the same location:

```powershell
npm run dev
```

Open `http://localhost:3000`. Vite proxies `/api` to the backend on port 3001.
Changing only the API port without updating the development proxy causes failures.

Check liveness:

```powershell
Invoke-RestMethod 'http://localhost:3001/api/health'
```

Then check the startup migration logs, login, and an authenticated database-backed
screen. A liveness response alone is insufficient.

### 11.5 Build for production

```powershell
$env:NODE_ENV = 'production'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
```

This generates the built frontend. Express can serve it when present; `npm run
preview` is a frontend preview, not a production API/database service. A production
API also needs production Redis and the other runtime configuration.

Do not put secrets in `VITE_*` variables: they become browser-visible build data.

## 12. Deployment and infrastructure

### 12.1 Supported repository configurations

| Model | Components | Operational considerations |
|---|---|---|
| Split cloud hosting | Vercel SPA + Render API + Neon PostgreSQL + separately provisioned Redis | Set frontend API base at build time, API CORS/public frontend URL, persistent API uploads, and direct database URL for CrossChex pull |
| Single VM / Converge container deployment | NGINX + Node app serving SPA/API + PostgreSQL 18 + Redis 7 | Compose networks, named data volumes, TLS, off-host backups, firewall, and host monitoring |
| Single-origin Express hosting | Express serves built frontend and API; database/Redis can be separate | Valid code path, but still requires a production process manager/proxy, TLS, durable storage, and recovery arrangements |

The [Render blueprint](../../render.yaml) still declares a free instance and has its
persistent-disk section commented out. It is not production-ready merely by being
checked in: sleeping instances and ephemeral uploads conflict with the intended
availability and durability requirements.

The [Vercel configuration](../../vercel.json) builds a static SPA with a browser-route
fallback. It does not host this Express backend or PostgreSQL.

### 12.2 Container topology

```text
Users / authorized integration senders
  -> HTTPS reverse proxy (NGINX)
     -> app:3000 (React build + Express API)
        -> PostgreSQL:5432, private backend network
        -> Redis:6379, private backend network
        -> persistent private uploads volume
```

Only the proxy should be publicly reachable. Do not expose application,
PostgreSQL, or Redis ports directly to the internet. Restrict administrative
access to approved sources.

The container tooling includes a non-root application image, startup database
initialization, health checks, deployment/rollback scripts, and backup support.
Local verification recorded in earlier documentation is not verification on a
Converge production VM.

Use the [Converge deployment guide](../deployment/DEPLOY-CONVERGE.md) for operator commands and
network/TLS details. Alternative operational guides are
[Render](../deployment/RENDER_DEPLOY_GUIDE.md) and [Vercel](../deployment/VERCEL_DEPLOY_GUIDE.md);
cross-check older instructions against current configuration and Redis requirements.

## 13. Security, privacy, and records management

### 13.1 Implemented mechanisms

| Mechanism | Purpose / boundary |
|---|---|
| Bcrypt password hashes | Avoid storing login passwords as plaintext |
| HS256 JWT verification | Authenticate sessions; rejects one-shot reset/verification/MFA tokens as sessions |
| TOTP MFA | Additional login factor when enabled |
| Role/ownership/department checks | Restrict actions and data |
| Parameterized PostgreSQL statements | Keep request values separate from SQL syntax |
| Helmet/CSP, CORS, optional HTTPS enforcement | Browser and transport controls when correctly configured |
| Redis-backed production limits and concurrency/body/result budgets | Bound resource consumption |
| Private authenticated document routes | Avoid publicly serving personnel documents |
| Extension/signature checks and file-size limits | Reject unsupported document formats; not malware scanning |
| Audit and document-access logs | Trace supported business and document actions |

This is an inventory of mechanisms, **not a new security audit** or a claim that
the whole application is secure. Legacy routes, configuration, dependencies, and
operational controls still require review.

### 13.2 Privacy responsibilities

Employee identity, PDS, payroll, leave information, compliance records, and
identifiable attendance require controlled processing under the agency's privacy
program and applicable Philippine Data Privacy Act obligations.

- Use the minimum authorized scope and restrict bulk exports.
- Do not put personal records, credentials, or raw request bodies into public
  logs, screenshots, issue trackers, or documentation.
- Keep secrets out of Git and browser bundles.
- Confirm lawful purpose, authorized users, retention, access review, and incident handling.
- Do not ingest face photos/templates into HRIS as part of this attendance integration.
- Protect backups and uploaded files with the same care as the database.

### 13.3 Archive, retention, and disposal

The specification requires preservation and NAP-authorized disposal rather than
ordinary permanent deletion. Archive removes a record from active views; it is
not legal disposal and not necessarily reversible through a screen.

Implementation is incomplete: some legacy hard-delete paths remain, and a
complete retention register, NAP Form No. 3 workflow, and authorized disposal
implementation do not exist. Do not invent retention periods or treat a database
`CASCADE` as disposal authorization.

### 13.4 Known documented risks

The repository already records shared initial-password behavior, a restricted
real-data dump in Git history, remaining hard-delete behavior, dependency concerns,
and gaps in department scoping. Do not copy the restricted dump into a handover
package. Any history cleanup, password rotation, or live-data changes need the
appropriate owner authorization and coordinated execution.

See [current state](CURRENT-STATE.md),
[compliance audit](../security/AUDIT-AGENTS-COMPLIANCE-2026-10-30.md), and
[HTTP resilience review](../security/SECURITY-AUDIT-2026-10-20-HTTP-RESILIENCE.md).

## 14. Operations, backup, and troubleshooting

### 14.1 Suggested operating responsibilities

This is a recommended checklist, not an implemented scheduling feature.

| Frequency / event | Owner and checks |
|---|---|
| Daily | ICT checks uptime, migration/background errors, resource use, rate-limit store health, and backup completion |
| Daily when biometric integration is enabled | HR/ICT checks sync freshness and unmatched work numbers through approved API tooling |
| Before payroll cut-off | HR resolves attendance issues; Payroll checks input completeness and reconciles headcount and amounts |
| On HRDD contract/configuration changes | HRDD and ICT verify payloads, identifiers, authentication, and freshness |
| On deployment | ICT backs up data, reviews schema changes, verifies production build/config, checks logs and role-based smoke flows |
| Periodically | Access review, secret/certificate lifecycle, dependency/runtime support review, capacity review, and restore exercise |
| Before retention expiry | Records/HR/ICT manually plan reconciliation and disposition review until automated support exists |

### 14.2 What to back up

1. **PostgreSQL:** Business records, PDS, authentication data, audit, raw punches,
   approved corrections, payroll, and outbox state.
2. **Private uploads:** Personnel documents and other application attachments.
3. **Operational configuration:** Secure recoverable configuration/secrets and
   infrastructure settings, maintained outside source control.
4. **Release identity:** The application version/image associated with the backup
   and any required migration information.

Database exports do not contain uploaded file bytes. CrossChex is not an HRIS
backup. Docker volumes are persistence, not protection against host loss.
Keep protected off-host backups and test recovery in an isolated environment.

### 14.3 Recovery approach

1. Establish the affected scope and approved recovery point.
2. Isolate an appropriate recovery environment and protect the original data.
3. Restore a matching database and upload backup using authorized procedures.
4. Deploy the compatible application/configuration and review every migration result.
5. Verify login, personnel records, approved corrections, document retrieval,
   payroll totals, and audit continuity.
6. Reconcile integration windows carefully; never overwrite approved corrections
   while rebuilding attendance.
7. Record the recovery and obtain the responsible office's approval before resuming.

These are process steps, not authorization to overwrite a live database. The
proposed 15-minute RPO and four-hour RTO require infrastructure and restore drills;
they are not guaranteed by the current application.

### 14.4 Troubleshooting

| Symptom | Checks / safe next action |
|---|---|
| Frontend opens but API calls fail | API process/port, Vite proxy in development, built API base for split hosting, CORS, HTTPS, and API logs |
| Login repeatedly redirects | Credentials, token expiry, email-verification state, API reachability, and session restoration |
| Verification/reset email missing | SMTP credentials/account policy, public app URL, delivery logs, and mailbox filtering |
| API fails to start in production | Required JWT/database configuration, Redis URL/readiness, and startup logs |
| Health is green but data screens fail | Database connectivity, failed startup migrations, authorization, query budgets, and actual database-backed requests |
| Supervisor lists unexpectedly empty | Documented department-resolution/session gap and employee department mapping |
| Missing biometric attendance | Device/cloud upload, enabled polling, credentials, serial allow-list, work-number mapping, timestamp assumptions, direct sync-lock URL, and unmatched API |
| WFH clock rejected | WFH eligibility/assigned shift, current day state, and whether time-in/out already exists |
| Payroll totals suspiciously low or missing deductions | Input-load failures, HRDD freshness, employee earnings/deductions, grade/step, attendance, and employee-type rules; do not release until reconciled |
| Large report returns 413 | Result budget; use supported narrower scope. Do not treat the rejection as an empty result |
| A document lists but will not download | File exists on persistent storage, employee/folder metadata, archive state, ownership, access-log failure, and storage permissions |
| Upload rejected | Allowed extension and actual signature, 10 MB cap, request fields, and available storage |
| Files disappear after redeploy | Missing persistent uploads disk/volume or incorrect mount |
| Repeated migration error | Review named migration and database state; do not reset/seed or hand-delete data to suppress it |

## 15. Testing and acceptance

### 15.1 Existing validation commands

Run from the application root unless otherwise stated:

| Scope | Command |
|---|---|
| Repository conformance | `npm run check:conformance` in Git Bash / a suitable POSIX shell |
| Frontend tests, non-watch | `npm test -- --run` |
| Frontend production build | `npm run build` with production build environment |
| Backend Jest tests | `npm test --prefix server -- --runInBand` |
| Focused availability suite | `npm run test:availability --prefix server` |
| Organization diagnostics | `npm test --prefix server -- --runInBand org-diagnostics.test.js` |
| Edited backend JavaScript syntax | `node --check` followed by the specific file path |

Opt-in database tests must use an authorized test database. Do not point test,
seed, reset, or restore tooling at a live employee database.

This documentation task does not claim that these application suites were rerun.
Historical test counts in other documents apply to their recorded revisions,
not automatically to the present tree.

### 15.2 End-to-end acceptance scenarios

| Scenario | Expected verification |
|---|---|
| Role isolation | Each of the six roles sees appropriate navigation; direct API calls also enforce scope |
| Employee self-service | Own permitted PDS edits save; privileged identity/role/salary changes are rejected or preserved correctly |
| Onboarding | Employee/account/folders exist; correct plantilla occupancy and deployment; no shared production password |
| Attendance | Known device punches reach the correct employee/day; duplicates do not create duplicate events/rows |
| Unmatched punches | Work number remains reviewable until correctly mapped; replay/reconciliation behaves safely |
| DTR correction | Approved correction appears in DTR and survives punch recomputation |
| HRDD | Repeated updates are safe; approved/unpaid leave reaches the intended payroll input |
| Payroll | Office-approved sample figures match, failed supporting inputs are detected, saved headcount reconciles, and release permissions hold |
| Documents | HR uploads; owner reads; other roles cannot read another employee's file; archive and logs behave correctly |
| Printing | PDS/DTR/payslip match current approved forms and print without clipping |
| Availability | Production Redis failure, query limits, oversized input, and pool pressure fail explicitly and safely |
| Recovery | Database plus files restore together and preserve approved corrections and payroll history |

Final acceptance requires the owning HR/Payroll/Records/ICT office to try the
workflow with dummy data and record its approval. A passing unit test alone does
not establish usability, official-form accuracy, or production readiness.

## 16. Limitations and production-readiness checklist

### 16.1 Current limitations

| Area | Limitation / implication |
|---|---|
| CrossChex operational UX | No complete status/unmatched-punch/device management screen; administrators need API tooling |
| Cloud retention handover | Archive reconciliation, expiry monitoring, and specified run-history model are not built |
| CrossChex vendor compatibility | Field/time assumptions require verification with the actual enabled account and terminals |
| Employee payslip access | Owner-scoped API access exists, but Regular Employee payroll navigation is hidden |
| Supervisor scope | Some services depend on a department claim not carried by session JWTs; validate/fix the affected views |
| Payroll trust boundary | Calculation is frontend-led; API stores submitted values rather than independently rebuilding all results |
| Payroll completeness | Supporting-data errors can become empty input sets; no complete synchronization/correction gate |
| Payroll batch save | Sequential per-record requests can leave a partially saved period after failure |
| Payroll reports | All-period registers can exceed the 5,000-row budget; a complete period-filtered solution remains needed |
| Migration reliability | Individual startup failures can be logged without stopping boot; inspect startup logs |
| Production bootstrap | Controlled first-admin automation and a reviewed reference-data package remain documented gaps |
| Archive/disposal | No general restore UI, remaining hard-delete paths, and no complete authorized disposal workflow |
| Files | Persistent storage and backup are operator responsibilities; no antivirus service is implemented |
| Audit | Coverage/failure policy varies between services; do not assume all changes fail closed on audit failure |
| Official forms | Several required forms are missing/partial; existing outputs still require office acceptance |
| Security/data hygiene | Shared initial-password behavior and restricted real-data history require owner-managed remediation |
| Documentation drift | Cross-checkout specifications and old current-state notes contain stale sections |
| Hosting | Checked-in free Render configuration and commented disk are not adequate production durability/availability |

### 16.2 Go-live checklist

- [ ] Confirm scope, approval responsibilities, and acceptance owners.
- [ ] Resolve the initial-password policy and restricted historical data issue.
- [ ] Validate every role, employee ownership boundary, and supervisor department scope.
- [ ] Review supported Node/dependency versions and resolve release-blocking risks.
- [ ] Initialize a clean real-data environment from schema and reviewed reference data.
- [ ] Provision the first administrator securely without importing demo accounts.
- [ ] Confirm every required migration succeeds, including repeat startup.
- [ ] Configure production Redis, TLS, database TLS, CORS, public URL, and secrets.
- [ ] Provide persistent private uploads and off-host backups.
- [ ] Verify SMTP and the complete verification/reset/MFA flows.
- [ ] Validate CrossChex authentication, payloads, timezones, allow-list, matching, and direct sync locking.
- [ ] Validate HRDD leave/CTO synchronization and freshness monitoring.
- [ ] Obtain Accounting sign-off on contributions, taxes, employee-type calculations, and payroll reconciliation.
- [ ] Address or explicitly accept the payroll calculation/input-completeness limitations.
- [ ] Accept official forms against current agency templates.
- [ ] Agree records retention/disposal procedures and remaining archive limitations.
- [ ] Exercise restore and incident procedures against the proposed RPO/RTO.
- [ ] Run appropriate tests and role-based end-to-end acceptance with dummy data.
- [ ] Record the actual deployment architecture, release identity, configuration ownership, and acceptance results.

## 17. Glossary

| Term | Meaning in this guide |
|---|---|
| HRIS | Human Resource Information System |
| PCGG | Presidential Commission on Good Government |
| PDS | Personal Data Sheet; structured employee information and official print output |
| 201 file | Employee personnel record/document collection |
| Plantilla | Authorized position/item establishment, including occupancy |
| Deployment | Where an employee actually works; may differ from official plantilla assignment |
| DTR | Daily Time Record |
| O.B. | Official Business |
| WFH | Work From Home |
| CTO | Compensatory Time Off |
| LWOP | Leave Without Pay |
| SALN | Statement of Assets, Liabilities and Net Worth |
| HRDD | External HRDD office/system owning the integrated leave/CTO information |
| CrossChex Cloud | Anviz cloud service from which HRIS receives attendance records |
| FaceDeep 3 | Anviz biometric attendance terminal in the integration design |
| Work number / `workno` | Device/cloud employee identifier matched to HRIS |
| JWT | Signed token used for API session authentication |
| TOTP / MFA | Time-based One-Time Password / Multi-Factor Authentication |
| SPA | Single-Page Application |
| JSONB | PostgreSQL structured JSON storage type |
| Outbox | Durable database-backed internal event delivery mechanism |
| NAP | National Archives of the Philippines |
| GRDS / RDS | General / agency Records Disposition Schedule |
| RPO / RTO | Recovery Point Objective / Recovery Time Objective |

## 18. Source documentation and maintenance

### 18.1 Reading map

| Source | Use |
|---|---|
| [README](../README.md) | Existing documentation index |
| [AGENT instructions](../setup/AGENTS.md) | Authoritative engineering rules and architectural specification |
| [PRODUCT.md](../product/PRODUCT.md) | User tasks, proposed quality targets, official forms, and definition of done |
| [CURRENT-STATE.md](CURRENT-STATE.md) | Checkout history, implementation notes, caveats, and known gaps |
| [Application manifest](../../package.json) / [backend manifest](../../server/package.json) | Declared dependencies and commands |
| [App routes](../../src/App.jsx) / [sidebar](../../src/components/Sidebar.jsx) | Browser screens and menu visibility |
| [Page guides](../../src/data/guideContent.json) | In-app help; some older entries can lag current workflows |
| [Access helpers](../../server/middleware/access.js) / [auth middleware](../../server/middleware/auth.js) | Shared role, ownership, and session controls |
| [Server assembly](../../server/index.js) / [database helper](../../server/db.js) | Middleware ordering, mounted APIs, startup, migrations, and background jobs |
| [Schema](../../database/schema.sql) / [migrations](../../server/migrations/) | Physical database structures and evolution |
| [Database guide](../setup/DATABASE-DEMO-DATA.md) | Safe local demo setup and data-file restrictions |
| [OpenAPI](../api/openapi.yaml) / [endpoint catalogue](../api/endpoints.md) | Detailed API contract/reference |
| [Environment template](../../.env.production.example) | Configuration names, defaults, and integration settings |
| [Converge deployment](../deployment/DEPLOY-CONVERGE.md) | Container deployment, network, TLS, backup, and rollback operations |
| [Performance architecture](../architecture/PERFORMANCE-ARCHITECTURE.md) | Resource budgets, performance decisions, and remaining report limits |
| [Feature retirements](../product/FEATURE-RETIREMENTS-AND-UPDATES-2026-10-23.md) | Active versus retired management workflows |
| [Compliance audit](../security/AUDIT-AGENTS-COMPLIANCE-2026-10-30.md) | Recorded conformance and implementation issues |

### 18.2 Keeping this guide accurate

Update this checkout-specific guide when roles, routes, data ownership, schema,
integrations, setup, operational prerequisites, or feature status change.
Do not convert planned requirements into implementation claims without checking
the code and verification evidence. Do not copy historical test results forward
as if they were rerun.

Canonical specification changes follow the approval/synchronization process in
[AGENT instructions](../setup/AGENTS.md). Keep this guide descriptive rather than modifying the
canonical rules to match implementation debt.
