r"""Module 4 (model layer): FAIR risk distributions and loss statistics.

    TEF ~ Beta-PERT(min, mode, max)       alpha = 1 + 4 (mode-min)/(max-min),
                                          beta  = 1 + 4 (max-mode)/(max-min)
    LEF = TEF * V                          (V = vulnerability, probability a threat succeeds)
    N | LEF ~ Poisson(LEF)                 loss events per year
    LM ~ Lognormal(mu, sigma)              PHP per event
    Annual loss = sum_{i=1..N} LM_i,    ALE = E[Annual loss] = E[TEF] V E[LM]  (Wald)
    ROSI = (ALE_before - ALE_after - cost) / cost
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from ..common import FloatArray, require


@dataclass(frozen=True)
class BetaPERT:
    minimum: float
    mode: float
    maximum: float
    lam: float = 4.0

    def __post_init__(self) -> None:
        require(self.minimum <= self.mode <= self.maximum and self.minimum < self.maximum,
                "need min <= mode <= max and min < max")

    @property
    def alpha(self) -> float:
        return 1.0 + self.lam * (self.mode - self.minimum) / (self.maximum - self.minimum)

    @property
    def beta(self) -> float:
        return 1.0 + self.lam * (self.maximum - self.mode) / (self.maximum - self.minimum)

    @property
    def mean(self) -> float:
        return (self.minimum + self.lam * self.mode + self.maximum) / (self.lam + 2.0)

    def sample(self, n: int, rng: np.random.Generator) -> FloatArray:
        return (self.minimum + (self.maximum - self.minimum) * rng.beta(self.alpha, self.beta, n)).astype(np.float64)


@dataclass(frozen=True)
class LognormalLoss:
    mu: float
    sigma: float

    def __post_init__(self) -> None:
        require(self.sigma > 0.0, "sigma must be > 0")

    @property
    def mean(self) -> float:
        return float(np.exp(self.mu + 0.5 * self.sigma**2))

    @property
    def median(self) -> float:
        return float(np.exp(self.mu))

    def sample(self, n: int, rng: np.random.Generator) -> FloatArray:
        return rng.lognormal(self.mu, self.sigma, n).astype(np.float64)


@dataclass(frozen=True)
class RiskScenario:
    name: str
    tef: BetaPERT
    loss: LognormalLoss
    vulnerability: float = 1.0
    control_cost_php: float = 0.0
    control_effectiveness: float = 0.0  # fraction of loss events prevented

    def __post_init__(self) -> None:
        require(0.0 < self.vulnerability <= 1.0, "vulnerability must be in (0, 1]")
        require(0.0 <= self.control_effectiveness < 1.0, "effectiveness must be in [0, 1)")

    @property
    def analytic_ale(self) -> float:
        return self.tef.mean * self.vulnerability * self.loss.mean


def payroll_tampering_scenario() -> RiskScenario:
    """Spec parameters: TEF ~ PERT(1,3,12), LM ~ LN(12.2, 1.1). Control cost is illustrative."""
    return RiskScenario(
        "Payroll / DTR tampering", BetaPERT(1, 3, 12), LognormalLoss(12.2, 1.1),
        control_cost_php=350_000.0, control_effectiveness=0.55,
    )


def dpa_breach_scenario() -> RiskScenario:
    """RA 10173 breach; frequency/magnitude are ILLUSTRATIVE and must be calibrated."""
    return RiskScenario(
        "RA 10173 biometric data breach", BetaPERT(0.3, 1.0, 4.0), LognormalLoss(13.2, 1.2),
        control_cost_php=450_000.0, control_effectiveness=0.60,
    )


@dataclass(frozen=True)
class LossSummary:
    ale: float
    std: float
    ale_ci95: tuple[float, float]
    median: float
    var95: float
    cvar95: float
    p99: float
    max: float
    prob_no_loss: float


def summarize_losses(losses: FloatArray) -> LossSummary:
    """ALE, dispersion and tail statistics of simulated annual losses, O(n log n)."""
    require(losses.size >= 2, "need at least two samples")
    mean = float(losses.mean())
    se = float(losses.std(ddof=1) / np.sqrt(losses.size))
    var95 = float(np.percentile(losses, 95))
    tail = losses[losses >= var95]
    return LossSummary(
        ale=mean, std=float(losses.std(ddof=1)), ale_ci95=(mean - 1.96 * se, mean + 1.96 * se),
        median=float(np.median(losses)), var95=var95, cvar95=float(tail.mean()),
        p99=float(np.percentile(losses, 99)), max=float(losses.max()),
        prob_no_loss=float(np.mean(losses == 0.0)),
    )


def loss_exceedance_curve(losses: FloatArray, n_points: int = 400) -> tuple[FloatArray, FloatArray]:
    """LEC: (x, P(annual loss > x)) on a log-spaced grid, O(n log n)."""
    positive = losses[losses > 0.0]
    require(positive.size > 0, "no positive losses")
    xs = np.geomspace(positive.min(), positive.max(), n_points)
    sorted_losses = np.sort(losses)
    exceed = 1.0 - np.searchsorted(sorted_losses, xs, side="right") / losses.size
    return xs.astype(np.float64), exceed.astype(np.float64)


def rosi(ale_before: float, ale_after: float, cost: float) -> float:
    """Return on Security Investment = (risk reduction - cost) / cost."""
    require(cost > 0.0, "control cost must be > 0")
    return (ale_before - ale_after - cost) / cost
