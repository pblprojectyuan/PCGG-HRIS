"""Orchestrator: runs QMODSIM modules, writes figures, JSON and a Markdown report.

Usage:
    python -m qmodsim.run_all                       # all modules -> ./qmodsim_output
    python -m qmodsim.run_all --modules 1 2 --out out --seed 7
    python -m qmodsim.run_all --quick               # smaller sample sizes (smoke run)

Cross-module wiring: M1 peak rate and service time feed M2; the FNMR measured in M6 at the
FMR = 0.1 % operating point is the FRR used by M2; M2 terminal count informs M7.
"""
from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")

import numpy as np  # noqa: E402

from .common import DEFAULT_SEED, make_rng  # noqa: E402
from .models import m1_arrivals as m1  # noqa: E402
from .models import m2_queueing as m2  # noqa: E402
from .models import m3_markov as m3  # noqa: E402
from .models import m4_fair as m4  # noqa: E402
from .models import m5_game as m5  # noqa: E402
from .models import m6_entropy as m6  # noqa: E402
from .models import m7_reliability as m7  # noqa: E402
from .reporting import plots, summary  # noqa: E402
from .simulation import m1_arrivals as s1  # noqa: E402
from .simulation import m2_terminal_queue as s2  # noqa: E402
from .simulation import m3_attendance as s3  # noqa: E402
from .simulation import m4_monte_carlo as s4  # noqa: E402
from .simulation import m6_biometrics as s6  # noqa: E402
from .simulation import m7_availability as s7  # noqa: E402

Results = dict[str, Any]


@dataclass
class Context:
    """Values handed from one module to the next."""

    out: Path
    rng: np.random.Generator
    quick: bool
    peak_rate: float = 20.5
    mu: float = 7.5
    frr: float = 0.03
    terminals: int = 4


def run_m1(ctx: Context) -> Results:
    p, service = m1.NHPPParams(), m1.ServiceTimeModel()
    sim = s1.simulate_arrivals(p, 50 if ctx.quick else 300, ctx.rng)
    samples = service.sample_seconds(20_000, ctx.rng)
    plots.save(plots.plot_arrivals(sim, service, samples), ctx.out / "m1_arrivals.png")
    ctx.peak_rate, ctx.mu = m1.peak_rate(p), service.rate_per_min
    return {
        "params": asdict(p),
        "expected_arrivals": m1.expected_arrivals(p),
        "simulated_mean_arrivals": float(sim.counts.mean()),
        "dispersion_index_(Poisson=1)": sim.dispersion_index,
        "rate_rmse_vs_analytic": sim.rmse_rate,
        "peak_rate_per_min": ctx.peak_rate,
        "service_mean_s_sampled": float(samples.mean()),
        "service_cv_sampled": float(samples.std() / samples.mean()),
        "service_rate_mu_per_min": ctx.mu,
    }


