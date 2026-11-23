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
from .models import m5_game as m5
from .models import m7_reliability as m7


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
