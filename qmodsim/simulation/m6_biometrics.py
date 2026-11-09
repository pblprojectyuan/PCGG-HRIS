"""Module 6 (simulation layer): synthetic face embeddings and session tokens.

Synthetic data only: no real biometric templates are generated, stored or required.
"""
from __future__ import annotations

import secrets
from dataclasses import dataclass

import numpy as np

from ..common import FloatArray, IntArray, require


@dataclass(frozen=True)
class EmbeddingModel:
    """L2-normalised d-dim embeddings with population-level correlation and per-sample noise.

    center_i = sqrt(rho) g + sqrt(1-rho) z_i  (g shared => impostor look-alike effect)
    x = normalise(center_i + n),  ||n|| ~ Lognormal(mean=noise_norm, cv=noise_cv)
    """

    dim: int = 128
    n_identities: int = 300
    samples_per_identity: int = 10
    population_corr: float = 0.20
    noise_norm: float = 0.80
    noise_cv: float = 0.30


def generate_embeddings(model: EmbeddingModel, rng: np.random.Generator) -> tuple[FloatArray, IntArray]:
    """Return (embeddings [N, d], identity labels [N])."""
    require(0.0 <= model.population_corr < 1.0, "population_corr must be in [0, 1)")
    shared = rng.standard_normal(model.dim)
    shared /= np.linalg.norm(shared)
    own = rng.standard_normal((model.n_identities, model.dim))
    own /= np.linalg.norm(own, axis=1, keepdims=True)
    centers = np.sqrt(model.population_corr) * shared + np.sqrt(1.0 - model.population_corr) * own
    labels = np.repeat(np.arange(model.n_identities), model.samples_per_identity)
    direction = rng.standard_normal((labels.size, model.dim))
    direction /= np.linalg.norm(direction, axis=1, keepdims=True)
    sigma = float(np.sqrt(np.log1p(model.noise_cv**2)))
    norms = rng.lognormal(np.log(model.noise_norm) - 0.5 * sigma**2, sigma, labels.size)
    x = centers[labels] + direction * norms[:, None]
    x /= np.linalg.norm(x, axis=1, keepdims=True)
    return x.astype(np.float64), labels.astype(np.int64)


def pair_distances(
    emb: FloatArray, labels: IntArray, n_impostor: int, rng: np.random.Generator
) -> tuple[FloatArray, FloatArray]:
    """Euclidean distances for all genuine pairs and n_impostor random impostor pairs."""
    spi = int(np.sum(labels == labels[0]))
    n_id = labels.size // spi
    iu, ju = np.triu_indices(spi, k=1)
    base = (np.arange(n_id) * spi)[:, None]
    gi, gj = (base + iu[None, :]).ravel(), (base + ju[None, :]).ravel()
    genuine = np.linalg.norm(emb[gi] - emb[gj], axis=1)
    a = rng.integers(0, labels.size, size=2 * n_impostor)
    b = rng.integers(0, labels.size, size=2 * n_impostor)
    keep = labels[a] != labels[b]
    a, b = a[keep][:n_impostor], b[keep][:n_impostor]
    assert a.size == n_impostor, "insufficient impostor pairs"
    impostor = np.linalg.norm(emb[a] - emb[b], axis=1)
    return genuine.astype(np.float64), impostor.astype(np.float64)


def secure_tokens(n: int, nbytes: int = 16) -> list[str]:
    """CSPRNG hex session tokens (alphabet 16, length 2*nbytes)."""
    return [secrets.token_hex(nbytes) for _ in range(n)]


def weak_tokens(n: int, rng: np.random.Generator) -> list[str]:
    """Anti-pattern: employee id + HHMM + sequence, all digits (predictable)."""
    emp = rng.integers(0, 300, n)
    hhmm = rng.integers(730, 800, n)
    seq = np.arange(n) % 1000
    return [f"{e:04d}{h:04d}{s:03d}" for e, h, s in zip(emp, hhmm, seq)]