def run_m2(ctx: Context) -> Results:
    target = m2.CapacityTarget()
    opt = m2.optimize_capacity(ctx.peak_rate, ctx.mu, ctx.frr, target)
    assert opt.best is not None, "no feasible (c, K) under the given constraints"
    best = opt.best
    ctx.terminals = best.c
    sweep = m2.sweep_terminals(ctx.peak_rate, ctx.mu, ctx.frr, best.K, range(1, 11))
    plots.save(plots.plot_capacity(opt.table, sweep, target.wq_max_min), ctx.out / "m2_capacity.png")
    opt.table.to_csv(ctx.out / "m2_optimizer_table.csv", index=False)

    # Validation 1: DES vs analytic M/M/c/K on a homogeneous Poisson stream (FRR = 0).
    horizon = 4_000.0 if ctx.quick else 20_000.0
    arr = s1.homogeneous_poisson(4.0, 0.0, horizon, ctx.rng)
    des = s2.simulate_terminal_queue(arr, 3, 10, m1.ServiceTimeModel("gamma", 40.0, 1.0), 0.0, ctx.rng)
    theory = m2.mmck_metrics(4.0, 1.5, 3, 10)
    # Validation 2: the recommended design under the NHPP surge with lognormal service + retries.
    surge = [s1.simulate_nhpp(m1.NHPPParams(), ctx.rng) for _ in range(100 if ctx.quick else 400)]
    runs = [s2.simulate_terminal_queue(a, best.c, best.K, m1.ServiceTimeModel(), ctx.frr, ctx.rng) for a in surge]
    return {
        "design": {"terminals_c": best.c, "capacity_K": best.K, "rho": best.rho, "P0": best.p0,
                   "P_drop": best.p_drop, "lam_eff_per_min": best.lam_eff, "Wq_min": best.Wq,
                   "W_min": best.W, "Lq": best.Lq},
        "wq_target_min": target.wq_max_min,
        "validation_mmck": {"sim_Wq": des.mean_wq_min, "theory_Wq": theory.Wq,
                            "sim_Pdrop": des.p_drop, "theory_Pdrop": theory.p_drop},
        "surge_sim_nhpp_lognormal": {
            "mean_Wq_min": float(np.mean([r.mean_wq_min for r in runs])),
            "p95_wait_min": float(np.mean([r.p95_wq_min for r in runs])),
            "P_drop": float(np.mean([r.p_drop for r in runs])),
        },
    }


def run_m3(ctx: Context) -> Results:
    p = m3.default_transition_matrix()
    pi = m3.stationary_distribution(p)
    assert np.allclose(pi, m3.stationary_linear_solve(p), atol=1e-9)
    policy = m3.DeductionPolicy()
    d = policy.pay_vector()
    n_emp = 5_000 if ctx.quick else 50_000
    traj = s3.simulate_trajectories(p, n_emp, 30, pi, ctx.rng)
    df = s3.payroll_summary(traj, policy)
    df.head(1000).to_csv(ctx.out / "m3_payroll_sample.csv", index=False)
    plots.save(plots.plot_markov(p, pi, s3.empirical_state_frequencies(traj), df["deduction_coef"].to_numpy()),
               ctx.out / "m3_markov.png")
    return {
        "ergodic": m3.is_ergodic(p),
        "stationary_pi": dict(zip(m3.STATES, pi)),
        "mean_recurrence_days": dict(zip(m3.STATES, m3.mean_recurrence_times(pi))),
        "relaxation_time_days": m3.relaxation_time(p),
        "pay_vector_d": dict(zip(m3.STATES, d)),
        "analytic_coef_stationary": m3.expected_coefficient_stationary(pi, d),
        "analytic_coef_30d": m3.expected_coefficient_finite(p, pi, d, 30),
        "simulated_coef_mean": float(df["deduction_coef"].mean()),
        "simulated_coef_p95": float(df["deduction_coef"].quantile(0.95)),
        "mean_pay_deduction_php_(25k_salary)": float(df["pay_deduction_php"].mean()),
        "habitual_tardy_rate": float(df["habitual_tardy"].mean()),
        "mean_leave_credits_days": float(df["leave_credits_days"].mean()),
    }


def run_m4(ctx: Context) -> Results:
    n_iter = 100_000
    scenarios = [m4.payroll_tampering_scenario(), m4.dpa_breach_scenario()]
    mc = {s.name: s4.run_monte_carlo(s, n_iter, ctx.rng) for s in scenarios}
    sums = {n: m4.summarize_losses(r.loss_before) for n, r in mc.items()}
    after = {n: m4.summarize_losses(r.loss_after) for n, r in mc.items()}
    plots.save(plots.plot_lec(mc, sums), ctx.out / "m4_loss_exceedance.png")
    out: Results = {"iterations": n_iter}
    for name, res in mc.items():
        s = res.scenario
        out[name] = {
            "analytic_ALE": s.analytic_ale, "ALE": sums[name].ale, "ALE_ci95_low": sums[name].ale_ci95[0],
            "ALE_ci95_high": sums[name].ale_ci95[1], "median": sums[name].median,
            "VaR95": sums[name].var95, "CVaR95": sums[name].cvar95, "P99": sums[name].p99,
            "ALE_after_controls": after[name].ale, "control_cost": s.control_cost_php,
            "ROSI": m4.rosi(sums[name].ale, after[name].ale, s.control_cost_php),
        }
    combined = np.sum([r.loss_before for r in mc.values()], axis=0)
    out["combined"] = {"ALE": float(combined.mean()), "VaR95": float(np.percentile(combined, 95))}
    return out


