# PCGG HRIS 3.5 — Agent Instructions

Authoritative guide for building, structuring and changing the PCGG HRIS
(Presidential Commission on Good Government — Human Resource Information System).
This is the **engineering rulebook**. What end users need — roles and tasks,
usability/accessibility, speed/availability targets, official forms — is in
[`../product/PRODUCT.md`](../product/PRODUCT.md). A feature is not done until it
satisfies both, including the end-user definition of done in
`docs/product/PRODUCT.md` §5.
This file wins over the application guide in `docs/system/README.md` where they
disagree.

Working directory for every command below is the project root (the folder
containing `package.json`, `server/`, and `src/`).
**Per-checkout facts** — exact paths, which parts of this spec are already built,
gaps and migration notes — live in
[`../system/CURRENT-STATE.md`](../system/CURRENT-STATE.md). This file contains only rules
that apply to every checkout.


### Precedence and enforcement (read first)

1. **The specification is one set of files, byte-identical in every checkout:**
   `docs/setup/AGENTS.md`, `docs/product/PRODUCT.md`, `docs/api/openapi.yaml`.
   When existing code
   disagrees with them, the code is wrong and is changed to match — in the same task
   if it is in scope, otherwise reported to the user as a gap. Never edit them to
   describe what the code happens to do, and never put checkout-specific facts in
   them — those belong in `docs/system/CURRENT-STATE.md`, which is per-repo by design.
   The canonical copy of the spec lives in the 3.2 working tree
   (`D:\GitProjects\PCGG-HRIS-3.2\PCGG-HRIS-REVISED-\PCGG-HRIS-main\PCGG-HRIS-main`);
   other checkouts carry byte-identical copies refreshed with
   `scripts/sync-spec.sh`. Changing a rule requires the project owner's explicit
   approval and is made in the canonical copy, then synced — conformance check 12
   fails on drift.
2. If two rules here appear to conflict, stop and ask; do not pick one silently.
3. A task is **not done** until the conformance checks below pass for every file you
   added or changed, the verification commands in §9 pass, and
   `docs/product/PRODUCT.md` §5 is
   met. State in your final message which checks you ran and their result.

#### Non-negotiable rules (MUST / MUST NOT)

**Modules (§2–§3)**
- MUST put business rules and SQL in a service under `server/modules/<context>/`,
  created as a factory function that receives `pool`/dependencies.
- MUST NOT add SQL to `server/routes/*.js` or `server/utils/*.js`. Touching a route that
  still contains SQL for a non-trivial change means extracting that logic into its
  context's service first.
- MUST NOT write to another context's tables; call that context's service or emit a
  domain event (§3 "Cross-module rules", §7).
- MUST NOT `require('../db')` (or any path to `db.js`) inside `server/modules/`.
- MUST NOT add a new import from one `server/modules/<context>/` into another, or from a
  module into `server/middleware/`; `server/architecture.test.js` lists the existing
  exceptions, which may only shrink (§3 "Target architecture").
- MUST take role names and hub membership from the Identity registry
  (`modules/identity/account-roles.js`, `access-policy.js`), never from new ad-hoc arrays.
- MUST add a co-located `*.test.js` for every new or changed service.
- MUST keep pure frontend logic (payroll, attendance, validation maths) in
  `src/modules/<context>/`, not in components.

**API-first (§1, §4)**
- MUST expose every capability the UI uses as a JSON endpoint under `/api/*`; the
  React app is just one client of it. No server-rendered pages, no business logic that
  exists only in the browser.
- MUST protect every endpoint with `authenticate` (+ role/ownership checks), or with
  `verifyHrddApiKey` / `verifyCrosschexWebhook` for the listed service-to-service paths.
- MUST return `{ error }` with the status codes in §4; MUST NOT return `err.message`
  for 500s.
- MUST call the API from the frontend only through `src/utils/api.js`.
- MUST NOT break an existing response shape without updating every consumer in the
  same change; MUST NOT change an HRDD/CrossChex-facing contract in place.

**Database (§6)**
- MUST ship schema changes as idempotent migrations registered in `STARTUP_MIGRATIONS`
  in dependency order.
- MUST NOT drop, truncate or hard-delete HR records, add purge jobs, or run seed/reset
  scripts against any database holding real data (§5 "Records retention", §6).
- MUST NOT commit, open, copy or restore real employee data.

**Security and frontend (§5, §8)**
- MUST use bound `$n` parameters; identifiers only from compile-time whitelists.
- MUST HTML-escape user data in print and email templates (`esc()`).
- MUST keep secrets in environment variables documented in `.env.example`; never log
  them.
- MUST mirror the server's role checks in the UI, and MUST NOT rely on the UI ones.

#### Conformance checks

Automated — run before declaring any task complete:

```bash
scripts/check-conformance.sh [base]     # or: npm run check:conformance -- [base]
```

Run from the project root in Git Bash (Windows) or any POSIX shell. `<base>` is the
commit you started from (default `HEAD`, i.e. your uncommitted changes; CI passes
the PR base). The script prints `ok`/`FAIL` per check and exits non-zero on any
failure. Checks marked *(diff)* only look at lines added since `<base>` — committed,
staged, unstaged and untracked — because the legacy code still has known violations
(listed below); you must not add new ones, and you must not leave a file you touched
worse than you found it. The exact patterns live in `scripts/check-conformance.sh`;
keep them and this summary in sync:

1. `src/` never imports `pg` or references `DATABASE_URL`.
2. *(diff)* frontend HTTP only through `src/utils/api.js` — no new `fetch`/`axios`.
3. *(diff)* no `.query(` added in `server/routes/` or `server/utils/` — SQL belongs
   in `server/modules/`.
4. `server/modules/` never imports `db.js`.
5. *(diff)* only `server/modules/identity/` writes the `users` table.
6. no `err.message` in any 500 response.
7. every `server/modules/**/*-service.js` has a co-located `*.test.js`.
8. every route is behind `authenticate`, `verifyHrddApiKey` or `verifyCrosschex*`
   except the public auth endpoints, `/api/health` and the SPA fallback
   (multi-line route definitions included).
9. *(diff)* no `DELETE FROM`/`TRUNCATE`/`DROP`/`router.delete` added outside seed
   scripts (§5 "Records retention").
10. *(diff)* no `@pcgg.gov.ph`, JWTs or bcrypt hashes added; only
    `pcgg_hris_dummy.sql`, `schema.sql` and `README.md` may change under `database/`.
    (The dummy dump legitimately holds the `Demo@1234` hashes; check it with the §6
    sanitisation rules instead.)
11. *(diff)* changes to routes are accompanied by an update to
    `docs/api/openapi.yaml` (§4 "The contract file").
12. spec files (`docs/setup/AGENTS.md`, `docs/product/PRODUCT.md`,
    `docs/api/openapi.yaml`) are
    byte-identical to the canonical copies (rule 1); skipped with a note when the
    canonical checkout is not reachable.

Known pre-existing violations (2026-10-10) — fix them when you touch the file, never
copy the pattern:
- Check 2: direct `fetch` for uploads/downloads in `PasswordReset.jsx`,
  `BiometricImport.jsx`, `DTRCorrection.jsx`, `AnnouncementBoard.jsx`,
  `DocumentRepository.jsx`. Extend `api.js` with blob/FormData helpers and switch them.
- Check 3: most `server/routes/*.js` still contain SQL (§3 "routes only today");
  `docs/system/CURRENT-STATE.md` lists which files carry it in this checkout.
- Check 5: `routes/auth.js` and `routes/auth-mfa.js` update `users` directly; move
  into `modules/identity/identity-service.js`.
- Check 9: ~26 `router.delete` handlers (§5); a change that keeps or adds one must
  explain why it is not an HR record, or convert it to archive.
  `docs/system/CURRENT-STATE.md` lists any additional hard-delete paths this checkout
  still carries.

If a check cannot pass without changing a rule, stop and ask the user (rule 1).

---

## 1. Architecture at a glance

| Layer | Technology | Location | Deployed to |
|-------|-----------|----------|-------------|
| Frontend | React 18, React Router 6, Vite 5, Chart.js | `src/` | Vercel (`vercel.json`) or Docker Compose (`Dockerfile`) |
| Backend | Node 20, Express 4, CommonJS | `server/` | Render (`render.yaml`, `/api/health`) or Docker Compose (`Dockerfile`) |
| Database | PostgreSQL 17+ | `server/migrations/`, `database/` | Neon (split deploy) or PostgreSQL service (Docker Compose) |
| Auth | JWT HS256 + bcrypt(12) + TOTP MFA | `server/middleware/auth.js`, `server/routes/auth*.js` | — |
| Integrations | HRDD leave/CTO webhook (API key) | `server/routes/integrations-hrdd.js` | — |
| Events | Transactional outbox + in-process bus | `server/modules/outbox`, `server/modules/events` | — |

The frontend is a pure API client. **The SPA never touches the DB and the API never
renders HTML** (the only HTML the server emits is email templates). Everything crosses
the boundary as JSON over `/api/*` with a Bearer token. Keep it that way — this is what
"API-first" means in this repo.

Request flow:

```
Browser  ->  src/utils/api.js (fetch wrapper, token, 401 handling)
         ->  /api/<resource>           server/index.js mounts routers
         ->  server/routes/<resource>.js   HTTP only: auth, role, validate, map errors
         ->  server/modules/<context>/<x>-service.js   business rules, SQL, audit, events
         ->  server/db.js (pg Pool)      Postgres
```

### Systems of record — where the primary copy of each kind of data lives

| Data | Primary record | PostgreSQL's role |
|------|----------------|-------------------|
| **Attendance punches** (FaceDeep 3 face/card/PIN check-ins) | **Anviz CrossChex Cloud** — devices upload there first | A **copy**, pulled/pushed in via §7.1. If HRIS attendance data is lost or disputed, it is rebuilt by re-pulling from CrossChex for the affected window. CrossChex keeps records for **6 years** (notice at 5 years); after that the HRIS copy is the only copy and must be kept until NAP authorises disposal (§5 "Records retention & disposal"). |
| Daily attendance rows (time in/out, status) | Derived in HRIS from the CrossChex punches + shifts/WFH rules | Stored in `attendance`; can be recomputed from punches. **Approved DTR corrections are not in CrossChex** — they exist only in PostgreSQL and must be preserved on any rebuild. |
| Everything else — employees + PDS, users/roles/MFA, org structure, plantilla, salary grades, payroll, deductions/earnings, overtime, pass slips, shift changes, DTR corrections, SALN, licenses, documents, cases, training, announcements, audit trail | **PostgreSQL** | The **only** copy. CrossChex Cloud holds none of this (its API exposes only authentication and attendance records). Losing it means losing the data. |
| Leave applications (CS Form No. 6), VL/SL leave credits and the credit ledger | **PostgreSQL (HRIS)** | The **only** copy and the system of record. HRIS creates, certifies, approves and cancels leave and deducts VL/SL credits (§6 "Schema invariants"). HRDD may still push balances and externally decided leave records (§6); a balance push overwrites the current VL/SL figures. |
| CTO balances | HRDD system | Copy, written by the HRDD webhook (§6). |

