r"""Module 3 (model layer): DTMC attendance dynamics.

State space (one state per working day)::

    S0 On-Time | S1 Grace Period | S2 Tardy | S3 Under-Time | S4 Leave | S5 AWOL

``P`` is row-stochastic, the stationary law solves ``pi P = pi`` with ``sum(pi) = 1`` and
the payroll deduction coefficient is ``kappa = (1/n) sum_t E[d(S_t)]`` where ``d`` is the
fraction of one day's pay deducted in each state.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from ..common import FloatArray, require

STATES: tuple[str, ...] = ("On-Time", "Grace Period", "Tardy", "Under-Time", "Leave", "AWOL")
N_STATES = len(STATES)


def default_transition_matrix() -> FloatArray:
    """Illustrative day-to-day transition matrix (calibrate from DTR logs in production)."""
    p = np.array(
        [
            [0.80, 0.08, 0.05, 0.02, 0.04, 0.01],
            [0.55, 0.20, 0.15, 0.03, 0.05, 0.02],
            [0.40, 0.15, 0.30, 0.05, 0.07, 0.03],
            [0.55, 0.10, 0.15, 0.08, 0.10, 0.02],
            [0.30, 0.05, 0.03, 0.02, 0.58, 0.02],
            [0.20, 0.05, 0.10, 0.05, 0.10, 0.50],
        ],
        dtype=np.float64,
    )
    validate_stochastic(p)
    return p


def validate_stochastic(p: FloatArray, tol: float = 1e-9) -> None:
    """Assert P is square, non-negative and row-stochastic."""
    assert p.ndim == 2 and p.shape[0] == p.shape[1], "P must be square"
    assert np.all(p >= -tol), "P must be non-negative"
    assert np.allclose(p.sum(axis=1), 1.0, atol=tol), "rows of P must sum to 1"


def is_ergodic(p: FloatArray) -> bool:
    """Irreducible (positive (I+P)^(n-1)) and aperiodic (a self-loop exists)."""
    n = p.shape[0]
    reach = np.linalg.matrix_power(np.eye(n) + p, n - 1)
    return bool(np.all(reach > 0.0) and np.any(np.diag(p) > 0.0))


def stationary_distribution(p: FloatArray) -> FloatArray:
    """pi = pi P via the left Perron eigenvector, O(n^3)."""
    validate_stochastic(p)
    w, v = np.linalg.eig(p.T)
    pi = np.real(v[:, int(np.argmin(np.abs(w - 1.0)))])
    pi = np.clip(pi / pi.sum(), 0.0, None)
    pi /= pi.sum()
    assert np.allclose(pi @ p, pi, atol=1e-9), "pi P = pi violated"
    return pi.astype(np.float64)


def stationary_linear_solve(p: FloatArray) -> FloatArray:
    """Independent check: solve (P^T - I) pi = 0 with a normalisation row."""
    n = p.shape[0]
    a = p.T - np.eye(n)
    a[-1, :] = 1.0
    b = np.zeros(n)
    b[-1] = 1.0
    return np.linalg.solve(a, b).astype(np.float64)


def mean_recurrence_times(pi: FloatArray) -> FloatArray:
    """Kac's lemma: expected return time to state i is 1 / pi_i (days)."""
    return 1.0 / pi


def relaxation_time(p: FloatArray) -> float:
    """1 / (1 - SLEM): days for the chain to forget its initial state."""
    mags = np.sort(np.abs(np.linalg.eigvals(p)))[::-1]
    return float(1.0 / (1.0 - mags[1]))


@dataclass(frozen=True)
class DeductionPolicy:
    """Per-state fraction of a day's pay deducted (CSC-style minute-to-day conversion).

    A day is 480 working minutes, so ``m`` minutes of tardiness/undertime equal ``m/480``
    of a day. Approved leave is charged to leave credits, not to pay. All values are
    configurable policy assumptions, not statutory constants.
    """

    work_minutes_per_day: float = 480.0
    grace_waived: bool = True
    mean_grace_minutes: float = 8.0
    mean_tardy_minutes: float = 30.0
    mean_undertime_minutes: float = 60.0
    awol_coefficient: float = 1.0

    def pay_vector(self) -> FloatArray:
        m = self.work_minutes_per_day
        grace = 0.0 if self.grace_waived else self.mean_grace_minutes / m
        return np.array(
            [0.0, grace, self.mean_tardy_minutes / m, self.mean_undertime_minutes / m, 0.0, self.awol_coefficient]
        )

    @staticmethod
    def leave_credit_vector() -> FloatArray:
        return np.array([0.0, 0.0, 0.0, 0.0, 1.0, 0.0])


def expected_coefficient_stationary(pi: FloatArray, d: FloatArray) -> float:
    """Long-run per-day deduction coefficient pi . d."""
    return float(pi @ d)


def expected_coefficient_finite(p: FloatArray, pi0: FloatArray, d: FloatArray, n_days: int) -> float:
    """(1/n) sum_{t=0}^{n-1} (pi0 P^t) . d, exact for a finite horizon."""
    require(n_days >= 1, "n_days must be >= 1")
    v, total = pi0.copy(), 0.0
    for _ in range(n_days):
        total += float(v @ d)
        v = v @ p
    return total / n_days


def estimate_transition_matrix(sequences: list[list[int]], alpha: float = 1.0) -> FloatArray:
    """Laplace-smoothed MLE of P from observed daily state sequences, O(total days)."""
    counts = np.full((N_STATES, N_STATES), alpha, dtype=np.float64)
    for seq in sequences:
        for a, b in zip(seq[:-1], seq[1:]):
            counts[a, b] += 1.0
    p = counts / counts.sum(axis=1, keepdims=True)
    validate_stochastic(p)
    return p
