# PCGG HRIS — Full-system audit (pass 1)

| | |
|---|---|
| Date | 2026-12-19 |
| Checkout | `backup-4.9` (uncommitted working tree, including this session's UI and notification work) |
| Scope | Frontend, backend, security, database, architecture, validation and web standards, code quality, Docker and deployment |
| Status | **Pass 1 of 2; two rounds of fixes applied 2026-12-20 (see §0).** Every section below is based on evidence gathered in this session. §9 lists what was not yet inspected and is to be finished next session. |
| Method | Static reading of code, configuration, `database/schema.sql` and migrations; `npm audit --omit=dev` (frontend and server); `scripts/check-conformance.sh`; the Vitest and Jest suites; live checks against the local stack (dummy database `pcgg_hris_local`, Chrome headless). No production system was touched. |

Standards used as the yardstick: OWASP ASVS 5.0 L1 (L2 for authentication and personal data), WCAG 2.2 AA, and the project's own `docs/setup/AGENTS.md`, `CLAUDE.md` and `.claude/rules/*`. Clause numbers are not cited unless certain, and nothing here claims certification.

---

## 0. Fix status (updated 2026-12-20)

Fixes applied after pass 1. Checks run afterwards:
- Backend `npx jest`: 1,610 passed, 0 failed.
- Frontend `npm test -- --run`: 788 passed, 0 failed (F-03 fixed).
- `npm run build`: passed. `scripts/check-conformance.sh`: passed.
- Live API: `Cache-Control: private, no-store` and `X-Request-Id` headers present; JSON request log; no failed startup migrations; announcement archive flow (delete → hidden → second delete 404).

| ID | Status | What was done |
|---|---|---|
| S-01 | **Fixed** (1 residual) | `npm audit fix` plus `bcrypt` 6, `sharp` 0.35, `nodemailer` 10. Server production audit: 13 → **1** (`xlsx`, high, **no fix published on npm**; see "Still open"). |
| S-02 | **Fixed** | `react-router-dom` 6.30 → 7.18.8 (the only fixed line). Frontend production audit: **0 vulnerabilities**. App uses only the v6-compatible APIs. |
| S-03 | **Fixed** | Private-network and localhost CORS origins are allowed only when `NODE_ENV !== 'production'`. |
| S-05 | **Fixed** | Attendance simulator is mounted in production only when `ATTENDANCE_SIMULATION_ENABLED=true` (compose default `false`). |
| S-07 | **Fixed** | `fields`, `fieldSize` and `parts` limits added to every multer instance (`attendance`, `biometric-import`, `employees`, `pds-records`, shared `attachment-upload`). |
| **S-10 (new)** | **Fixed** | Live hard-delete endpoints for HR records (`DELETE /api/announcements/:id`, `/administrative-cases/:id`, `/licenses/:id`, `/saln/:id`) now **archive** (`archived_at`, `archived_by`; migration `add-hr-record-archive-columns.sql`). Every read skips archived rows; the licence uniqueness index is now partial on active rows. The screens say "Archive". `openapi.yaml` documents the three live endpoints as archive operations. |
| B-01 | **Fixed** | `SIGTERM`/`SIGINT` handler: stop accepting connections, close idle sockets, close the pg pool, forced exit after 25 s (within compose's 30 s). |
| B-02 / Q-03 | **Partly fixed** | Per-request log is now one JSON line (`request_id`, method, full path without query, status, duration, `emp_id`) and `X-Request-Id` is returned. Other `console.log` calls remain. |
| B-03 | **Fixed** | `Cache-Control: private, no-store` on every `/api` response (all deployments, not only behind nginx). |
| B-04 | **Partly fixed** | Failed startup migrations are collected and logged as one `startup migrations failed` JSON error line (`pool.failedMigrations`). Not yet fail-fast. |
| D-01 | **Fixed (scope corrected)** | Worse than first reported: `add-pds-strict-validation.sql` also **blanks government IDs, resets citizenship and drops height** for records that don't match its old strict formats. It failed (and rolled back) on every start; making it pass would have erased valid data. It is **removed from `STARTUP_MIGRATIONS`** (kept in `migrations/` for history, explained in `db.js`). Its TIN rule was already superseded by `relax-pds-tin-range.sql`. No data changed. |
| D-02 | **Fixed (opt-in)** | `db.js` runs migrations with `MIGRATION_DATABASE_URL` when set. With split roles, it grants the app role `DELETE` only on `salary_grades`, `employment_types`, `license_types` and `issuing_authorities` after migrating. `scripts/docker/db-init/01-init-database.sh`: when `POSTGRES_OWNER_USER`/`POSTGRES_OWNER_PASSWORD` are set, an owner role owns the database and schema, and the app role gets `SELECT/INSERT/UPDATE` (no `TRUNCATE`, no `DELETE` on HR tables) with default privileges for future tables. Compose passes the new variables. **Unset = previous single-role behaviour.** Needs a fresh volume (or the §5.6 SQL) to adopt. |
| D-03 | **Fixed** | Migration `add-foreign-key-indexes.sql` (9 join-path indexes, idempotent, run twice locally). |
| F-03 | **Fixed** | `ui-layout.test.js` expected the pre-`503d7bc` table padding; updated to the current compact `6px 10px`. |
| F-04 | **Fixed** | `vite.config.js` scopes Vitest to `src/**/*.test.{js,jsx}`; `npm test` no longer runs the server's Jest files. |
| Q-02 | **Fixed** | Department and division roster dialogs now show an error with Retry (they failed silently); remaining "ignore" catches are logged or commented as intentional. The division dialog says "Archive" (it always archived). |
| W-01 | **Fixed** | `index.html`: `robots noindex, nofollow`, description, theme colour. |

### Second round (2026-12-20, with owner approval for everything open)

Checks run afterwards:
- Backend `npx jest`: 1,620 passed. Frontend `npm test -- --run`: 791 passed.
- `npm run lint`: 0 errors. `npm run build`: passed. Conformance: passed.
- `npm audit --omit=dev`: **0 vulnerabilities** (frontend and server).
- Live: cookie login/CSRF/logout via the Vite proxy and in Chrome.

| ID | Status | What was done |
|---|---|---|
| S-01 residual `xlsx` | **Fixed** | `xlsx` 0.20.3 from the official SheetJS CDN (same API; workbook import tests pass). Docker builds fetch it from `cdn.sheetjs.com`. |
| S-04 | **Fixed** | Same-origin browsers now use an `HttpOnly; SameSite=Strict; Path=/api` session cookie (`Secure` in production) set on login and cleared by the new `POST /api/auth/logout`. Scripts only see the marker `cookie-session`. Cookie-authenticated writes need `X-HRIS-Request: 1` (CSRF; `server/middleware/session-cookie.js`). Split-origin deploys keep the bearer token automatically. Spec updated (`openapi.yaml`, `AGENTS.md`). |
| B-04 | **Fixed** | Production exits on a failed startup migration when `MIGRATIONS_FAIL_FAST=true` (opt-in; the Compose stack sets it, hosted deploys such as Render do not). |
| D-02 adoption | **Tooling ready** | `scripts/docker/split-database-roles.sql` converts an existing database in one transaction (run as superuser after a backup). **Not executed here**: needs the production superuser; not run against any database in this session. |
| D-04 | **Fixed** | `database/schema.sql` regenerated (schema only, no owners/grants/data) from the fully migrated dummy database: 58 → 79 tables, every added table traced to a migration. |
| K-01 | **Fixed** | Node, nginx, PostgreSQL and Redis images pinned by multi-arch digest (`Dockerfile`, both compose files). |
| K-02 | **No change needed** | `scripts/deploy.sh` already tags each build with the git revision and keeps `:previous` for automatic rollback; `latest` is only a moving pointer. |
| G-01..G-03 | **Fixed** | `AGENTS.md`: relay rule with the notification subscriber, cookie session, deferred risks resolved, checklist items. `PRODUCT.md`: notification bell marked built. `.env.production.example`: new variables appended. |
| Q-01 | **Fixed** | ESLint 9 (`eslint.config.js`, `npm run lint`, CI job in `.github/workflows/conformance.yml`). All 14 errors fixed, including **3 real bugs**: an undefined `grade` in `EmployeeDetail.jsx` (invalid-step warning crashed), and conditional React hooks in `BiometricSimulator.jsx` and `PayrollAdjustment.jsx`. ~1,480 warnings (unused variables, accessibility hints) remain as a burn-down list. |
| F-01 | **Mitigated** | `src/a11y/label-linker.js` links stray form labels to their single field app-wide; `jsx-a11y` lint warnings list the source fixes still to make. |
| B-05 | **Fixed** | `server/utils/http-errors.js` replaces six identical `sendError` copies; the four special-purpose ones stay. |
| Announcement attachments | **Fixed** | Removing an attachment archives it (`archived_attachments`, file kept). |
| Lookup deletes | **Kept, by decision** | `salary_grades`, `employment_types`, `license_types`, `issuing_authorities`: reference data, deletable only when unused, and each delete writes the full row to the audit trail. Not HR records. |
| Security-rule deferred risks | **Fixed** | No shared default password (`createEmployeeUser` uses a random one when none is given); destructive seed/reset scripts refuse production/non-local databases (`server/utils/dev-only-guard.js`; the three alignment scripts keep their own `CONFIRM_*` guard). |

### Still open

| ID | Why | Next step |
|---|---|---|
| F-02 | 1,729 inline `style={{}}` props in 71 files; converting them needs page-by-page visual checks. | Dedicated pass; afterwards drop `'unsafe-inline'` from `style-src` (S-06). |
| Lint warnings | ~1,480 warnings in older code. | Burn down per module; consider failing CI on new warnings later. |
| B-02 | Other `console.log` calls in the server are startup/info lines. | Convert to the JSON log format when those files are touched. |
| D-02 on production | Requires the production superuser. | Run `scripts/docker/split-database-roles.sql` after a backup, then set the three variables. |
| §9 pass 2 | Review items (access control matrix, validation matrix, query plans, concurrency, print escaping, keyboard run). | Next audit session. |

## 1. Executive summary

| # | Category | Score (1–10) | One-line verdict |
|---|---|---|---|
| 1 | Frontend (UI/UX, a11y, motion) | **7** | Consistent token-based styling, reduced-motion support throughout, and good loading, empty and error states on reworked pages. Gaps remain in older pages: inline styles, labels not linked to inputs, missing names on controls. |
| 2 | Backend (function, performance, reliability) | **7** | Clean service-and-route layering, bounded lists, request budgets and concurrency gates. Missing: graceful shutdown, structured logging, default `Cache-Control` on API responses outside nginx. |
| 3 | Security | **5.5** | Strong base (helmet with CSP, HS256 pinned, bcrypt, session versioning, path-traversal guards, server-side role checks). Pulled down by **1 critical and 9 high vulnerable production dependencies on the server**, a CORS rule that trusts any private-network origin in production, and the session token kept in `sessionStorage`. |
| 4 | Database | **6** | Every table has a primary key; there are CHECK and UNIQUE constraints and mostly timezone-aware timestamps. But the **application role owns the database** (it can run DDL), **35 of 95 foreign keys have no index**, and **one startup migration fails** on the current data. |
| 5 | Architecture compliance | **7.5** | The conformance script passes and module boundaries hold. Legacy SQL remains in `server/utils/*`, and two documented deviations still need owner sign-off. |
| 6 | Validation and web standards | **6.5** | Server-side validation is strong (services, `validate.js`, CHECK constraints). Missing `robots`/`noindex` for an internal HR system; no meta description; the frontend has no linter. |
| 7 | Code quality | **6** | No TODO/FIXME debt and good comments. But there is **no ESLint config**, 135 `console.log` calls in server code, 8 empty `catch` blocks, and duplicated `sendError` helpers across routes. |
| 8 | Docker and deployment | **8.5** | Multi-stage build, non-root user, `tini`, read-only root filesystem, `cap_drop: ALL`, internal-only database and Redis network, health checks with `service_healthy`, memory limits, and a clean `.dockerignore`. Minor issues: unpinned image digests, `:latest` default app tag, no stop-signal handler in Node. |

**Production readiness:** not yet. The blocking items are the vulnerable server dependencies (S-01), the failing startup migration (D-01), the application role holding DDL rights (D-02), and no graceful shutdown (B-01). None are large: §5 has drop-in fixes. With those done, the remaining items are hardening and polish.

---

## 2. Findings

Severity: **Critical**, **High**, **Medium**, **Low**, **Info**. "Verified" means it was observed or run in this session, not inferred.

### 2.1 Security

| ID | Severity | Location | Issue | Recommended fix |
|---|---|---|---|---|
| S-01 | **Critical** | `server/package-lock.json` | `npm audit --omit=dev` (verified) reports 13 vulnerable production packages: **critical** `tar` (≤8.0.1, via `bcrypt` → `@mapbox/node-pre-gyp`, used only at install time); **high**: `multer` 2.0.0–2.4.0 (file uploads, reachable at runtime), `body-parser` <1.20.9 (every JSON request), `nodemailer` ≤10.1.3, `sharp` ≤0.35.5-rc.1 (profile photos), `follow-redirects`, `bcrypt` 5.0.1–5.1.1, `brace-expansion`, `@mapbox/node-pre-gyp`; moderate: `glob`, `rimraf`, `semver`. | Upgrade the runtime-reachable packages first (`multer`, `express`/`body-parser`, `nodemailer`, `sharp`), then `bcrypt` to a release without `node-pre-gyp`. Re-run `npm audit --omit=dev` and the full Jest suite. See §5.1. |
| S-02 | **High** | `package-lock.json` (frontend) | `react-router` 6.0.0–7.18.2 **high**; `react-router-dom`, `@remix-run/router`, `write-excel-file`, `archiver-node`, `minimatch`, `readdir-glob` moderate. | Upgrade `react-router-dom` within the major the app uses to the first fixed release, then run `npx vitest run src` and smoke-test navigation. |
| S-03 | Medium | `server/index.js` (CORS `origin` callback) | Any origin on `localhost` or a private network (`192.168.*`, `10.*`, `172.16–31.*`) is accepted **in production too**, with `credentials: true`. Risk is limited because authentication is a bearer token, not a cookie. Still, any intranet page can make cross-origin reads that reach the API layer. | Accept private-network origins only when `NODE_ENV !== 'production'`. See §5.3. |
| S-04 | Medium | `src/utils/api.js` (`hris_token` in `sessionStorage`) | The session JWT (8 h, `auth-helpers.js` `signSessionToken`) can be read by any script on the page, so an XSS bug would leak the session. The CSP (`script-src 'self'`) and the absence of `dangerouslySetInnerHTML` (verified) reduce the risk. | Medium term: move to an `HttpOnly; Secure; SameSite=Strict` cookie with CSRF protection (double-submit token). Short term: keep the CSP strict and consider a shorter token lifetime with silent renewal. This changes the auth contract, so it needs owner approval. |
| S-05 | Medium | `server/routes/attendance-simulation.js`, mounted in `server/index.js` | The simulator (`/clock-in`, `/clock-out`, `/reset`, `PUT /sessions/:id`) is protected by `requireSuperAdmin` (verified) but is **always mounted, including in production**. A stolen Super Administrator session can write simulated attendance. | Mount only when `ATTENDANCE_SIMULATION_ENABLED === 'true'`, default off in production, and audit-log every call. See §5.4. |
| S-06 | Low | `server/index.js` (CSP) | `style-src 'unsafe-inline'` is needed by the many inline `style={{}}` props. | Keep for now; remove once inline styles move to classes (F-02). |
| S-07 | Info (good) | `server/routes/{documents,leave,dtr-corrections,announcements}.js` | Downloads resolve the path and reject anything outside the uploads directory (`startsWith(resolvedDir + sep)`); `documents.js` multer has file, field and part limits plus a `fileFilter` (verified). | Keep. Add the same `fields`/`parts` limits to the other multer instances (`attendance.js`, `employees.js`, `pds-records.js`, `profile-photo.js`, `biometric-import.js`). |
| S-08 | Info (good) | `server/middleware/auth.js`, `server/utils/auth-helpers.js` | JWT verification pins `algorithms: ['HS256']`; tokens carry `session_version`, which is bumped on password and email changes (revocation); bcrypt hashing; login concurrency gate. | Keep. |
| S-09 | Info (good) | `server/index.js` | `helmet` with a strict CSP, `frame-ancestors 'self'`, `trust proxy 1`, small (256 kB) body limit before authentication and 20 MB only after, rate limiters (global API, webhook, HRDD, auth), and a generic 500 message (conformance check 6 passes). | Keep. |

### 2.2 Backend

| ID | Severity | Location | Issue | Recommended fix |
|---|---|---|---|---|
| B-01 | **High** | `server/index.js` (`http.createServer` … `server.listen`) | **No `SIGTERM`/`SIGINT` handler** (verified: none anywhere in `server/`). `docker stop` (`stop_grace_period: 30s`) and Render restarts kill the process at once: in-flight requests are cut, the pg pool and LISTEN client are not closed, and outbox leases are left to expire. | Add graceful shutdown: stop accepting connections, drain, close the pool and live-refresh listener, exit. See §5.2. |
| B-02 | Medium | `server/index.js` ("Request Logger") | Every request logs `console.log("[time] METHOD path")`: unstructured, local-time, no status code, duration or request id. There are 135 `console.log` calls in non-test server code. | Use one structured JSON logger with request id, status, duration and `emp_id` (never request bodies or personal data). |
| B-03 | Medium | API responses (no default `Cache-Control`) | Only some routes set `private, no-store` (dashboard, documents). nginx adds `no-store` for `/api` in the Docker stack, but the **Render path has no nginx**, so personal-data JSON relies on browser defaults. | Add `res.set('Cache-Control', 'private, no-store')` for all `/api` responses in Express (§5.5), so every deployment behaves the same. |
| B-04 | Medium | `server/db.js` startup migrations | Migrations run inside the app process at every start. A failing migration is logged and skipped (see D-01), so the app runs on a schema that differs from the spec, silently. | Fail fast in production (or alert) when a registered migration fails. Better, run migrations as a separate deploy step (ties in with D-02). |
| B-05 | Low | `server/routes/*.js` | `sendError` / error-mapping helpers are copy-pasted in many route files (e.g. `notifications.js`, `attendance-statuses.js`, `auth.js`). | Extract one shared helper into `server/utils/` (no SQL), keeping the same `{ error, code }` shape. |
| B-06 | Info (good) | `server/index.js`, `server/middleware/request-budgets.js` | Concurrency gate (`HTTP_MAX_ACTIVE_REQUESTS`), header and request timeouts, database statement and idle timeouts (compose), bounded lists (`MAX_PER_PAGE`), Redis-backed limiter in production. | Keep. |

### 2.3 Database

| ID | Severity | Location | Issue | Recommended fix |
|---|---|---|---|---|
| D-01 | **High** | `server/migrations/add-pds-strict-validation.sql` | **Fails on every start** against the local data (verified in the API log): `new row for relation "employees" violates check constraint "chk_pds_tin"`. The strict PDS validation it introduces is therefore not in force; later "relaxed" migrations exist, so the intended final state is unclear. | Decide the intended TIN rule with the owner. Then make the migration repair or flag non-conforming rows before adding the constraint (`NOT VALID`, then `VALIDATE CONSTRAINT` after cleanup), or retire it in favour of `relax-pds-tin-range.sql`. |
| D-02 | **High** | `scripts/docker/db-init/01-init-database.sh` | The app role is correctly `NOSUPERUSER NOCREATEDB NOCREATEROLE` (good), but it is made **`OWNER` of the database**. Ownership allows `CREATE`/`DROP`/`ALTER` on all objects, so a SQL-injection bug or a compromised process could drop HR tables. That conflicts with the "never hard-delete HR records" rule (AGENTS.md). | Split roles: `hris_owner` (DDL, runs migrations, not used at runtime) and `hris_app` (DML only: `SELECT, INSERT, UPDATE` on tables, `USAGE` on sequences, **no `DELETE`/`TRUNCATE`** except on the few non-HR tables that need it). See §5.6. Requires running migrations with the owner role (B-04). |
| D-03 | Medium | `database/schema.sql` | **35 of 95 foreign keys have no index whose first column is the FK column** (computed from the schema). Join paths that matter: `employees.deployed_department_id`, `employees.official_department_id`, `employee_shifts.shift_id`, `dtr_corrections.attendance_id`, `employee_deductions.deduction_type_id`, `employee_earnings.earning_type_id`, `payroll_adjustments.earning_type_id`, `plantilla_positions.(plantilla_department_id, plantilla_sub_unit_id)`. The rest are audit columns (`*_by`) that are rarely filtered. | Add the join-path indexes (§5.7). Leave the `*_by` columns unindexed unless a report filters on them, since HR rows are archived, not deleted, so FK delete checks don't happen. |
| D-04 | Low | `database/schema.sql` vs migrations | `schema.sql` (58 tables) is the bootstrap schema; later tables (notifications, leave, documents, etc.) exist only in migrations, so a fresh database depends on every migration succeeding (see D-01). | Regenerate `schema.sql` from a fully migrated dummy database each release, keeping it schema-only with no real data. |
| D-05 | Info (good) | `database/schema.sql` | Every table has a primary key; 53 CHECK and 44 UNIQUE constraints; timestamps are almost all `timestamptz` (only two legacy `timestamp without time zone` columns found); notifications use a partial unique index on `(emp_id, dedupe_key)` and a partial inbox index. | Keep. Convert the two remaining naive timestamps when next touched. |

### 2.4 Frontend

| ID | Severity | Location | Issue | Recommended fix |
|---|---|---|---|---|
| F-01 | Medium | Older pages (e.g. `ShiftManager` modals, `DepartmentManager` modal, many `settings/*`) | Labels are not tied to their inputs (`<label>` with no `htmlFor` / input with no `id`), so clicking a label does not focus the field and screen readers miss the name. Fixed in this session on Communications, Internal Reports and the dashboard tables; not yet app-wide. | Give every field an `id` and its label a matching `htmlFor`; add a test helper that fails on unlabelled form controls. |
| F-02 | Low | Many pages | Heavy inline `style={{}}` use (hard to theme, forces CSP `unsafe-inline`, harder dark-mode fixes; e.g. the Announcements title was hard-coded navy). | Move repeated inline styles to classes using the tokens in `index.css`. |
| F-03 | Low | `src/ui-layout.test.js` | Already failing before this session: "preserves typography and official print sizing" (the regex expects `padding: 16p…` inside `@media screen`). | Either restore the expected rule or update the test to the agreed typography spec. |
| F-04 | Low | `package.json` `"test": "vitest"` | `npm test` also collects the **server's Jest files** and fails on them (verified). Frontend runs must use `npx vitest run src`. | Add `test: { include: ['src/**/*.test.{js,jsx}'] }` to the Vite/Vitest config. |
| F-05 | Info (good) | `src/motion/*`, `src/styles/surfaces.css`, `src/index.css` | Motion uses only transform and opacity; `prefers-reduced-motion` is respected everywhere; theme tokens cover four themes; inputs meet a 3:1 edge contrast; skeletons, a slow-request progress bar and submit spinners prevent double submits. | Keep. |

### 2.5 Validation and web standards

| ID | Severity | Location | Issue | Recommended fix |
|---|---|---|---|---|
| W-01 | Low | `index.html` | No `<meta name="robots" content="noindex, nofollow">` (this is an internal HR system); no meta description; the favicon is a large PNG logo. | Add `noindex`; add a small favicon and `apple-touch-icon`. |
| W-02 | Info (good) | `index.html` | `lang="en"`, `charset=UTF-8`, viewport meta. | Keep. |
| W-03 | Info | Server validation | Services validate type, length and enum (e.g. notifications: category and priority allow-lists, same-site `action_url`, bound `$n` parameters). Not yet audited form by form (see §9). | Next pass: endpoint-by-endpoint validation matrix. |

### 2.6 Code quality

| ID | Severity | Location | Issue | Recommended fix |
|---|---|---|---|---|
| Q-01 | Medium | Repository | **No ESLint/Prettier configuration** for the frontend or server (verified: no config files and no `lint` script). | Add `eslint` with `eslint-plugin-react`, `react-hooks` and `jsx-a11y`; run it in CI next to conformance. |
| Q-02 | Low | `src`, `server` | 8 empty `catch {}` / `.catch(() => {})` blocks (e.g. `DepartmentRosterModal` load), which hide failures from users and logs. | Log, or show an error state with retry (PRODUCT.md §2 requires error-with-retry on lists). |
| Q-03 | Low | `server` | 135 `console.log` in non-test server code. | Replace with the structured logger (B-02). |
| Q-04 | Info (good) | Repository | 0 TODO/FIXME; 99 frontend and 119 backend test files; comments explain *why*. | Keep. |

### 2.7 Docker and deployment

| ID | Severity | Location | Issue | Recommended fix |
|---|---|---|---|---|
| K-01 | Low | `Dockerfile` | Base images are pinned by tag (`node:20-bookworm-slim`, `nginx:1.27-alpine`, `postgres:18-alpine`, `redis:7.4-alpine`) but not by digest. | Pin `@sha256:` digests and update them on a schedule. |
| K-02 | Low | `docker-compose.yml` (`app.image`) | `${APP_TAG:-latest}` defaults to `latest`, so rollbacks are ambiguous. | Require `APP_TAG` (e.g. the git SHA): `${APP_TAG:?APP_TAG is required}`. |
| K-03 | Low | `compose.local.yaml` | Local demo uses `NODE_ENV: development` with a fixed JWT secret, and the database user is the superuser `local_demo`. Acceptable for a local demo only; the file says so. | Keep it out of any shared or production host; consider binding the database without a published port (already not published, good). |
| K-04 | Info (good) | `Dockerfile`, `docker-compose.yml`, `.dockerignore` | Multi-stage build, `USER node`, `tini` as PID 1, exec-form `CMD`, `HEALTHCHECK`, read-only root filesystem with a `/tmp` tmpfs, `cap_drop: ALL`, `no-new-privileges`, internal `backend` network (database and Redis unpublished), `depends_on: service_healthy`, log rotation, memory limit, `.env*` and `database/` excluded from the build context, destructive seed scripts excluded from the image. | Keep. B-01 (Node not handling `SIGTERM`) is the one runtime gap: `tini` forwards the signal, but the app doesn't act on it. |

### 2.8 Documentation and spec

| ID | Severity | Location | Issue | Recommended fix |
|---|---|---|---|---|
| G-01 | Medium | `server/index.js` relay start, `docs/setup/AGENTS.md` | The outbox relay now also starts when `NOTIFICATIONS_ENABLED !== 'false'`, while AGENTS.md describes the relay as opt-in. | Owner decision: approve and update AGENTS.md, or default the switch off. |
| G-02 | Low | `docs/product/PRODUCT.md` (notification bell) | PRODUCT.md still lists the notification bell as not built. | Owner to update the status marker (spec file; not edited by agents). |
| G-03 | Low | `.env.production.example` | No `NOTIFICATIONS_ENABLED` entry (the file could not be read in this session; agent read access to it is denied). | Add the variable with a comment. |

---

## 3. Architecture compliance checklist

Rules from `CLAUDE.md`, `docs/setup/AGENTS.md` and `.claude/rules/verification.md`. Result of `scripts/check-conformance.sh` in this session: **passed** (check 12 skipped: canonical checkout not reachable).

| Rule | Result | Notes |
|---|---|---|
| SQL only in `server/modules/<context>/*-service.js` | **Partial** | No SQL in `server/routes/` (verified). Legacy SQL remains in `server/utils/`: `auth-helpers.js`, `wfh-attendance.js`, `system-audit.js`, `payroll-validation-setup.js`, `create-positions-table.js`, `seed-employment-history.js`, `generate-biometric-sample.js`. Conformance check 3 only checks the diff, so these pass. Move `auth-helpers` and `wfh-attendance` SQL into their modules; the rest are setup and seed tooling. |
| Modules never import `db.js` | Pass | Check 4. |
| Only the owning context writes its tables | Pass | Check 5 (users). The notification work keeps writes inside `communications`. |
| Every endpoint behind `authenticate` (or HRDD / CrossChex verifiers) | Pass | Check 8. `/api/health` and auth endpoints are the documented public ones. |
| No `err.message` on 500 | Pass | Check 6. |
| Bound `$n` parameters only | Pass (sampled) | New and changed services use bound parameters. Not every legacy query has been read yet (§9). |
| Idempotent migrations in `STARTUP_MIGRATIONS` | **Partial** | Registered and idempotent, but `add-pds-strict-validation.sql` fails on current data (D-01). |
| Never hard-delete HR records | Pass (code), **Partial** (privileges) | No new `DELETE`/`router.delete` (check 9). The database role can still drop or delete (D-02). |
| Never use real employee data | Pass | Dev uses `pcgg_hris_dummy.sql`; Docker excludes `database/` and real dumps; `.env*` git-ignored. |
| `openapi.yaml` updated before endpoint changes; `endpoints.md` generated | Pass | Check 11; this session's notification change updated the spec and regenerated `endpoints.md`. |
| Every service has a co-located test | Pass | Check 7. |
| Frontend HTTP only via `src/utils/api.js` | Pass | No `fetch(` outside `api.js` (verified); the legacy direct-fetch pages listed in `frontend.md` have been converted. Uploads use `apiUpload` (XHR) inside `api.js`. |
| Plain CSS with tokens; no UI framework | Pass | New styles use tokens; no Tailwind or CSS-in-JS. |
| Page guide updated for workflow changes | Partial | Updated for Departments, Shift Management and Notifications; not yet for the dashboard's tabbed approvals or the sidebar dots. |
| Spec files byte-identical | Not verified | Check 12 skipped (canonical checkout not reachable). |

---

## 4. Prioritized action plan

### Fix immediately
1. **S-01 / S-02** — upgrade the vulnerable dependencies (server first: `multer`, `express`/`body-parser`, `nodemailer`, `sharp`, `bcrypt`; then `react-router-dom`). Re-run both test suites.
2. **D-01** — resolve the failing `add-pds-strict-validation.sql` (decide the TIN rule, clean or flag data, `NOT VALID` then `VALIDATE`).
3. **B-01** — add graceful shutdown on `SIGTERM`/`SIGINT`.
4. **D-02** — split the database owner and app roles; run migrations with the owner role.

### Fix before production
5. **S-03** — no private-network CORS in production.
6. **S-05** — put the attendance simulator behind an environment flag, off in production.
7. **B-03** — `Cache-Control: private, no-store` on every `/api` response.
8. **D-03** — join-path foreign-key indexes.
9. **B-04** — fail fast or alert on failed startup migrations.
10. **B-02 / Q-03** — structured logging.
11. **K-01 / K-02** — digest-pinned images and a required `APP_TAG`.
12. **G-01..G-03** — owner decisions and documentation sync.
13. **S-04** — plan the move to an `HttpOnly` cookie session (owner approval needed).

### Polish and nice-to-have
14. **Q-01** — ESLint (with `jsx-a11y`) and Prettier, in CI.
15. **F-01** — label/`htmlFor` sweep on older forms.
16. **F-04** — scope Vitest to `src/`; **F-03** — fix or update the old typography test.
17. **F-02** — inline styles to classes, then tighten the CSP (S-06).
18. **W-01** — `noindex`, favicon set.
19. **Q-02, B-05** — empty catches and duplicated route helpers.
20. **D-04** — regenerate `schema.sql` from a fully migrated dummy database.

---

## 5. Exact fixes

These are drop-in starting points. Each still needs the project's normal checks (tests, conformance) and, where marked, owner approval.

### 5.1 Dependencies (S-01, S-02)

```bash
# server (runtime-reachable first)
cd server
npm install multer@latest express@4 nodemailer@latest sharp@latest bcrypt@latest
npm audit --omit=dev          # expect 0 high/critical; review anything left
npm test

# frontend
cd ..
npm install react-router-dom@6   # latest 6.x; check the advisory's fixed version first
npm audit --omit=dev
npx vitest run src
```
Check the advisory for each package to confirm the first fixed version, and prefer releases older than a week (project rule).

### 5.2 Graceful shutdown (B-01): `server/index.js`, after `server.listen(...)`

```js
// Drain on SIGTERM/SIGINT (docker stop, Render restart): stop accepting new
// connections, let in-flight requests finish, close the DB pool, then exit.
let shuttingDown = false
function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(JSON.stringify({ level: 'info', msg: 'shutdown', signal }))
  const force = setTimeout(() => process.exit(1), 25000) // < stop_grace_period (30s)
  force.unref()
  server.close(async () => {
    try {
      await liveRefresh.close?.()   // LISTEN client, if exposed
      await pool.end()
    } finally {
      process.exit(0)
    }
  })
  server.closeIdleConnections?.()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
```

### 5.3 CORS: no private-network origins in production (S-03)

```js
const allowPrivateNetwork = process.env.NODE_ENV !== 'production'
// inside the origin callback:
const isLocal = allowPrivateNetwork && /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(origin)
```
If the agency LAN deployment really needs it, list the exact intranet origins in `CORS_ORIGINS` instead.

### 5.4 Simulator behind a flag (S-05): `server/index.js`

```js
if (process.env.ATTENDANCE_SIMULATION_ENABLED === 'true') {
  app.use('/api/attendance/simulation', require('./routes/attendance-simulation'))
}
```
Add `ATTENDANCE_SIMULATION_ENABLED` to `.env.example`, `openapi.yaml` (mark the endpoints as optional) and AGENTS.md (owner approval).

### 5.5 No caching of API data (B-03): `server/index.js`, before the routes

```js
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  next()
})
```
(Live-updates SSE sets its own `no-cache, no-transform`, which still applies because it sets the header later.)

### 5.6 Least-privilege database roles (D-02)

Run once as the bootstrap superuser. Then point `DATABASE_URL` at `hris_app`, and a new `MIGRATION_DATABASE_URL` at `hris_owner`, used only by the migration step.

```sql
-- Owner: DDL and migrations only; not used by the running app.
CREATE ROLE hris_owner LOGIN PASSWORD :'owner_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER DATABASE pcgg_hris OWNER TO hris_owner;
REASSIGN OWNED BY hris_app TO hris_owner;           -- move existing objects

-- App: data access only.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO hris_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO hris_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO hris_app;
REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM hris_app;
-- Only non-HR technical tables that are cleaned up by design may allow DELETE,
-- e.g. (confirm each against AGENTS.md before granting):
-- GRANT DELETE ON public.password_change_challenges TO hris_app;

-- Future tables created by migrations inherit the same rights.
ALTER DEFAULT PRIVILEGES FOR ROLE hris_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE ON TABLES TO hris_app;
ALTER DEFAULT PRIVILEGES FOR ROLE hris_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO hris_app;
```
Code change needed: `server/db.js` runs `STARTUP_MIGRATIONS` with the owner connection (or a separate `node server/run-migrations.js` deploy step), and the app pool uses `hris_app`. `LISTEN`/`NOTIFY` and advisory locks need no extra grants. Test against a copy of the dummy database first.

### 5.7 Foreign-key indexes (D-03)

`CONCURRENTLY` avoids locking writes. Run outside a transaction, as a migration registered in `STARTUP_MIGRATIONS`, or by the owner role.

```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_employees_deployed_department ON employees (deployed_department_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_employees_official_department ON employees (official_department_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_employee_shifts_shift ON employee_shifts (shift_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_dtr_corrections_attendance ON dtr_corrections (attendance_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_employee_deductions_type ON employee_deductions (deduction_type_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_employee_earnings_type ON employee_earnings (earning_type_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_payroll_adjustments_earning_type ON payroll_adjustments (earning_type_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_plantilla_positions_dept_sub ON plantilla_positions (plantilla_department_id, plantilla_sub_unit_id);
```
Note: the migration runner wraps files in a transaction if it does so today, and `CONCURRENTLY` cannot run inside one. Use plain `CREATE INDEX IF NOT EXISTS` there; these tables are small (hundreds of rows), so the lock is momentary.

### 5.8 Image hygiene (K-01, K-02)

```dockerfile
# Dockerfile — pin by digest (replace with the current digest from `docker buildx imagetools inspect`)
FROM node:20-bookworm-slim@sha256:<digest> AS web-build
```
```yaml
# docker-compose.yml
image: ${APP_IMAGE:-pcgg-hris-app}:${APP_TAG:?APP_TAG is required (use the git SHA)}
```

### 5.9 `index.html` (W-01)

```html
<meta name="robots" content="noindex, nofollow" />
<meta name="description" content="PCGG Human Resource Information System (internal)" />
```

---

## 6. What was verified in this session (evidence)

- `scripts/check-conformance.sh`: **passed** (12 skipped).
- Frontend: `npx vitest run src`: 786 of 788 pass. Failures: `ui-layout.test.js` typography (pre-existing, F-03) and `EmployeeList.pds-import` (passes alone; times out only under full-suite load).
- Backend: `npx jest modules/communications routes`: 219 of 219 pass.
- `npm audit --omit=dev`: frontend 7 (1 high), server 13 (1 critical, 9 high).
- Live: API health 200; startup log shows the D-01 migration failure; notification IDOR attempts return 404 (from the earlier notification simulation).
- Static: Dockerfile, both compose files, `.dockerignore`, `render.yaml`, db-init script, `server/index.js` security middleware, auth helpers, multer configurations, download path guards, `schema.sql` key, constraint, timestamp and index analysis.

## 7. Positive highlights worth keeping

- Security middleware is thoughtful: CSP, small pre-authentication body limit, per-integration limiters, HS256 pinning, session versioning for revocation, generic 500s.
- The production compose file is unusually well hardened for a single-VM deploy (internal network, read-only root filesystem, dropped capabilities, health-gated startup, environment allow-list so superuser credentials never reach the app container).
- Clear module boundaries, an enforced conformance script, a co-located test for every service, and an OpenAPI-first contract.
- Accessibility and motion: reduced-motion support everywhere, token-based theming across four themes, and a consistent loading, empty and error pattern on reworked pages.

## 8. Risk notes for owners

- **S-04 (session storage)**, **D-02 (role split)** and **S-05 (simulator flag)** change documented behaviour or deployment steps and need project-owner approval (CLAUDE.md "Precedence").
- **D-01** needs a business decision on the PDS TIN format before any data is changed.

## 9. Not yet reviewed (pass 2, next session)

Pick up here. Each item is scoped so it can be done independently.

1. **Access control, endpoint by endpoint** — read every route's `requireRole` and record-level checks (IDOR) against `access.js` and the role matrix in PRODUCT.md. Especially payroll, documents, employees (PDS identity fields), leave approval ("not own leave"), DTR corrections ("not own or Payroll's").
2. **Validation matrix** — for each write endpoint: type, length, range, enum, date ordering (e.g. leave dates, shift effective/end dates, overtime limits). Compare client-side and server-side rules for drift.
3. **Query performance** — `EXPLAIN ANALYZE` the dashboard, payroll generation, attendance month, PDS compliance and report queries on the dummy database; look for N+1 patterns in services (loops issuing queries).
4. **Transactions and concurrency** — payroll finalisation, leave credit deduction, approvals (double approval), document replace and archive, CrossChex sync locks.
5. **Rate limits in detail** — per-route limits on login, password reset, MFA, uploads and exports; behaviour when Redis is down.
6. **Email and print templates** — `esc()` coverage in `printTemplates.js` and email bodies (XSS in printouts).
7. **Accessibility sweep** — keyboard-only run through each role's main tasks; 200% zoom and 360 px reflow on self-service pages; contrast check on older pages and the soft and deep themes.
8. **Frontend performance** — bundle analysis (largest chunks), route-level code splitting coverage, image sizes (`public/building.jpg`).
9. **Observability** — what is logged on auth failures and permission denials (audit trail completeness), error tracking options, health/readiness split (`/api/health` is liveness only; add a readiness check).
10. **Backup and retention** — `EXPORT-DATABASE.bat`, backup scripts in `scripts/`, RPO/RTO targets (PRODUCT.md), NAP disposal (not built), `pg_dump` permissions under the new role split.
11. **Code quality pass** — duplicated logic between frontend modules and server services (e.g. leave and payroll maths), long functions (`AnnouncementBoard.jsx` ~1,200 lines, `ShiftManager.jsx` ~1,500 lines), dead code.
12. **Re-run** the dependency audit after the upgrades, and the conformance check from the canonical checkout (check 12).
