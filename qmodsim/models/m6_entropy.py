r"""Module 6 (model layer): information entropy, FMR/FNMR and brute-force complexity.

    H(X) = -sum_x p(x) log2 p(x)                              (bits)
    FMR(theta)  = P(d_impostor <= theta)   FNMR(theta) = P(d_genuine > theta)
    |S| = |Sigma|^L,  E[T] = |S| / (2 R)   (R = guesses/second, uniform secret)
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from ..common import FloatArray, IntArray, require

SECONDS_PER_YEAR = 365.25 * 24 * 3600


def shannon_entropy_bits(probs: FloatArray) -> float:
    """H(X) in bits for a probability vector (0 log 0 := 0)."""
    p = np.asarray(probs, dtype=np.float64)
    assert np.all(p >= 0.0) and np.isclose(p.sum(), 1.0), "probs must be a distribution"
    nz = p[p > 0.0]
    return float(-(nz * np.log2(nz)).sum())


def plugin_entropy_bits(samples: IntArray, miller_madow: bool = True) -> float:
    """Empirical entropy of a discrete sample, with optional Miller-Madow bias correction."""
    n = samples.size
    require(n > 0, "empty sample")
    counts = np.bincount(samples.astype(np.int64))
    counts = counts[counts > 0]
    h = shannon_entropy_bits(counts / n)
    if miller_madow:
        h += (counts.size - 1) / (2.0 * n * math.log(2.0))
    return h


def positional_entropy_bits(codes: IntArray, miller_madow: bool = True) -> float:
    """Sum of per-position entropies of an (n_tokens, L) code matrix (upper bound on H(token))."""
    require(codes.ndim == 2, "codes must be 2-D")
    return float(sum(plugin_entropy_bits(codes[:, j], miller_madow) for j in range(codes.shape[1])))


def tokens_to_codes(tokens: list[str]) -> IntArray:
    """Convert equal-length ASCII tokens to an (n, L) uint8-valued code matrix."""
    length = len(tokens[0])
    require(all(len(t) == length for t in tokens), "tokens must have equal length")
    raw = np.frombuffer("".join(tokens).encode("ascii"), dtype=np.uint8)
    return raw.reshape(len(tokens), length).astype(np.int64)


def quantised_embedding_entropy_bits(embeddings: FloatArray, bits_per_dim: int = 4) -> float:
    """Sum of marginal entropies after uniform per-dimension quantisation (2^b bins)."""
    require(1 <= bits_per_dim <= 8, "bits_per_dim must be in [1, 8]")
    bins = 2**bits_per_dim
    lo, hi = np.percentile(embeddings, [0.5, 99.5], axis=0)
    scaled = np.clip((embeddings - lo) / np.maximum(hi - lo, 1e-12), 0.0, 1.0 - 1e-12)
    codes = (scaled * bins).astype(np.int64)
    return positional_entropy_bits(codes)


def participation_ratio(embeddings: FloatArray) -> float:
    """Effective dimensionality (sum lambda)^2 / sum lambda^2 of the covariance spectrum."""
    eig = np.clip(np.linalg.eigvalsh(np.cov(embeddings, rowvar=False)), 0.0, None)
    return float(eig.sum() ** 2 / np.square(eig).sum())


@dataclass(frozen=True)
class ErrorCurves:
    thetas: FloatArray
    fmr: FloatArray
    fnmr: FloatArray

    @property
    def eer_index(self) -> int:
        return int(np.argmin(np.abs(self.fmr - self.fnmr)))

    @property
    def eer(self) -> float:
        i = self.eer_index
        return float(0.5 * (self.fmr[i] + self.fnmr[i]))

    @property
    def eer_threshold(self) -> float:
        return float(self.thetas[self.eer_index])


def error_curves(genuine: FloatArray, impostor: FloatArray, thetas: FloatArray) -> ErrorCurves:
    """FMR/FNMR over Euclidean thresholds, O((n+m) log(n+m) + |thetas| log n)."""
    require(genuine.size > 0 and impostor.size > 0, "need genuine and impostor scores")
    g, i = np.sort(genuine), np.sort(impostor)
    fmr = np.searchsorted(i, thetas, side="right") / i.size
    fnmr = 1.0 - np.searchsorted(g, thetas, side="right") / g.size
    assert np.all(np.diff(fmr) >= -1e-12) and np.all(np.diff(fnmr) <= 1e-12), "FMR must rise, FNMR fall"
    return ErrorCurves(thetas.astype(np.float64), fmr.astype(np.float64), fnmr.astype(np.float64))


def threshold_for_fmr(impostor: FloatArray, target_fmr: float) -> float:
    """Largest theta whose empirical FMR does not exceed target_fmr."""
    require(0.0 < target_fmr < 1.0, "target FMR must be in (0, 1)")
    return float(np.quantile(impostor, target_fmr))


def fnmr_at(genuine: FloatArray, theta: float) -> float:
    return float(np.mean(genuine > theta))


def fmr_at(impostor: FloatArray, theta: float) -> float:
    return float(np.mean(impostor <= theta))


@dataclass(frozen=True)
class BruteForceEstimate:
    label: str
    log2_space: float
    guess_rate_per_s: float
    expected_seconds_log10: float

    @property
    def expected_years(self) -> float:
        return float(10.0 ** (self.expected_seconds_log10 - math.log10(SECONDS_PER_YEAR)))


def search_space_log2(alphabet_size: int, length: int) -> float:
    """log2 |S| for |S| = |Sigma|^L."""
    require(alphabet_size >= 2 and length >= 1, "need |Sigma| >= 2 and L >= 1")
    return length * math.log2(alphabet_size)


def brute_force_estimate(label: str, log2_space: float, guess_rate_per_s: float) -> BruteForceEstimate:
    """Expected time to hit a uniform secret: E[T] = |S| / (2 R) (log-domain, overflow-safe)."""
    require(guess_rate_per_s > 0.0, "guess rate must be > 0")
    log10_t = log2_space * math.log10(2.0) - math.log10(2.0 * guess_rate_per_s)
    return BruteForceEstimate(label, log2_space, guess_rate_per_s, log10_t)


def success_probability(n_guesses: float, log2_space: float) -> float:
    """P(secret found within n guesses) = 1 - (1 - 1/|S|)^n, via expm1."""
    return float(-math.expm1(-n_guesses * 2.0**-log2_space))