def run_m5(ctx: Context) -> Results:
    params = m5.InspectionGameParams()
    sol = m5.solve_inspection_game(params)
    sweep = m5.sweep_detection(params, 2, 2, np.linspace(0.05, 0.95, 19))
    plots.save(plots.plot_game(sol, sweep), ctx.out / "m5_game.png")
    return {
        "employee_sigma_E": dict(zip(m5.EMPLOYEE_STRATEGIES, sol.sigma_e)),
        "agency_sigma_A": dict(zip(m5.AGENCY_STRATEGIES, sol.sigma_a)),
        "game_value_agency_loss_php": sol.value,
        "employee_equilibrium_utility_php": sol.employee_utility,
        "agency_control_spend_php": sol.agency_control_cost,
        "fraud_prevalence": sol.fraud_prevalence,
        "max_unilateral_deviation_gain": sol.max_deviation_gain,
    }


def run_m6(ctx: Context) -> Results:
    emb, labels = s6.generate_embeddings(s6.EmbeddingModel(), ctx.rng)
    genuine, impostor = s6.pair_distances(emb, labels, 100_000 if ctx.quick else 300_000, ctx.rng)
    curves = m6.error_curves(genuine, impostor, np.linspace(0.3, 1.6, 400))
    theta = m6.threshold_for_fmr(impostor, 1e-3)
    ctx.frr = max(m6.fnmr_at(genuine, theta), 0.001)

    n_tok = 20_000
    secure, weak = s6.secure_tokens(n_tok), s6.weak_tokens(n_tok, ctx.rng)
    h_secure = m6.positional_entropy_bits(m6.tokens_to_codes(secure))
    h_weak = m6.positional_entropy_bits(m6.tokens_to_codes(weak))
    nominal_secure, nominal_weak = m6.search_space_log2(16, 32), m6.search_space_log2(10, 11)
    plots.save(plots.plot_biometrics(curves, genuine, impostor, {
        "CSPRNG hex-32": (h_secure, nominal_secure), "weak ID+HHMM+seq": (h_weak, nominal_weak)}),
        ctx.out / "m6_biometrics.png")

    bits_effective = -np.log2(m6.fmr_at(impostor, theta))
    attacks = [
        m6.brute_force_estimate("128-bit token, offline 1e11 g/s", nominal_secure, 1e11),
        m6.brute_force_estimate("128-bit token, online 10 g/s", nominal_secure, 10.0),
        m6.brute_force_estimate("weak token (10^11), online 10 g/s", nominal_weak, 10.0),
        m6.brute_force_estimate("8-char [A-Za-z0-9] password, 1e10 g/s", m6.search_space_log2(62, 8), 1e10),
        m6.brute_force_estimate("biometric impostor guess @FMR=1e-3, 0.2 g/s", bits_effective, 0.2),
    ]
    return {
        "embedding_dim": emb.shape[1],
        "quantised_marginal_entropy_bits_(4b/dim)": m6.quantised_embedding_entropy_bits(emb, 4),
        "participation_ratio_effective_dim": m6.participation_ratio(emb),
        "genuine_mean_dist": float(genuine.mean()), "impostor_mean_dist": float(impostor.mean()),
        "EER": curves.eer, "EER_threshold": curves.eer_threshold,
        "operating_theta_at_FMR_1e-3": theta,
        "FMR_at_operating_theta": m6.fmr_at(impostor, theta),
        "FNMR_at_operating_theta": m6.fnmr_at(genuine, theta),
        "token_entropy_bits_secure": {"measured": h_secure, "nominal": nominal_secure},
        "token_entropy_bits_weak": {"measured": h_weak, "nominal": nominal_weak},
        "brute_force_expected_years": {a.label: a.expected_years for a in attacks},
        "P_success_biometric_1000_guesses": m6.success_probability(1000, bits_effective),
    }


