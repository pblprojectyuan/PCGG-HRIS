# HTTP availability threat model and hardening - 2026-10-20

## Scope and evidence limits

This is a source/configuration review and tabletop simulation of GET/POST floods,
slow HTTP clients, credential stuffing, expensive API abuse and request anomalies.
No flood, slow-client or credential-stuffing traffic was sent to a deployment.
No real database, employee records or cloud configuration was inspected.

Isolated HTTP contract tests exercise the actual application middleware order with
mocked routes, database, SMTP, sync and server startup. Redis tests exercise the
store adapter against command doubles, not a deployed Redis service. These tests
verify limits and rejection behavior, not sustained throughput or DDoS resistance.

The intended topology is Vercel frontend -> Render Express API -> Neon PostgreSQL,
with HRDD and CrossChex integration callers. The frontend may call Render directly.
Vercel's frontend protection does not automatically protect that separate API
origin. Effective edge rules, trusted proxy hops, proxy buffering, provider
timeouts, database limits, replica count and production credentials remain unknown.

## Findings and implementation status

Severity describes the pre-fix source risk. Trusted HR-only access reduces the
exposure of import/sync findings; no unauthenticated compromise is asserted.
Paths below are relative to the application root.

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟡 MEDIUM | server/routes/salary-grades.js | 16 | HR-only CSV import had no explicit file-byte/row bounds | 9/10 |
| 2 | 🟡 MEDIUM | server/modules/reporting/audit-trail-service.js | 60 | Pagination lacked a maximum; exports materialized unrestricted results | 9/10 |
| 3 | 🟡 MEDIUM | server/db.js | 54 | No application-configured acquisition/execution deadlines or bounded checkout queue | 8/10 |
| 4 | 🟡 MEDIUM | server/index.js | 119 | 20 MB JSON parsing preceded authentication and tighter identity limits | 9/10 |
| 5 | 🟡 MEDIUM | server/index.js | 89 | IP-only, process-local rate budgets did not coordinate accounts/resources/replicas | 9/10 |
| 6 | 🟡 MEDIUM | server/modules/integrations/crosschex-integration-service.js | 247 | Syncs could overlap and lacked a total-cycle/page/record ceiling | 8/10 |

Line numbers identify the pre-fix reviewed revision; subsequent edits move them.
All six received application-level changes. This is not confirmation of deployed
protection, nor a claim that every endpoint is bounded or every vulnerability fixed.

Implemented:

- Redis-backed counters in production; missing configuration fails startup.
  Runtime store failure returns a generic 503, with no in-memory fallback.
  Account keys are HMAC-derived; IP, account, upload and expensive-route budgets
  use separate counter namespaces. Development-only memory mode is explicit.
- Existing global IP, login, reset, MFA and webhook budgets are retained. Added
  account budgets and shared aggregate budgets for uploads, expensive operations,
  webhook traffic and HRDD writes. Fixed-window counters are used, not token buckets.
- Identity IP budgets precede its 32 KiB JSON parser. Other API JSON retains the
  existing 20 MB attachment ceiling after session/service authentication. Non-API
  requests do not run that JSON parser. HRDD's existing service-key mechanism and
  the webhook's separate early 256 KiB parser remain supported.
- Per-process HTTP admission, heavy-operation admission, connection/header/body
  reception limits and actual asynchronous password-work bounds. Liveness does
  not need a database checkout or Redis counter. HTTP admission is not query
  cancellation; actual database work has separate limits.
- A default 10-client database pool, at most 20 queued checkouts, a 2-second
  acquisition budget, 15-second statement/idle-transaction budgets, a 5-second
  lock budget and a 20-second client-query deadline. Migrations retain a separate
  one-client pool with a longer statement deadline.
- Salary CSV: one file, 1 MiB, 1000 data rows, 16 KiB per record, with multipart
  part/field bounds and rejection before opening an import transaction.
- Sentinel SQL limits reject oversized employee, attendance, payroll, audit and
  CSV-export results instead of returning partial data. Legacy under-limit shapes
  remain unchanged. Employee lists cap at 1000; attendance/payroll at 5000;
  audit/export work at 10000. Audit pages retain default 100 with maximum 500.
  *Amended 2026-10-30 (owner-approved):* attendance reads bounded to a date
  window (`month`, `date`, or `from`/`to` of at most 31 days, validated) may
  return up to 20000 rows, because an organisation-wide month is headcount ×
  days; open-ended attendance reads keep the 5000 cap. Dashboards use the
  aggregate `GET /payroll/summary` instead of the payroll list. Rationale and
  measurements: `docs/architecture/PERFORMANCE-ARCHITECTURE.md` §3.4 and §4.2.
