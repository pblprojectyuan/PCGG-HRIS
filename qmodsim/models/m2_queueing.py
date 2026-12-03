r"""Module 2 (model layer): M/M/c/K sizing of biometric terminals.

With ``a = lam_eff/mu`` and ``rho = lam_eff/(c mu)`` the unnormalised state weights are::

    w_n = a^n / n!                     0 <= n <= c
    w_n = a^c / c! * rho^(n-c)         c <  n <= K

``P_n = w_n / sum(w)`` (computed in log-space), ``P_0`` is the idle probability,
``P_drop = P_K`` (PASTA), ``L_q = sum_{n>c} (n-c) P_n`` and, by Little's law with the
*admitted* rate ``lam_acc = lam_eff (1 - P_K)``::

    W = L / lam_acc,   W_q = L_q / lam_acc,   W - W_q = 1/mu.

The effective offered rate includes FRR-induced retries: ``lam_eff = lam (1 + FRR)``.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Literal

import numpy as np
import pandas as pd
from scipy.special import gammaln, logsumexp

from ..common import FloatArray, require

RetryModel = Literal["first_order", "geometric"]


def effective_arrival_rate(lam: float, frr: float, retry_model: RetryModel = "first_order") -> float:
    """lam_eff = lam (1 + FRR) (spec) or lam / (1 - FRR) (unbounded geometric retries)."""
    require(lam > 0.0, "lam must be > 0")
    require(0.0 <= frr < 1.0, "FRR must be in [0, 1)")
    return lam * (1.0 + frr) if retry_model == "first_order" else lam / (1.0 - frr)


def mmck_state_probabilities(lam_eff: float, mu: float, c: int, K: int) -> FloatArray:
    """Stationary distribution (P_0..P_K) of M/M/c/K, O(K), numerically stable."""
    require(lam_eff > 0.0 and mu > 0.0, "rates must be > 0")
    require(c >= 1 and K >= c, "need c >= 1 and K >= c")
    a = lam_eff / mu
    n = np.arange(K + 1, dtype=np.float64)
    log_w = np.where(
        n <= c,
        n * np.log(a) - gammaln(n + 1.0),
        n * np.log(a) - gammaln(c + 1.0) - (n - c) * np.log(c),
    )
    probs = np.exp(log_w - logsumexp(log_w))
    assert np.isclose(probs.sum(), 1.0), "state probabilities must sum to 1"
    return probs.astype(np.float64)


def p0_closed_form(lam_eff: float, mu: float, c: int, K: int) -> float:
    """Textbook closed form of P_0 (used to cross-check the log-space solver)."""
    a = lam_eff / mu
    rho = a / c
    head = sum(float(np.exp(n * np.log(a) - gammaln(n + 1.0))) for n in range(c))
    tail_const = float(np.exp(c * np.log(a) - gammaln(c + 1.0)))
    geom = (K - c + 1.0) if np.isclose(rho, 1.0) else (1.0 - rho ** (K - c + 1)) / (1.0 - rho)
    return 1.0 / (head + tail_const * geom)


@dataclass(frozen=True)
class MMcKResult:
    """Performance measures; time unit = 1/rate unit (minutes by default)."""

    lam: float
    frr: float
    lam_eff: float
    mu: float
    c: int
    K: int
    rho: float
    p0: float
    p_drop: float
    L: float
    Lq: float
    lam_admitted: float
    W: float
    Wq: float
    utilisation: float

    def as_dict(self) -> dict[str, float]:
        return {k: float(v) for k, v in asdict(self).items()}


def mmck_metrics(
    lam: float,
    mu: float,
    c: int,
    K: int,
    frr: float = 0.0,
    retry_model: RetryModel = "first_order",
) -> MMcKResult:
    """Full M/M/c/K metric set (O(K))."""
    lam_eff = effective_arrival_rate(lam, frr, retry_model)
    probs = mmck_state_probabilities(lam_eff, mu, c, K)
    n = np.arange(K + 1, dtype=np.float64)
    L = float(np.dot(n, probs))
    Lq = float(np.dot(np.maximum(n - c, 0.0), probs))
    p_drop = float(probs[K])
    lam_acc = lam_eff * (1.0 - p_drop)
    W, Wq = L / lam_acc, Lq / lam_acc
    assert np.isclose(L, lam_acc * W), "Little's law L = lam_acc * W violated"
    assert np.isclose(W - Wq, 1.0 / mu, rtol=1e-6), "W - Wq must equal mean service time"
    assert 0.0 <= p_drop <= 1.0
    return MMcKResult(
        lam=lam, frr=frr, lam_eff=lam_eff, mu=mu, c=c, K=K, rho=lam_eff / (c * mu),
        p0=float(probs[0]), p_drop=p_drop, L=L, Lq=Lq, lam_admitted=lam_acc, W=W, Wq=Wq,
        utilisation=lam_acc / (c * mu),
    )


@dataclass(frozen=True)
class CapacityTarget:
    """Design constraints for the optimiser."""

    wq_max_min: float = 3.0
    p_drop_max: float = 0.01
    rho_max: float = 0.85
    c_max: int = 32
    K_max: int = 200
    cost_terminal: float = 85_000.0  # PHP per terminal (illustrative)
    cost_seat: float = 3_500.0       # PHP per lobby slot (illustrative)


@dataclass(frozen=True)
class OptimizationResult:
    best: MMcKResult | None
    table: pd.DataFrame


def optimize_capacity(
    lam: float,
    mu: float,
    frr: float = 0.0,
    target: CapacityTarget = CapacityTarget(),
    retry_model: RetryModel = "first_order",
) -> OptimizationResult:
    """Minimum-cost (c, K) with W_q <= target, P_drop <= p_drop_max and rho <= rho_max.

    For fixed c, P_drop decreases and W_q increases in K, so the smallest K meeting the
    drop constraint is also the best candidate for the wait constraint.
    Complexity O(c_max * K_max * K_max) worst case.
    """
    rows: list[dict[str, float | int | bool]] = []
    best: MMcKResult | None = None
    best_cost = np.inf
    lam_eff = effective_arrival_rate(lam, frr, retry_model)
    for c in range(1, target.c_max + 1):
        rho = lam_eff / (c * mu)
        row: dict[str, float | int | bool] = {"c": c, "rho": rho, "K": -1, "p_drop": np.nan,
                                              "Wq_min": np.nan, "cost_php": np.nan, "feasible": False}
        if rho > target.rho_max:
            rows.append(row)
            continue
        for K in range(c, target.K_max + 1):
            res = mmck_metrics(lam, mu, c, K, frr, retry_model)
            if res.p_drop <= target.p_drop_max:
                cost = c * target.cost_terminal + (K - c) * target.cost_seat
                ok = res.Wq <= target.wq_max_min
                row.update(K=K, p_drop=res.p_drop, Wq_min=res.Wq, cost_php=cost, feasible=ok)
                if ok and cost < best_cost:
                    best, best_cost = res, cost
                break
        rows.append(row)
    return OptimizationResult(best, pd.DataFrame(rows))


def sweep_terminals(lam: float, mu: float, frr: float, K: int, c_values: range) -> pd.DataFrame:
    """Wq / P_drop / rho for a range of terminal counts at fixed capacity K."""
    out = []
    for c in c_values:
        if c > K:
            continue
        r = mmck_metrics(lam, mu, c, K, frr)
        out.append({"c": c, "rho": r.rho, "Wq_min": r.Wq, "p_drop": r.p_drop, "p0": r.p0})
    return pd.DataFrame(out)
