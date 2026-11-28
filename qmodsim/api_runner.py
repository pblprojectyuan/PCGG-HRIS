"""Bounded JSON adapter for the HRIS QMODSIM test-data analytics endpoint."""
from __future__ import annotations

import json
import sys
from typing import Any

import numpy as np

from .common import make_rng
from .models import m1_arrivals as m1
from .models import m2_queueing as m2
from .models import m3_markov as m3
from .models import m4_fair as m4
from .models import m5_game as m5
from .models import m6_entropy as m6
from .models import m7_reliability as m7
from .simulation import m4_monte_carlo as s4
from .simulation import m6_biometrics as s6


def run_analysis(inputs: dict[str, Any]) -> dict[str, Any]:
    """Run the active models using supplied aggregate inputs."""
    rng = make_rng(int(inputs["seed"]))

    arrival_input = inputs["arrivals"]
    arrival_params = m1.NHPPParams(**arrival_input)
    service_input = inputs["service_time"]
    service = m1.ServiceTimeModel(**{
        key: service_input[key] for key in ("family", "mean_s", "cv")
    })
    service_samples = service.sample_seconds(int(service_input["sample_size"]), rng)
    peak_rate = m1.peak_rate(arrival_params)
    mean_service_s = float(service_samples.mean())
    service_rate = 60.0 / mean_service_s
    results: dict[str, Any] = {
        "m1": {
            "expected_arrivals": m1.expected_arrivals(arrival_params),
            "peak_rate_per_min": peak_rate,
            "service_mean_seconds": mean_service_s,
            "service_rate_per_min": service_rate,
            "arrival_curve": [
                {"minute": float(t), "arrivals_per_minute": float(m1.intensity(t, arrival_params))}
                for t in np.linspace(arrival_params.t_start, arrival_params.t_end, 31)
            ],
        },
    }

    queue_input = inputs["queue"]
    queue = m2.mmck_metrics(
        peak_rate,
        service_rate,
        int(queue_input["terminals"]),
        int(queue_input["capacity"]),
        float(queue_input["synthetic_frr"]),
    )
    results["m2"] = {
        "terminals": queue.c,
        "capacity": queue.K,
        "effective_arrival_rate_per_min": queue.lam_eff,
        "utilization": queue.utilisation,
        "mean_wait_minutes": queue.Wq,
        "blocking_probability": queue.p_drop,
        "retry_false_rejection_rate": float(queue_input["synthetic_frr"]),
        "terminal_scenarios": [
            {
                "terminals": c,
                "mean_wait_minutes": metrics.Wq,
                "blocking_probability": metrics.p_drop,
            }
            for c in range(1, min(queue.K, 32, max(6, queue.c + 2)) + 1)
            for metrics in [m2.mmck_metrics(peak_rate, service_rate, c, queue.K, queue.frr)]
        ],
    }

    attendance_input = inputs["attendance"]
    transition = np.asarray(attendance_input["transition_matrix"], dtype=np.float64)
    m3.validate_stochastic(transition)
    if transition.shape != (m3.N_STATES, m3.N_STATES):
        raise ValueError("attendance transition matrix must match the six model states")
    stationary = m3.stationary_distribution(transition)
    deduction_policy = m3.DeductionPolicy(**attendance_input["deduction_policy"])
    lost_minutes_by_state = np.array(
        [
            0.0,
            deduction_policy.mean_grace_minutes,
            deduction_policy.mean_tardy_minutes,
            deduction_policy.mean_undertime_minutes,
            deduction_policy.work_minutes_per_day,
            deduction_policy.work_minutes_per_day,
        ],
        dtype=np.float64,
    )
    modeled_employees = int(attendance_input["modeled_employee_count"])
    forecast_workdays = int(attendance_input["forecast_workdays"])
    daily_pay = float(attendance_input["average_daily_pay_php"])
    daily_deduction_coefficient = m3.expected_coefficient_stationary(
        stationary, deduction_policy.pay_vector()
    )
    results["m3"] = {
        "state_names": list(m3.STATES),
        "stationary_state_share": dict(zip(m3.STATES, stationary.tolist())),
        "ergodic": m3.is_ergodic(transition),
        "modeled_employee_count": modeled_employees,
        "forecast_workdays": forecast_workdays,
        "expected_lost_man_hours": float(
            stationary @ lost_minutes_by_state / 60.0 * modeled_employees * forecast_workdays
        ),
        "expected_daily_pay_deduction_coefficient": daily_deduction_coefficient,
        "projected_payroll_deductions_php": float(
            daily_deduction_coefficient * modeled_employees * forecast_workdays * daily_pay
        ),
    }

    risk_scenarios = (m4.payroll_tampering_scenario(), m4.dpa_breach_scenario())
    risk_results = []
    for scenario in risk_scenarios:
        simulation = s4.run_monte_carlo(scenario, 20_000, rng)
        before = m4.summarize_losses(simulation.loss_before)
        after = m4.summarize_losses(simulation.loss_after)
        loss, exceedance = m4.loss_exceedance_curve(simulation.loss_before, n_points=41)
        risk_results.append({
            "name": scenario.name,
            "analytic_ale_php": scenario.analytic_ale,
            "estimated_ale_php": before.ale,
            "ale_ci95_php": list(before.ale_ci95),
            "median_loss_php": before.median,
            "var95_php": before.var95,
            "cvar95_php": before.cvar95,
            "ale_after_controls_php": after.ale,
            "control_cost_php": scenario.control_cost_php,
            "rosi": m4.rosi(before.ale, after.ale, scenario.control_cost_php),
            "loss_exceedance_curve": [
                {"annual_loss_php": float(x), "probability": float(y)}
                for x, y in zip(loss, exceedance)
            ],
        })
    results["m4"] = {"iterations": 20_000, "scenarios": risk_results}

    game_input = inputs["inspection_game"]
    game = m5.solve_inspection_game(m5.InspectionGameParams(
        gains=tuple(game_input["gains"]),
        penalties=tuple(game_input["penalties"]),
        detection=tuple(tuple(row) for row in game_input["detection"]),
        control_costs=tuple(game_input["control_costs"]),
    ))
    results["m5"] = {
        "synthetic_employee_strategy_mix": dict(zip(m5.EMPLOYEE_STRATEGIES, game.sigma_e.tolist())),
        "synthetic_control_strategy_mix": dict(zip(m5.AGENCY_STRATEGIES, game.sigma_a.tolist())),
        "illustrative_game_value_php": game.value,
        "equilibrium_deviation_gain_php": game.max_deviation_gain,
    }

    embeddings, labels = s6.generate_embeddings(s6.EmbeddingModel(), rng)
    genuine, impostor = s6.pair_distances(embeddings, labels, 100_000, rng)
    curves = m6.error_curves(genuine, impostor, np.linspace(0.3, 1.6, 101))
    target_fmr = 1e-3
    threshold = m6.threshold_for_fmr(impostor, target_fmr)
    operating_fmr = m6.fmr_at(impostor, threshold)
    secure_tokens = s6.secure_tokens(5_000)
    weak_tokens = s6.weak_tokens(5_000, rng)
    secure_entropy = m6.positional_entropy_bits(m6.tokens_to_codes(secure_tokens))
    weak_entropy = m6.positional_entropy_bits(m6.tokens_to_codes(weak_tokens))
    nominal_secure = m6.search_space_log2(16, 32)
    nominal_weak = m6.search_space_log2(10, 11)
    biometric_bits = -np.log2(operating_fmr)
    brute_force = (
        m6.brute_force_estimate("128-bit token at 1e11 guesses/s", nominal_secure, 1e11),
        m6.brute_force_estimate("weak token at 10 guesses/s", nominal_weak, 10.0),
    )
    results["m6"] = {
        "synthetic_sample": True,
        "embedding_dim": int(embeddings.shape[1]),
        "quantised_marginal_entropy_bits": m6.quantised_embedding_entropy_bits(embeddings, 4),
        "nominal_embedding_entropy_bits": float(embeddings.shape[1] * 4),
        "participation_ratio_effective_dim": m6.participation_ratio(embeddings),
        "genuine_mean_distance": float(genuine.mean()),
        "impostor_mean_distance": float(impostor.mean()),
        "eer": curves.eer,
        "eer_threshold": curves.eer_threshold,
        "operating_point": {
            "target_fmr": target_fmr,
            "threshold": threshold,
            "fmr": operating_fmr,
            "fnmr": m6.fnmr_at(genuine, threshold),
        },
        "roc_curve": [
            {"fmr": float(fmr), "genuine_accept_rate": float(1.0 - fnmr)}
            for fmr, fnmr in zip(curves.fmr, curves.fnmr)
        ],
        "token_entropy_bits_secure": {"measured": secure_entropy, "nominal": nominal_secure},
        "token_entropy_bits_weak": {"measured": weak_entropy, "nominal": nominal_weak},
        "brute_force_expected_years": {
            estimate.label: estimate.expected_years for estimate in brute_force
        },
        "probability_success_1000_guesses": m6.success_probability(1000, biometric_bits),
    }

    reliability_input = inputs["reliability"]
    stages = tuple(m7.Stage(**stage) for stage in reliability_input["stages"])
    redundant_stages = tuple(
        m7.Stage(stage.name, stage.mtbf_h, stage.mttr_h, n=2, k=1)
        for stage in stages
    )
    buffer_hours = float(reliability_input["buffer_hours"])
    terminal_availability = stages[0].availability
    cloud_availability = m7.series_availability(stages[1:])
    def buffered_probability(hours: float) -> float:
        return float(terminal_availability * (
            cloud_availability + (1.0 - cloud_availability)
            * m7.outage_recovery_probability(stages[1:], hours)
        ))
    results["m7"] = {
        "single_unit_chain_availability": m7.series_availability(stages),
        "single_unit_annual_downtime_minutes": m7.annual_downtime_minutes(
            m7.series_availability(stages)
        ),
        "illustrative_two_unit_chain_availability": m7.series_availability(redundant_stages),
        "buffer_hours": buffer_hours,
        "buffered_sync_probability": buffered_probability(buffer_hours),
        "buffer_scenarios": [
            {"buffer_hours": float(hours), "sync_probability": buffered_probability(float(hours))}
            for hours in sorted(set(np.linspace(0, max(24.0, buffer_hours), 25).tolist() + [buffer_hours]))
        ],
    }
    return results


def main() -> None:
    raw = sys.stdin.buffer.read(64 * 1024 + 1)
    if len(raw) > 64 * 1024:
        raise ValueError("model input exceeds the 64 KiB limit")
    inputs = json.loads(raw)
    if not isinstance(inputs, dict):
        raise ValueError("model input must be an object")
    output = run_analysis(inputs)
    sys.stdout.write(json.dumps(output, allow_nan=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
