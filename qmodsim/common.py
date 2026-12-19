"""Shared types and validation helpers for QMODSIM."""
from __future__ import annotations

import numpy as np
from numpy.typing import NDArray

FloatArray = NDArray[np.float64]
IntArray = NDArray[np.int64]

DEFAULT_SEED = 20260711


def make_rng(seed: int | None = DEFAULT_SEED) -> np.random.Generator:
    """Return a reproducible NumPy generator (PCG64)."""
    return np.random.default_rng(seed)


def require(condition: bool, message: str) -> None:
    """Validate public-API inputs (raises ValueError, unlike ``assert``)."""
    if not condition:
        raise ValueError(message)


def clock(minutes: float) -> str:
    """Format minutes-since-midnight as ``HH:MM``."""
    hours, mins = divmod(int(round(minutes)), 60)
    return f"{hours:02d}:{mins:02d}"