def run_m7(ctx: Context) -> Results:
    base, hard = m7.baseline_pipeline(), m7.hardened_pipeline()
    buffer_h = 72.0
    t = np.linspace(0.0, 720.0, 361)
    tables = {"baseline": m7.reliability_table(base, buffer_h, t), "hardened": m7.reliability_table(hard, buffer_h, t)}
    plots.save(plots.plot_reliability(tables), ctx.out / "m7_reliability.png")
    horizon = 4e5 if ctx.quick else 2e6
    out: Results = {"offline_buffer_hours": buffer_h, "MTTF_series_no_repair_h": m7.mttf_series_h(base)}
    for name, stages in (("baseline", base), ("hardened", hard)):
        a = m7.series_availability(stages)
        out[name] = {
            "stage_availability": {s.name: s.availability for s in stages},
            "A_series": a, "downtime_min_per_year": m7.annual_downtime_minutes(a),
            "R_series_720h_no_repair": float(m7.series_reliability(stages, 720.0)),
            "R_sync_720h_buffered": float(m7.sync_reliability(stages, 720.0, buffer_h)),
            "R_sync_steady_state_4h_buffer": float(m7.sync_reliability(stages, 1e9, 4.0)),
            "R_sync_steady_state_72h_buffer": float(m7.sync_reliability(stages, 1e9, buffer_h)),
            "P_recover_within_4h": m7.outage_recovery_probability(stages[1:], 4.0),
        }
    rng = ctx.rng
    out["monte_carlo_check_baseline"] = {
        "analytic_A": m7.series_availability(base),
        "simulated_A": s7.simulate_series_availability(base, horizon, 0.05, rng),
        "analytic_commit_4h": float(m7.sync_reliability(base, 1e9, 4.0)),
        "simulated_commit_4h": s7.simulate_buffered_commit_probability(base, 4.0, horizon, 0.05, 400_000, rng),
    }
    return out


MODULES = {1: ("M1 Stochastic arrivals", run_m1), 2: ("M2 Queueing M/M/c/K", run_m2),
           3: ("M3 DTMC attendance", run_m3), 4: ("M4 FAIR Monte Carlo", run_m4),
           5: ("M5 Inspection game", run_m5), 6: ("M6 Entropy & biometrics", run_m6),
           7: ("M7 Reliability (RBD)", run_m7)}


def main(argv: list[str] | None = None) -> Results:
    parser = argparse.ArgumentParser(description="Run QMODSIM modules")
    parser.add_argument("--modules", type=int, nargs="*", default=list(MODULES), choices=list(MODULES))
    parser.add_argument("--out", type=Path, default=Path("qmodsim_output"))
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    parser.add_argument("--quick", action="store_true", help="smaller samples for a fast smoke run")
    args = parser.parse_args(argv)
    args.out.mkdir(parents=True, exist_ok=True)
    ctx = Context(out=args.out, rng=make_rng(args.seed), quick=args.quick)
    results: Results = {}
    # Dependency order: M1 -> M6 (FRR) -> M2 -> M7, so run those first when selected.
    order = [m for m in (1, 6, 2, 3, 4, 5, 7) if m in args.modules]
    for m in order:
        name, fn = MODULES[m]
        print(f"[run] {name}")
        results[name] = fn(ctx)
    results = dict(sorted(results.items()))
    summary.write_json(results, args.out / "results.json")
    summary.write_markdown(results, args.out / "report.md")
    print(f"[done] outputs in {args.out.resolve()}")
    return results


if __name__ == "__main__":
    main()