Consequences:

- PostgreSQL is **not** disposable. It needs its own backups / point-in-time restore,
  and the seed/reset scripts must never touch a database holding real data (§6).
- CrossChex Cloud is not a backup of the HRIS: restoring CrossChex brings back
  punches only.
- Do not build features that write HR data (employees, names, schedules) back into
  CrossChex as storage. Device user enrolment in CrossChex is an operational step
  done by HR in the CrossChex console, matched to HRIS via `workno` =
  `employees.biometric_id`.

---

## 2. Repository layout and where things go

```
.
├── .env.example            # the ONLY place env vars are documented; keep in sync
├── index.html, vite.config.js, vercel.json, render.yaml
├── package.json            # frontend deps + vitest
├── database/
│   └── *.sql               # sanitised DUMMY dump + schema-only dump (dev only — §6; docs/system/CURRENT-STATE.md lists files)
├── docs/                   # Documentation organized by topic
│   ├── architecture/       # Architecture and performance; DDD-MODULAR-MONOLITH.md is the target design
│   ├── deployment/         # Deployment runbooks
│   ├── product/            # Product requirements and feature history
│   ├── security/           # Security and compliance reviews
│   ├── setup/              # This guide and setup references
│   ├── system/             # Current state and system guides
│   └── api/                # openapi.yaml (§4 contract), endpoints.md (generated catalogue)
├── scripts/
│   └── check-conformance.sh  # the 11 checks in "Precedence and enforcement"
├── public/                 # static assets, ZKTeco sample export
├── server/
│   ├── index.js            # app assembly: helmet, CORS, limiter, routers, SPA fallback, outbox relay
│   ├── db.js               # pg Pool, type parsers, STARTUP_MIGRATIONS
│   ├── package.json        # backend deps + jest
│   ├── middleware/         # auth.js, access.js, validate.js, hrdd-integration.js
│   ├── routes/             # one Express router per API resource (thin)
│   ├── modules/            # bounded contexts (business logic) — see §3
│   ├── migrations/         # idempotent SQL, applied by db.js or run-migration.js
│   ├── utils/              # email, mfa, pdsValidation, auth-helpers, audit helpers
│   ├── uploads/            # user files (git-ignored except .gitkeep)
│   ├── seed*.js            # demo data — dev only
│   ├── org-diagnostics.test.js
│   └── architecture.test.js  # module-boundary ratchet (§3 "Target architecture")
└── src/
    ├── main.jsx, App.jsx   # router + ProtectedRoute/HROnlyRoute guards
    ├── context/            # AuthContext (JWT session), DataContext (shared cache)
    ├── components/         # shared UI: Layout, Sidebar, Pagination, AppModals, …
    ├── pages/<module>/     # one folder per UI module (employees, payroll, attendance, …)
    ├── modules/<context>/  # pure, framework-free domain logic (e.g. compensation/)
    ├── utils/              # api.js, printTemplates.js, pdsValidation.js, payrollEngine.js
    └── data/               # static reference JSON (guide content, lookups)
```

Rules of placement:

- A new **API resource** = `server/routes/<kebab>.js` + mount line in `server/index.js`
  + a service in the matching `server/modules/<context>/`.
- A new **UI module** = `src/pages/<kebab>/` + route in `src/App.jsx` + Sidebar link
  guarded by the same role predicate the API enforces.
- Pure calculations (payroll, attendance analysis, validation) go in `src/modules/` or
  `server/modules/` — never inside a React component or a route handler.
- Do not create new top-level folders without updating this file.

---

## 3. Module breakdown (bounded contexts)

The backend is organised by HR domain, not by technical layer. Each folder under
`server/modules/` is a context; services inside it own their tables.

| Context | Folder | Owns (tables) | API prefixes |
|---------|--------|---------------|--------------|
| Identity & Access | `modules/identity` | `users` (credentials, role, MFA, email verification, reset tokens) | `/api/auth`, `/api/auth/mfa` |
| Core HR | `modules/core-hr` | `employees` (+ `pds` JSONB), `departments`, `divisions`, `sub_units`, `plantilla_positions`, `employment_types`, `employment_history`, employment actions, `positions` | `/api/employees`, `/api/departments`, `/api/divisions`, `/api/sub-units`, `/api/plantilla`, `/api/organization`, `/api/positions` (read-only legacy lookup), `/api/employment-types`, `/api/employment-history`, `/api/employment-actions` |
| Attendance & Time | `modules/attendance` | attendance logs, shifts/templates/assignments, shift changes, overtime, pass slips, DTR corrections, holidays (Philippine calendar auto-generated for the current + next two years), biometric imports | `/api/attendance`, `/api/shifts`, `/api/shift-changes`, `/api/overtime`, `/api/pass-slips`, `/api/dtr-corrections`, `/api/holidays`, `/api/biometric-import` |
| Compensation & Payroll | `modules/compensation` + `src/modules/compensation` | payroll records/archives, adjustments, salary grades, deductions, earnings, tax distributions | `/api/payroll`, `/api/payroll-adjustments`, `/api/salary-grades`, `/api/deductions`, `/api/earnings`, `/api/tax-distributions` |
| Leave | `modules/leave` | `leave_requests` (CS Form No. 6 applications, supporting documents, HR action), `leave_credit_ledger`, VL/SL `leave_balances`; CTO balances remain synced from HRDD | `/api/leave`; balances also consumed via `/api/employees`; HRDD pushes via `/api/integrations/hrdd/*` |
| Learning & Development | `modules/learning-development` | read-only overview of `employees.pds` L&D entries (legacy `training_records` retained, unused) | `/api/training` |
| Compliance & Records | (routes only today) | `documents`, `saln`, `licenses` + lookups, `administrative_cases` | `/api/documents`, `/api/saln`, `/api/licenses`, `/api/license-types`, `/api/issuing-authorities`, `/api/administrative-cases` |
| Communications | (routes only today) | `announcements` | `/api/announcements` |
| Reporting & Audit | `modules/reporting` | `audit_trail`, report queries | `/api/reports`, `/api/audit-trail`, `/api/audit` |
| Integrations | `modules/integrations` | HRDD inbound sync; CrossChex Cloud (Anviz FaceDeep 3) attendance sync — see §7.1 | `/api/integrations/hrdd`, `/api/integrations/crosschex` |
| Platform | `modules/events`, `modules/outbox` | `domain_outbox` | `/api/health` |

Contexts marked "routes only today" still have SQL inside `server/routes/*.js`.
When you touch one of those routes for any non-trivial change, **extract the logic into
a service under the matching context first**, then make the change. Do not add new SQL
to a route file.

### Target architecture (DDD modular monolith)

The system stays one backend and one SPA with two experiences (employee-facing hub and
admin hub). The full design, decisions, ownership matrix and ordered roadmap are in
[`../architecture/DDD-MODULAR-MONOLITH.md`](../architecture/DDD-MODULAR-MONOLITH.md); the table
above is the **current** layout. Rules that already apply:

1. **Contexts that are planned but not built:** Recruitment (applicants, vacancies,
   applications, HR eligibility decision). Splits planned for Organization & Plantilla and
   Discipline & Cases. Do not create them ad hoc; follow the roadmap's order.
2. **New contexts use the hexagonal layout** — `domain/` (no `pg`, Express or JWT),
   `application/`, `infrastructure/`, `api/` and an `index.js` that is the only file other
   modules import. Existing contexts migrate when touched, not all at once.
3. **Identity is the authority for roles and hubs.** Hubs (admin, employee, applicant) are
   access areas, not contexts. Each context still enforces its own domain permissions at its
   service boundary.
4. **Boundary ratchet:** `server/architecture.test.js` fails on a new cross-module import, a
   `db.js` import in a module, or a new module dependency on `server/middleware/`. Remove an
   allowlist entry when you remove the dependency; never add one without the project owner's
   approval.
5. **Hiring effects** that must succeed together (employee + account) stay in one
   transaction through explicit service composition; downstream effects use domain events (§7).

### Cross-module rules

1. A service may read another context's tables for display joins, but **only its owning
   context writes to a table**. Need to change `users` from Core HR? Call
   `identityService.*` (see `employee-provisioning-service.js`), don't `UPDATE users`.
2. Cross-context side effects go through **domain events**, not direct calls, when the
   effect is not required for the request to succeed (notifications, projections,
   downstream sync). Required effects (create user + employee) share one transaction
   via explicit service composition.
3. Services are **factory functions** that receive their dependencies
   (`createXService(pool)` or `createXService({ pool, identityService, ... })`). No
   module-level `require('../db')` inside `server/modules/`. This is what makes them
   unit-testable with a fake pool.
4. Each service has a co-located `*.test.js` (Jest). A new service without a test is
   incomplete.

### Frontend modules

`src/pages/<module>/` mirrors the backend contexts. `src/modules/<context>/` holds pure
logic shared by several pages (the payroll calculator lives in
`src/modules/compensation/`, tested with Vitest). A page component should: fetch via
`apiGet/apiPost/...`, hold view state, render. Business math belongs in `src/modules/`.

---

## 4. API-first conventions

### Contract

- Base path `/api`. Resources are plural kebab-case nouns: `/api/pass-slips`,
  `/api/salary-grades`. Sub-resources nest: `/api/departments/:id/employees`.
- Verbs: `GET` list/read, `POST` create, `PUT` full/partial update, `DELETE`
  archive/deactivate. On an HR record `DELETE` performs the §5 soft delete —
  never a hard delete; permanent removal happens only through the NAP-authorised
  disposal operation.
  Workflow transitions are `PUT /:id/<action>` (e.g. `/approve`, `/actual-hours`).
- JSON in, JSON out. Success returns the entity or `{ ...rows }`; errors return
  `{ error: '<message>' }` — nothing else. Auth responses additionally carry
  `{ success, token, user }`.
- Status codes: 200/201 success, 400 validation, 401 not authenticated, 403 not
  authorised, 404 not found, 409 conflict (duplicate seat, filled plantilla), 500 generic.
- **Never return `err.message` for a 500.** Use the literal string
  `'An internal server error occurred.'` and `console.error` the real error. Services
  signal client-safe failures with `createError(message, status)` (an `Error` with a
  numeric `.status`, defined locally at the bottom of each service file — copy that
  helper, default status 400); routes forward `.status` only when it is < 500.
- Breaking changes to a response shape require updating every consumer in `src/`
  in the same commit. External contracts are frozen — see "Versioning" under
  "The contract file" below.

### The contract file (`docs/api/openapi.yaml`)

`docs/api/openapi.yaml` is the machine-readable contract for the API. **Write or
update it before implementing a new or changed endpoint** — route code follows the
contract, not the other way round (conformance check 11 enforces this). Each
operation documents:

