r"""Module 1 (model layer): NHPP intensity and biometric service-time laws.

Arrival intensity (arrivals per minute, ``t`` in minutes since midnight)::

    lambda(t) = lambda_base + A * exp(-(t - t_cutoff)^2 / (2 sigma^2))

Integrated intensity (closed form, Phi = standard normal CDF)::

    Lambda(a, b) = lambda_base (b - a)
                   + A sigma sqrt(2 pi) [Phi((b - c)/sigma) - Phi((a - c)/sigma)]
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

import numpy as np
from scipy import stats

from ..common import FloatArray, require


@dataclass(frozen=True)
class NHPPParams:
    """Parameters of the morning-surge NHPP (default window 07:30-08:00)."""

    lam_base: float = 0.5
    amplitude: float = 20.0
    t_cutoff: float = 480.0
    sigma: float = 8.0
    t_start: float = 450.0
    t_end: float = 480.0

    def __post_init__(self) -> None:
        require(self.lam_base >= 0.0, "lam_base must be >= 0")
        require(self.amplitude >= 0.0, "amplitude must be >= 0")
        require(self.sigma > 0.0, "sigma must be > 0")
        require(self.t_end > self.t_start, "t_end must exceed t_start")

    @property
    def duration(self) -> float:
        return self.t_end - self.t_start

    @property
    def lam_max(self) -> float:
        """Global upper bound on lambda(t); used as the thinning envelope."""
        return self.lam_base + self.amplitude


def intensity(t: FloatArray | float, p: NHPPParams) -> FloatArray:
    """Evaluate lambda(t) (vectorised, O(n))."""
    tt = np.asarray(t, dtype=np.float64)
    return p.lam_base + p.amplitude * np.exp(-((tt - p.t_cutoff) ** 2) / (2.0 * p.sigma**2))


def integrated_intensity(a: FloatArray | float, b: FloatArray | float, p: NHPPParams) -> FloatArray:
    """Closed-form Lambda(a, b) = integral of lambda(t) over [a, b]."""
    aa = np.asarray(a, dtype=np.float64)
    bb = np.asarray(b, dtype=np.float64)
    gauss = (
        p.amplitude
        * p.sigma
        * np.sqrt(2.0 * np.pi)
        * (stats.norm.cdf((bb - p.t_cutoff) / p.sigma) - stats.norm.cdf((aa - p.t_cutoff) / p.sigma))
    )
    out = p.lam_base * (bb - aa) + gauss
    assert np.all(out >= -1e-12), "integrated intensity must be non-negative"
    return np.asarray(out, dtype=np.float64)


def expected_arrivals(p: NHPPParams) -> float:
    """E[N(t_start, t_end)] = Lambda(t_start, t_end)."""
    return float(integrated_intensity(p.t_start, p.t_end, p))


def peak_rate(p: NHPPParams) -> float:
    """Maximum of lambda(t) inside the observation window."""
    grid = np.linspace(p.t_start, p.t_end, 2001)
    return float(np.max(intensity(grid, p)))


def mean_rate(p: NHPPParams) -> float:
    """Window-average arrival rate Lambda / T."""
    return expected_arrivals(p) / p.duration


@dataclass(frozen=True)
class ServiceTimeModel:
    """Biometric verification time (seconds), moment-matched to (mean, cv)."""

    family: Literal["lognormal", "gamma"] = "lognormal"
    mean_s: float = 8.0
    cv: float = 0.6

    def __post_init__(self) -> None:
        require(self.mean_s > 0.0, "mean_s must be > 0")
        require(self.cv > 0.0, "cv must be > 0")
        require(self.family in ("lognormal", "gamma"), "unknown service-time family")

    @property
    def lognormal_params(self) -> tuple[float, float]:
        """(mu, sigma) of ln X with E[X]=mean_s and CV=cv."""
        sigma2 = float(np.log1p(self.cv**2))
        return float(np.log(self.mean_s) - 0.5 * sigma2), float(np.sqrt(sigma2))

    @property
    def gamma_params(self) -> tuple[float, float]:
        """(shape k, scale theta) with k = 1/cv^2, theta = mean*cv^2."""
        return 1.0 / self.cv**2, self.mean_s * self.cv**2

    @property
    def rate_per_min(self) -> float:
        """Service rate mu of a single terminal (verifications/minute)."""
        return 60.0 / self.mean_s

    def frozen(self) -> Any:
        """Frozen SciPy distribution (seconds) for pdf/cdf/KS tests."""
        if self.family == "lognormal":
            mu, sigma = self.lognormal_params
            return stats.lognorm(s=sigma, scale=float(np.exp(mu)))
        k, theta = self.gamma_params
        return stats.gamma(a=k, scale=theta)

    def sample_seconds(self, n: int, rng: np.random.Generator) -> FloatArray:
        """Draw n service times in seconds, O(n)."""
        require(n >= 0, "n must be >= 0")
        if self.family == "lognormal":
            mu, sigma = self.lognormal_params
            return rng.lognormal(mu, sigma, size=n).astype(np.float64)
        k, theta = self.gamma_params
        return rng.gamma(k, theta, size=n).astype(np.float64)
