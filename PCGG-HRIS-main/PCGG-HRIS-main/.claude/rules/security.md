---
description: Security rules for auth, access control, input, secrets, audit and records retention (AGENTS.md §5)
paths:
  - "server/**"
  - "src/utils/printTemplates.js"
---
# Security

## Auth and tokens
- `JWT_SECRET` is mandatory (server exits without it); never default it. Use `{ algorithms: ['HS256'] }` on verify and `algorithm: 'HS256'` on sign.
- One-shot tokens (reset, email verify, MFA) carry a `purpose` claim; never issue a session token with one or accept one as a session.
- bcrypt cost 12 everywhere; reset/password flows return uniform responses (no account enumeration). Auth endpoints have their own rate limiters.

## Authorisation
- Roles: Super Administrator, HR Administrator, Payroll Officer, Finance / Auditor, Department Supervisor, Regular Employee. Use exported sets from `server/middleware/access.js` (`HR_ROLES`, `PAYROLL_ROLES`, `FINANCE_ROLES`, `EMPLOYEE_LIST_ROLES`, `LEAVE_APPROVER_ROLES`), not ad-hoc arrays. `requireHub(...)` does not replace record-level checks.
- Any endpoint keyed by employee (`/:id`, `/:empId`, upload, download) needs `canAccessEmployee(pool, user, empId)` or an owner-or-HR check (past audits found IDORs here).
- Non-HR self-service edits go through `stripPrivilegedEmployeeFields` / `stripPrivilegedPDSFields`; extend those sets when adding sensitive columns.
- Payroll write endpoints require `PAYROLL_ROLES`. No self-review of requests; HR/Payroll DTR corrections go to a Super Administrator; Super Administrator filings need another HR Administrator.
- Frontend guards are UX only; enforce on the server.

## Input
- Bound `$n` parameters for every value; identifiers/sort directions only from compile-time allowlists. Never trust stored values either. JSON serialisation is not a substitute for binding.
- `express.json` limit stays 20 MB (after authentication); identity JSON 32 KiB. Don't raise.
- Uploads: `safeFilename()` and `resolveUpload()` on every read/write/delete; files under `server/uploads/<kind>/`; never trust `file.originalname`.
- HTML print/email: all user data via `esc()`. CSP forbids inline scripts.

## Transport and secrets
- Helmet CSP on; CORS allow-list from `CORS_ORIGINS`/`APP_URL`, never `origin: true`. `FORCE_HTTPS=true` in production. `DATABASE_SSL=true` verifies certs.
- Secrets via environment only, documented in `.env.example`. Missing `HRDD_API_KEY`/`CROSSCHEX_WEBHOOK_SECRET` means 503 (disabled), never "allow". CrossChex API credentials never leave the server. Never log tokens, passwords, keys or full `DATABASE_URL`.

## Audit trail
Every mutation of HR data writes `audit_trail` (`emp_id, action, entity_type, entity_id, old/new value or details, performed_by`); action names `UPPER_SNAKE`; insert is try/catch non-fatal but not optional.

## Records retention (RA 9470, NAP)
HR, attendance, payroll and audit records are public records. No automatic deletion, no purge jobs, no TTL env vars. User-facing "delete" on an HR record becomes archive (`archived_at`, `archived_by`, reason). Permanent disposal happens only via a Super Administrator-only, audited, NAP-authorised disposal operation (NAP Form No. 3). A change that keeps or adds a `router.delete` must explain why it is not an HR record. Data Privacy Act (RA 10173) minimisation means removing duplicated fields and restricting access, not deleting records.

## Known deferred risks (track; don't silently fix without approval)
Shared default password `pcgg1234` (`identity-service.createEmployeeUser`, seed scripts); `xlsx@0.18.5` CVEs in the HR-only biometric import; seed scripts lacking a production guard. See AGENTS.md §11 for the pre-production checklist.