- path, method, `operationId`, summary, and the owning context (`x-context`);
- auth (`bearerAuth`, `hrddApiKey`, `crosschexWebhook`) and the role sets allowed;
- request params/body schema and the success response schema;
- every error status it can return, all using the shared `Error` schema;
- `x-external: true` on operations consumed outside this repo (HRDD, CrossChex);
- idempotency requirements where they apply (below).

`docs/api/endpoints.md` is the human-readable catalogue, **generated** by
`scripts/build-endpoints.sh` (npm `build:endpoints`) from `server/index.js` +
`server/routes/` — never edit it by hand; its hand-maintained intro lives in
`docs/api/endpoints-header.md`. Rerun the generator after changing routes.
An agent must be able to answer "does endpoint X exist?" from these two
files without reading `server/index.js`.

- **Versioning.** The API is unversioned today (`/api/<resource>`). Internal
  (frontend-only) contracts may evolve, but every consumer in `src/` must be updated
  in the same commit. Contracts consumed outside this repo — HRDD and CrossChex —
  are frozen: a breaking change ships as a **new path**
  (`/api/integrations/hrdd/v2/...` or a new operation), never by editing the old one
  in place. When a versioned namespace is introduced it is `/api/v<n>/` and old
  paths keep working until the external party confirms migration.
- **List endpoints.** `GET` collections accept `page` (1-based, default 1),
  `per_page` (default 25, max 200), `sort` (`field` / `-field` from a documented
  allow-list) and documented filter params; they return
  `{ data: [...], page, per_page, total, total_pages }`. An unbounded list is a bug:
  a `GET` with no pagination params still returns one page, never the whole table.
  Existing endpoints returning bare arrays are grandfathered; migrate them to this
  shape when you next change them.
- **Error shape.** Errors return `{ error: '<human message>', code: '<MACHINE_CODE>' }`.
  `code` is a stable `UPPER_SNAKE` value catalogued in `openapi.yaml`
  (`VALIDATION_FAILED`, `NOT_FOUND`, `PLANTILLA_SEAT_TAKEN`, …); `error` is the
  display string and may change freely. A 500 is always
  `{ error: 'An internal server error occurred.', code: 'INTERNAL' }`. New endpoints
  always include `code`; older endpoints return only `{ error }` until touched.
- **Idempotency.** Retried writes must not double-apply:
  - webhook ingestion and CrossChex punch import deduplicate on the vendor key
    (`device_serial` + `workno` + `check_time` + `checktype`);
  - outbox/event handlers are idempotent on `event_id` — re-delivery is a no-op;
  - `POST` endpoints a client may retry accept an `Idempotency-Key` header and
    replay the stored response for a repeated key.

### Route file template

```js
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES } = require('../middleware/access');
const { createThingService } = require('../modules/<context>/thing-service');

const thingService = createThingService(pool);

router.get('/', authenticate, async (req, res) => {
  try { res.json(await thingService.list(req.query)); }
  catch (err) {
    console.error('GET /things error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  }
});

router.post('/', authenticate, requireRole(...HR_ROLES), validateThing, async (req, res) => { /* ... */ });

module.exports = router;
```

Every route **must** have `authenticate`, or one of the service-to-service verifiers:
`verifyHrddApiKey` (HRDD webhooks, `/api/integrations/hrdd/*`) or — once §7.1 ships —
`verifyCrosschexWebhook` (only `POST /api/integrations/crosschex/webhook`; some
checkouts ship it as `verifyCrosschexSecret` — checks accept either name, and it
is renamed during the §7.1 migration; see `docs/system/CURRENT-STATE.md`). Those are
the only non-JWT business endpoints. The only fully public endpoints are the auth
endpoints in `routes/auth.js` / `routes/auth-mfa.js` (login, MFA verify, verify-email,
request/perform reset). If you add a public or service-to-service endpoint, document
it here and in `docs/security/SECURITY-AUDIT-*.md`.

### Frontend consumption

- All HTTP goes through `src/utils/api.js` (`apiGet/apiPost/apiPut/apiDelete`, or `api`
  for FormData). Do not call `fetch` or add axios.
- Base URL is relative `/api` (Vite proxies to `:3001` in dev; Express serves `dist/`
  in a single-host deploy). `VITE_API_BASE` is a build-time override only for the
  split Vercel/Render deploy.
- Same-origin deploys (single-host and local dev): the session JWT is an `HttpOnly;
  SameSite=Strict; Path=/api` cookie (`hris_session`, `Secure` in production) set by
  `POST /api/auth/login` and cleared by `POST /api/auth/logout`; scripts never see it.
  `sessionStorage.hris_token` holds only the non-secret marker `cookie-session`.
  Cookie-authenticated writes must send `X-HRIS-Request: 1` (CSRF; `src/utils/api.js`
  adds it, `server/middleware/session-cookie.js` enforces it).
- Split Vercel/Render deploy (`VITE_API_BASE` on another origin): the cookie cannot
  travel cross-site, so the bearer token stays in `sessionStorage` (`hris_token`).
- A 401 outside the auth flow clears the session and redirects to `/login`. Don't
  cache tokens anywhere else.

---

## 5. Security — sensitive areas (read before touching)

### Authentication & tokens (`server/middleware/auth.js`, `server/utils/auth-helpers.js`)

- `JWT_SECRET` is mandatory; the server **exits** without it. Never default it.
- Always pass `{ algorithms: ['HS256'] }` to `jwt.verify` and `algorithm: 'HS256'` to
  `jwt.sign`.
- One-shot tokens (password reset, email verify, MFA challenge) carry a `purpose`
  claim; `authenticate` rejects any token with `purpose` or without `emp_id`+`role`.
  Never issue a session token with a `purpose`, and never accept a purposed token as a
  session.
- Passwords: `bcrypt` cost **12** everywhere. Password/reset flows must return
  uniform responses (no account enumeration).
- Login, reset and MFA endpoints have their own rate limiters in `routes/auth.js`;
  the global `/api` limiter in `index.js` is 1500 req / 15 min / IP.

### Authorisation (`server/middleware/access.js`)

Roles (string literals stored in `users.role`): `Super Administrator`,
`HR Administrator`, `Payroll Officer`, `Finance / Auditor`, `Department Supervisor`,
`Regular Employee`. Use the exported sets — `HR_ROLES`, `PAYROLL_ROLES`,
`FINANCE_ROLES`, `EMPLOYEE_LIST_ROLES`, `LEAVE_APPROVER_ROLES` — not ad-hoc arrays.

Identity owns the role registry and hub policy (`server/modules/identity/account-roles.js`,
`access-policy.js`): five privileged roles, `Regular Employee`, and the planned non-staff
role `Applicant`.

- `ACCOUNT_ROLES` is what HR may assign to an employee account. `Applicant` is never
  assignable through employee provisioning and has no employee record.
- `authenticate` is the **staff API gate**: a valid token whose role is not a staff role gets
  403 before any database lookup. Routes for other account kinds must use their own guard
  once those accounts exist; do not loosen `authenticate`.
- `requireHub('admin' | 'employee' | 'applicant')` guards hub-specific routes from the
  Identity policy. It does not replace record-level or domain checks.

- Record-level access: use `canAccessEmployee(pool, user, empId)` for anything keyed
  by employee (self, HR/Payroll/Finance, or same-department supervisor). Every
  `/:id`, `/:empId`, `/download`, `/upload` style endpoint needs an owner-or-HR check —
  the 2026-09-28 audit found IDORs in documents and overtime precisely because this
  was skipped.
- Self-service edits: run the body through `stripPrivilegedEmployeeFields` and
  `stripPrivilegedPDSFields` when the caller is not HR. `PRIVILEGED_EMPLOYEE_FIELDS`
  (role, status, salary, plantilla/deployment ids, names, …) and
  `PRIVILEGED_PDS_FIELDS` (identity items on CS Form 212) are HR-only. Extend those
  sets when adding sensitive columns.
- Payroll write endpoints require `PAYROLL_ROLES`. Anything that changes pay inputs
  (actual OT hours, adjustments, deductions, earnings, step) is payroll-sensitive.
- Frontend guards (`HROnlyRoute`, `isHR()`, `isPayroll()` in `AuthContext`) are UX
  only. **Authorisation is enforced on the server**; mirror the predicate, never rely
  on it.

### Input handling

- SQL: every user value is a bound `$n` parameter. Interpolated identifiers are
  allowed only from compile-time whitelists (see `ALLOWED_ATTENDANCE_FIELDS`,
  license-lookups factory config). No string-built WHERE clauses from request data.
- Validation lives in `server/middleware/validate.js` + `server/utils/pdsValidation.js`.
  PDS sanitisation clears invalid values and reports `pdsChanges` rather than
  rejecting; keep that behaviour.
- `express.json` limit is 20 MB (base64 medical-cert attachments). Don't raise it.
- Uploads (`documents`, `dtr-corrections`, `announcements`): use `safeFilename()` and
  `resolveUpload()` containment checks on **every** write/read/delete; files live under
  `server/uploads/<kind>/` and are git-ignored. Never trust `file.originalname`.
- Print/HTML: any user data inserted into `src/utils/printTemplates.js` or
  `server/utils/email.js` goes through the `esc()` HTML escaper.

#### SQL injection review and safe simulation

- Trace caller-supplied values, including stored values reused in queries, to every
  SQL execution site. Bind IDs, filters, upload metadata and audit JSON through
  `$n` placeholders with a separate values array. JSON serialisation and string
  escaping are not substitutes for parameter binding.
- Dynamic queries may append fixed SQL clauses. Dynamic identifiers and sort
  directions must come from compile-time allowlists, never raw request strings.
- Regression exercise: pass the harmless string `' OR 1=1 --` as a document-type
  filter. Assert that the SQL retains `ed.document_type = $2` and the exact string
  appears only in the parameter array. Cover IDs, titles, filenames and stored
  values similarly. Do not execute attack traffic against production.
- Keep static review and runtime validation distinct: a mocked query assertion
  verifies construction, not database behaviour. Integration tests require an
  explicitly authorised isolated database containing synthetic records.
- Record review scope, query count, evidence and untested assumptions in
  `docs/system/CURRENT-STATE.md`. A clean service-level review is not a whole-system SQLi
  guarantee. The document-service exercise and its limitations are recorded there.
- Use a least-privilege runtime database role; separate migration credentials and
  verify grants for startup migrations before changing the deployment workflow.

#### HTTP resource budgets and availability review

- Every endpoint must declare its body/file/row limits, execution budget,
  authentication boundary and rate/concurrency class before implementation.
  Reject over-budget input or results explicitly; never silently truncate records
  or return success when work was dropped.
- Apply coarse abuse controls before parsing. Identity JSON is limited to 32 KiB;
  protected API JSON retains the 20 MB attachment ceiling only after session or
  service authentication. Keep the independent CrossChex webhook mounting order.
- Production rate counters must be shared across replicas, with IP, verified
  account and expensive-operation budgets. Hash account identifiers in keys.
  Missing or failed shared protection must fail explicitly, not fall back to
  uncoordinated in-process production counters.
