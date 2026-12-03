# QMODSIM — Technical Documentation & Feasibility Analysis

Quantitative biometric attendance & payroll system for a Philippine LGU / Barangay e-governance deployment.
Implementation: [`qmodsim/`](../) (Python 3.12, `numpy`, `scipy`, `pandas`, `simpy`, `matplotlib`).

> **Status of numbers.** Every parameter marked *illustrative* (salaries, costs, MTBF/MTTR, transition probabilities, fraud gains, DPA loss magnitudes other than the spec-given FAIR inputs) is a placeholder to be calibrated from the agency's own DTR logs, vendor datasheets and incident history. Legal references are summarised from memory of the cited issuances and **must be confirmed with the agency's DPO / legal counsel and the current CSC issuances** before being relied on.

---

## 1. Executive Summary & System Architecture

### 1.1 Pipeline

```
 ┌────────────────────── EDGE (per office) ──────────────────────┐        ┌────────── CLOUD ──────────┐
 │ Terminal HW (camera+IR, face embedding on-device)             │        │ Cloud Web Server (API)    │
 │   ├─ verify: ||e_probe - e_template||₂ ≤ θ  (≤ ~8 s incl. walk-up)     │   TLS  │   ├─ idempotent ingest    │
 │   ├─ SQLite (WAL, SQLCipher) offline buffer: append-only events│ 1.3/mTLS│   ├─ HMAC + device cert   │
 │   └─ hash chain  h_i = SHA256(h_{i-1} ‖ event_i)               │ ─────► │ PostgreSQL master DB      │
 │ LAN / Edge Gateway ──► Push API Daemon (queue, retry, backoff) │        │   ├─ pgcrypto/TDE at rest │
 └───────────────────────────────────────────────────────────────┘        │   └─ audit ledger + PITR  │
                                                                           └───────────────────────────┘
```

### 1.2 Engineering goals

| Goal | Mechanism | Quantified by |
|---|---|---|
| Low-latency edge verification | 1:N / 1:1 matching on-terminal; no cloud round-trip on the punch path | M1 service model (mean 8 s, CV 0.6), M2 $W_q$ |
| Asynchronous queue handling | Terminal SQLite buffer + Push API daemon with retry/backoff and idempotency keys $(\text{device},\text{seq})$ | M7 $R_{\text{sync}}(t)$ |
| Tamper-resistant audit log | Append-only, hash-chained events; dual custody of DTR edits; periodic anchoring of the chain head | M4 ALE/ROSI, M5 equilibrium |
| Privacy by design | Embeddings only (no raw face images retained), encryption in transit/at rest, role-based access | M6 entropy/FMR, §2.2 |

### 1.3 Code architecture (strict layering)

| Layer | Package | Rule |
|---|---|---|
| Mathematical models | `qmodsim.models.m1…m7` | Pure functions/dataclasses; no RNG state, I/O or plotting |
| Simulation engines | `qmodsim.simulation.m1…m7` | Consume models; own all randomness (`numpy.random.Generator`, `simpy`) |
| Reporting | `qmodsim.reporting` | Figures, Markdown/JSON only |
| Orchestration | `qmodsim.run_all` | `python -m qmodsim.run_all [--modules 1 2 …] [--quick] [--out DIR] [--seed N]` |

In the standalone simulation, M1 peak and service rates feed M2; M6's FNMR at FMR
$=10^{-3}$ supplies M2's FRR, and M2's terminal count informs M7. The HRIS adapter's
different test-data wiring is described below.

### 1.4 HRIS test-data analytics

The HRIS analytics endpoint is restricted to HR and Super Administrators; its panel
appears below the predictive retirement chart. It reads a rolling 90-calendar-day window
in Manila time and returns aggregate model inputs and their sources. Attendance clock-in
times are an onsite-arrival *proxy*, not verified terminal arrivals. Five-minute counts
from 07:00 to 08:00 are fit to a non-negative baseline and peak with the configured
cutoff and sigma; the reported modeled window remains 07:30–08:00. At least five days
and 20 morning arrivals are required, otherwise seeded arrival observations are used.

