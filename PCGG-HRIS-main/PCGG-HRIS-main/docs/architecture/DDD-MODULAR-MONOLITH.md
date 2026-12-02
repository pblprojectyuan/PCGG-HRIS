# DDD modular monolith — target architecture and roadmap

Status: **in progress** (branch `ddd/identity-roles-foundation`). Written 2026-12-02.
This file records the design decisions, what is already built, and the ordered work
that remains. The engineering rules that follow from it live in
[AGENTS.md](../setup/AGENTS.md) §3, §5 and §7; per-checkout status lives in
[CURRENT-STATE.md](../system/CURRENT-STATE.md).

## 1. Why a modular monolith (and not services)

Recruitment, an applicant hub and a seventh role raise business scope, not
operational load. The system stays **one deployable backend and one SPA**. We apply
domain-driven design *inside* it:

- A **bounded context** owns its tables, rules and vocabulary, and exposes a small
  public API. Other contexts never reach into its internals.
- **Hubs** (admin, employee, applicant) are access areas of the product, not contexts.
  Identity decides who may enter a hub; each context still enforces its own rules.
- Extracting a service later is possible only if a context already behaves like one.
  That is the real purpose of this work.

Distribute a context only when evidence shows it needs independent scaling, releases or
isolation. Until then the cost (network failure, retries, cross-service consistency,
operations) is not justified.

## 2. Decisions

| # | Decision | Date | Notes |
|---|----------|------|-------|
| D1 | Applicants and employees share the **`users` table** for now | 2026-12-02 | HR/ICT have not specified otherwise. Revisit after the open decisions in §9. |
| D2 | **Internal employees do not apply through the system**, and interviews, exams and assessments happen outside it | 2026-12-02 | The system records the applicant's application, its documents and HR's eligibility decision only. |
| D3 | **One backend, one SPA, two experiences** (employee-facing hub and admin hub) | 2026-12-02 | Applicant experience sits in the employee-facing hub. Separate frontends are a later option, not a requirement. |
| D4 | **Logical table ownership** enforced by tests and review, not separate PostgreSQL schemas | 2026-12-02 | Cheaper and reversible. Schemas may be added later. |
| D5 | **Backend first**; frontend hubs follow | 2026-12-02 | |
| D6 | Work stays **on a branch** until reviewed | 2026-12-02 | Overrides the repository default of deploying every tested change. |
| D7 | Update `AGENTS.md` and `openapi.yaml` as the design lands | 2026-12-02 | Owner approved. The canonical spec checkout must be synced (see §9). |
| D8 | Scope is limited to what the system offers today. No speculative features | 2026-12-02 | Recruitment is built only when it is scheduled. |
| D9 | Hiring-time effects that must succeed together (employee + account) stay **synchronous in one transaction**; downstream effects use events | 2026-12-02 | Matches `employee-provisioning-service`. |

## 3. Roles and hubs (built)

Identity is the authority for roles and hub membership:
`server/modules/identity/account-roles.js` and `access-policy.js`.

| Role | Kind | Admin hub | Employee hub | Applicant hub |
|------|------|:---------:|:------------:|:-------------:|
| Super Administrator, HR Administrator, Payroll Officer, Department Supervisor, Finance / Auditor | privileged staff (5) | yes | yes | no |
| Regular Employee | staff | no | yes | no |
| **Applicant** | non-staff (planned) | no | no | yes |

Rules now enforced in code:

- `ACCOUNT_ROLES` (what HR may assign) holds the six staff roles. `Applicant` is **never
  assignable** through employee provisioning (`validateAccountRole`).
- `authenticate` is the **staff API** gate. A valid token whose role is not a staff role
  is refused with 403 before any database lookup. Non-staff routes must opt in with a
  dedicated guard once accounts for them exist.
- `requireHub(hub)` (`server/middleware/access.js`) guards hub-specific routes using the
  Identity policy. Role *sets* for domain rules (`HR_ROLES`, `PAYROLL_ROLES`, …) remain in
  `access.js` until they move behind each context (§8, step 9).

Not built yet: Applicant accounts, login, registration, verification and the applicant
hub routes (§8, step 1).

## 4. Bounded contexts and table ownership

The target set. "Today" is the current folder; ✱ marks a split that is not yet done.

