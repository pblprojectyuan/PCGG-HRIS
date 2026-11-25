r"""Module 7 (model layer): reliability block diagram of the attendance sync pipeline.

    Terminal HW -> LAN/Edge Gateway -> Push API Daemon -> Cloud Web Server -> PostgreSQL

Per unit: ``r(t) = exp(-t/MTBF)``, ``A = MTBF/(MTBF+MTTR)``, point availability
``A(t) = A + (1-A) exp(-(1/MTBF + 1/MTTR) t)``. A stage of ``n`` identical units needing ``k``
working is ``P(Bin(n, p) >= k)``. The series pipeline multiplies stage probabilities.

Offline buffering: the terminal stores events in local SQLite and retries. An event captured at
time ``t`` is committed if the terminal is up and either the cloud path is up or its outage ends
within the buffer retention ``tau``::

    R_sync(t) = A_T(t) * [A_C(t) + (1 - A_C(t)) * P_recover(tau)]
    P_recover(tau) = sum_i (lam_i / Lam) (1 - exp(-tau / MTTR_i))      (outage-cause mixture)
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import pandas as pd
from scipy.stats import binom

from ..common import FloatArray, require


def inherent_availability(mtbf_h: float, mttr_h: float) -> float:
    """A = MTBF / (MTBF + MTTR)."""
    require(mtbf_h > 0.0 and mttr_h >= 0.0, "need MTBF > 0 and MTTR >= 0")
    return mtbf_h / (mtbf_h + mttr_h)


@dataclass(frozen=True)
class Stage:
    """k-of-n stage of identical units (n = k = 1 is a plain series block)."""

    name: str
    mtbf_h: float
    mttr_h: float
    n: int = 1
    k: int = 1

    def __post_init__(self) -> None:
        require(1 <= self.k <= self.n, "need 1 <= k <= n")
        require(self.mtbf_h > 0.0 and self.mttr_h > 0.0, "MTBF and MTTR must be > 0")

    def _k_of_n(self, p: FloatArray | float) -> FloatArray:
        return np.asarray(binom.sf(self.k - 1, self.n, p), dtype=np.float64)

    @property
    def unit_availability(self) -> float:
        return inherent_availability(self.mtbf_h, self.mttr_h)

    @property
    def availability(self) -> float:
        return float(self._k_of_n(self.unit_availability))

    def reliability(self, t_h: FloatArray | float) -> FloatArray:
        """No-repair mission reliability."""
        return self._k_of_n(np.exp(-np.asarray(t_h, dtype=np.float64) / self.mtbf_h))

    def point_availability(self, t_h: FloatArray | float) -> FloatArray:
        lam, mu = 1.0 / self.mtbf_h, 1.0 / self.mttr_h
        a = self.unit_availability
        return self._k_of_n(a + (1.0 - a) * np.exp(-(lam + mu) * np.asarray(t_h, dtype=np.float64)))

    @property
    def outage_mttr_h(self) -> float:
        """Approximate stage outage duration: MTTR / (n - k + 1) for independent repair."""
        return self.mttr_h / (self.n - self.k + 1)

    @property
    def outage_rate_per_h(self) -> float:
        """Equivalent two-state failure rate from A = 1 / (1 + lam * MTTR_eq)."""
        a = self.availability
        return (1.0 - a) / (a * self.outage_mttr_h)


def baseline_pipeline() -> tuple[Stage, ...]:
    """Single-string design (hours; illustrative vendor/field figures)."""
    return (
        Stage("Terminal HW", 17_520.0, 8.0),
        Stage("LAN / Edge Gateway", 43_800.0, 4.0),
        Stage("Push API Daemon", 2_000.0, 0.5),
        Stage("Cloud Web Server", 8_760.0, 1.0),
        Stage("PostgreSQL Master DB", 26_280.0, 2.0),
    )


def hardened_pipeline() -> tuple[Stage, ...]:
    """1-of-2 redundancy at every stage (spare terminal, dual WAN, 2 workers, HA web, replica)."""
    return tuple(Stage(s.name, s.mtbf_h, s.mttr_h, n=2, k=1) for s in baseline_pipeline())


def series_reliability(stages: tuple[Stage, ...], t_h: FloatArray | float) -> FloatArray:
    """R_series(t) = prod_i R_i(t) (no repair)."""
    out = np.ones_like(np.asarray(t_h, dtype=np.float64))
    for s in stages:
        out = out * s.reliability(t_h)
    return out


def series_availability(stages: tuple[Stage, ...]) -> float:
    """Steady-state availability of the series chain, prod_i A_i."""
    return float(np.prod([s.availability for s in stages]))


def series_point_availability(stages: tuple[Stage, ...], t_h: FloatArray | float) -> FloatArray:
    out = np.ones_like(np.asarray(t_h, dtype=np.float64))
    for s in stages:
        out = out * s.point_availability(t_h)
    return out


def outage_recovery_probability(cloud_stages: tuple[Stage, ...], buffer_h: float) -> float:
    """P(outage ends within buffer_h): mixture over the failing stage."""
    require(buffer_h >= 0.0, "buffer_h must be >= 0")
    rates = np.array([s.outage_rate_per_h for s in cloud_stages])
    mttrs = np.array([s.outage_mttr_h for s in cloud_stages])
    weights = rates / rates.sum()
    return float(np.sum(weights * (1.0 - np.exp(-buffer_h / mttrs))))


def sync_reliability(
    stages: tuple[Stage, ...], t_h: FloatArray | float, buffer_h: float
) -> FloatArray:
    """R_sync(t) with offline buffering (stage 0 = terminal, rest = cloud path)."""
    terminal, cloud = stages[0], stages[1:]
    a_t = terminal.point_availability(t_h)
    a_c = series_point_availability(cloud, t_h)
    p_rec = outage_recovery_probability(cloud, buffer_h)
    r = a_t * (a_c + (1.0 - a_c) * p_rec)
    assert np.all((r >= 0.0) & (r <= 1.0 + 1e-12))
    return np.asarray(r, dtype=np.float64)


def annual_downtime_minutes(availability: float) -> float:
    return (1.0 - availability) * 365.0 * 24.0 * 60.0


def reliability_table(
    stages: tuple[Stage, ...], buffer_h: float, t_grid_h: FloatArray
) -> pd.DataFrame:
    """R_series(t), A_series(t) and R_sync(t) over a time grid."""
    return pd.DataFrame(
        {
            "t_h": t_grid_h,
            "R_series_no_repair": series_reliability(stages, t_grid_h),
            "A_series_point": series_point_availability(stages, t_grid_h),
            "R_sync_buffered": sync_reliability(stages, t_grid_h, buffer_h),
        }
    )


def mttf_series_h(stages: tuple[Stage, ...]) -> float:
    """MTTF of the no-repair series chain of single units: 1 / sum(1/MTBF)."""
    require(all(s.n == 1 for s in stages), "closed form only for n = 1 stages")
    return 1.0 / math.fsum(1.0 / s.mtbf_h for s in stages)
