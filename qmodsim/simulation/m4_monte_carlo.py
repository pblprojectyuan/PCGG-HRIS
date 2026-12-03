"""Module 4 (simulation layer): vectorised Monte Carlo of annual loss."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from ..common import FloatArray, IntArray, require
from ..models.m4_fair import RiskScenario


@dataclass(frozen=True)
class MonteCarloResult:
    scenario: RiskScenario
    n_iter: int
    tef: FloatArray
    events: IntArray
    loss_before: FloatArray
    loss_after: FloatArray


def run_monte_carlo(scenario: RiskScenario, n_iter: int, rng: np.random.Generator) -> MonteCarloResult:
    """Simulate n_iter years. O(n_iter + total events).

    Control effect uses common random numbers: each loss event is prevented with probability
    ``control_effectiveness`` (independent thinning), so before/after are paired.
    """
    require(n_iter >= 1_000, "use at least 1,000 iterations")
    tef = scenario.tef.sample(n_iter, rng)
    events = rng.poisson(tef * scenario.vulnerability).astype(np.int64)
    total = int(events.sum())
    magnitudes = scenario.loss.sample(total, rng)
    owner = np.repeat(np.arange(n_iter), events)
    before = np.bincount(owner, weights=magnitudes, minlength=n_iter)
    kept = rng.random(total) >= scenario.control_effectiveness
    after = np.bincount(owner[kept], weights=magnitudes[kept], minlength=n_iter)
    assert before.shape == (n_iter,) and np.all(after <= before + 1e-6)
    return MonteCarloResult(scenario, n_iter, tef, events, before.astype(np.float64), after.astype(np.float64))
