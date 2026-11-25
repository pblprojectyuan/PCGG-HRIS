r"""Module 5 (model layer): inspection game between Employee and Agency Security.

Employee (row, maximiser): Honest, Presentation Attack, DTR Tampering.
Agency   (column, minimiser): Standard 2D, IR Liveness, Dual-Custody + Surprise Audits.

For attack i against control j with detection probability ``d_ij``::

    U_E[i, j] = G_i (1 - d_ij) - P_i d_ij          (employee net gain / sanction)
    u_A[i, j] = -U_E[i, j] - c_j                   (penalties are transfers to the agency)

Because ``-u_A = U_E + c_j`` differs from ``U_E`` only by a column constant, which shifts
every employee row equally for any agency mixed strategy, the game is strategically
equivalent to the zero-sum game with matrix ``Z = U_E + c``. Both mixed-strategy Nash
equilibrium components are therefore obtained from a pair of linear programmes::

    agency:   min v  s.t.  Z sigma_A <= v 1,   1' sigma_A = 1,  sigma_A >= 0
    employee: max w  s.t.  Z' sigma_E >= w 1,  1' sigma_E = 1,  sigma_E >= 0
"""
from __future__ import annotations

from dataclasses import dataclass, replace

import numpy as np
import pandas as pd
from scipy.optimize import linprog

from ..common import FloatArray, require

EMPLOYEE_STRATEGIES: tuple[str, ...] = ("Honest", "Presentation Attack", "DTR Tampering")
AGENCY_STRATEGIES: tuple[str, ...] = ("Standard 2D", "IR Liveness", "Dual-Custody + Surprise Audits")


@dataclass(frozen=True)
class InspectionGameParams:
    """PHP per period per employee. Values are illustrative and must be calibrated."""

    gains: tuple[float, ...] = (0.0, 2500.0, 4500.0)
    penalties: tuple[float, ...] = (0.0, 8000.0, 20000.0)
    detection: tuple[tuple[float, ...], ...] = (
        (0.0, 0.0, 0.0),
        (0.10, 0.92, 0.30),  # presentation attack: IR liveness is the strong control
        (0.05, 0.05, 0.45),  # DTR tampering: only dual custody / audits help
    )
    control_costs: tuple[float, ...] = (0.0, 150.0, 1500.0)

    def __post_init__(self) -> None:
        require(len(self.gains) == len(self.penalties) == len(self.detection) == 3, "need 3 employee strategies")
        require(all(len(r) == 3 for r in self.detection) and len(self.control_costs) == 3, "need 3 agency strategies")
        require(all(0.0 <= d <= 1.0 for r in self.detection for d in r), "detection probabilities must be in [0, 1]")


def payoff_matrices(params: InspectionGameParams) -> tuple[FloatArray, FloatArray, FloatArray]:
    """Return (U_E, Z, c): employee utility, equivalent zero-sum matrix, control costs."""
    g = np.array(params.gains)[:, None]
    pen = np.array(params.penalties)[:, None]
    d = np.array(params.detection)
    cost = np.array(params.control_costs)
    u_e = g * (1.0 - d) - pen * d
    return u_e.astype(np.float64), (u_e + cost[None, :]).astype(np.float64), cost.astype(np.float64)


@dataclass(frozen=True)
class ZeroSumSolution:
    value: float
    row_strategy: FloatArray  # maximiser (employee)
    col_strategy: FloatArray  # minimiser (agency)


def solve_zero_sum(z: FloatArray) -> ZeroSumSolution:
    """Solve a zero-sum matrix game with two LPs (scipy.optimize.linprog / HiGHS)."""
    m, n = z.shape
    col = linprog(
        c=np.r_[np.zeros(n), 1.0],
        A_ub=np.hstack([z, -np.ones((m, 1))]), b_ub=np.zeros(m),
        A_eq=np.r_[np.ones(n), 0.0][None, :], b_eq=[1.0],
        bounds=[(0.0, None)] * n + [(None, None)], method="highs",
    )
    row = linprog(
        c=np.r_[np.zeros(m), -1.0],
        A_ub=np.hstack([-z.T, np.ones((n, 1))]), b_ub=np.zeros(n),
        A_eq=np.r_[np.ones(m), 0.0][None, :], b_eq=[1.0],
        bounds=[(0.0, None)] * m + [(None, None)], method="highs",
    )
    assert col.success and row.success, "linprog failed"
    sigma_a = np.clip(col.x[:n], 0.0, None)
    sigma_e = np.clip(row.x[:m], 0.0, None)
    sigma_a, sigma_e = sigma_a / sigma_a.sum(), sigma_e / sigma_e.sum()
    assert np.isclose(col.x[-1], row.x[-1], atol=1e-6), "minimax theorem violated"
    return ZeroSumSolution(float(col.x[-1]), sigma_e, sigma_a)


@dataclass(frozen=True)
class GameSolution:
    params: InspectionGameParams
    u_e: FloatArray
    z: FloatArray
    sigma_e: FloatArray
    sigma_a: FloatArray
    value: float                  # agency expected loss = employee utility + control cost
    employee_utility: float
    agency_control_cost: float
    max_deviation_gain: float     # Nash check: best pure deviation gain (<= ~0)
    fraud_prevalence: float       # probability the employee attacks (rows 1..2)


def solve_inspection_game(params: InspectionGameParams = InspectionGameParams()) -> GameSolution:
    """Mixed-strategy Nash equilibrium (sigma_E*, sigma_A*) and equilibrium verification."""
    u_e, z, cost = payoff_matrices(params)
    sol = solve_zero_sum(z)
    emp_pure = z @ sol.col_strategy      # employee payoff of each pure row vs sigma_A*
    agy_pure = sol.row_strategy @ z      # agency loss of each pure column vs sigma_E*
    gain_e = float(emp_pure.max() - sol.row_strategy @ emp_pure)
    gain_a = float(sol.row_strategy @ z @ sol.col_strategy - agy_pure.min())
    max_dev = max(gain_e, gain_a)
    assert max_dev < 1e-6, "not an equilibrium"
    return GameSolution(
        params, u_e, z, sol.row_strategy, sol.col_strategy, sol.value,
        float(sol.row_strategy @ u_e @ sol.col_strategy), float(sol.col_strategy @ cost),
        max_dev, float(sol.row_strategy[1:].sum()),
    )


def sweep_detection(
    params: InspectionGameParams, attack: int, control: int, values: np.ndarray
) -> pd.DataFrame:
    """Equilibrium sensitivity to one detection probability d[attack][control]."""
    rows = []
    for v in values:
        det = [list(r) for r in params.detection]
        det[attack][control] = float(v)
        sol = solve_inspection_game(replace(params, detection=tuple(tuple(r) for r in det)))
        rows.append({"detection": float(v), "agency_loss": sol.value, "fraud_prevalence": sol.fraud_prevalence,
                     **{f"agency_{i}": s for i, s in enumerate(sol.sigma_a)},
                     **{f"employee_{i}": s for i, s in enumerate(sol.sigma_e)}})
    return pd.DataFrame(rows)