- CrossChex process mutex plus a dedicated direct-session PostgreSQL advisory
  lock, maximum 31-day windows, 50 pages, 10000 records and a 120-second cycle.
  HTTP calls share that cycle deadline. Oversized/incomplete fetches do not
  advance the watermark. Non-cancellable work retains exclusion until it settles.
- Targeted patches to Express 4, its proxy parser, rate-limit dependencies, Axios,
  form-data and csv-parse. CSV parser major-version compatibility is covered by
  service/HTTP tests; this was a security patch, not a general dependency upgrade.

Configuration and deployment requirements are authoritative in
[.env.production.example](../../.env.production.example) and [render.yaml](../../render.yaml). The blueprint
declares the Redis secret but does not provision Redis. A private/TLS Redis service
and the direct sync-lock database connection still need operator configuration.

## Tabletop scenarios and failure propagation

| Scenario / modeled traffic | Expected failure path without adequate controls | Defensive boundary |
|---|---|---|
| Distributed bursts of ordinary GET requests, including cache misses | API request CPU/TLS/egress saturates; repeated DB reads occupy the pool; waiters and response buffers increase memory | Anycast/provider DDoS filtering, separate API-origin protection, shared budgets, admission and DB deadlines |
| Repeated valid report/export requests by an authenticated account | Aggregation, row transfer and CSV serialization compete with login/payroll; retries amplify queueing | Per-account and aggregate heavy-route budgets, small concurrency class, bounded results, query timeouts; large reports should become bounded jobs |
| Many simultaneous POSTs or multipart submissions | Body buffers, JSON/CSV parsing, memory storage, temporary files and disk consumption grow even if later validation fails | Authenticate before large parsing, early identity limits, multipart bounds, upload quotas and edge body limits |
| Clients that send headers/bodies very slowly | Connections remain occupied before a complete Express request exists; request-per-minute controls alone do not help | Edge header/body deadlines, minimum receive rates where supported, origin connection caps and explicit Node header/body deadlines |
| Distributed credential stuffing | Per-IP defenses lose effectiveness as sources rotate; database lookups and password hashing compete for resources | Shared account/IP limits, bounded password work, MFA, risk-based browser challenges and uniform errors |
| Repeated/manual sync combined with scheduled polling | Overlapping pulls multiply vendor calls and transactions; partial work and stale watermarks produce repeated catch-up load | Direct-session exclusion, bounded windows/pages/records, total deadline, failure backoff and conservative watermark handling |
| Oversized/ambiguous request framing or method/path variants | Proxy/origin disagreement, bypass of narrow controls, parser work or connection churn | Strict maintained HTTP parsers; consistent proxy/origin normalization; method-specific allowlists; reject ambiguous framing at the edge |

A representative cascade is: expensive requests -> occupied pool -> queued work ->
slower login and payroll -> client/proxy retries -> greater load -> memory pressure
and restarts. Scaling API replicas without a database connection budget can make
the database failure worse. These are modeled outcomes, not measured incidents.

## Multi-layer deployment blueprint

### Edge and origin

1. Protect the actual API hostname with provider DDoS mitigation, Anycast ingress
   and managed/custom WAF rules. Vercel supplies platform DDoS protection for its
   own deployments; separately verify protection for the Render API.
2. Verify an authenticated/restricted origin path where supported. A frontend-only
   WAF or CORS allowlist does not stop direct requests to a public API hostname.
3. Match rules by method, normalized route, client risk and request size. Add
   controls for login/reset, report/export, imports and service integrations.
   Do not indiscriminately block office NAT addresses or shared browser fingerprints.
4. Stage rules in log mode, review false positives, test preview/staging, then
   require operator approval for production enforcement. Never disable automatic
   DDoS protection as a tuning shortcut.
5. Challenge suspicious interactive browser flows rather than every API request.
   HRDD/CrossChex need machine-compatible authentication/rate responses, not CAPTCHA.