The six-state transition matrix is estimated from consecutive recorded days (including
Friday to Monday) using add-one smoothing. Unknown and `Absent` statuses are not
classified as AWOL; transitions crossing an unknown day or other gap are omitted.
Unobserved states and rows are determined by smoothing, so the resulting forecasts are
illustrative, not evidence of leave or AWOL. At least 20 known transitions are required;
otherwise seeded transition counts are used. The active employee count supplies the
cohort when available. Daily pay, the forecast horizon, deduction policy, inspection-game
payoffs, queue configuration and other policy choices remain explicitly identified
scenario assumptions; no payroll records are represented as daily pay.

Scan durations and false rejections, and stage uptime and repair figures are read from
dedicated QMODSIM observation tables. These are fabricated
test records, not biometric measurements or infrastructure monitoring. The empirical
test scan rejection rate drives M2's retry multiplier; it is not an operating FNMR
measured from M6. M2 uses an exponential-service approximation even when M1 fits a
Gamma or Lognormal service law. P_K is queue blocking, **not** tardiness probability.
M7's buffered probability uses steady-state availability and an approximate outage
recovery mixture, not time-zero point availability. Cached results refresh after 60 seconds.

M6 (biometric feature entropy and ROC) remains in scope but is deferred in the HRIS
analytics endpoint because the biometric scanner was unavailable when the recommendations
were made to the group. The dashboard does not calculate or display M6 results, and the
endpoint does not read feature samples. Existing test samples and standalone M6 model
code are retained. The other models continue to use their existing inputs, including
the fabricated scan observations used by M1 and M2.

The Predictive Analysis panel uses model-generated curves: M1 arrival intensity over the
configured window; M2 wait and blocking across terminal counts with capacity held fixed;
M3 stationary shares; M5 equilibrium mixes; and M7 buffered sync probability across
retention durations. M2 and M7 highlight the
configured scenario; their probability axes may be zoomed and are labeled accordingly.
The chart data tables provide the numeric points.

The startup migration creates empty observation tables, but does not insert the demo
data automatically. For the designated test database only, run from the HRIS root:
`node server\run-migration.js seed-qmodsim-observations.sql`. The seed is idempotent and
does not replace existing observations or modify attendance, employee or payroll
records. Missing required observations produce an explicit unavailable response.
Configuration is stored in `qmodsim_test_scenarios`; startup no longer overwrites
changes to an existing row. Update its version when editing assumptions. These outputs
must not be used for employment, payroll, biometric-security or policy decisions.

For local development, create a Python 3.12 virtual environment at the HRIS project root
(`.venv`) and install `../../qmodsim/requirements.txt`. `START-SERVER-DEV.bat` passes
that environment's interpreter to the API as `QMODSIM_PYTHON`; the environment is
ignored by Git.

---

## 2. Feasibility & Operational Viability

### 2.1 Technical feasibility

| Constraint | Assessment |
|---|---|
| Edge hardware | Embedding match is $O(d)$ per 1:1 comparison ($d=128$) and $O(Nd)$ for 1:N with $N\!\approx\!250$: trivial for an ARM SoC; the 8 s service time is dominated by walk-up, liveness capture and UI, not the matcher. |
| Offline buffer | One event ≈ 0.3–1 KB; a 72 h outage at the modelled peak ≈ $215\times3\approx 650$ punches/office ≪ SQLite capacity. Buffer retention $\tau$ is a policy parameter (modelled 4 h and 72 h). |
| Cloud master | PostgreSQL write load is bursty ($\le \lambda_{\max}\approx 20$ events/min per office) — negligible; the risk is *thundering herd* after a partition (see §4). |
| Latency budget | Punch path is local; sync is eventually consistent. Payroll cut-off jobs must wait for a *sync watermark* (all terminals reported or declared offline). |

