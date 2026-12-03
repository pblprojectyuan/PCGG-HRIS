"""Closed-form and cross-layer checks for QMODSIM. Run: python -m unittest discover -s qmodsim/tests -t ."""
from __future__ import annotations

import unittest

import numpy as np
from scipy import stats

from qmodsim.common import make_rng
from qmodsim.models import m1_arrivals as m1
from qmodsim.models import m2_queueing as m2
from qmodsim.models import m3_markov as m3
from qmodsim.models import m4_fair as m4
from qmodsim.models import m5_game as m5
from qmodsim.models import m6_entropy as m6
from qmodsim.models import m7_reliability as m7
from qmodsim.simulation import m1_arrivals as s1
from qmodsim.simulation import m2_terminal_queue as s2
from qmodsim.simulation import m3_attendance as s3
from qmodsim.simulation import m4_monte_carlo as s4
from qmodsim.simulation import m6_biometrics as s6
from qmodsim.simulation import m7_availability as s7


class TestM1(unittest.TestCase):
    def test_intensity_peaks_at_cutoff_and_count_matches(self) -> None:
        p = m1.NHPPParams()
        self.assertAlmostEqual(float(m1.intensity(p.t_cutoff, p)), p.lam_base + p.amplitude)
        sim = s1.simulate_arrivals(p, 400, make_rng(1))
        se = sim.counts.std(ddof=1) / np.sqrt(sim.counts.size)
        self.assertLess(abs(sim.counts.mean() - sim.expected_count), 4 * se)
        self.assertTrue(0.8 < sim.dispersion_index < 1.25)

    def test_integrated_intensity_matches_numeric(self) -> None:
        p = m1.NHPPParams()
        t = np.linspace(p.t_start, p.t_end, 20001)
        self.assertAlmostEqual(float(np.trapezoid(m1.intensity(t, p), t)), m1.expected_arrivals(p), places=4)

    def test_service_time_moments_and_ks(self) -> None:
        for family in ("lognormal", "gamma"):
            model = m1.ServiceTimeModel(family, 8.0, 0.6)  # type: ignore[arg-type]
            x = model.sample_seconds(50_000, make_rng(2))
            self.assertAlmostEqual(x.mean(), 8.0, delta=0.1)
            self.assertAlmostEqual(x.std() / x.mean(), 0.6, delta=0.02)
            self.assertGreater(stats.kstest(x, model.frozen().cdf).pvalue, 0.001)


class TestM2(unittest.TestCase):
    def test_p0_closed_form_and_little(self) -> None:
        for lam, mu, c, K in [(4.0, 1.5, 3, 10), (3.0, 1.0, 3, 8), (10.0, 2.0, 4, 30)]:
            probs = m2.mmck_state_probabilities(lam, mu, c, K)
            self.assertAlmostEqual(probs[0], m2.p0_closed_form(lam, mu, c, K), places=10)
            r = m2.mmck_metrics(lam, mu, c, K)
            self.assertAlmostEqual(r.L, r.lam_admitted * r.W, places=9)

    def test_mm1_limit(self) -> None:
        lam, mu = 0.6, 1.0
        r = m2.mmck_metrics(lam, mu, 1, 400)
        rho = lam / mu
        self.assertAlmostEqual(r.Wq, rho / (mu * (1 - rho)), places=6)

    def test_frr_inflates_load_and_optimizer(self) -> None:
        self.assertAlmostEqual(m2.effective_arrival_rate(10.0, 0.05), 10.5)
        res = m2.optimize_capacity(20.5, 7.5, 0.03)
        assert res.best is not None
        self.assertLessEqual(res.best.Wq, 3.0)
        self.assertLessEqual(res.best.p_drop, 0.01)
        self.assertLessEqual(res.best.rho, 0.85)
        self.assertEqual(res.best.c, 4)

    def test_des_matches_analytic(self) -> None:
        rng = make_rng(3)
        arr = s1.homogeneous_poisson(4.0, 0.0, 8_000.0, rng)
        des = s2.simulate_terminal_queue(arr, 3, 10, m1.ServiceTimeModel("gamma", 40.0, 1.0), 0.0, rng)
        th = m2.mmck_metrics(4.0, 1.5, 3, 10)
        self.assertAlmostEqual(des.mean_wq_min, th.Wq, delta=0.08)
        self.assertAlmostEqual(des.p_drop, th.p_drop, delta=0.012)


class TestM3(unittest.TestCase):
    def test_stationary(self) -> None:
        p = m3.default_transition_matrix()
        pi = m3.stationary_distribution(p)
        np.testing.assert_allclose(pi @ p, pi, atol=1e-10)
        np.testing.assert_allclose(pi, m3.stationary_linear_solve(p), atol=1e-10)
        self.assertTrue(m3.is_ergodic(p))
        self.assertAlmostEqual(pi.sum(), 1.0)

    def test_simulation_matches_theory(self) -> None:
        p = m3.default_transition_matrix()
        pi = m3.stationary_distribution(p)
        traj = s3.simulate_trajectories(p, 20_000, 30, pi, make_rng(4))
        np.testing.assert_allclose(s3.empirical_state_frequencies(traj), pi, atol=0.005)
        df = s3.payroll_summary(traj, m3.DeductionPolicy())
        self.assertAlmostEqual(df["deduction_coef"].mean(), m3.expected_coefficient_finite(p, pi, m3.DeductionPolicy().pay_vector(), 30), delta=0.002)

    def test_mle_recovers_matrix(self) -> None:
        p = m3.default_transition_matrix()
        traj = s3.simulate_trajectories(p, 4_000, 30, m3.stationary_distribution(p), make_rng(5))
        est = m3.estimate_transition_matrix([list(r) for r in traj])
        self.assertLess(np.abs(est - p).max(), 0.03)