6. Check header/body deadlines, HTTP/2 stream/concurrency caps and consistent framing
   rejection at the edge. Do not rely on Express to repair request smuggling.

### Application and data

- Retain IP/account/resource controls even with WAF protection. IP reputation and
  device/fingerprint signals supplement verified identities, not replace them.
- Where bursts need smoothing, use an atomic token bucket with separate sustained
  rate and burst capacity. Current fixed-window limits require baseline tuning;
  they do not provide strict smoothing at window boundaries.
- Keep file-byte, text-field, part-count, record-size and row-count limits
  independent. Add aggregate storage quotas and cleanup for abandoned uploads;
  rate limits alone are not a disk-retention policy.
- Move longer imports/reports to bounded, authenticated jobs with queue capacity,
  per-tenant concurrency, deadlines, status endpoints and idempotency keys.
  Do not automatically retry non-idempotent payroll/HR writes.
- Cache public static assets at the edge. Cache only explicitly reviewed reference
  data with invalidation. Do not publicly cache payroll, PDS, employee documents or
  authenticated responses. Redis rate counters are not an HR response cache.
- Bound outbound response bytes, redirects and dependency retries as a further
  integration review. A request timeout alone does not bound all response memory.

### Infrastructure and scaling

- Set a database connection budget before autoscaling: maximum replicas times
  per-replica pool, plus startup/worker/direct-lock connections, must fit the
  provider limit with operational headroom. Do not solve saturation by increasing
  every pool.
- Scale from latency, event-loop delay, queue depth and dependency capacity, not
  request volume alone. Use maximum replica/cost ceilings and controlled scale-in.
- Drain deployments and background work gracefully. Ensure uploads use persistent,
  backed-up storage and that failure of optional exports cannot starve core HR.
- Validate proxy trust against actual ingress hops and block direct paths that
  permit forged forwarding headers. This checkout's trusted-hop setting is not
  evidence of a correct cloud proxy topology.

## Architectural guardrails and release governance

Every endpoint design review must specify:

1. Authentication/ownership, method and caller class, including machine callers.
2. Maximum input bytes/files/fields/parts, output rows/bytes and batch/date span.
3. End-to-end execution deadline and subordinate acquisition/query/outbound budgets.
4. IP/account/resource budgets, concurrency class and overload response contract.
5. Transaction, idempotency, cancellation and partial-progress behavior.
6. Metrics, incident owner and storage/records-retention consequences.

These boundaries apply to modules today and to separately deployed services later.
Splitting into microservices does not create isolation if every service exhausts
the same PostgreSQL pool or retries the same dependency without limits.

Recommended CI/CD gates:

- Run the availability test script, complete backend suite and conformance check.
  Check exact-limit and limit-plus-one cases, malformed bodies, limiter outages,
  repeated authentication, service-key compatibility and sync lock cleanup.
- Parse/validate deployment configuration and the OpenAPI contract; require each
  new operation's resource-budget metadata and all affected consumer updates.
- Assert that production requires a shared limiter, namespaces are environment
  specific, secrets remain external and proxy/header/body/query settings are finite.
- Review aggregate connection capacity for the configured maximum replicas.
- Use SAST/data-flow checks for unbounded body buffering, interpolated SQL, missing
  outbound deadlines, pagination bypasses and unbounded fan-out; reviewed exceptions
  must have an owner and expiry.
- Run lockfile/dependency scanning. Reject newly introduced relevant High/Critical
  advisories; existing exceptions need explicit risk ownership, not blanket audit
  suppression or forced unrelated upgrades.
- Before promotion, verify deployed WAF rules and origin restrictions read-only,
  review preview rejection evidence and retain a rollback plan. Repository tests
  do not prove these cloud settings.

The test script is provided; branch protection, deployment gates, WAF rules,
metrics exporters and telemetry-driven circuit breakers are recommendations,
not provisioned or enabled by this change.

## Telemetry and incident feedback loop

Track normalized route/method/status, p50/p95/p99 latency, request/response bytes,
active sockets, event-loop delay, heap/RSS, process restarts, rate-limit decisions,
Redis errors/latency, pool active/idle/waiting counts, checkout latency, query/lock
timeouts, disk utilization, job/sync duration and lock contention. Never put tokens,
employee IDs or full client IPs into metric labels; retain restricted sampled
security logs with privacy controls.