**Capacity result (M2).** With $\lambda_{\text{peak}}=20.5$/min, $\mu=7.5$/min (8 s), FRR $=2.2\%$ measured in M6 → $\lambda_{\text{eff}}=20.9$/min. Smallest-cost design meeting $W_q\le 3$ min, $P_{\text{drop}}\le1\%$, $\rho\le0.85$: **$c=4$ terminals, $K=12$**, $\rho=0.70$, $P_0=0.052$, $P_{\text{drop}}=0.74\%$, $W_q=0.039$ min (2.3 s). The 3-minute target is *not* the binding constraint; the stability margin ($c=3$ gives $\rho=0.94$) and the overflow probability are.

### 2.2 Regulatory compliance — RA 10173 (Data Privacy Act of 2012)

| Requirement (summary) | Design response |
|---|---|
| Biometric/facial data is personal information and, when used to uniquely identify, should be handled as **sensitive** (NPC guidance) | Treat embeddings as sensitive: purpose limitation (attendance only), proportionality (store the embedding, not the image), explicit documented consent/lawful basis for government processing, documented retention & deletion on separation from service |
| Security measures (Sec. 20 and IRR Rule VI): organisational, physical, technical | AES-256-GCM at rest (SQLCipher on terminal, TDE/pgcrypto in cloud, keys in a KMS/HSM), TLS 1.3 + mutual device certificates in transit, RBAC with dual custody for DTR edits, immutable audit ledger |
| Data Protection Officer, registration, privacy impact assessment | DPO designated; PIA before go-live; processing-system registration with the NPC where applicable |
| Breach notification (NPC Circular 16-03: notify within 72 h of knowledge/reasonable belief) | Incident runbook; M4 DPA-breach scenario sizes the exposure |
| Penalties (Secs. 25–33) | Imprisonment and fines of the order of PHP 0.5 M–5 M per offence → motivates the DPA scenario in M4 (*verify exact ranges with counsel*) |

**Cryptanalytic note (M6).** Face embeddings are *not* secrets: they cannot be rotated like passwords, and template-inversion attacks can reconstruct recognisable faces. Hence encryption at rest/in transit is mandatory, access is audited, and the matcher must run on-device so templates rarely leave the terminal.

### 2.3 Administrative constraints (CSC alignment)

| Rule | Modelling choice |
|---|---|
| 8:00 AM strict cut-off; arrival after 8:00 is late | $t_{\text{cutoff}}=480$ min; states $S_1$ (grace) and $S_2$ (tardy) both count as late incidents |
| Grace period | The CSC rules do not themselves grant a grace window; it is an agency policy. `DeductionPolicy(grace_waived=True)` → no pay deduction in $S_1$ but it is logged and counted toward habitual tardiness |
| Tardiness/undertime charge | Minutes → day fraction $m/480$ (CSC leave-conversion table is of this form) |
| Habitual tardiness | $\ge 10$ late incidents in a month (CSC MC 23 s. 1991 benchmark; at least two months in a semester / two consecutive months in a year for liability) → `habitual_tardy` flag per month |
| AWOL | $\ge 30$ consecutive calendar days absent without approved leave → dropping from the rolls → `awol_drop_risk` flag |

Because disciplinary outcomes depend on the *accuracy of the record*, **FRR/FMR directly produce payroll errors**: a false rejection at 7:59 can become a 1-minute tardiness. Mitigation: a manual-override path with dual custody and a reconciliation window (see §4, R3).

---

## 3. Module Function Index & Interface Contracts

Conventions: `FloatArray = NDArray[np.float64]`; rates per minute unless stated; $n$ = sample size.

### M1 — Stochastic processes & morning rush

$$\lambda(t)=\lambda_{\text{base}}+A\,e^{-\frac{(t-t_{\text{cutoff}})^2}{2\sigma^2}},\qquad
\Lambda(a,b)=\lambda_{\text{base}}(b-a)+A\sigma\sqrt{2\pi}\Big[\Phi\!\big(\tfrac{b-c}{\sigma}\big)-\Phi\!\big(\tfrac{a-c}{\sigma}\big)\Big]$$

