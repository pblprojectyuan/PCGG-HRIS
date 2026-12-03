"""Matplotlib figures for every module. Pure presentation: inputs are model/simulation results."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from matplotlib.figure import Figure
from matplotlib import pyplot as plt

from ..common import FloatArray, clock
from ..models.m1_arrivals import NHPPParams, ServiceTimeModel, integrated_intensity, intensity
from ..models.m3_markov import STATES
from ..models.m4_fair import LossSummary, loss_exceedance_curve
from ..models.m5_game import AGENCY_STRATEGIES, EMPLOYEE_STRATEGIES, GameSolution
from ..models.m6_entropy import ErrorCurves
from ..simulation.m1_arrivals import ArrivalSimulation
from ..simulation.m4_monte_carlo import MonteCarloResult


def save(fig: Figure, path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=130, bbox_inches="tight")
    plt.close(fig)
    return path


def plot_arrivals(sim: ArrivalSimulation, service: ServiceTimeModel, service_samples_s: FloatArray) -> Figure:
    """Module 1: lambda(t) vs estimate, sample counting paths, service-time density."""
    p: NHPPParams = sim.params
    fig, ax = plt.subplots(1, 3, figsize=(17, 4.6))
    tt = np.linspace(p.t_start, p.t_end, 400)
    centers = 0.5 * (sim.bin_edges[:-1] + sim.bin_edges[1:])
    ax[0].plot(tt, intensity(tt, p), "k-", lw=2, label=r"analytic $\lambda(t)$")
    ax[0].step(centers, sim.empirical_rate, where="mid", color="tab:red", alpha=0.8,
               label=f"estimate ({len(sim.arrivals)} reps)")
    ax[0].axhline(p.lam_base, ls=":", c="gray", label=r"$\lambda_{base}$")
    ax[0].axvline(p.t_cutoff, ls="--", c="tab:blue", label="08:00 cutoff")
    ax[0].set(xlabel="time of day", ylabel="arrivals / min", title="NHPP intensity")
    ticks = np.arange(p.t_start, p.t_end + 1, 5)
    ax[0].set_xticks(ticks, [clock(t) for t in ticks], rotation=45)
    ax[0].legend()
    grid = np.linspace(p.t_start, p.t_end, 200)
    for arr in sim.arrivals[:12]:
        ax[1].step(grid, np.searchsorted(arr, grid, side="right"), where="post", lw=0.8, alpha=0.6)
    ax[1].plot(grid, integrated_intensity(p.t_start, grid, p), "k--", lw=2, label=r"$E[N(t)]=\Lambda(t)$")
    ax[1].set(xlabel="minutes since midnight", ylabel="cumulative arrivals", title="Sample counting paths")
    ax[1].legend()
    xs = np.linspace(0, np.percentile(service_samples_s, 99.5), 300)
    ax[2].hist(service_samples_s, bins=80, density=True, alpha=0.5, label="simulated")
    ax[2].plot(xs, service.frozen().pdf(xs), "r-", lw=2, label=f"{service.family} pdf")
    ax[2].set(xlabel="verification time (s)", ylabel="density", title="Biometric service time")
    ax[2].legend()
    fig.tight_layout()
    return fig


def plot_capacity(table: pd.DataFrame, sweep: pd.DataFrame, wq_target: float) -> Figure:
    """Module 2: optimiser table and sensitivity of W_q / P_drop to terminal count."""
    fig, ax = plt.subplots(1, 3, figsize=(16, 4.4))
    feas = table[table["K"] > 0]
    ax[0].bar(feas["c"], feas["K"], color="tab:blue", alpha=0.7)
    ax[0].set(xlabel="terminals c", ylabel="min lobby capacity K (P_drop<=limit)", title="Capacity frontier")
    ax[1].semilogy(sweep["c"], sweep["Wq_min"].clip(lower=1e-6), "o-")
    ax[1].axhline(wq_target, c="r", ls="--", label=f"target {wq_target:g} min")
    ax[1].set(xlabel="terminals c", ylabel="W_q (min)", title="Mean queue wait")
    ax[1].legend()
    ax[2].semilogy(sweep["c"], sweep["p_drop"].clip(lower=1e-9), "s-", c="tab:orange")
    ax[2].set(xlabel="terminals c", ylabel=r"$P_{drop}=P_K$", title="Overflow probability")
    fig.tight_layout()
    return fig


def plot_markov(p: FloatArray, pi: FloatArray, empirical: FloatArray, coef: FloatArray) -> Figure:
    """Module 3: transition heat-map, stationary vs empirical, deduction coefficient histogram."""
    fig, ax = plt.subplots(1, 3, figsize=(17, 4.8))
    im = ax[0].imshow(p, cmap="viridis")
    ax[0].set_xticks(range(6), [s.split()[0] for s in STATES], rotation=45)
    ax[0].set_yticks(range(6), [s.split()[0] for s in STATES])
    for i in range(6):
        for j in range(6):
            ax[0].text(j, i, f"{p[i, j]:.2f}", ha="center", va="center", color="w", fontsize=7)
    ax[0].set_title("Transition matrix P")
    fig.colorbar(im, ax=ax[0], fraction=0.046)
    w = 0.4
    ax[1].bar(np.arange(6) - w / 2, pi, w, label=r"stationary $\pi$")
    ax[1].bar(np.arange(6) + w / 2, empirical, w, label="30-day simulation")
    ax[1].set_xticks(range(6), [s.split()[0] for s in STATES], rotation=45)
    ax[1].set(ylabel="probability", title="Long-run state occupation")
    ax[1].legend()
    ax[2].hist(coef * 100, bins=50, color="tab:green", alpha=0.8)
    ax[2].axvline(coef.mean() * 100, c="k", ls="--", label=f"mean {coef.mean() * 100:.2f}%")
    ax[2].set(xlabel="monthly pay deduction (%)", ylabel="employees", title="Deduction coefficient")
    ax[2].legend()
    fig.tight_layout()
    return fig


def plot_lec(results: dict[str, MonteCarloResult], summaries: dict[str, LossSummary]) -> Figure:
    """Module 4: loss exceedance curves with 95th-percentile marker, before vs after control."""
    fig, ax = plt.subplots(1, len(results), figsize=(7.5 * len(results), 4.8), squeeze=False)
    for a, (name, res) in zip(ax[0], results.items()):
        for losses, label, color in ((res.loss_before, "inherent", "tab:red"),
                                     (res.loss_after, "with controls", "tab:green")):
            x, e = loss_exceedance_curve(losses)
            a.loglog(x, np.clip(e, 1e-5, 1), color=color, label=label)
        s = summaries[name]
        a.axhline(0.05, c="gray", ls=":")
        a.axvline(s.var95, c="tab:red", ls="--", label=f"VaR95 PHP {s.var95 / 1e6:.2f}M")
        a.axvline(s.ale, c="k", ls="-.", label=f"ALE PHP {s.ale / 1e6:.2f}M")
        a.set(xlabel="annual loss (PHP)", ylabel="P(loss > x)", title=name)
        a.legend()
    fig.tight_layout()
    return fig


def plot_game(sol: GameSolution, sweep: pd.DataFrame) -> Figure:
    """Module 5: equilibrium mixed strategies and sensitivity to audit detection."""
    fig, ax = plt.subplots(1, 3, figsize=(17, 4.6))
    ax[0].bar(range(3), sol.sigma_e, color="tab:red", alpha=0.8)
    ax[0].set_xticks(range(3), [s.replace(" ", "\n") for s in EMPLOYEE_STRATEGIES])
    ax[0].set(ylabel="probability", title=r"Employee $\sigma_E^*$")
    ax[1].bar(range(3), sol.sigma_a, color="tab:blue", alpha=0.8)
    ax[1].set_xticks(range(3), ["Std 2D", "IR\nLiveness", "Dual-Custody\n+Audits"])
    ax[1].set(ylabel="probability", title=r"Agency $\sigma_A^*$")
    ax[2].plot(sweep["detection"], sweep["fraud_prevalence"] * 100, "o-", label="fraud prevalence (%)")
    ax2 = ax[2].twinx()
    ax2.plot(sweep["detection"], sweep["agency_loss"], "s--", c="tab:orange", label="agency loss (PHP)")
    ax[2].set(xlabel="dual-custody detection of DTR tampering", ylabel="% attack", title="Sensitivity")
    ax2.set_ylabel("PHP")
    fig.tight_layout()
    return fig


def plot_biometrics(curves: ErrorCurves, genuine: FloatArray, impostor: FloatArray,
                    token_bits: dict[str, tuple[float, float]]) -> Figure:
    """Module 6: score distributions, FMR/FNMR vs theta, token entropy."""
    fig, ax = plt.subplots(1, 3, figsize=(17, 4.6))
    ax[0].hist(genuine, bins=80, density=True, alpha=0.6, label="genuine")
    ax[0].hist(impostor, bins=80, density=True, alpha=0.6, label="impostor")
    ax[0].set(xlabel=r"Euclidean distance $\theta$", ylabel="density", title="Score distributions")
    ax[0].legend()
    ax[1].semilogy(curves.thetas, np.clip(curves.fmr, 1e-6, 1), label="FMR")
    ax[1].semilogy(curves.thetas, np.clip(curves.fnmr, 1e-6, 1), label="FNMR")
    ax[1].axvline(curves.eer_threshold, c="gray", ls=":", label=f"EER {curves.eer:.2%}")
    ax[1].set(xlabel=r"threshold $\theta$", ylabel="error rate", title="FMR / FNMR", ylim=(1e-5, 1))
    ax[1].legend()
    names = list(token_bits)
    ax[2].bar(np.arange(len(names)) - 0.2, [token_bits[n][0] for n in names], 0.4, label="measured H (bits)")
    ax[2].bar(np.arange(len(names)) + 0.2, [token_bits[n][1] for n in names], 0.4, label="nominal L log2|Σ|")
    ax[2].set_xticks(range(len(names)), names)
    ax[2].set(ylabel="bits", title="Session-token entropy")
    ax[2].legend()
    fig.tight_layout()
    return fig


def plot_reliability(tables: dict[str, pd.DataFrame]) -> Figure:
    """Module 7: unavailability of the pipeline with and without buffering/redundancy."""
    fig, ax = plt.subplots(1, 2, figsize=(13, 4.6))
    for name, df in tables.items():
        ax[0].plot(df["t_h"], df["R_series_no_repair"], label=f"{name}: R_series (no repair)")
        ax[1].semilogy(df["t_h"][1:], 1 - df["R_sync_buffered"][1:], label=f"{name}: 1-R_sync (buffered)")
        ax[1].semilogy(df["t_h"][1:], 1 - df["A_series_point"][1:], "--", label=f"{name}: 1-A(t) (real-time)")
    ax[0].set(xlabel="mission time t (h)", ylabel="R(t)", title="Series reliability, no repair")
    ax[1].set(xlabel="t (h)", ylabel="probability of failed/lost sync", title="Point unavailability")
    ax[0].legend(fontsize=7)
    ax[1].legend(fontsize=7)
    fig.tight_layout()
    return fig