Illustrative starting triggers, not validated production thresholds:

| Combined signal | Containment / recovery |
|---|---|
| POST p95 latency >2x seasonal baseline and latency deviation >3 baseline standard deviations for 3 minutes, with sufficient request volume | Alert and restrict the affected expensive class; corroborate with event-loop/pool metrics, not latency alone |
| Pool >80% busy plus checkout p95 >500 ms or sustained near-full wait queue | Shed optional exports/batches with 503; preserve health/core access; half-open the optional class with one probe after recovery |
| Event-loop p99 delay >100 ms with CPU >85% or heap >80% for 60 seconds | Reduce admission, pause optional scheduling and page operations; do not blindly add DB-consuming replicas |
| Rising auth failures plus major change in client-IP entropy/ASN distribution | Escalate narrow account/IP-risk controls and browser challenges; entropy alone must never cause a blanket ban |
| Shared limiter unavailable or dependency error ratio sustained above baseline | Fail explicitly; circuit-break optional dependency work for a short interval, then limited half-open probes; use bounded jittered retries only for safe operations |
| Import/storage usage growth inconsistent with successful business operations | Stop new optional uploads before the disk fills; investigate without deleting retained HR records |

Initial response: confirm the affected origin/routes, compare edge versus origin
telemetry, narrow containment, preserve minimal privacy-safe evidence, pause
optional work and inform HR/operations. Do not disable authentication or fake
successful writes. Recovery requires stable queue/latency/error metrics, a gradual
return to normal limits and a post-incident review.

Feed each confirmed incident into endpoint budgets, regression tests, WAF tuning,
capacity estimates, alert thresholds and an owned follow-up. Keep false-positive
review and rollback controls for office users and external integrations.

## Authorized staging validation plan

Use a separate deployment and synthetic database, SMTP sink and integration/Redis
test instances. Obtain operator/provider authorization and agree on concurrency,
duration, connection, spend and stop limits before any load test. Never target the
live HRIS, CrossChex vendor endpoint or HRDD with a flood.

Exercise normal journeys first, then small bounded cases for rejected body/CSV/
pagination limits, slow reception deadlines, auth and account budgets, optional
report saturation, Redis failure, database timeouts and overlapping syncs.
Stop on any unexpected write, sustained resource distress, breached latency/error
budget or loss of monitoring. Check that rejected work does not advance sync
watermarks, consume unbounded queues or return partial successful data.

Acceptance requires observed bounded queues/connections/memory, documented
413/429/503 behavior, healthy core workflows and recovery after each scenario.
Source tests alone do not establish a safe production request rate.

## Verification of this change

- Availability suite: 13 suites, 300 tests passed, with open-handle detection.
- Full backend suite: 62 suites, 730 tests passed; 20 tests skipped, including
  opt-in live-database diagnostics. Those skipped tests are not production evidence.
- Syntax checks passed on 37 changed/new JavaScript files.
- OpenAPI/deployment YAML parsed; resource-code and Redis-secret declarations checked.
- Whitespace check and conformance passed. Canonical byte-equality check 12 skipped
  because the canonical checkout is unavailable; the owner approved the local exception.
- No frontend code changed, so no frontend build was run.
- The final runtime dependency audit still reported six affected packages: five
  High and one Critical (the legacy tar dependency). It is not a clean audit.

## SQL injection exercise and remaining release risks

The earlier document-service review was static-only: 10 query sites, bound values
and literal-only dynamic clauses; no SQLi found in that snapshot. The conceptual
tautology remained a document-type parameter. No payload was executed. See
[AGENTS.md](../setup/AGENTS.md) for ongoing review/simulation rules and
[CURRENT-STATE.md](../system/CURRENT-STATE.md) for the checkout-specific record.

Unrelated dependency advisories remain, including the legacy bcrypt installer
chain, nodemailer and xlsx. No blanket audit fix or unrelated major migration was
performed. Review the current audit output and assign release-blocking exceptions;
do not infer that HTTP hardening makes those dependencies safe.

Canonical spec reconciliation, production Redis/direct-lock configuration, edge
protection, monitored capacity and authorized staging validation remain release
requirements. No deployment, production WAF change or commit was made.