Thinning (Lewis–Shedler): $N_c\sim\text{Poisson}(\lambda_{\max}T)$, candidate $t_i\sim U[t_0,t_1]$, accepted w.p. $\lambda(t_i)/\lambda_{\max}$, $\lambda_{\max}=\lambda_{\text{base}}+A$.
Service time $X\sim\text{LogN}(\mu_L,\sigma_L)$ with $\sigma_L^2=\ln(1+c_v^2)$, $\mu_L=\ln m-\sigma_L^2/2$ (or Gamma: $k=1/c_v^2,\ \theta=m c_v^2$).

| Function | Signature | Complexity |
|---|---|---|
| `models.m1_arrivals.intensity` | `(t: FloatArray\|float, p: NHPPParams) -> FloatArray` | $O(n)$ |
| `…integrated_intensity / expected_arrivals / peak_rate` | `(a, b, p) -> FloatArray`; `(p) -> float` | $O(1)$ / $O(n)$ |
| `…ServiceTimeModel.sample_seconds` | `(n: int, rng) -> FloatArray` | $O(n)$ |
| `simulation.m1_arrivals.simulate_nhpp` | `(p, rng) -> FloatArray` (sorted times) | $O(\lambda_{\max}T\log)$ |
| `…simulate_arrivals` | `(p, n_rep, rng, bin_width) -> ArrivalSimulation` | $O(R\,\lambda_{\max}T)$ |

Result (300 reps): $E[N]=215.5$ vs simulated 215.8; dispersion index 1.02 (Poisson $=1$); rate RMSE 0.13/min.

### M2 — M/M/c/K sizing

$$a=\tfrac{\lambda_{\text{eff}}}{\mu},\ \rho=\tfrac{a}{c},\quad
P_n=\begin{cases}\frac{a^n}{n!}P_0&n\le c\\ \frac{a^c}{c!}\rho^{\,n-c}P_0&c<n\le K\end{cases},\quad
P_0=\Big[\sum_{n=0}^{c-1}\tfrac{a^n}{n!}+\tfrac{a^c}{c!}\tfrac{1-\rho^{K-c+1}}{1-\rho}\Big]^{-1}$$

$$P_{\text{drop}}=P_K,\quad L_q=\sum_{n>c}(n-c)P_n,\quad \lambda_{\text{adm}}=\lambda_{\text{eff}}(1-P_K),\quad W_q=\frac{L_q}{\lambda_{\text{adm}}},\quad \lambda_{\text{eff}}=\lambda(1+\text{FRR})$$

| Function | Signature | Complexity |
|---|---|---|
| `effective_arrival_rate` | `(lam, frr, retry_model="first_order") -> float` (`"geometric"` gives $\lambda/(1-\text{FRR})$) | $O(1)$ |
| `mmck_state_probabilities` | `(lam_eff, mu, c, K) -> FloatArray` (log-space, stable) | $O(K)$ |
| `mmck_metrics` | `(lam, mu, c, K, frr) -> MMcKResult` ($\rho,P_0,P_{\text{drop}},L,L_q,W,W_q$; asserts Little and $W-W_q=1/\mu$) | $O(K)$ |
| `optimize_capacity` | `(lam, mu, frr, CapacityTarget) -> OptimizationResult(best, table)` | $O(c_{\max}K_{\max}^2)$ |
| `simulation.m2_terminal_queue.simulate_terminal_queue` | `(arrivals, c, K, ServiceTimeModel, frr, rng) -> QueueSimResult` (SimPy) | $O(n\log n)$ |

Validation: DES vs theory ($c{=}3,K{=}10,\lambda{=}4,\mu{=}1.5$): $W_q$ 0.546 vs 0.541 min; $P_{\text{drop}}$ 5.6 % vs 5.6 %. Full NHPP surge with lognormal service and retries at the chosen design: mean $W_q=0.013$ min, 95th-pct wait 0.086 min, $P_{\text{drop}}=0.09\%$ (the stationary design at the peak rate is conservative).

### M3 — DTMC attendance dynamics

