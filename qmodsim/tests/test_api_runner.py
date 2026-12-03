from __future__ import annotations

import numpy as np

from qmodsim.api_runner import run_analysis
from qmodsim.models import m1_arrivals as m1, m2_queueing as m2
from qmodsim.simulation.m6_biometrics import pair_distances


def synthetic_inputs() -> dict:
    return {
        "seed": 20261124,
        "arrivals": {
            "lam_base": 0.5, "amplitude": 20.0, "t_cutoff": 480.0,
            "sigma": 8.0, "t_start": 450.0, "t_end": 480.0,
        },
        "service_time": {"family": "lognormal", "mean_s": 8.0, "cv": 0.6, "sample_size": 500},
        "queue": {"terminals": 4, "capacity": 12, "synthetic_frr": 0.03},
        "attendance": {
            "transition_matrix": [
                [0.80, 0.08, 0.05, 0.02, 0.04, 0.01],
                [0.55, 0.20, 0.15, 0.03, 0.05, 0.02],
                [0.40, 0.15, 0.30, 0.05, 0.07, 0.03],
                [0.55, 0.10, 0.15, 0.08, 0.10, 0.02],
                [0.30, 0.05, 0.03, 0.02, 0.58, 0.02],
                [0.20, 0.05, 0.10, 0.05, 0.10, 0.50],
            ],
            "modeled_employee_count": 60,
            "forecast_workdays": 240,
            "average_daily_pay_php": 1500.0,
            "deduction_policy": {
                "work_minutes_per_day": 480.0,
                "grace_waived": True,
                "mean_grace_minutes": 8.0,
                "mean_tardy_minutes": 30.0,
                "mean_undertime_minutes": 60.0,
                "awol_coefficient": 1.0,
            },
        },
        "inspection_game": {
            "gains": [0.0, 2500.0, 4500.0],
            "penalties": [0.0, 8000.0, 20000.0],
            "detection": [[0.0, 0.0, 0.0], [0.1, 0.92, 0.3], [0.05, 0.05, 0.45]],
            "control_costs": [0.0, 150.0, 1500.0],
        },
        "reliability": {
            "buffer_hours": 72.0,
            "stages": [
                {"name": "Synthetic terminal", "mtbf_h": 17520.0, "mttr_h": 8.0},
                {"name": "Synthetic network", "mtbf_h": 43800.0, "mttr_h": 4.0},
                {"name": "Synthetic API", "mtbf_h": 2000.0, "mttr_h": 0.5},
            ],
        },
    }


def test_runs_requested_models_from_supplied_synthetic_inputs():
    result = run_analysis(synthetic_inputs())

    assert set(result) == {"m1", "m2", "m3", "m4", "m5", "m6", "m7"}
    assert result["m1"]["expected_arrivals"] > 0
    assert result["m2"]["terminals"] == 4
    assert np.isclose(sum(result["m3"]["stationary_state_share"].values()), 1)
    stationary = np.array(list(result["m3"]["stationary_state_share"].values()))
    expected_lost_hours = (
        stationary @ np.array([0, 8, 30, 60, 480, 480]) / 60 * 60 * 240
    )
    expected_deduction = stationary @ np.array([0, 0, 30 / 480, 60 / 480, 0, 1])
    assert np.isclose(result["m3"]["expected_lost_man_hours"], expected_lost_hours)
    assert np.isclose(
        result["m3"]["projected_payroll_deductions_php"],
        expected_deduction * 60 * 240 * 1500,
    )
    assert np.isclose(sum(result["m5"]["synthetic_employee_strategy_mix"].values()), 1)
    assert np.isclose(sum(result["m5"]["synthetic_control_strategy_mix"].values()), 1)
    assert len(result["m4"]["scenarios"]) == 2
    assert all(0 <= scenario["rosi"] for scenario in result["m4"]["scenarios"])
    assert result["m6"]["synthetic_sample"] is True
    assert 0 <= result["m6"]["operating_point"]["fmr"] <= 1
    assert 0 <= result["m6"]["operating_point"]["fnmr"] <= 1
    assert len(result["m6"]["roc_curve"]) == 101
    assert 0 <= result["m7"]["single_unit_chain_availability"] <= 1


def test_runner_rejects_non_stochastic_database_backed_matrix():
    inputs = synthetic_inputs()
    inputs["attendance"]["transition_matrix"][0][0] = 4

    try:
        run_analysis(inputs)
    except AssertionError as error:
        assert "rows of P must sum to 1" in str(error)
    else:
        raise AssertionError("invalid transition matrix was accepted")


def test_synthetic_biometric_model_does_not_require_biometric_samples():
    inputs = synthetic_inputs()
    inputs["reliability"]["buffer_hours"] = 0
    result = run_analysis(inputs)
    assert result["m6"]["synthetic_sample"] is True
    assert np.isclose(result["m7"]["buffered_sync_probability"], result["m7"]["single_unit_chain_availability"])


def test_two_identity_impostor_sampling_is_bounded():
    samples = np.eye(4, dtype=np.float64)
    labels = np.array([0, 0, 1, 1])
    genuine, impostor = pair_distances(samples, labels, 1000, np.random.default_rng(7))
    assert genuine.size == 2
    assert impostor.size == 1000


def test_chart_curves_use_the_model_and_include_configured_scenarios():
    inputs = synthetic_inputs()
    result = run_analysis(inputs)
    arrival = result["m1"]["arrival_curve"]
    assert len(arrival) == 31
    assert arrival[0]["minute"] == 450
    assert arrival[-1]["minute"] == 480
    assert np.isclose(arrival[-1]["arrivals_per_minute"], m1.peak_rate(m1.NHPPParams(**inputs["arrivals"])))
    queue = next(item for item in result["m2"]["terminal_scenarios"] if item["terminals"] == 4)
    assert np.isclose(queue["mean_wait_minutes"], result["m2"]["mean_wait_minutes"])
    assert np.isclose(queue["blocking_probability"], result["m2"]["blocking_probability"])
    for item in result["m2"]["terminal_scenarios"]:
        expected = m2.mmck_metrics(result["m1"]["peak_rate_per_min"], result["m1"]["service_rate_per_min"],
                                   item["terminals"], inputs["queue"]["capacity"], inputs["queue"]["synthetic_frr"])
        assert np.isclose(item["mean_wait_minutes"], expected.Wq)
    buffer = result["m7"]["buffer_scenarios"]
    assert buffer[0]["buffer_hours"] == 0
    assert np.isclose(buffer[0]["sync_probability"], result["m7"]["single_unit_chain_availability"])
    assert np.isclose(buffer[-1]["sync_probability"], result["m7"]["buffered_sync_probability"])
    assert all(a["sync_probability"] <= b["sync_probability"] for a, b in zip(buffer, buffer[1:]))