| Context | Today | Owns (tables) | Public concerns |
|---------|-------|---------------|-----------------|
| Identity & Access | `identity` | `users`, verification/reset/challenge tables, `profile_photos` | roles, hub policy, sessions, authentication |
| Recruitment (new) | — | vacancies, applicant profiles, applications, application documents | eligibility decision, `recruitment.*` events |
| Workforce (Core HR) | `core-hr` | `employees`, `pds_records`, `employment_history`, `employment_actions` | employee lifecycle, PDS |
| Organization & Plantilla ✱ | `core-hr` | `departments`, `divisions`, `sub_units`, `plantilla_positions`, `positions`, `employment_types` | org structure, seats |
| Time & Attendance | `attendance` | attendance, shifts, overtime, pass slips, DTR corrections, punches | daily records |
| Calendar ✱ (optional) | `attendance` | `holidays`, work suspensions | working-day calendar |
| Leave | `leave` | `leave_balances` (HRDD copy) | balances read model |
| Compensation & Payroll | `compensation` | payroll, adjustments, earnings, deductions, `salary_grades`, tax distributions | pay structure, payslips |
| Compliance Records ✱ | `compliance-records` | documents, licenses, SALN, PDS compliance | document rules |
| Discipline & Cases ✱ | `compliance-records` | administrative cases, internal reports | restricted case handling |
| Learning & Development | `learning-development` | none (reads PDS) | training overview |
| Communications | `communications` | announcements | |
| Audit & Reporting | `reporting` | `audit_trail` (target owner), report queries | audit sink, projections |
| Integrations | `integrations` | integration state, webhook log | CrossChex and HRDD anti-corruption layers |
| Platform | `events`, `outbox` | `domain_outbox` | event bus, relay |

Split rule: split only where the lifecycle or the invariants differ. Onboarding stays inside
Workforce until real onboarding rules exist.

### What a split costs and buys

A split gives a context its own folder, its own public API and its own tests; other
contexts then use that API, a query port or events rather than SQL. In return, joins across
the split become read models or port calls, and operations that used to share one
transaction need explicit composition or an event. Split Organization & Plantilla and
Discipline & Cases (different change rate, different permissions). Defer Calendar and
Onboarding.

## 5. Context map

```text
Identity & Access (open-host: roles, hub policy)
   │ account.* events                      Recruitment (new)
   ▼                                          │ recruitment.application.* events
Workforce (Core HR) ◄── Organization & Plantilla (customer-supplier)
   │ core_hr.employee.created / separated / promoted
   ├─► Time & Attendance ◄── CrossChex ACL (Integrations)
   ├─► Leave             ◄── HRDD ACL (Integrations)
   ├─► Compensation & Payroll ◄── published summaries from attendance and leave
   ├─► Compliance Records, Discipline & Cases, Communications
   └─► Audit & Reporting (append-only sink; read-only projections)
```

Events follow `<context>.<aggregate>.<past-tense>` (AGENTS.md §7). Existing:
`core_hr.employee.created`, `attendance.punch.received`. Planned (not built):
`identity.account.role_changed`, `identity.account.deactivated`,
`core_hr.employee.separated`, `recruitment.application.submitted`,
`recruitment.application.decided`. No production subscriber exists yet, so the outbox relay
claims nothing today; the first consumers are listed in §8.

## 6. Recruitment (planned flow, not built)

1. The applicant creates an account and enters personal data in the PDS structure.
2. The applicant applies to a vacant position and uploads supporting documents.
3. HR reviews the application and decides whether the applicant is eligible for the
   position.
4. Interviews, examinations and other assessment happen outside the system (D2).
5. A hired applicant becomes an employee through the existing employee provisioning, with
   the same employee numbering. Linking the application to the new employee is an open
   decision (§9).

Language: an **applicant** is not an inactive employee; **hired** (a decision) is not
**employed** (a record). Internal employees do not apply through the system.

## 7. Module layout and boundary rules

New contexts (Recruitment first) use a hexagonal layout; existing ones move opportunistically
when touched, never in a big-bang rewrite:

```text
server/modules/<context>/
  domain/          aggregates, value objects, domain events, repository interfaces
                   (no pg, no Express, no JWT)
  application/     use cases, transaction boundaries, event handlers, DTOs
  infrastructure/  pg repositories, outbox wiring, external adapters
  api/             route-facing facade: validation, RBAC guard, error mapping
  index.js         the only file other modules may import
```

Rules:

1. No import of another context's internals; use its `index.js`, an injected port or an event.
2. Only the owning context writes its tables; other contexts reference its aggregates by ID.
3. Authorization: Identity owns roles and hub policy; each context checks domain permissions
   at its `api/` or `application/` boundary, never in `domain/`.
