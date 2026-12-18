---
description: Backend module boundaries and layout (AGENTS.md §2–3)
paths:
  - "server/**"
---
# Architecture and modules

Request flow: `src/utils/api.js` → `/api/<resource>` (mounted in `server/index.js`) → `server/routes/<resource>.js` (HTTP only: auth, role, validate, map errors) → `server/modules/<context>/<x>-service.js` (rules, SQL, audit, events) → `server/db.js`.

## Placement
- New API resource = `server/routes/<kebab>.js` + mount line in `server/index.js` + service in the matching context.
- New UI module = `src/pages/<kebab>/` + route in `src/App.jsx` + Sidebar link guarded by the same role predicate the API enforces.
- Pure calculations go in `src/modules/` or `server/modules/`, never in a component or route handler.

## Bounded contexts (`server/modules/`)
Identity & Access (`users`), Core HR (employees, org, plantilla), Attendance & Time, Compensation & Payroll, Leave (CS Form 6, credits ledger), Learning & Development, Reporting & Audit, Integrations (HRDD, CrossChex), Platform (`events`, `outbox`). Compliance & Records and Communications are still "routes only"; extract their SQL into a service before any non-trivial change.

## Rules
- Services are factories: `createXService(pool)` or `createXService({ pool, identityService, ... })`. No `require('../db')` in `server/modules/`.
- No new import between `modules/<context>/` folders or from a module into `server/middleware/`. `server/architecture.test.js` holds the allowlist; it may only shrink.
- Only the owning context writes its tables; others read for display joins only. Need to change `users` from Core HR? Call `identityService.*`.
- Required effects (employee + account) share one transaction via explicit service composition. Optional effects (notifications, projections, downstream sync) use domain events/outbox; handlers are idempotent on `event_id`.
- New contexts use hexagonal layout: `domain/` (no pg/Express/JWT), `application/`, `infrastructure/`, `api/`, and an `index.js` as the only importable file. Planned but unbuilt: Recruitment; splits of Organization & Plantilla and Discipline & Cases. Follow `docs/architecture/DDD-MODULAR-MONOLITH.md` order; don't create them ad hoc.
- Roles and hub membership come from the Identity registry (`modules/identity/account-roles.js`, `access-policy.js`), never new ad-hoc arrays.
- Every service has a co-located Jest test using a fake pool (pattern: `server/modules/core-hr/department-service.test.js`).
