"""Module 1 (simulation layer): NHPP sampling by Lewis-Shedler thinning."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from ..common import FloatArray, IntArray, require
from ..models.m1_arrivals import NHPPParams, expected_arrivals, integrated_intensity, intensity


def simulate_nhpp(p: NHPPParams, rng: np.random.Generator) -> FloatArray:
    """One NHPP realisation on [t_start, t_end] via thinning, O(lam_max*T log).

    Candidates ~ HPP(lam_max); each is kept with probability lambda(t)/lam_max.
    """
    n_candidates = int(rng.poisson(p.lam_max * p.duration))
    candidates = rng.uniform(p.t_start, p.t_end, size=n_candidates)
    keep = rng.random(n_candidates) < intensity(candidates, p) / p.lam_max
    arrivals = np.sort(candidates[keep])
    assert arrivals.size == 0 or (arrivals[0] >= p.t_start and arrivals[-1] <= p.t_end)
    return arrivals


def homogeneous_poisson(rate: float, t0: float, t1: float, rng: np.random.Generator) -> FloatArray:
    """Homogeneous Poisson arrivals on [t0, t1] (used to validate M/M/c/K)."""
    require(rate > 0.0 and t1 > t0, "rate must be > 0 and t1 > t0")
    n = int(rng.poisson(rate * (t1 - t0)))
    return np.sort(rng.uniform(t0, t1, size=n))


@dataclass(frozen=True)
class ArrivalSimulation:
    params: NHPPParams
    arrivals: list[FloatArray]
    counts: IntArray
    bin_edges: FloatArray
    empirical_rate: FloatArray
    analytic_rate: FloatArray
    expected_count: float

    @property
    def dispersion_index(self) -> float:
        """Var/Mean of counts; equals 1 for a Poisson count."""
        return float(np.var(self.counts, ddof=1) / np.mean(self.counts))

    @property
    def rmse_rate(self) -> float:
        return float(np.sqrt(np.mean((self.empirical_rate - self.analytic_rate) ** 2)))


def simulate_arrivals(
    p: NHPPParams, n_rep: int, rng: np.random.Generator, bin_width: float = 1.0
) -> ArrivalSimulation:
    """Run n_rep NHPP replications and estimate lambda(t) on a bin grid."""
    require(n_rep >= 2, "n_rep must be >= 2")
    require(bin_width > 0.0, "bin_width must be > 0")
    arrivals = [simulate_nhpp(p, rng) for _ in range(n_rep)]
    counts = np.array([a.size for a in arrivals], dtype=np.int64)
    edges = np.arange(p.t_start, p.t_end + 1e-9, bin_width, dtype=np.float64)
    pooled = np.concatenate(arrivals) if arrivals else np.empty(0)
    hist, _ = np.histogram(pooled, bins=edges)
    empirical = hist / (n_rep * bin_width)
    analytic = integrated_intensity(edges[:-1], edges[1:], p) / bin_width
    return ArrivalSimulation(p, arrivals, counts, edges, empirical, analytic, expected_arrivals(p))