$\mathcal S=\{S_0\text{ On-Time},S_1\text{ Grace},S_2\text{ Tardy},S_3\text{ Under-Time},S_4\text{ Leave},S_5\text{ AWOL}\}$, $\mathbf P$ row-stochastic, $\boldsymbol\pi\mathbf P=\boldsymbol\pi,\ \boldsymbol\pi\mathbf 1=1$, mean recurrence $1/\pi_i$, relaxation time $1/(1-|\lambda_2|)$.
Payroll coefficient $\kappa=\frac1n\sum_{t=0}^{n-1}\boldsymbol\pi_0\mathbf P^t\mathbf d$ with $\mathbf d=(0,0,\tfrac{30}{480},\tfrac{60}{480},0,1)$.

| Function | Signature | Complexity |
|---|---|---|
| `default_transition_matrix`, `validate_stochastic`, `is_ergodic` | `() -> FloatArray`; `(P) -> None`; `(P) -> bool` | $O(S^3)$ |
| `stationary_distribution` / `stationary_linear_solve` | `(P) -> FloatArray` (two independent methods) | $O(S^3)$ |
| `expected_coefficient_stationary / _finite` | `(pi, d)`; `(P, pi0, d, n_days) -> float` | $O(S)$; $O(nS^2)$ |
| `estimate_transition_matrix` | `(sequences, alpha) -> FloatArray` (Laplace-smoothed MLE from DTR logs) | $O(\text{days})$ |
| `simulation.m3_attendance.simulate_trajectories` | `(P, n_emp, n_days, pi0, rng) -> IntArray` | $O(E\,D\,S)$ |
| `…payroll_summary` | `(traj, policy, salary, …) -> DataFrame` (deduction, leave credits, habitual-tardy, AWOL runs) | $O(ED)$ |

Result: $\boldsymbol\pi=(0.671,0.094,0.082,0.026,0.101,0.027)$; $\kappa_{\text{analytic}}=3.55\%$, simulated 3.50 % (50 000 employees); P95 employee deduction 14.2 %; 7.3 % flagged habitually tardy; ≈ 3.0 leave-days per month.

### M4 — FAIR & Monte Carlo

$$\text{TEF}\sim\text{PERT}(1,3,12):\ \alpha=1+4\tfrac{m-a}{b-a},\ \beta=1+4\tfrac{b-m}{b-a};\quad N\mid\text{TEF}\sim\text{Poisson}(\text{TEF}\cdot V);\quad \text{LM}\sim\text{LogN}(12.2,1.1)$$
$$L=\sum_{i=1}^{N}\text{LM}_i,\quad \text{ALE}=\mathbb E[L]=\mathbb E[\text{TEF}]\,V\,e^{\mu+\sigma^2/2},\quad \text{LEC}(x)=\Pr(L>x),\quad \text{ROSI}=\frac{\text{ALE}_{\text{before}}-\text{ALE}_{\text{after}}-C}{C}$$

| Function | Signature | Complexity |
|---|---|---|
| `BetaPERT.sample`, `LognormalLoss.sample` | `(n, rng) -> FloatArray` | $O(n)$ |
| `simulation.m4_monte_carlo.run_monte_carlo` | `(RiskScenario, n_iter=100_000, rng) -> MonteCarloResult` (paired before/after via event thinning) | $O(n+\sum N_i)$ |
| `summarize_losses`, `loss_exceedance_curve`, `rosi` | `(losses) -> LossSummary`; `(losses, n_points) -> (x, P(L>x))`; `(a, b, cost) -> float` | $O(n\log n)$ |

Results (100 000 iterations, payroll tampering — spec parameters): ALE **PHP 1.515 M** (95 % CI 1.505–1.524 M; analytic 1.517 M), median 1.10 M, **VaR₉₅ 4.39 M**, CVaR₉₅ 6.09 M, P99 6.96 M. With the illustrative control (PHP 350 k/yr, 55 % event prevention) ALE → 0.682 M, **ROSI = 1.38**. DPA scenario (illustrative frequency/magnitude): ALE 1.51 M, VaR₉₅ 6.11 M, ROSI = 1.01. Combined ALE 3.03 M, VaR₉₅ 8.42 M. The heavy lognormal tail (max single year ≈ PHP 92 M) is why VaR/CVaR, not ALE alone, should drive risk appetite.

