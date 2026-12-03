// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import QmodsimAnalytics from './QmodsimAnalytics'
import { apiGet } from '../utils/api'

const { auth, charts } = vi.hoisted(() => ({ auth: { user: null }, charts: [] }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'classic' }) }))
vi.mock('../utils/api', () => ({ apiGet: vi.fn() }))
vi.mock('react-chartjs-2', () => ({
  Line: props => { charts.push(props); return <div role="img" aria-label={props['aria-label']} /> },
  Bar: props => { charts.push(props); return <div role="img" aria-label={props['aria-label']} /> },
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  charts.length = 0
})

const response = {
  scenario: { id: 'pcgg-demo-v2', version: 2, source: 'database_observations' },
  provenance: { arrivals: 'Attendance clock-in proxy (excludes WFH)', daily_pay: 'Scenario assumption (not payroll)' },
  model_inputs: { queue: { synthetic_frr: 0.03 }, attendance: { modeled_employee_count: 60 } },
  results: {
    m1: { expected_arrivals: 10, peak_rate_per_min: 5, service_mean_seconds: 8,
      arrival_curve: [{ minute: 450, arrivals_per_minute: 2 }, { minute: 480, arrivals_per_minute: 5 }] },
    m2: {
      terminals: 4, capacity: 12, effective_arrival_rate_per_min: 5.15,
      mean_wait_minutes: 0.1, blocking_probability: 0.01,
      terminal_scenarios: [{ terminals: 1, mean_wait_minutes: 2, blocking_probability: 0.1 },
        { terminals: 4, mean_wait_minutes: 0.1, blocking_probability: 0.01 }],
    },
    m3: {
      stationary_state_share: { 'On-Time': 0.7 },
      modeled_employee_count: 60,
      forecast_workdays: 240,
      expected_lost_man_hours: 120,
      expected_daily_pay_deduction_coefficient: 0.02,
      projected_payroll_deductions_php: 432000,
    },
    m5: {
      synthetic_employee_strategy_mix: { Honest: 1 },
      synthetic_control_strategy_mix: {
        'Standard 2D': 0.5,
        'Dual-Custody + Surprise Audits': 0.5,
      },
      illustrative_game_value_php: 0,
      equilibrium_deviation_gain_php: 1e-12,
    },
    m4: {
      iterations: 20000,
      scenarios: [
        {
          name: 'Payroll / DTR tampering',
          analytic_ale_php: 1515000,
          estimated_ale_php: 1510000,
          ale_ci95_php: [1490000, 1530000],
          var95_php: 4390000,
          cvar95_php: 6090000,
          ale_after_controls_php: 682000,
          rosi: 1.38,
          loss_exceedance_curve: [
            { annual_loss_php: 1000000, probability: 0.6 },
            { annual_loss_php: 4000000, probability: 0.05 },
          ],
        },
        {
          name: 'RA 10173 biometric data breach',
          analytic_ale_php: 1510000,
          estimated_ale_php: 1500000,
          ale_ci95_php: [1480000, 1520000],
          var95_php: 6110000,
          cvar95_php: 8000000,
          ale_after_controls_php: 600000,
          rosi: 1,
          loss_exceedance_curve: [
            { annual_loss_php: 1000000, probability: 0.5 },
            { annual_loss_php: 5000000, probability: 0.05 },
          ],
        },
      ],
    },
    m6: {
      quantised_marginal_entropy_bits: 469,
      nominal_embedding_entropy_bits: 512,
      participation_ratio_effective_dim: 110,
      eer: 0.0077,
      operating_point: { target_fmr: 0.001, fmr: 0.001, fnmr: 0.0217 },
      roc_curve: [
        { fmr: 0.001, genuine_accept_rate: 0.9783 },
        { fmr: 0.01, genuine_accept_rate: 0.995 },
      ],
      token_entropy_bits_secure: { measured: 128, nominal: 128 },
      token_entropy_bits_weak: { measured: 24.3, nominal: 36.5 },
      probability_success_1000_guesses: 0.63,
    },
    m7: {
      single_unit_chain_availability: 0.99,
      illustrative_two_unit_chain_availability: 0.999,
      buffer_hours: 72,
      buffered_sync_probability: 0.995,
      buffer_scenarios: [{ buffer_hours: 0, sync_probability: 0.99 }, { buffer_hours: 72, sync_probability: 0.995 }],
    },
  },
}

describe('QMODSIM analytics', () => {
  test('shows database-backed model outputs without the badge and warning banner', async () => {
    auth.user = { role: 'HR Administrator' }
    apiGet.mockResolvedValue(response)
    render(<QmodsimAnalytics />)

    expect(await screen.findByText('pcgg-demo-v2 · v2')).toBeTruthy()
    expect(screen.queryByText('SIMULATED TEST DATA')).toBeNull()
    expect(screen.queryByText(/Attendance aggregates may be combined with seeded observations/)).toBeNull()
    expect(screen.getByText('Attendance clock-in proxy (excludes WFH)')).toBeTruthy()
    expect(screen.getByText('Pₖ / blocking probability (not tardiness)')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'M3 · Attendance-state DTMC and payroll scenario' })).toBeTruthy()
    expect(screen.getByText('Expected lost time (man-hours)')).toBeTruthy()
    expect(screen.getByText('Illustrative payroll deductions (PHP)')).toBeTruthy()
    expect(screen.getByText('Dual-custody approval + audits')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'M4 · FAIR security-risk scenarios' })).toBeTruthy()
    expect(screen.getByText('Payroll / DTR tampering · analytic ALE (PHP)')).toBeTruthy()
    expect(screen.getByText('Maximum unilateral deviation gain (PHP)')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'M6 · Synthetic biometric entropy & ROC' })).toBeTruthy()
    expect(screen.getByText('Equal error rate (EER)')).toBeTruthy()
    expect(screen.getByText(/no employee biometrics or scanner samples are loaded/)).toBeTruthy()
    expect(screen.getAllByRole('img')).toHaveLength(10)
    const queue = charts.find(chart => chart['aria-label'].startsWith('Queue wait by terminals'))
    expect(queue.data.datasets[0].data[1]).toEqual({ x: 4, y: 0.1 })
    const buffer = charts.find(chart => chart['aria-label'].startsWith('Sync probability by buffer duration'))
    expect(buffer.data.datasets[0].data[1]).toEqual({ x: 72, y: 99.5 })
    expect(apiGet).toHaveBeenCalledWith('/dashboard/qmodsim')
  })

  test('does not request the HR-only endpoint for other roles', () => {
    auth.user = { role: 'Department Supervisor' }
    render(<QmodsimAnalytics />)
    expect(apiGet).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Attendance and biometric predictive models')).toBeNull()
  })

  test('surfaces a model-service failure without hiding it', async () => {
    auth.user = { role: 'Super Administrator' }
    apiGet.mockRejectedValue(new Error('Synthetic model analytics are temporarily unavailable.'))
    render(<QmodsimAnalytics />)
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('temporarily unavailable'))
  })
})
