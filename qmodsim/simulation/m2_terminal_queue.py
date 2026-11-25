"""Module 2 (simulation layer): SimPy discrete-event model of the terminal lobby."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import simpy

from ..common import FloatArray, require
from ..models.m1_arrivals import ServiceTimeModel


@dataclass(frozen=True)
class QueueSimResult:
    offered: int
    served_attempts: int
    dropped: int
    p_drop: float
    mean_wq_min: float
    p95_wq_min: float
    waits_min: FloatArray


class _State:
    def __init__(self) -> None:
        self.in_system = 0
        self.dropped = 0
        self.waits: list[float] = []


def simulate_terminal_queue(
    arrivals_min: FloatArray,
    c: int,
    K: int,
    service: ServiceTimeModel,
    frr: float,
    rng: np.random.Generator,
) -> QueueSimResult:
    """Simulate c terminals with total system capacity K (in service + lobby).

    Arrivals finding K people in the system are blocked (drop). With probability FRR the
    first biometric attempt fails and the employee re-queues once (fallback PIN/card on the
    second attempt is assumed to succeed), reproducing ``lam_eff = lam (1 + FRR)``.
    """
    require(c >= 1 and K >= c, "need c >= 1 and K >= c")
    require(0.0 <= frr < 1.0, "FRR must be in [0, 1)")
    n = int(arrivals_min.size)
    svc = service.sample_seconds(2 * n + 8, rng) / 60.0
    retry_flags = rng.random(n) < frr
    env = simpy.Environment()
    terminals = simpy.Resource(env, capacity=c)
    state = _State()
    counter = [0]

    def next_service() -> float:
        value = float(svc[counter[0]])
        counter[0] += 1
        return value

    def employee(idx: int):  # type: ignore[no-untyped-def]
        if state.in_system >= K:
            state.dropped += 1
            return
        state.in_system += 1
        for _ in range(2 if retry_flags[idx] else 1):
            t_request = env.now
            with terminals.request() as req:
                yield req
                state.waits.append(env.now - t_request)
                yield env.timeout(next_service())
        state.in_system -= 1

    def source():  # type: ignore[no-untyped-def]
        for idx, t in enumerate(arrivals_min):
            yield env.timeout(max(float(t) - env.now, 0.0))
            env.process(employee(idx))

    env.process(source())
    env.run()
    waits = np.asarray(state.waits, dtype=np.float64)
    return QueueSimResult(
        offered=n,
        served_attempts=int(waits.size),
        dropped=state.dropped,
        p_drop=state.dropped / n if n else 0.0,
        mean_wq_min=float(waits.mean()) if waits.size else 0.0,
        p95_wq_min=float(np.percentile(waits, 95)) if waits.size else 0.0,
        waits_min=waits,
    )
