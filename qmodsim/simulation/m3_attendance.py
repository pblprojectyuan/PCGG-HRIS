"""Module 3 (simulation layer): 30-day employee trajectories and payroll deductions."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..common import FloatArray, IntArray, require
from ..models.m3_markov import N_STATES, STATES, DeductionPolicy, validate_stochastic


def simulate_trajectories(
    p: FloatArray, n_employees: int, n_days: int, pi0: FloatArray, rng: np.random.Generator
) -> IntArray:
    """Vectorised DTMC simulation; returns int array (n_employees, n_days). O(E * D * S)."""
    validate_stochastic(p)
    require(n_employees >= 1 and n_days >= 1, "need at least one employee and one day")
    assert np.isclose(pi0.sum(), 1.0)
    cum_p = np.cumsum(p, axis=1)
    cum_p[:, -1] = 1.0
    traj = np.empty((n_employees, n_days), dtype=np.int64)
    traj[:, 0] = np.searchsorted(np.cumsum(pi0), rng.random(n_employees), side="right").clip(0, N_STATES - 1)
    for day in range(1, n_days):
        u = rng.random(n_employees)
        traj[:, day] = (u[:, None] >= cum_p[traj[:, day - 1]]).sum(axis=1).clip(0, N_STATES - 1)
    return traj


def _longest_run(traj: IntArray, state: int) -> IntArray:
    run = np.zeros(traj.shape[0], dtype=np.int64)
    best = np.zeros_like(run)
    for day in range(traj.shape[1]):
        hit = traj[:, day] == state
        run = np.where(hit, run + 1, 0)
        best = np.maximum(best, run)
    return best


def payroll_summary(
    traj: IntArray,
    policy: DeductionPolicy,
    monthly_salary: float = 25_000.0,
    habitual_threshold: int = 10,
    awol_drop_days: int = 30,
) -> pd.DataFrame:
    """Per-employee payroll metrics.

    ``deduction_coef`` is the fraction of monthly pay deducted (mean of d(state) over days).
    ``habitual_tardy`` flags >= ``habitual_threshold`` late arrivals (Grace + Tardy) in the
    period, mirroring the CSC "10 times a month" benchmark (confirm against the agency's
    current CSC issuances).
    """
    n_days = traj.shape[1]
    counts = np.stack([(traj == s).sum(axis=1) for s in range(N_STATES)], axis=1)
    deduction_days = counts @ policy.pay_vector()
    frame = pd.DataFrame(counts, columns=[f"days_{s}" for s in STATES])
    frame["deduction_days"] = deduction_days
    frame["deduction_coef"] = deduction_days / n_days
    frame["pay_deduction_php"] = frame["deduction_coef"] * monthly_salary
    frame["leave_credits_days"] = counts @ policy.leave_credit_vector()
    frame["late_incidents"] = counts[:, 1] + counts[:, 2]
    frame["habitual_tardy"] = frame["late_incidents"] >= habitual_threshold
    frame["longest_awol_run"] = _longest_run(traj, 5)
    frame["awol_drop_risk"] = frame["longest_awol_run"] >= awol_drop_days
    return frame


def empirical_state_frequencies(traj: IntArray) -> FloatArray:
    """Time-average occupation of each state across all employees and days."""
    return np.bincount(traj.ravel(), minlength=N_STATES) / traj.size