### M5 — Inspection game

Employee $\{\text{Honest},\text{PA},\text{DTR}\}$ vs Agency $\{\text{Std 2D},\text{IR},\text{Dual+Audit}\}$.
$U_E[i,j]=G_i(1-d_{ij})-P_i d_{ij}$; agency payoff $-U_E[i,j]-c_j$. Since $-u_A$ differs from $U_E$ only by a column constant (identical shift for every employee row), the bimatrix game is strategically equivalent to the zero-sum game $\mathbf Z=\mathbf U_E+\mathbf 1c^\top$, solved by two LPs (`scipy.optimize.linprog`, HiGHS):

$$\min_{\sigma_A,v}\ v\ \ \text{s.t.}\ \mathbf Z\sigma_A\le v\mathbf 1;\qquad \max_{\sigma_E,w}\ w\ \ \text{s.t.}\ \mathbf Z^\top\sigma_E\ge w\mathbf 1;\qquad \mathbf 1^\top\sigma=1,\ \sigma\ge0$$

| Function | Signature | Complexity |
|---|---|---|
| `payoff_matrices` | `(InspectionGameParams) -> (U_E, Z, c)` | $O(1)$ |
| `solve_zero_sum` | `(Z) -> ZeroSumSolution(value, row, col)`; asserts equal LP values (minimax theorem) | LP, poly-time |
| `solve_inspection_game` | `(params) -> GameSolution` (asserts no profitable unilateral deviation) | LP |
| `sweep_detection` | `(params, attack, control, values) -> DataFrame` | $k$ LPs |

Equilibrium (illustrative payoffs): $\sigma_E^*=(0.833,\,0.017,\,0.149)$, $\sigma_A^*=(0.579,\,0.087,\,0.334)$; value (agency loss) PHP 514/employee-period; employee equilibrium utility ≈ 0 (indifference); maximum deviation gain $1.3\times10^{-12}$. Interpretation: surprise dual-custody audits are needed roughly one period in three, and the dominant residual threat is **DTR tampering, not spoofing**.

### M6 — Entropy & biometric cryptanalysis

$$H(X)=-\sum_x p(x)\log_2p(x)\ \ (\text{Miller–Madow: }+\tfrac{k-1}{2n\ln2}),\quad
\text{FMR}(\theta)=\Pr(d_{\text{imp}}\le\theta),\ \ \text{FNMR}(\theta)=\Pr(d_{\text{gen}}>\theta)$$
$$|\mathcal S|=|\Sigma|^L,\quad \mathbb E[T]=\frac{|\mathcal S|}{2R},\quad P_{\text{succ}}(n)=1-(1-|\mathcal S|^{-1})^n$$

| Function | Signature | Complexity |
|---|---|---|
| `shannon_entropy_bits`, `plugin_entropy_bits`, `positional_entropy_bits` | `(probs)`, `(samples)`, `(codes[n,L])` | $O(k)$, $O(n)$, $O(nL)$ |
| `quantised_embedding_entropy_bits`, `participation_ratio` | `(emb, bits_per_dim)`, `(emb)` | $O(nd)$, $O(nd^2+d^3)$ |
| `error_curves` | `(genuine, impostor, thetas) -> ErrorCurves` (FMR, FNMR, EER) | $O((n{+}m)\log)$ |
| `threshold_for_fmr`, `fmr_at`, `fnmr_at` | operating-point helpers | $O(m)$ |
| `search_space_log2`, `brute_force_estimate`, `success_probability` | log-domain (no overflow) | $O(1)$ |
| `simulation.m6_biometrics.generate_embeddings / pair_distances / secure_tokens / weak_tokens` | synthetic data only | $O(Nd)$ |

