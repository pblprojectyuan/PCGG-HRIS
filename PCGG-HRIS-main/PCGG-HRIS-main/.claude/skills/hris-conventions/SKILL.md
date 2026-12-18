---
name: hris-conventions
description: PCGG HRIS engineering conventions (module boundaries, contract-first API, security, migrations, frontend, records retention). Use when adding or changing any feature in this app.
---

Authoritative source: `docs/setup/AGENTS.md`; end-user requirements: `docs/product/PRODUCT.md`; per-checkout state: `docs/system/CURRENT-STATE.md`. Topic summaries live in `.claude/rules/`:
architecture-modules, api-conventions, security, database, frontend, crosschex-integration, product-requirements, verification, review-standards.

Workflow for a feature:
1. Read the relevant service and its test; check CURRENT-STATE.md for known gaps.
2. Contract first: update `docs/api/openapi.yaml`.
3. Service (SQL, rules, audit, events) + co-located test → thin route → frontend via `src/utils/api.js`.
4. Schema change = idempotent migration in `STARTUP_MIGRATIONS`.
5. Update `src/data/guideContent.json` and `.env.example` where relevant.
6. Run `scripts/check-conformance.sh` and the matching verification commands; report results.

Hard stops: no hard deletes of HR records, no real employee data, no seed scripts on non-dummy DBs, no editing the spec to match code.