- Bound actual password work, database checkouts/waiters, statements, lock waits,
  multipart uploads and background synchronization. Account for every replica
  and maintenance/lock connection before increasing pool size or autoscaling.
- Cross-instance sync exclusion uses a dedicated direct session connection.
  Keep its lock until non-cancellable work actually settles; fail incomplete
  bounded fetches without advancing the attendance watermark.
- Preserve health-check capacity without database/Redis dependencies. Configure
  header/body/socket budgets and verify the edge's corresponding limits and
  trusted proxy path; application limiters do not replace upstream DDoS defense.
- Run `npm run test:availability --prefix server` when changing these controls;
  the complete backend suite and conformance checks remain required by section 9.
  Review deployment WAF/origin protection and aggregate connection capacity before
  release. Never run flood or slow-client tests against production.
- The source-based threat model, isolated staging test plan and telemetry/CI
  recommendations are in `docs/security/SECURITY-AUDIT-2026-10-20-HTTP-RESILIENCE.md`.
  Recommendations there are not evidence of deployed controls.

### Transport, headers, CORS (`server/index.js`)

- Helmet CSP is enabled (`default-src 'self'`, inline styles allowed, `data:`/`blob:`
  images for MFA QR and print). If a new feature needs a CSP relaxation, change the
  directive list deliberately and note it in the security doc.
- CORS allow-list = `CORS_ORIGINS` (comma-separated, `*` wildcard allowed per entry)
  falling back to `APP_URL`; RFC1918 + localhost origins are always allowed for LAN
  dev. Do not add `origin: true`.
- `FORCE_HTTPS=true` in production (redirect + HSTS). `trust proxy` is `1`.
- DB TLS: `DATABASE_SSL=true` verifies certificates. `DATABASE_SSL_INSECURE=true` is
  a logged last resort; prefer `DATABASE_SSL_CA`.

### Secrets & configuration

- Secrets only via environment. `.env` is git-ignored; `.env.example` documents every
  variable and must be updated when you add one. `render.yaml` uses `sync: false` /
  `generateValue` — never put real values in it.
- `HRDD_API_KEY` guards `/api/integrations/hrdd/*` with a timing-safe compare; absent
  key = 503 (integration disabled), never "allow". `CROSSCHEX_WEBHOOK_SECRET` guards
  `/api/integrations/crosschex/webhook` the same way, using whichever verification
  mechanism is confirmed in §7.1.
- `CROSSCHEX_API_KEY` / `CROSSCHEX_API_SECRET` are outbound credentials to Anviz
  CrossChex Cloud. They never leave the server, are never returned by any endpoint
  (including `/api/integrations/crosschex/status`), and the short-lived token they
  mint is held in memory only.
- Never log tokens, passwords, API keys or full `DATABASE_URL`.

### Audit trail

Every mutation of HR data writes to `audit_trail`
(`emp_id, action, entity_type, entity_id, old_value/new_value or details, performed_by`).
Action names are `UPPER_SNAKE` (`DEPARTMENT_UPDATED`, `PASSWORD_RESET_BY_HR`). Audit
inserts are wrapped in try/catch and are non-fatal, but they are not optional.

### Records retention & disposal (National Archives of the Philippines)

PCGG is a public trust entity. Its HR, attendance, payroll and audit records are
public records under the National Archives of the Philippines Act (RA 9470). The
agency **may not destroy them on its own authority**, even after a retention period
ends. Disposal requires:

1. the record series has passed its retention period under the NAP General Records
   Disposition Schedule (GRDS) and PCGG's own Records Disposition Schedule (RDS);
2. a **NAP Form No. 3 — Request for Authority to Dispose of Records** (revised 2012),
   submitted under **NAP General Circular No. 5, s. 2023** (Guidelines on the Disposal
   of Valueless Records in Government Agencies);
3. NAP inspection and **written approval from the NAP Executive Director**.

Only after that may any physical or digital wiping happen. This applies to
PostgreSQL, uploaded files, backups, and the CrossChex Cloud copy alike. Retention
periods per record series come from the GRDS/RDS and PCGG's Records Officer — do not
hard-code or guess them.

Rules for the system:

- **No automatic deletion** of any business record in production: no TTL jobs, no
  retention-days env vars, no purge cron. (DB housekeeping of purely technical rows —
  expired one-shot tokens, outbox rows already published — is allowed; those are not
  agency records.)
- **No silent hard deletes.** User-facing "delete" on an HR record (employee,
  document, attendance, payroll, SALN, case, training, license, announcement) must
  become a soft delete / archive (`archived_at`, `archived_by`, reason) in
  production. There are currently **26 `router.delete` handlers** in
  `server/routes/`; each must be reviewed and those removing HR records converted
  before production (part of §11).