Results (synthetic 128-d embeddings, 300 identities): genuine mean distance 0.87, impostor 1.32; **EER 0.77 %** at $\theta=1.157$; operating point $\theta=1.113$ → **FMR $=10^{-3}$, FNMR $=2.17\%$** (→ FRR for M2). Marginal 4-bit entropy 469 of 512 nominal bits; effective dimensionality 110/128. Tokens: CSPRNG hex-32 measures **128.0 bits**; the anti-pattern `ID+HHMM+seq` measures **24.3 bits** (nominal 36.5) — recoverable online in ≈ 158 years at 10 guesses/s but in **seconds offline** once leaked; a 128-bit token needs $5\times10^{19}$ years at $10^{11}$ guesses/s. A random impostor “guess” succeeds with probability $10^{-3}$ per attempt (63 % within 1 000 attempts) → mandatory rate limiting/lockout and liveness.

### M7 — Reliability block diagram & cloud sync

$$r_i(t)=e^{-t/\text{MTBF}_i},\quad A_i=\tfrac{\text{MTBF}_i}{\text{MTBF}_i+\text{MTTR}_i},\quad A_i(t)=A_i+(1-A_i)e^{-(\lambda_i+\mu_i)t},\quad R_{k/n}=\Pr[\text{Bin}(n,p)\ge k]$$
$$R_{\text{series}}(t)=\prod_i R_i(t),\qquad R_{\text{sync}}(t)=A_T(t)\Big[A_C(t)+\big(1-A_C(t)\big)\sum_i\tfrac{\lambda_i}{\Lambda}\big(1-e^{-\tau/\text{MTTR}_i}\big)\Big]$$

| Function | Signature | Complexity |
|---|---|---|
| `Stage` (k-of-n) `.reliability / .point_availability / .availability` | `(t) -> FloatArray` | $O(n_t)$ |
| `series_reliability`, `series_availability`, `series_point_availability` | `(stages, t) -> …` | $O(\lvert\text{stages}\rvert\,n_t)$ |
| `outage_recovery_probability` | `(cloud_stages, buffer_h) -> float` | $O(\lvert\text{stages}\rvert)$ |
| `sync_reliability` | `(stages, t, buffer_h) -> FloatArray` | $O(\lvert\text{stages}\rvert\,n_t)$ |
| `simulation.m7_availability.simulate_series_availability / simulate_buffered_commit_probability` | alternating-renewal Monte Carlo | $O(\text{horizon}/\Delta t)$ |

Results (illustrative MTBF/MTTR): single-string $A=0.99901$ (**≈ 519 min/yr** down, real-time sync), no-repair 720 h reliability 0.590, MTTF 1 366 h. With a 4 h offline buffer, steady-state commit probability rises to **0.99953** (MC 0.99943); with 1-of-2 redundancy at every stage $A\approx1-3\times10^{-7}$ (≈ 0.16 min/yr). Note that with buffering the **terminal itself** becomes the dominant loss term (a dead terminal cannot capture punches) → keep a spare terminal and a manual-DTR fallback.

---

## 4. Risk Matrix & Mitigation

Likelihood (L) and Impact (I): 1 low – 5 high.