4. Business rules belong in aggregates and value objects, not in route handlers or anemic services.
5. Shared kernel is limited to universal primitives (base aggregate/event types, IDs, money,
   date ranges). Never business logic.

**Enforcement:** `server/architecture.test.js` fails when a module adds a cross-module import,
imports `db.js`, or adds a dependency on the HTTP middleware layer. Known violations are an
explicit allowlist that may only shrink. `scripts/check-conformance.sh` continues to run.

## 8. Future work (ordered)

Each step is scoped to one context or one decoupling, ships with tests, and keeps every
existing REST contract and the six staff roles intact through adapters until callers migrate.

| # | Step | Done when |
|---|------|-----------|
| 0 | **Done on this branch:** role registry, hub policy, `requireHub`, staff-only gate, architecture test, documentation | tests green |
| 1 | **Applicant accounts.** Allow an account without an employee record: nullable employee link and relaxed `users → employees` FK (replaced by a rule that every non-Applicant user has an employee), store the applicant's email, a staff-only `authenticate` plus an `authenticateAccount` for auth routes, applicant registration, login, email verification and password reset. Resolve §9 first | Applicant can register and sign in; every existing staff endpoint returns 403 for the token |
| 2 | **Composition root.** Build services once in one file; routes receive them instead of calling `create…Service` themselves | no route instantiates a service |
| 3 | **Recruitment context** as the reference hexagonal module: vacancies, applicant profile, applications, documents, HR eligibility decision, events | domain unit tests without a database; handler and RBAC integration tests |
| 4 | **Audit port.** One `record(client, entry)` owned by Audit & Reporting replaces direct `INSERT INTO audit_trail` in seven modules | no module writes `audit_trail` directly (add to architecture test) |
| 5 | **Split Organization & Plantilla** from Core HR; give Compensation a salary-grade read port | `core-hr` no longer reads `salary_grades` in SQL |
| 6 | **Employee read model.** Replace cross-module reads of `employees` (attendance, compensation, compliance, reporting, identity) with a query port | no cross-module `FROM employees` outside Workforce |
| 7 | **Split Discipline & Cases** from Compliance Records | separate folders and permission sets |
| 8 | **First event consumers**, idempotent by `event_id`: `employee.created` → Leave balances, compliance deadlines; `account.*` → sessions | subscribers registered; relay claims events |
| 9 | **Invert authorization dependencies.** Domain modules stop importing `middleware/access`; role sets move behind Identity or each context | allowlist for middleware imports is empty |
| 10 | **Frontend hubs.** Route trees per hub, `/api/auth/me` returns the hubs for the role, the sidebar reads the same policy | server remains the enforcement point |
| 11 | **Schema hygiene.** Regenerate `database/schema.sql` from migrations (16+ migration-only tables are missing); add a table-ownership registry and a test that checks writes against it | one source of ownership truth |
| 12 | **Spec sync.** Mirror AGENTS.md, PRODUCT.md and `openapi.yaml` changes into the canonical spec checkout | conformance check 12 passes |

Constraints for every step: idempotent migrations registered in `STARTUP_MIGRATIONS`; no
destructive SQL on HR data; bound parameters; co-located tests; `scripts/check-conformance.sh`
passing.

## 9. Open decisions

1. **Applicant identifier.** The whole authentication stack is keyed by `emp_id` (login,
   verification, password reset, tokens). Does the applicant's number become the employee
   number on hire, or does the employee receive a new number and the account is re-linked?
   This decides the account schema in step 1.
2. **Applicant email.** Staff email lives in the employee PDS. Applicants need it on the
   account. Confirm uniqueness rules.
3. **Hire linkage.** How an approved application creates or links the employee.
4. **Canonical spec checkout.** Unreachable on this machine; AGENTS.md, PRODUCT.md and
   `openapi.yaml` changes here must be copied there.
5. **Calendar and Onboarding splits.** Deferred; revisit with real requirements.

## 10. Known debt (from the 2026-12-02 audit)

- `employees` is a hub table: 55 of 95 foreign keys in `schema.sql` point to it and five
  contexts read it directly.
- `audit_trail` is written by seven modules.
- Core HR and Compensation depend on each other through `salary_grades`.
- Role checks are spread across routes (~148), modules (~130) and middleware (~28); the
  role lists are duplicated in the frontend.
- Seven modules import `middleware/access`; 11 cross-module imports are allowlisted.
- Routes instantiate services (no composition root); `core-hr` and `compliance-records`
  contain several contexts.
- `database/schema.sql` is stale relative to the migrations.