- **Approved disposal is a deliberate, audited operation:** a Super Administrator-only
  disposal run that takes the NAP authority reference (approval number and date) and
  the record series/date range, removes exactly that scope (DB rows, files, and the
  matching backups per the provider's process), and writes an `audit_trail` entry
  `RECORDS_DISPOSED_UNDER_NAP_AUTHORITY` with the reference and counts. The
  `audit_trail` is never disposed of by this mechanism; audit records may be
  disposed of only under their own separate NAP authority, never automatically.
- Data Privacy Act minimisation (RA 10173) does not override this: minimise by
  removing **duplicated** personal fields and restricting access, not by deleting the
  record.
- Agents must never add a deletion job or a hard-delete path for HR records, and must
  never run deletes against production data, regardless of age.

### Known deferred risks (track; do not silently "fix" without approval)

Resolved 2026-12-20 with owner approval (see `docs/system/2026-12-19_SYSTEM_AUDIT.md` §0):
- `createEmployeeUser` no longer falls back to `pcgg1234`: without an initial password
  the account gets a random one nobody knows (HR issues a reset). The dev-only seed
  scripts still use the demo password on the dummy database.
- `xlsx` is installed from the SheetJS CDN at 0.20.3 (fixed); the npm 0.18.5 line is gone.
- Destructive seed/reset scripts call `server/utils/dev-only-guard.js`: they refuse
  `NODE_ENV=production` or a non-local `DATABASE_URL` unless `HRIS_ALLOW_DEV_SCRIPT`
  names that exact script. Scripts with their own `CONFIRM_*=fictional-data-only`
  guard (plantilla/title/organization alignment) keep that guard instead.
  `server/seed*.js`, `clean-and-reseed.js` and `database/pcgg_hris_dummy.sql` must
  still never be run against a production database (§6 "Data environments").

---

## 6. Database

### Connection & types (`server/db.js`)

- Single `pg.Pool` exported from `db.js`. `DATE` columns are returned as `'YYYY-MM-DD'`
  strings and timestamps are truncated to `'YYYY-MM-DD HH:MM:SS'` by custom type
  parsers — do not `new Date()` them for display; use `formatDate` in `src/utils/api.js`.
- Importing `db.js` connects **and runs `STARTUP_MIGRATIONS`**. For read-only scripts
  or diagnostics, create a separate `pg.Client` and a `READ ONLY` transaction instead.

### Migrations (`server/migrations/*.sql`)

- Every migration must be **idempotent** (`CREATE TABLE IF NOT EXISTS`,
  `ADD COLUMN IF NOT EXISTS`, `ON CONFLICT DO NOTHING`, guarded `DO $$ ... $$` blocks)
  because startup migrations run on every boot.
- Naming: `add-<feature>.sql` for schema, `seed-<thing>.sql` for data,
  `rollback-<feature>.sql` for reversals, `<verb>-<thing>.sql` for one-off data fixes.
- To ship a schema change: add the file, append it to `STARTUP_MIGRATIONS` in `db.js`
  **in dependency order** (comments there record ordering constraints, e.g.
  `add-sub-units-rename` before `add-org-structure`), and run
  `node server/run-migration.js <file>` locally to prove it applies cleanly twice.
- Startup skips files whose names start with `seed-`. Run the official plantilla seed
  explicitly for initial provisioning; it resolves source office identifiers through
  department names and division/sub-unit codes. The legacy placeholder plantilla seed
  is historical, not an automatic assignment mechanism.
- `node server/run-migration.js <filename.sql>` applies only the requested file in one
  transaction. It must not be used to run destructive live patches without explicit
  approval.
- `enforce-org-integrity.sql` is a manually applied reconciliation migration, not a
  startup migration. It unseats inactive employees, synchronizes seated
  title/grade/type/official office and occupancy, adds hierarchy safeguards, and
  requires PostgreSQL 17+ for the generated detached-expression update. Review the
  live data effects before applying.
- Destructive migrations (`DROP`, `DELETE`, column type narrowing) require a paired
  `rollback-*.sql`, explicit user approval, and a throwaway local DB as the first
  run target. Distinguish structure from records: a migration that destroys
  **HR record data** is a records disposal and additionally needs written NAP
  authority (§5 "Records retention") — user approval alone is never enough for
  real records.

### Schema invariants (do not break)

- `employees.emp_id` is the business key shared with `users.emp_id`, `audit_trail`,
  attendance and payroll. Creating an employee = `employees` row + `users` row +
  leave balances + outbox event in **one transaction** (`employee-provisioning-service`).
- Organisation hierarchy: `departments` → `divisions` → `sub_units`. An employee has an
  **official** office (via the plantilla item) and a **deployed** office
  (`deployed_department_id / deployed_division_id / deployed_sub_unit_id`,
  `is_detached_deployment`). Use `resolveDeployment()` to validate the triple.
- `plantilla_positions`: one seat per item number; `occupancy_status` is `VACANT|FILLED`;
  seat with `SELECT ... FOR UPDATE`; the seat owns `position_title`, `salary_grade`
  and (via `appointment_status`) the employment type. Inactive employees cannot hold a
  seat. Step is 1–8 (1–2 for SG 33).
- `salary_grades(grade, step)` is the pay authority; `employees.salary` legacy value is
  retired (`remove-legacy-salary-system.sql`). Compute pay from `salary_grade_id`.
- Cost centers are intentionally retired. PDS family, education and oath data are
  nested in `employees.pds` JSONB, not separate `employee_children`/`employee_education`
  tables. Sub-unit labels are stored as name plus description; `display_name` exposes
  `Sub Unit N - Description`.
- The legacy free-text `employees.department` is kept in sync on department rename
  for reports; new code should join on the id columns, not the text.
- **HRIS creates leave applications** (CS Form No. 6, Revised 2020) and is the system of
  record for them. Rules live in `modules/leave/leave-rules.js`; filing, documents,
  review (`HR_ROLES`; no self-review, and a Super Administrator's leave needs an HR
  Administrator), cancellation and the VL/SL deduction run in
  `leave-application-service` — every credit change in one transaction with a
  `leave_credit_ledger` entry and an audit entry. Approved dated leave feeds the
  attendance clock-in block and payroll LWOP (`GET /api/leave/payroll-records`).
  Leave documents are visible only to the employee concerned and HR. Leave is archived
  or cancelled, never deleted. CTO balances remain **owned by HRDD** and are written
  only by the HRDD webhook handlers; HRDD may also still push VL/SL balances and
  externally decided leave records (`external_leave_records`, merged into payroll
  alongside HRIS leave) — agree with HRDD which system sends VL/SL balances, because
  a push overwrites HRIS deductions.

### Data environments: dummy now, real employees later

**Target state: every development database is a DUMMY database.** No checkout and
no developer machine may hold real PCGG employee data (RA 10173). A separate
PostgreSQL database (Neon, or an on-prem PostgreSQL server) will be provisioned
for real employees at go-live. Whether this checkout currently complies —
including any real data already in its git history — is recorded in
`docs/system/CURRENT-STATE.md`; removing committed real data means a history rewrite
plus password rotation and needs the project owner's explicit approval.
Everything below exists so the move to real data is safe.

In production, attendance punches have their primary copy in CrossChex Cloud, but
all other HR data has its **only** copy in this PostgreSQL database (see §1 "Systems
of record"). Plan backups accordingly.

| | Dummy / development | Production (future, real employees) |
|---|---|---|
| Source | `database/pcgg_hris_dummy.sql` or the seed scripts | Empty schema + reference data only, then real employees entered by HR |
| Where | Local PostgreSQL, a throwaway Neon branch | Dedicated Neon project / on-prem server, **never shared** with dev |
| `DATABASE_URL` | Local `.env` | Render dashboard / server env only (`sync: false`), never in any `.env` on a dev machine |
| People | Fictional only | Real employees (Data Privacy Act, RA 10173) |
| Passwords | Shared dev password (below) | Per-user, set via reset/first-login flow; no shared defaults |
| Copies | May be committed (sanitised) | **Never** committed, dumped to a dev machine, or restored into dev |

#### The dummy dump (`database/pcgg_hris_dummy.sql`)

- Plain-SQL `pg_dump` from PostgreSQL 18. It contains `\restrict` / `\unrestrict`
  meta-commands, so import it with a **psql from PostgreSQL 18** (or a patched
  17.6+ / 16.10+ client); older psql will error on line 5.
- Import into a dev database only:
  ```bash
  psql -U postgres -c "CREATE DATABASE pcgg_hris;"
  psql -U postgres -d pcgg_hris -f database/pcgg_hris_dummy.sql
  ```
  Startup migrations then bring the schema up to date on first `node server/index.js`.
- Sanitised on 2026-10-10. It must stay that way:
  - every email is on the reserved `@example.test` domain (never `@pcgg.gov.ph` or a
    real domain — the app sends verification/reset emails to these addresses);
  - every `users.password_hash` is a fresh bcrypt(12) hash of the dev-only password
    **`Demo@1234`**, so the demo accounts can log in (login is by `emp_id`, e.g.
    `PCGG-2024-000` Super Administrator, `PCGG-2024-002` HR Administrator,
    `PCGG-2024-003` Payroll Officer, `PCGG-2024-006` Finance / Auditor,
    `PCGG-2024-004` Department Supervisor; everyone else is Regular Employee);
  - `password_reset_tokens` and `email_verification_tokens` are empty, `mfa_secret`
    is NULL everywhere;
  - no embedded file contents (leave `med_cert.dataUrl` is empty) and only
    placeholder file names;
  - names are generic placeholders. `HACK-001` is a deliberately inactive leftover
    from security testing.
  - Known data quirks kept on purpose for testing: `biometric_id` 119 and 120 are each
    used twice, and `juan.delacruz@example.test` appears on two employees. Fix these
    before testing the §7.1 unique `biometric_id` index.
- Before committing any regenerated dummy dump, re-check all of the above
  (`grep` for `@pcgg.gov.ph`, `base64,`, `eyJhbGci`, `$2b$10$`, and real-looking
  names). If a real person's data ever lands in it, treat it as a privacy incident:
  removing it requires a git history rewrite, which needs explicit approval.
- `EXPORT-DATABASE.bat` / `IMPORT-DATABASE.bat` produce and restore **custom-format
  `.dump`** files (`pg_dump -Fc` / `pg_restore`) for moving a dev DB between dev
  machines. They do not read or write `pcgg_hris_dummy.sql`, and `.dump` files are
  git-ignored. Never point them at the production database.

#### Seed and reset scripts are DEV-ONLY and destructive

`server/seed.js`, `server/seed-salary-grade.js` and `server/clean-and-reseed.js` start
by running ~25 `DELETE FROM` statements across employees, users, payroll and
attendance, then insert demo employees with the shared password `pcgg1234`.
`seed-presentation-data.js` and `seed-test-employees.js` insert demo employees. None
of them check `NODE_ENV` or the target host today. Rules:

- Never run any `server/seed*.js` or `clean-and-reseed.js` with a production
  `DATABASE_URL` loaded. Agents must not run them at all without explicit approval.
- `seed-salary-grade.js` is **not** a safe way to load the salary grade table into
  production — it wipes and inserts demo employees too.
- Required before the production database exists: add a shared guard
  (`server/utils/assert-dev-database.js`) called at the top of every seed/reset
  script that exits unless `NODE_ENV !== 'production'`, the host in `DATABASE_URL` is
  `localhost`/`127.0.0.1` or listed in `DEV_DATABASE_HOSTS`, and
  `ALLOW_DESTRUCTIVE_SEED=true` is set for that run.

#### Preparing the production (real employee) database

Not provisioned yet. When it is, it is built like this, never from the dummy dump:

1. **Create** a dedicated database (new Neon project or on-prem server), PostgreSQL
   17+ (needed by `enforce-org-integrity.sql` and the org diagnostics). Separate
   credentials; least-privilege app role (no `CREATE DATABASE`, no superuser).
   Enable TLS (`DATABASE_SSL=true`, verified certificate) and automated backups /
   point-in-time restore before any real data is entered.
2. **Schema only**: generate `database/pcgg_hris_schema.sql` with
   `pg_dump --schema-only --no-owner --no-privileges` from a dev DB that has run all
   startup migrations. It contains no rows. Commit it; it is the production starting
   point. `docs/system/CURRENT-STATE.md` says whether this checkout already has one
   (`database/schema.sql` or `database/pcgg_hris_schema.sql`); if not, create it
   when a PostgreSQL 18 client is available.
3. **Reference data only**, loaded explicitly and reviewed: `salary_grades` (258 rows,
   the official SSL table), `departments` / `divisions` / `sub_units`,
   `server/migrations/seed-official-plantilla.sql`, `employment_types`, `holidays`,
   deduction/earning types, license lookups. Extract these as data-only `INSERT`s
   (`database/reference-data.sql`) — never copy any table that holds people
   (`employees`, `users`, `attendance`, `payroll_*`, `leave_*`, `saln_records`,
   `audit_trail`, documents, cases, training, licenses).
4. **First administrator**: created by a one-time provisioning script that generates a
   random temporary password, prints it once to the operator, and forces a change on
   first login (resolves the `pcgg1234` item in §11). No shared or documented
   production passwords.
5. **Real employees** enter only through the application layer —
   `POST /api/employees` / `employee-provisioning-service` (single entry or a future
   HR bulk import built on that service) — so every employee gets its `users` row,
   leave balances, plantilla seat check, audit entry and outbox event in one
   transaction. Never bulk `INSERT` into `employees`/`users` with raw SQL.
6. **Point the API at it** by setting `DATABASE_URL` (and `DATABASE_URL_DIRECT`) in the
   Render dashboard only. Startup migrations run automatically; seeds never do.
7. **From that point on**: production data is never exported to a developer machine,
   never used to regenerate the dummy dump, and never shared in issues, chats or
   screenshots. Debug with synthetic data or a sanitised Neon branch. Backups stay
   inside the hosting provider. Any read-only investigation uses a separate
   `pg.Client` in a `READ ONLY` transaction (see "Connection & types").

---

## 7. Domain events & outbox

- Events are versioned, named `<context>.<aggregate>.<past-tense>` (e.g.
  `core_hr.employee.created`), built by a factory in `<context>/<aggregate>-events.js`
  and carry `{ event_id (uuid), event_type, event_version, aggregate_type,
  aggregate_id, occurred_at (ISO), payload }`.
- Publish with `outboxService.enqueue(client, event)` **inside the same transaction**
  as the state change (pass the transaction `client`, not the pool).
- `outbox-relay.js` polls `domain_outbox` with `FOR UPDATE SKIP LOCKED`, leases rows,
  dispatches through `domainEventBus`, retries with exponential backoff. It starts when
  `DOMAIN_OUTBOX_RELAY_ENABLED=true`, **or** when in-app notifications are on
  (`NOTIFICATIONS_ENABLED` is not `false`; approved 2026-12-20), and only claims event
  types that have a subscriber. Delivery is at-least-once: **handlers must be idempotent
  by `event_id`**. The registered production subscriber is
  `modules/communications/notification-events.js` (request and announcement
  notifications; see `docs/system/NOTIFICATIONS.md`); further planned events and consumers are in
  [`../architecture/DDD-MODULAR-MONOLITH.md`](../architecture/DDD-MODULAR-MONOLITH.md) §5 and §8.
- Register handlers with `domainEventBus.subscribe(eventType, handler)` in the owning
  module and wire them in `server/index.js`. Never process events synchronously inside
  the HTTP request.

### 7.1 CrossChex Cloud integration (Anviz FaceDeep 3)

Status: **target design; implementation varies by checkout** — see
`docs/system/CURRENT-STATE.md` for what exists here and for migration notes. This section
fixes the parameters and boundaries so the integration lands in the right place.
Build it as
`server/modules/integrations/crosschex-integration-service.js` +
`server/routes/integrations-crosschex.js` (mounted at `/api/integrations/crosschex`),
plus a new Attendance-owned `server/modules/attendance/punch-ingestion-service.js`
for punch → attendance mapping. Do not write attendance rows from the integration
module directly.

**Do not feed CrossChex punches into the current `biometric-import-service.js`.** It
is built for ZKTeco XLSX rows that already contain separate Clock In / Clock Out
columns, resolves employees partly by name, applies only the 10:00 flexi "Late" rule,
and skips any day that already has an attendance row. It does no IN/OUT pairing,
shift matching, undertime or WFH handling. The ingestion service must:

1. accept normalised punch events `{ emp_id, local_date, local_time, checktype, source }`;
2. pair punches per employee per local day (first punch = time in, last = time out,
   unless a confirmed `checktype` mapping says otherwise);
3. resolve the employee's shift/WFH status via the existing attendance services
   (`shift-assignment-service`, `utils/wfh-attendance.js`) and compute status;
4. **upsert** the day's `attendance` row (a later punch must update `time_out`, not be
   dropped as a duplicate), never overwriting a row whose values came from an
   approved DTR correction.

Then refactor the XLSX importer to call the same ingestion service so both sources
share one set of rules.

#### Device & cloud facts that shape the design

- FaceDeep 3 is a face-recognition terminal (also card and PIN, with IR liveness /
  optional temperature on the `-IRT` variant). It pushes punches to CrossChex Cloud
  over the internet; HRIS never talks to the device directly — **CrossChex Cloud is
  the only integration surface.** No device-LAN SDK/TCP integration.
- Each punch is a `checktime` in **UTC ISO-8601** (`2022-07-20T20:15:05+00:00`), a
  `checktype` code (device mode / verification method), the device
  `serial_number` + `name`, and the employee `workno` (device user ID) with first/last
  name. **`workno` is the join key** — it must equal `employees.biometric_id`.
- The cloud exposes two channels, both gated behind "Developer Mode" on the
  CrossChex Cloud company account (Anviz enables it per account):
  1. **OpenAPI (pull)** — `POST https://api.<region>.crosschexcloud.com/` with a
     JSON envelope `{ header, authorize, payload }`. `header[nameSpace]/[nameAction]`
     select the operation; `header[requestId]` must be a unique UUID;
     `header[timestamp]` ISO-8601; `header[version]` = `1.0`.
     - `authorize.token` / `token` with `payload.api_key`, `payload.api_secret` →
       `data.payload.token` (JWT) + `data.payload.expires`. Cache until `expires`,
       refresh on 401/expired, never persist to disk or DB.
     - `attendance.record` / `getrecord` with `payload.begin_time`, `payload.end_time`
       (UTC), optional `payload.workno`, `payload.order` (`asc`), `payload.page`,
       `payload.per_page` (**max 1000**) → `data.payload.list[]`, `count`, `pageCount`.
     - Success is `code === 200` **inside the JSON body**, not just HTTP 200; treat
       `error` non-empty as failure.
     - **Confirm the wire shape before coding.** Anviz's public posts describe the
       fields as `header[nameSpace]`, `authorize[token]`, `payload[...]`, and
       community examples disagree on whether these are JSON body objects or HTTP
       headers. Export the official Postman collection from Developer Mode, match it
       exactly, and cover the request builder with unit tests.
  2. **Webhooks (push)** — CrossChex POSTs each new attendance record to a URL
     configured in Developer Mode. Use this for near-real-time DTR; use the pull API
     for reconciliation and back-fill.
     - **The authentication mechanism is unconfirmed.** Before implementing,
       establish from Developer Mode / Anviz support exactly what CrossChex sends to
       prove origin (custom header, query parameter, body field, or HMAC signature)
       and record the field name here.
     - Prefer, in order: (a) HMAC signature over body + timestamp, verified with
       `crypto.timingSafeEqual` and a ±5 min replay window; (b) static secret in a
       custom header. **A secret in the URL path or query string is not allowed in
       production**: URLs are recorded in Render's platform request logs, proxy logs
       and the CrossChex dashboard, none of which the app can redact. If Anviz
       supports neither (a) nor (b), the webhook stays disabled in production and the
       pull sync is the only channel; a path token may be used only against a local
       development server.
     - Regardless of mechanism: HTTPS only, mandatory device-serial allow-list in
       production, idempotent inserts, and no state change before verification.
       Webhook data alone is never trusted as complete — the pull sync reconciles it.

#### Environment parameters

Add exactly these to `.env.example` (and Render dashboard, `sync: false`):

| Variable | Required | Default | Purpose |
|----------|----------|---------|---------|
| `CROSSCHEX_ENABLED` | no | `false` | Master switch. When false the router returns 503 and the scheduler never starts. |
| `CROSSCHEX_API_BASE` | when enabled | `https://api.ap.crosschexcloud.com/` | Region endpoint. Use the region your company account was created in (`ap`, `us`, `eu`, `cn`); tokens are not valid across regions. |
| `CROSSCHEX_API_KEY` | when enabled | — | From CrossChex Cloud → Settings → Developer Mode. Secret. |
| `CROSSCHEX_API_SECRET` | when enabled | — | Same screen. Secret. |
| `CROSSCHEX_COMPANY_ID` | no | — | Numeric company ID, shown to HR on `GET /status` only. Never logged — it is the identifier used to request Developer Mode access for the account. |
| `DATABASE_URL_DIRECT` | when sync enabled on Neon | — | Neon **direct** (non-pooled) connection string, used only for the sync advisory-lock client. Secret: same handling as `DATABASE_URL` (`sync: false` in `render.yaml`, never logged, never committed). Falls back to `DATABASE_URL` locally. |
| `CROSSCHEX_WEBHOOK_SECRET` | for push | — | Secret/HMAC key for the confirmed webhook verification mechanism (see above); compared timing-safe. Absent = webhook route returns 503. |
| `CROSSCHEX_DEVICE_SERIALS` | **yes in production** | — | Comma-separated FaceDeep 3 serial numbers to accept; punches from unlisted devices are logged and dropped. When `NODE_ENV=production` and `CROSSCHEX_ENABLED=true`, an empty list is a config error: `readCrosschexConfig()` throws and the integration stays disabled (503). Empty = accept all is allowed only in development. |
| `CROSSCHEX_SYNC_ENABLED` | no | `false` | Starts the scheduled pull. |
| `CROSSCHEX_SYNC_INTERVAL_MINUTES` | no | `15` | Pull cadence. Keep ≥ 5 to stay within cloud rate limits. |
| `CROSSCHEX_SYNC_LOOKBACK_MINUTES` | no | `180` | Window re-pulled on every run to catch late device uploads; overlap is harmless because ingestion is idempotent. |
| `CROSSCHEX_SYNC_PAGE_SIZE` | no | `500` | `per_page`; hard cap 1000. |
| `CROSSCHEX_SYNC_MAX_PAGES` | no | `50` | Per-run safety cap. |
| `CROSSCHEX_BACKFILL_MAX_DAYS` | no | `31` | Upper bound for a manual `POST /sync` window. |
| `CROSSCHEX_TIMEZONE` | no | `Asia/Manila` | Converts UTC `checktime` to the local DTR date/time before mapping. |
| `CROSSCHEX_REQUEST_TIMEOUT_MS` | no | `15000` | Outbound HTTP timeout. |

Any env read must go through one `readCrosschexConfig()` helper in the service with
the defaults above; do not sprinkle `process.env.CROSSCHEX_*` across files.

#### Database additions

Tables go in one idempotent migration `add-crosschex-integration.sql`, appended to
`STARTUP_MIGRATIONS`. The `biometric_id` unique index is a separate, manually applied
migration (see last bullet).

- `biometric_devices` — `serial_number PK`, `name`, `vendor` (`ANVIZ`), `model`
  (`FaceDeep 3`), `location`, `is_active`, `last_seen_at`. Owned by Attendance.
- `biometric_punches_raw` — `id BIGSERIAL`, `source` (`crosschex_webhook` /
  `crosschex_pull` / `xlsx_import`), `device_serial`, `workno`, `checktime_utc
  TIMESTAMPTZ`, `checktype SMALLINT`, `vendor_record_id` nullable, `raw JSONB`,
  `received_at`, `processed_at`, `emp_id` nullable (resolved), `error_code`
  (short enum such as `UNMATCHED_WORKNO`, `INVALID_PAYLOAD`, `INGEST_FAILED` — never
  `err.message` or SQL text). Full error details go to the server log only.
  Idempotency key for both channels:
  - if the confirmed CrossChex payload carries a stable record ID, store it in
    `vendor_record_id` and add `UNIQUE (vendor_record_id) WHERE vendor_record_id IS NOT NULL`;
  - always also enforce `UNIQUE (device_serial, workno, checktime_utc, checktype)`.
    `checktype` is part of the key so two distinct same-second events (e.g. different
    verification mode / in-out code) are not collapsed into one. Never drop a punch
    that differs from an existing row in any of these fields.
- `crosschex_sync_runs` — `id`, `started_at`, `finished_at`, `trigger`
  (`scheduled`/`manual`/`webhook`/`archive_check`), `window_begin`, `window_end`, `fetched`,
  `inserted`, `duplicates`, `unmatched`, `status`, `error`, `performed_by`.
- `employees.biometric_id` stays the mapping column. Existing data may contain blank
  strings, padding or duplicates, so the uniqueness index must normalise and the
  migration must not run blind:
  1. Diagnose first (read-only) and resolve every row it returns with HR:
     ```sql
     SELECT TRIM(biometric_id) AS biometric_id, COUNT(*), ARRAY_AGG(emp_id)
     FROM employees
     WHERE NULLIF(TRIM(biometric_id), '') IS NOT NULL
     GROUP BY TRIM(biometric_id)
     HAVING COUNT(*) > 1;
     ```
  2. Then create:
     ```sql
     CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_biometric_id_unique
       ON employees (TRIM(biometric_id))
       WHERE NULLIF(TRIM(biometric_id), '') IS NOT NULL;
     ```
  Because a failing index would fail on every boot, put this index in its own
  manually applied migration (`add-biometric-id-unique.sql`, run with
  `run-migration.js` after the diagnostic is clean), **not** in `STARTUP_MIGRATIONS`.
  Lookups must compare `TRIM(biometric_id) = TRIM($1)`.

#### Processing rules

1. Normalise first, then map: raw punch → `biometric_punches_raw` (insert
   `ON CONFLICT DO NOTHING`) → resolve `emp_id` via `biometric_id` → convert UTC to
   `CROSSCHEX_TIMEZONE` → hand the punch to `punch-ingestion-service` (Attendance),
   which pairs IN/OUT and applies shift/WFH/late rules. The integration module only
   normalises and resolves; it never decides attendance status.
2. Unmatched `workno` is **not an error**: store with `emp_id NULL`, count it in the
   run, surface it on the status endpoint so HR can fix `biometric_id`. Never
   auto-create employees from device users.
3. Punches are facts; corrections go through `/api/dtr-corrections`, never by
   editing raw punches.
   **CrossChex Cloud is the primary record for punches** (§1 "Systems of record").
   HRIS attendance must therefore be rebuildable: an HR-only re-sync of a date range
   (`POST /sync` with `{ begin_time, end_time, rebuild: true }`) re-pulls punches from
   CrossChex and recomputes the affected `attendance` rows, keeping any row backed by
   an approved DTR correction. It is audited as `ATTENDANCE_REBUILT_FROM_CROSSCHEX`.
   When CrossChex and HRIS disagree about a punch, CrossChex wins; when they disagree
   about a corrected day, the approved correction wins.
   **CrossChex Cloud retention: 6 years.** CrossChex keeps attendance records for
   6 years and notifies the CrossChex system administrator as the 5-year mark
   approaches. Rebuilds therefore only work for punches less than 6 years old.
   CrossChex's own expiry at year 6 is **not** an authorised disposal under NAP rules
   (§5 "Records retention & disposal"), so HRIS must keep its own complete copy of
   every punch (`biometric_punches_raw`) and the derived `attendance` rows until NAP
   approves disposal. See "Retention handover" under Data protection below.
4. Webhook handler — durability before acknowledgement:
   1. verify origin (mechanism above) → validate shape → check device allow-list;
   2. `BEGIN`; insert raw punch `ON CONFLICT DO NOTHING RETURNING id`; **if a row was
      inserted**, `outboxService.enqueue(client, attendance.punch.received v1)` on the
      same `client`; `COMMIT`. The event payload is **only** `{ raw_punch_id }` —
      no names, `workno`, times or raw body, because `domain_outbox` rows are kept
      indefinitely and duplicating personal data there serves no purpose. The subscriber
      reads the punch from `biometric_punches_raw`;
   3. only then respond `200` (also `200` for a duplicate — it is already durable).
   Never respond 200 before the raw row and its outbox event are committed; on any DB
   error respond `500` so CrossChex retries. The mapping runs later in the outbox
   subscriber, so the handler stays fast. This requires
   `DOMAIN_OUTBOX_RELAY_ENABLED=true`; as a safety net, the pull sync also processes
   any raw rows with `processed_at IS NULL`.
5. Pull run concurrency must hold across processes and instances, not just in
   memory:
   - take `SELECT pg_try_advisory_lock(<fixed CrossChex key>)` on a dedicated client
     for the whole run; if it returns false, skip (scheduled) or respond `409`
     (manual). Release with `pg_advisory_unlock` in `finally`; the lock is also freed
     automatically if the connection dies, so restarts cannot leave it stuck.
     (Neon: build this client from `DATABASE_URL_DIRECT`, the **direct**, not pooled,
     connection string — session advisory locks do not survive PgBouncer transaction
     pooling.)
   - insert the `crosschex_sync_runs` row with `status='running'`; on startup and at
     the beginning of each run, mark `running` rows older than
     `2 × CROSSCHEX_SYNC_INTERVAL_MINUTES` as `failed` (stale).
   - window: `begin = min(last successful window_end, now - lookback)` (re-pull at
     least the lookback window), `end = now`; page until `page >= pageCount` or
     `MAX_PAGES`; if `MAX_PAGES` is hit, record `status='partial'` and do **not**
     advance the watermark past the last fully fetched record. Record the run even on
     failure.
6. Emit `attendance.sync.completed` v1 (aggregate `crosschex_sync_run`) with the
   counters so Reporting can project device health.

#### API surface (`/api/integrations/crosschex`)

| Method & path | Auth | Purpose |
|---------------|------|---------|
| `POST /webhook` | `verifyCrosschexWebhook` (no JWT) | Inbound push from CrossChex Cloud. See "Mounting order" below — body limit and rate limit must be applied before the global middleware. |
| `GET /status` | `authenticate` + `HR_ROLES` | Enabled flags, region, company ID, device list with `last_seen_at`, last 10 sync runs (counters + status + `error_code`), unmatched count. Never returns key/secret/token, connection strings, raw payloads or error text. |
| `POST /sync` | `authenticate` + `HR_ROLES` | Manual pull `{ begin_time, end_time, rebuild? }` bounded by `BACKFILL_MAX_DAYS`; audit `CROSSCHEX_SYNC_TRIGGERED` (and `ATTENDANCE_REBUILT_FROM_CROSSCHEX` when `rebuild: true`, see Processing rule 3). |
| `GET /unmatched` | `authenticate` + `HR_ROLES` | Unmatched punches grouped by `workno`: `workno`, device serial, first/last seen, count, and the device-supplied name (escaped, display hint only). Never the `raw` JSONB or error text. |
| `GET /devices`, `PUT /devices/:serial` | `authenticate` + `HR_ROLES` | Label/location/active toggle; audit `BIOMETRIC_DEVICE_UPDATED`. |

Frontend: extend `src/pages/attendance/BiometricImport.jsx` (route
`attendance/simulator`) with a "Cloud sync" panel driven by the endpoints above —
status, last runs, unmatched list with a link to the employee's `biometric_id` field,
and a bounded manual-sync form. HR-only, mirrored with `isHR()`.

#### Mounting order (`server/index.js`)

`index.js` currently applies, in order, the global `/api` limiter
(1500 req / 15 min / IP ≈ 100/min) and then `express.json({ limit: '20mb' })`, before
any router. A router-level `express.json` mounted later does **not** tighten the
limit (the body is already parsed), and the global limiter can drop a legitimate
CrossChex burst before a webhook-specific limiter ever runs. Therefore:

```js
// BEFORE app.use('/api', apiLimiter) and BEFORE app.use(express.json({ limit: '20mb' }))
app.post('/api/integrations/crosschex/webhook',
  crosschexWebhookLimiter,               // own express-rate-limit, e.g. 600/min
  express.json({ limit: '256kb' }),      // strict body cap for this route only
  verifyCrosschexWebhook,
  crosschexWebhookHandler);
```

and make the global limiter skip that exact path
(`skip: (req) => req.path === '/integrations/crosschex/webhook'` on the `/api`-mounted
limiter) so it is counted only once. Do the same `skip` on the global JSON parser if
it is ever moved ahead of this mount. The HR-facing endpoints (`/status`, `/sync`,
`/unmatched`, `/devices`) are mounted normally with the rest of the routers.

#### Security specifics

- Outbound calls use Node's global `fetch` or the already-present `axios`; pin
  `CROSSCHEX_API_BASE` to `https://`, reject anything else at config load.
- Never log the `api_secret`, the token or full webhook bodies at info level; log
  `requestId`, counters and device serials.
- Webhook bodies whose device serial is not in `CROSSCHEX_DEVICE_SERIALS` are
  rejected before any DB write; in production the list is mandatory.
- Webhook responses carry **no body detail**: failed verification → `401` with an
  empty body, unknown device → `403` with an empty body, invalid shape → `400` with
  an empty body. Never echo the allow-list, the expected header name, which check
  failed, or any part of the request. The reason is logged server-side only (device
  serial + `requestId`, not the body).
- Treat CrossChex-supplied names as display hints only; the HRIS employee record is
  authoritative. Escape them wherever rendered.
- Add the webhook path to the public-endpoint list in §4 and the security audit doc
  when it ships.

#### Data protection (RA 10173 — Data Privacy Act)

Attendance punches tied to an identifiable employee are personal information.

- Only `HR_ROLES` may read `biometric_punches_raw`, `crosschex_sync_runs` and
  `biometric_devices` through the API. Employees see their own attendance only via
  the existing `/api/attendance` endpoints (with `canAccessEmployee`), never raw punches.
- **Minimise on match, never delete the record:** once `emp_id` is resolved, strip
  only the device-supplied first/last name from `raw` (it duplicates the HRIS
  employee record). The punch itself — `device_serial`, `workno`, `checktime_utc`,
  `checktype`, `vendor_record_id`, `source`, `received_at`, `emp_id` — is a public
  record and is **never** deleted or altered by any job. Unmatched punches keep their
  names so HR can fix `biometric_id`, and are never purged.
- **No automatic purge.** There is no retention-days setting and no scheduled deletion
  of punches, unmatched rows, sync runs or attendance. Disposal happens only through
  the NAP process in §5.
- **Retention handover (CrossChex 6-year expiry):**
  - When CrossChex sends the 5-year notice, the system administrator records it and
    HR/Records starts the agency's disposition review for that period.
  - Before CrossChex deletes a period at year 6, HRIS runs an HR-only **archive
    reconciliation** for that month: per day and device, compare CrossChex record
    counts (pull API) with `biometric_punches_raw`, re-pull any gaps, and record the
    result in `crosschex_sync_runs` with `trigger = 'archive_check'`. It is audited as
    `CROSSCHEX_ARCHIVE_VERIFIED`. From then on, HRIS is the only copy.
  - If NAP authority to dispose has not been granted by then, the HRIS copy is kept
    indefinitely, until it is.
  - `GET /status` lists the oldest month still in CrossChex, its expiry date, and
    whether that month has passed archive reconciliation, so the deadline is visible
    in HRIS and not only in CrossChex.
- FaceDeep 3 face templates and photos stay on the device / CrossChex Cloud. HRIS
  must never request, store or proxy face images or biometric templates; if a future
  CrossChex API exposes them, do not integrate it without a separate privacy review.

#### Testing

- Unit-test the service with a fake pool and a fake HTTP client: request-builder
  shape, token caching and refresh, pagination stop conditions and `partial` runs,
  UTC→`Asia/Manila` conversion across midnight, dedupe on the unique keys (including
  same-second different-`checktype` punches being kept), unmatched handling, device
  allow-list and the production empty-list config error, webhook "commit before 200"
  ordering, advisory-lock contention (second run skipped / `409`).
- Unit-test `punch-ingestion-service` separately: IN/OUT pairing, a later punch
  updating `time_out`, DTR-corrected rows left untouched, shift/WFH status.
- Fixtures live next to the tests, never in `public/` (Vite serves `public/` to the
  internet): `server/modules/integrations/__fixtures__/crosschex-getrecord.sample.json`,
  mirroring the documented response shape with **synthetic** names, worknos and
  serials only.
- Do not call the live cloud from tests.

---

## 8. Frontend conventions

- Functional components, hooks, plain CSS (`src/index.css` design tokens +
  per-component `.css`). No CSS-in-JS, no UI framework, no state library — use
  `AuthContext`/`DataContext` and local state.
- Routing in `src/App.jsx`: wrap routes in `ProtectedRoute` (any logged-in user) or
  `HROnlyRoute`. Add a Sidebar entry guarded by the matching `AuthContext` predicate.
- Lists use `components/Pagination.jsx`; employee pickers use
  `components/EmployeeSelect.jsx`; modals use `components/AppModals.jsx`; icons from
  `components/Icons.jsx`. Reuse before creating.
- Printing: generate HTML in `src/utils/printTemplates.js` with `esc()` and open in a
  same-origin window. The CSP forbids inline scripts — don't add `<script>` to
  templates.
- Dates from the API are strings; format with `formatDate`. Money: compute in
  `src/modules/compensation/*`, display via `payroll-display-functions.js`.
- Page guides (`components/PageGuide.jsx`, `data/guideContent.json`) must be updated
  when a page's workflow changes; `src/utils/guideValidation.js` validates the JSON.

---

## 9. Build, run, test

Prerequisites: Node 20 (`.node-version`), npm 10, a **PostgreSQL 17+** server, and
the **PostgreSQL 18 `psql` client** — needed to import `database/pcgg_hris_dummy.sql`,
which uses the `\restrict`/`\unrestrict` commands older clients do not understand.

```bash
npm install                      # frontend + vitest
npm install --prefix server      # backend + jest
copy .env.example .env           # then set DATABASE_URL, JWT_SECRET, APP_URL at minimum
```

Run (two terminals):

```bash
node server/index.js             # API on :3001 (or START-SERVER-DEV.bat for --watch)
npm run dev                      # Vite on :3000, proxies /api -> :3001
```

Verification — run what matches the scope of your change, always before claiming done:

| Change | Command |
|--------|---------|
| **Every task** | `scripts/check-conformance.sh <base>` — must pass before declaring done |
| Any backend file | `node --check server/<path>.js` for each edited file |
| Backend services | `cd server && npm test` (Jest; `*.test.js` co-located) |
| Module boundaries | `cd server && npm test -- architecture.test.js` (also runs in the full suite) |
| Org / plantilla / employees | `cd server && npm test -- --runInBand org-diagnostics.test.js` |
| Org DB integration | same, with `ORG_DIAGNOSTICS_DB=1` (see notes below) |
| Frontend logic | `npm test` (Vitest; `src/**/*.test.js`) |
| Any frontend file | `npm run build` (must succeed; output `dist/`) |
| Migration | `node server/run-migration.js <file>` twice on a local DB |
| Security-relevant | smoke test login, MFA QR, print window, file download under the CSP |

Notes:

- The PostgreSQL integration diagnostics use `DATABASE_URL` from the root `.env`,
  clone schema structures into a transaction-scoped diagnostic schema, use synthetic
  employees, mock authentication and email delivery, and roll back all test data and
  DDL. They require PostgreSQL 17+ and `CREATE SCHEMA` permission. They do not test
  real authentication or email delivery.
- Unit tests for services inject a fake `pool` (`{ query: jest.fn(), connect: ... }`);
  follow the pattern in `server/modules/core-hr/department-service.test.js`.
- `server/utils/system-audit.js` is an operator tool,
  not part of CI.

---

## 10. Deployment

- **Split deployment (Vercel + Render + Neon)**:
  - **Frontend (Vercel)**: `npm run build`, output `dist/`, SPA rewrite to
    `/index.html`. Set `VITE_API_BASE=https://<render-api>/api` at build time.
  - **API (Render)**: `render.yaml` builds `npm install --prefix server`, starts
    `node server/index.js`, health check `/api/health`. Required env:
    `DATABASE_URL` (Neon pooled), `DATABASE_SSL=true`, `JWT_SECRET` (generated),
    `APP_URL`, `CORS_ORIGINS` (Vercel domains, wildcard allowed),
    `FORCE_HTTPS=true`; optional `SMTP_USER/SMTP_PASS`, `HRDD_API_KEY`,
    `DOMAIN_OUTBOX_*`, `CROSSCHEX_*` and `DATABASE_URL_DIRECT` (§7.1; both
    secrets set with `sync: false`).
- CrossChex webhooks need a stable public HTTPS URL
  (`https://<render-api>/api/integrations/crosschex/webhook`). Render free tier sleeps
  and will miss pushes — use a paid always-on instance or rely on the pull sync.
- Uploads on Render need a persistent disk at `server/uploads`; without it files are
  lost on redeploy.
- **Single-origin Docker Compose deployment**: `Dockerfile` builds the Vite SPA and
  Express API into one image; `docker-compose.yml` runs it behind NGINX with a
  PostgreSQL service and Redis. This path does not use Vercel, Render, or Neon:
  the Compose PostgreSQL volume stores data, and Redis is required for production
  rate limits. Build the SPA with `VITE_API_BASE` unset so it uses relative `/api`.
  Configure secrets in `.env.production` from `.env.production.example`; never put
  production secrets in an image or commit them. Use `scripts/deploy.sh init` and
  `scripts/deploy.sh deploy` for the supported host workflow. The full host,
  firewall, TLS, backup, and recovery procedure is in `docs/deployment/DEPLOY-CONVERGE.md`.
- Single-host alternative (on-prem Windows Server): build the SPA and let Express serve
  `dist/` — see `docs/architecture/Three-Layer-Network-Architecture-Guide.md`.
- Startup migrations run automatically on deploy. Seeds never do.

---

## 11. Pre-production security checklist

- Done 2026-12-20: no shared default password in `createEmployeeUser`; `xlsx` 0.20.3
  from the SheetJS CDN; seed/reset scripts guarded (`server/utils/dev-only-guard.js`).
- Confirm `ATTENDANCE_SIMULATION_ENABLED` is unset/`false` in production.
- Prefer split database roles: initialise with `POSTGRES_OWNER_USER`/`_PASSWORD` and
  set `MIGRATION_DATABASE_URL`, so the app role cannot run DDL or delete HR rows
  (`scripts/docker/db-init/01-init-database.sh`; existing databases:
  `docs/system/2026-12-19_SYSTEM_AUDIT.md` §5.6).
- Confirm `DATABASE_SSL=true` without `DATABASE_SSL_INSECURE`.
- Confirm `CORS_ORIGINS` lists only production domains; `APP_URL` is the public SPA URL.
- Rotate `JWT_SECRET`, `HRDD_API_KEY`, `CROSSCHEX_API_SECRET` and
  `CROSSCHEX_WEBHOOK_SECRET`; confirm none appears in git history.
- If CrossChex is enabled: `CROSSCHEX_DEVICE_SERIALS` lists only PCGG's FaceDeep 3
  units, every active employee has a unique `biometric_id` matching their device
  `workno`, and `GET /api/integrations/crosschex/unmatched` is empty.
- Re-run the route scan from `docs/security/SECURITY-AUDIT-2026-09-28.md`: every
  `router.<method>` / `app.<method>` must be behind `authenticate`,
  `verifyHrddApiKey`, or `verifyCrosschexWebhook` (CrossChex webhook path only),
  except the listed public auth endpoints.
- If CrossChex is enabled: confirm the webhook is mounted before the global limiter
  and 20 MB JSON parser (§7.1 "Mounting order") by sending a >256 kB body and
  expecting `413`.
- Verify `server/uploads/*` is on persistent, backed-up storage.
- Records retention (§5): no scheduled deletion jobs exist; every `router.delete`
  that removes an HR record is converted to soft delete/archive; the
  NAP-authorised disposal operation is the only hard-delete path; PCGG's Records
  Officer has confirmed the GRDS/RDS retention periods for each record series HRIS
  holds; backup retention at the hosting provider does not auto-expire records
  before NAP approval.
- CrossChex: the 5-year notice goes to a monitored PCGG mailbox, and archive
  reconciliation (§7.1 "Retention handover") is scheduled for each month before its
  6-year expiry.
- Verify the dummy DB and seed scripts were never applied to the production database:
  no `@example.test` emails, no `PCGG-2024-0xx` demo `emp_id`s, no `HACK-001`.
- The seed-script guard (`assert-dev-database.js`) exists and is called by every
  `server/seed*.js` and `clean-and-reseed.js`.
- Production was built from `pcgg_hris_schema.sql` + reviewed reference data
  (§6 "Preparing the production database"), backups/PITR are on, and no developer
  machine holds the production `DATABASE_URL`.

---

## 12. Working agreements for agents

- Read the relevant service and its test before editing a route. Mirror the existing
  factory-function, parameterised-SQL, audit-trail, error-mapping patterns.
- Do not add dependencies without checking `package.json` / `server/package.json`
  first; prefer versions published more than a week ago.
- Do not run destructive DB commands (DROP, TRUNCATE, DELETE without WHERE, rollback
  migrations) or `clean-and-reseed.js` against any database you did not just create,
  without explicit approval.
- Keep `.env.example`, this file and `docs/security/SECURITY-AUDIT-*.md` in sync with changes to
  env vars, routes, roles or security controls.
- To change the dummy dump, load it into a dev DB, change the data there, then
  regenerate with `pg_dump --no-owner --no-privileges` (plain SQL, PostgreSQL 18) and
  re-run the sanitisation checks in §6. Never regenerate it from a database that has
  ever held real employees.
- Assume every database is dummy **until** the production database exists; once it
  does, never connect to it from an agent session unless the user explicitly asks,
  and then only read-only.

---

## 13. Quality and standards guidance

These standards supplement the project-specific requirements above; they do not
replace them. In particular, follow the module ownership and service-owned SQL rules
in §§2–3 and the database and records-retention rules in §§5–6. Generic examples or
architecture patterns that conflict with those rules do not apply to this project.

### 13.1 Baseline targets

| Area | Target |
|---|---|
| Product quality | ISO/IEC 25010:2023 |
| Web security | OWASP ASVS 5.0.0, Level 1 baseline; Level 2 for authentication and personal information handled by this HRIS |
| Accessibility | WCAG 2.2 Level AA |
| Usability and design process | ISO 9241-11, ISO 9241-110 and ISO 9241-210 |

Apply these targets while building and changing features, even when the prompt does
not mention them. Use the existing security rules in §5 and UI/product expectations
in `docs/product/PRODUCT.md`; for new UI, also ensure semantic controls, visible keyboard
focus, programmatically associated labels, text-based validation feedback, and
announced loading and status updates. Prefer the safer and more accessible option
when requirements allow. If a request conflicts with a material security or
accessibility requirement, explain the risk and propose the safer alternative.

When a decision depends on a standard, name the standard and criterion only when
certain. Do not invent clause numbers or claim certification/compliance: report the
specific scope reviewed and any checks or manual testing still needed.

### 13.2 Review modes

When asked to review, audit or evaluate, choose the mode indicated by the request:

- **Quality (ISO/IEC 25010):** assess applicable product-quality characteristics
  (functional suitability, performance efficiency, compatibility, interaction
  capability, reliability, security, maintainability, flexibility and safety)
  using concrete repository evidence. Mark real-world performance, user
  satisfaction, or other unsupported areas as not assessable and suggest how to
  measure them.
- **Security (OWASP ASVS):** default to Level 1; use Level 2 for authentication or
  personal information. Review only the authorized code and configuration. Do not
  test live systems or run attacks unless the user has authorized the specific
  environment.
- **Accessibility (WCAG 2.2 AA):** review Perceivable, Operable, Understandable and
  Robust. Include relevant 2.2 topics such as focus not obscured, alternatives to
  dragging, target size, consistent help, redundant entry and accessible
  authentication. Identify criteria by number only when certain; automated checks
  do not replace keyboard, screen-reader, zoom and reflow testing.
- **Usability (ISO 9241):** state the assumed users, tasks and context; assess
  effectiveness, efficiency and satisfaction, and the ISO 9241-110 principles:
  suitability for the task, self-descriptiveness, conformity with expectations,
  learnability, controllability, error tolerance and user engagement. Say when real
  user testing is needed.
- **Architecture or database:** use the project-specific rules in §§2–3 and §6;
  do not introduce a generic repository layer or other structure that conflicts
  with this file.
- **Full review:** combine the applicable quality, security, accessibility and
  usability findings into one report; avoid repeating the same issue.

For build requests, apply the baseline as relevant and briefly note security,
accessibility, usability, quality checks, and any important unverified follow-up in
the completion summary.

### 13.3 Review report

Use this format for reviews:

```markdown
# Review: <scope>
Standards and targets: <applicable standards and levels>

## Summary
<Overall state and the most important risks>

## Findings
| # | Standard / area | Severity | Location | Issue | Recommended fix |
|---|---|---|---|---|---|

## What looks good
<Evidence-based strengths>

## Needs manual verification
<Checks code review or automation cannot establish>

## Suggested next steps
<Ordered by impact>
```

Use Critical, High, Medium, Low or Info for severity. Base findings on evidence
actually reviewed; do not present speculation as fact or pad the report with
unsupported concerns. Keep fixes concrete and scoped, and state what could not be
verified.