| # | Risk | L | I | Model evidence | Mitigation |
|---|---|---|---|---|---|
| R1 | **Morning-rush overload** of terminals and the Push API daemon | 4 | 3 | Peak 20.5/min; $c=3\Rightarrow\rho=0.94$; $c=4$ gives $\rho=0.70$, $P_{\text{drop}}\approx0.7\%$ | $c=4$ (+1 spare), $K\ge12$ lobby; stagger shifts; punch path never calls the cloud; daemon uses bounded queue + backpressure, batch size cap, jittered retries |
| R2 | **Network partition recovery / thundering herd** when many terminals reconnect | 3 | 3 | Buffered commit 0.99953 (4 h) | SQLite buffer (WAL), idempotency key $(\text{device},\text{seq})$, exponential backoff + jitter, server-side rate limit, ordered replay by hash-chain index |
| R3 | **False-rejection inflation** → tardiness errors and lobby growth ($\lambda_{\text{eff}}=\lambda(1+\text{FRR})$) | 3 | 4 | FNMR 2.2 % at FMR $10^{-3}$; sensitivity via `mmck_metrics(frr=…)` | Fallback PIN/RFID + supervisor override (dual custody), per-user adaptive re-enrolment, threshold set by FMR target, monitor FRR drift weekly; reconcile before payroll cut-off |
| R4 | **Presentation attacks / buddy punching** | 3 | 3 | $\sigma_E^*(\text{PA})\approx1.7\%$ at equilibrium | IR liveness at least at high-risk terminals; randomised use; CCTV correlation |
| R5 | **DTR/payroll tampering by insiders** | 3 | 5 | ALE PHP 1.5 M, VaR₉₅ 4.4 M; $\sigma_E^*(\text{DTR})\approx15\%$ | Dual custody for edits, append-only hash-chained ledger, surprise audits ≈ 1/3 of periods, four-eyes payroll approval; ROSI 1.38 on the modelled control |
| R6 | **RA 10173 breach** of embeddings | 2 | 5 | ALE ≈ 1.5 M, VaR₉₅ ≈ 6.1 M (illustrative) | Encryption at rest/in transit, KMS, minimisation, retention limits, access logging, 72 h breach runbook, DPO review |
| R7 | **Session-token / key weakness** | 2 | 4 | Weak scheme 24 bits vs CSPRNG 128 bits | CSPRNG tokens ≥128 bits, short TTL, device-bound; no business data in tokens |
| R8 | **Single-string outage** (MTTF 1 366 h, 519 min/yr) | 3 | 3 | $A=0.99901$ → hardened $≈1-3\times10^{-7}$ | Redundancy where RBD shows greatest gain (Push daemon is the weakest stage, $A=0.99975$), supervised restarts, offline buffering ≥ 72 h |
| R9 | **Model mis-calibration** (illustrative parameters) | 4 | 3 | Parameters flagged *illustrative* | Fit $\mathbf P$ with `estimate_transition_matrix`, fit NHPP to logs, recompute; re-run sensitivity sweeps before each budget cycle |
| R10 | **Clock drift / timestamp manipulation** at the 8:00 cut-off | 3 | 4 | — | NTP/NTS with signed terminal time, server-side receipt time, drift alarms, hash-chain includes both times |

---

## 5. Assumptions, Limitations & Calibration Checklist

1. **Pseudo-stationary sizing.** M2 uses the peak rate in a stationary model (conservative); SimPy validation shows the true transient behaviour is milder.
2. **FRR retries.** The spec’s first-order $\lambda(1+\text{FRR})$ is used (one retry, fallback succeeds); `retry_model="geometric"` gives $\lambda/(1-\text{FRR})$.
3. **Window.** The NHPP is observed on 07:30–08:00 with the Gaussian centred on the cut-off, so the observed intensity is the *rising flank*; extend `t_end` to model late arrivals.
4. **DTMC** is first-order, time-homogeneous (no weekday/payday effects); leave is modelled as persistent via $P_{44}$.
5. **FAIR.** Spec values used for payroll tampering; the DPA scenario’s TEF/LM and all control costs/effectiveness are placeholders. Event prevention is independent thinning.
6. **Game.** Gains, penalties, detection probabilities and control costs are illustrative; equilibrium shifts sharply with them (use `sweep_detection`).
7. **Embeddings** are synthetic (no real biometric data used or stored); real FNMR/FMR must come from a vendor-independent evaluation on local population data.
8. **RBD** assumes independent exponential failures/repairs; outage-duration mixture is an approximation.

### Running

```powershell
pip install numpy scipy pandas simpy matplotlib
python -m qmodsim.run_all --out qmodsim_output            # all modules (~40 s)
python -m qmodsim.run_all --modules 1 --out out_m1        # M1 arrival simulation + plot
python -m unittest discover -s qmodsim/tests -t .          # 20 tests
python -m mypy qmodsim --ignore-missing-imports            # strict-typed, clean
```
