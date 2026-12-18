# Security Audit & Remediation — 2026-09-28

> **Point-in-time audit (2026-09-28).** Historical evidence of what was found
> then — not the living spec. Current security rules: docs/setup/AGENTS.md §5; current
> route guards: `scripts/check-conformance.sh` check 8.

Scope: full codebase review of the PCGG HRIS (Express API + React SPA + PostgreSQL)
against the requested vulnerability categories: SQL Injection, Broken Access
Control, Injection Flaws, Cryptographic Failures, Insecure APIs, Ransomware,
Phishing & Social Engineering, DDoS, Zero-Day Exploits, Security
Misconfigurations, Outdated Components, Insider Threats, and Supply Chain Risks.

Method: static analysis of every route file (`server/routes/*.js`), middleware,
DB layer, and print/email templates; a scan of all `router.METHOD` definitions
confirmed every endpoint is behind `authenticate` or `verifyHrddApiKey` except
the intentionally public auth endpoints (login, MFA verify, email verify,
password reset). SQL injection was traced payload-by-payload: every user value
reaches Postgres as a bound `$n` parameter (extended query protocol) — no
injection path exists. All interpolated SQL identifiers are compile-time
whitelists, not request data.

## Critical / High — patched

| # | Finding | Fix | File(s) |
|---|---------|-----|---------|
| 1 | **Payroll tampering** — `POST /api/payroll` and `PUT /api/payroll/:id` required only a login; any employee could forge/edit payroll records (net pay, status). | Added `requireRole(...PAYROLL_ROLES)` to both. | `server/routes/payroll.js` |
| 2 | **Stored XSS via print templates** — employee/PDS data was interpolated unescaped into HTML rendered with `document.write` in a same-origin window; a malicious PDS field could run JS and steal the session token. | Added `esc()` HTML-escaping applied to all ~60 user-data interpolations in `generatePDSForm` and `generateFormalReport`. | `src/utils/printTemplates.js` |
| 3 | **Path traversal in uploads** — `file.originalname` was concatenated into disk filenames in 3 routes; a crafted `../../x` name could write/read outside the uploads dir, and stored names were `path.join`ed on download/delete. | `safeFilename()` (basename + char whitelist + no leading dots) and `resolveUpload()` containment checks added to all upload/download/delete paths. | `server/routes/documents.js`, `server/routes/dtr-corrections.js`, `server/routes/announcements.js` |
| 4 | **JWT token confusion** — password-reset (1h), email-verify (24h), and MFA-challenge (5m) tokens share the signing secret; a leaked reset link worked as a Bearer token on `authenticate`-only endpoints. | `authenticate` now rejects tokens carrying a `purpose` claim or missing `role`; `algorithms: ['HS256']` pinned on every sign/verify call. | `server/middleware/auth.js`, `server/utils/auth-helpers.js`, `server/routes/auth.js`, `server/routes/auth-mfa.js` |

## Medium — patched