class TestM4(unittest.TestCase):
    def test_mean_matches_wald_identity(self) -> None:
        sc = m4.payroll_tampering_scenario()
        res = s4.run_monte_carlo(sc, 100_000, make_rng(6))
        s = m4.summarize_losses(res.loss_before)
        self.assertLess(abs(s.ale - sc.analytic_ale), 4 * (s.ale_ci95[1] - s.ale) / 1.96)
        self.assertAlmostEqual(sc.tef.mean, 25.0 / 6.0)
        self.assertGreater(s.var95, s.median)
        x, e = m4.loss_exceedance_curve(res.loss_before)
        self.assertTrue(np.all(np.diff(e) <= 1e-12))
        self.assertLess(res.loss_after.mean(), res.loss_before.mean())

    def test_rosi(self) -> None:
        self.assertAlmostEqual(m4.rosi(1_000_000, 400_000, 200_000), 2.0)


class TestM5(unittest.TestCase):
    def test_matching_pennies_and_equilibrium(self) -> None:
        sol = m5.solve_zero_sum(np.array([[1.0, -1.0], [-1.0, 1.0]]))
        self.assertAlmostEqual(sol.value, 0.0, places=8)
        np.testing.assert_allclose(sol.row_strategy, [0.5, 0.5], atol=1e-8)

    def test_inspection_game(self) -> None:
        sol = m5.solve_inspection_game()
        self.assertAlmostEqual(sol.sigma_e.sum(), 1.0)
        self.assertAlmostEqual(sol.sigma_a.sum(), 1.0)
        self.assertLess(sol.max_deviation_gain, 1e-6)
        self.assertAlmostEqual(sol.value, sol.employee_utility + sol.agency_control_cost, places=6)


class TestM6(unittest.TestCase):
    def test_entropy_basics(self) -> None:
        self.assertAlmostEqual(m6.shannon_entropy_bits(np.full(8, 1 / 8)), 3.0)
        self.assertAlmostEqual(m6.shannon_entropy_bits(np.array([1.0, 0.0])), 0.0)
        self.assertAlmostEqual(m6.search_space_log2(16, 32), 128.0)
        self.assertLess(m6.success_probability(1e12, 128.0), 1e-26)
        est = m6.brute_force_estimate("t", 40.0, 1e6)
        self.assertAlmostEqual(est.expected_seconds_log10, np.log10(2**40 / 2e6), places=9)

    def test_token_entropy(self) -> None:
        secure = m6.positional_entropy_bits(m6.tokens_to_codes(s6.secure_tokens(20_000)))
        weak = m6.positional_entropy_bits(m6.tokens_to_codes(s6.weak_tokens(20_000, make_rng(7))))
        self.assertAlmostEqual(secure, 128.0, delta=1.0)
        self.assertLess(weak, 0.7 * m6.search_space_log2(10, 11))

    def test_error_curves(self) -> None:
        rng = make_rng(8)
        emb, lab = s6.generate_embeddings(s6.EmbeddingModel(n_identities=120), rng)
        g, i = s6.pair_distances(emb, lab, 50_000, rng)
        c = m6.error_curves(g, i, np.linspace(0.3, 1.6, 200))
        self.assertTrue(np.all(np.diff(c.fmr) >= 0) and np.all(np.diff(c.fnmr) <= 0))
        self.assertLess(c.eer, 0.05)
        self.assertLess(g.mean(), i.mean())
        self.assertLessEqual(m6.fmr_at(i, m6.threshold_for_fmr(i, 1e-3)), 1.2e-3)


class TestM7(unittest.TestCase):
    def test_k_of_n_and_series(self) -> None:
        s = m7.Stage("x", 1000.0, 10.0, n=3, k=2)
        a = 1000.0 / 1010.0
        self.assertAlmostEqual(s.availability, 3 * a**2 * (1 - a) + a**3, places=12)
        base = m7.baseline_pipeline()
        self.assertAlmostEqual(m7.series_availability(base), float(np.prod([x.unit_availability for x in base])))
        self.assertAlmostEqual(m7.inherent_availability(99.0, 1.0), 0.99)
        self.assertAlmostEqual(float(m7.series_reliability(base, 0.0)), 1.0)

    def test_buffer_and_redundancy_improve_sync(self) -> None:
        base, hard = m7.baseline_pipeline(), m7.hardened_pipeline()
        t = np.array([10.0, 500.0])
        no_buf = m7.series_point_availability(base, t)
        buf = m7.sync_reliability(base, t, 4.0)
        self.assertTrue(np.all(buf > no_buf))
        self.assertTrue(np.all(m7.sync_reliability(hard, t, 4.0) > buf))

    def test_monte_carlo_matches_analytic(self) -> None:
        base = m7.baseline_pipeline()
        sim = s7.simulate_series_availability(base, 4e5, 0.05, make_rng(9))
        self.assertAlmostEqual(sim, m7.series_availability(base), delta=6e-4)


if __name__ == "__main__":
    unittest.main()
