"""Module 7 (simulation layer): alternating-renewal Monte Carlo of pipeline availability."""
from __future__ import annotations

import numpy as np

from ..common import require
from ..models.m7_reliability import Stage


def _unit_up_mask(mtbf_h: float, mttr_h: float, grid: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """Boolean up-state of one unit on a time grid (Exp up / Exp down, starts up)."""
    horizon = float(grid[-1])
    n_cycles = int(2 * horizon / (mtbf_h + mttr_h)) + 16
    durations = np.empty(2 * n_cycles)
    durations[0::2] = rng.exponential(mtbf_h, n_cycles)
    durations[1::2] = rng.exponential(mttr_h, n_cycles)
    bounds = np.cumsum(durations)
    assert bounds[-1] > horizon, "not enough renewal cycles generated"
    return np.searchsorted(bounds, grid, side="right") % 2 == 0


def _stage_up_mask(stage: Stage, grid: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """Boolean up-state of a k-of-n stage of independent units."""
    working = np.zeros(grid.size, dtype=np.int64)
    for _ in range(stage.n):
        working += _unit_up_mask(stage.mtbf_h, stage.mttr_h, grid, rng)
    return working >= stage.k


def simulate_series_availability(
    stages: tuple[Stage, ...], horizon_h: float, dt_h: float, rng: np.random.Generator
) -> float:
    """Fraction of time all stages are up (each stage is k-of-n of independent units)."""
    require(horizon_h > 0.0 and dt_h > 0.0, "horizon and dt must be > 0")
    grid = np.arange(0.0, horizon_h, dt_h)
    system_up = np.ones(grid.size, dtype=bool)
    for s in stages:
        system_up &= _stage_up_mask(s, grid, rng)
    return float(system_up.mean())


def simulate_buffered_commit_probability(
    stages: tuple[Stage, ...], buffer_h: float, horizon_h: float, dt_h: float, n_events: int,
    rng: np.random.Generator,
) -> float:
    """Empirical probability that a randomly timed event is committed within the buffer window.

    Event at time t is committed if the terminal stage is up at t and the cloud path is up at
    some instant in [t, t + buffer_h] (the terminal retries continuously, and its SQLite buffer
    persists across terminal outages).
    """
    grid = np.arange(0.0, horizon_h + buffer_h + dt_h, dt_h)
    terminal, cloud = stages[0], stages[1:]
    term_up = _stage_up_mask(terminal, grid, rng)
    cloud_up = np.ones(grid.size, dtype=bool)
    for s in cloud:
        cloud_up &= _stage_up_mask(s, grid, rng)
    # next index at or after i where the cloud path is up -> committed if within window
    idx = np.arange(grid.size)
    next_up = np.where(cloud_up, idx, grid.size)
    next_up = np.minimum.accumulate(next_up[::-1])[::-1]
    t_idx = rng.integers(0, int(horizon_h / dt_h), n_events)
    delay = (next_up[t_idx] - t_idx) * dt_h
    committed = term_up[t_idx] & (delay <= buffer_h)
    return float(committed.mean())