| # | Finding | Fix | File(s) |
|---|---------|-----|---------|
| 5 | **DB TLS verification disabled** — `ssl: { rejectUnauthorized: false }` left the Postgres connection open to MITM. | Cert verification on by default; `DATABASE_SSL_CA` for custom CA bundles; `DATABASE_SSL_INSECURE=true` kept only as a documented last resort (logs a warning). | `server/db.js`, `.env.example` |
| 6 | **Documents IDOR** — `GET /api/documents/:id` leaked any document's metadata to any user; `POST /upload` let anyone file documents under another employee's ID. | Owner-or-HR check on metadata view (same rule as `/download`); uploads restricted to own record unless HR. | `server/routes/documents.js` |
| 7 | **Overtime IDOR** — `PUT /api/overtime/:id/actual-hours` let any user set actual hours on anyone's approved OT request, inflating pay. | Restricted to the request owner or approver roles (HR / Supervisor). | `server/routes/overtime.js` |
| 8 | **Error-message leakage** — `res.status(500).json({ error: err.message })` at ~195 sites across all route files exposed DB internals and SQLSTATEs to clients. | Replaced with `'An internal server error occurred.'`; full errors still logged server-side. Computed-status handlers sanitize only the 500 branch so validation messages (400/409) still surface. | `server/routes/*.js` (all 34 files) |
| 9 | **Account enumeration** — `/api/auth/request-reset` returned 404 vs success, revealing valid emp_id/email pairs. | Uniform response regardless of match or active status. | `server/routes/auth.js` |
| 10 | **Shell-string `execSync`** for psql rollback — env-derived args passed through a shell string. | Switched to `execFileSync` with an argument array (no shell interpolation). | `server/utils/generate-rollback-report.js` |
| 11 | **No CSP / no global rate limit** — helmet CSP was disabled; only auth endpoints were rate-limited. | Enabled a SPA-tuned CSP (`default-src 'self'`, `img-src` incl. `data:` for MFA QR); added a general API limiter (1500 req / 15 min / IP). Removed dead duplicate limiter exports. | `server/index.js` |
| 12 | **Crypto hardening** | bcrypt cost 10 → 12 at all hash sites; `JWT_SECRET` fail-fast at startup (server refuses to boot without it); `firstName` HTML-escaped in email templates. | `server/routes/auth.js`, `server/routes/employees.js`, `server/middleware/auth.js`, `server/utils/email.js` |

## Audited clean — no change needed

- **SQL injection**: all queries parameterized; interpolated identifiers are
  whitelisted constants (`license-lookups` factory config,
  `ALLOWED_ATTENDANCE_FIELDS`, role-derived column names).
- **Route auth coverage**: automated scan found zero unauthenticated business
  endpoints.
- **Secrets**: `.env` git-ignored and not committed; secrets are env-driven;
  `render.yaml` uses `sync: false` / `generateValue`.
- **Auth flow**: bcrypt hashing, purpose-scoped one-shot tokens, login/reset/
  MFA rate limits, timing-safe HRDD API-key comparison — all sound.
- **Access control helpers**: privileged-field stripping on self-service edits
  (`PRIVILEGED_EMPLOYEE_FIELDS`, `PRIVILEGED_PDS_FIELDS`) verified correct.

## Deliberately deferred (development phase)

- **Shared default password `pcgg1234`** in `server/routes/employees.js`
  (POST `/` fallback) and `server/seed-*.js` — kept per project decision;
  a `TODO(security)` comment marks the site, and the pre-production checklist
  in `docs/setup/AGENTS.md` requires replacing it with random temp passwords or forced
  first-login reset before full-scale deployment.

## Requires manual follow-up

1. `npm install` in `server/` — `multer` was bumped to `^2.0.2` (1.x has known
   DoS CVEs); regenerates the lockfile.
2. `xlsx@0.18.5` has known CVEs with no fix on the npm registry (used only by
   HR biometric imports) — consider the SheetJS-hosted build or a maintained
   parser before production.
3. Run `npm run build` and smoke-test the print window, MFA QR display, and
   file downloads to confirm the new CSP doesn't break anything.
4. `server/seed-*.js` demo passwords (`pcgg1234`) must not be run against a
   production database.

### CSP change log

- 2026-12-18: added `frame-src 'self' blob:` (`server/index.js`) so uploaded overtime
  memos (PDF) preview in-app through an iframe pointing at a same-origin `blob:` URL
  built from an authenticated download. `object-src` stays `'none'`, `default-src`
  is unchanged, and the blob's MIME type is fixed client-side from the validated
  file extension.

## Verification performed

- `node --check` passed on all modified JS files (server routes, middleware,
  utils, `index.js`, `db.js`, and `printTemplates.js`).
- Full review of every diff; no functional behavior changed outside the
  security fixes listed above.
- `npm run build` and the jest diagnostics suite were not run (no Node/npm on
  this machine) — run `npm install --prefix server` then `npm run build` /
  `cd server && npm test` locally.
