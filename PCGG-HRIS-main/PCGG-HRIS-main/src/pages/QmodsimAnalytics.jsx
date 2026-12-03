import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import { CHART_THEMES } from '../utils/chart-theme'
import { apiGet } from '../utils/api'
import {
  ArrivalsChart, AttendanceChart, BiometricCharts, BufferChart, QueueCharts, RiskCharts, StrategyCharts,
} from './QmodsimCharts'
import './QmodsimAnalytics.css'

const HR_ROLES = new Set(['HR Administrator', 'Super Administrator'])

function strategyLabel(strategy) {
  if (strategy === 'Presentation Attack') return 'Presentation Attack (photo spoof)'
  if (strategy === 'DTR Tampering') return 'DTR Tampering (off-hours edit)'
  if (strategy === 'Standard 2D') return 'Standard 2D matching'
  if (strategy === 'Dual-Custody + Surprise Audits') return 'Dual-custody approval + audits'
  return strategy
}

function number(value, digits = 2) {
  return Number.isFinite(value) ? value.toLocaleString(undefined, { maximumFractionDigits: digits }) : '—'
}

function percent(value) {
  return Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—'
}

function Result({ label, value }) {
  return <div className="qmodsim-result"><dt>{label}</dt><dd>{value}</dd></div>
}

function ModelCard({ title, description, summary, children }) {
  return <article className="workforce-chart workforce-analytics-outlined qmodsim-card">
    <header><div><h3>{title}</h3><p>{description}</p></div></header>
    <div className="qmodsim-card-layout">
      <dl className="qmodsim-summary">{summary}</dl>
      <div className="qmodsim-visualization">{children}</div>
    </div>
  </article>
}

export default function QmodsimAnalytics() {
  const { user } = useAuth()
  const { theme } = useTheme()
  const colors = CHART_THEMES[theme]
  const authorized = HR_ROLES.has(user?.role)
  const [analysis, setAnalysis] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!authorized) return undefined
    let active = true
    setLoading(true)
    apiGet('/dashboard/qmodsim')
      .then(data => {
        if (!active) return
        if (!data?.results || !data?.model_inputs || !data?.provenance || data?.scenario?.source !== 'database_observations') {
          throw new Error('The simulation response is incomplete.')
        }
        setAnalysis(data)
        setError('')
      })
      .catch(reason => {
        if (active) setError(reason.message || 'Model analytics could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [authorized])

  if (!authorized) return null

  const result = analysis?.results
  const modelInputs = analysis?.model_inputs
  return <section className="qmodsim-section" aria-label="Attendance and biometric predictive models">
    {loading && <p role="status">Loading model analysis…</p>}
    {error && <p className="qmodsim-error" role="alert">{error}</p>}
    {result && <>
      <p className="qmodsim-provenance">
        Source: <strong>{analysis.scenario.id} · v{analysis.scenario.version}</strong>
        {' '}· Database observations and assumptions
      </p>
      <details className="qmodsim-inputs">
        <summary>View input sources</summary>
        <dl>{Object.entries(analysis.provenance).map(([key, value]) => (
          <Result key={key} label={key.replaceAll('_', ' ')} value={value} />
        ))}</dl>
      </details>

      <div className="qmodsim-grid">
        <ModelCard title="M1 · Peaked NHPP arrivals and scan time"
          description="Modeled arrival intensity and service times."
          summary={<>
            <Result label="Expected arrivals per modeled window" value={number(result.m1.expected_arrivals)} />
            <Result label="Fitted peak rate / minute" value={number(result.m1.peak_rate_per_min)} />
            <Result label="Modeled service time (seconds)" value={number(result.m1.service_mean_seconds)} />
          </>}>
          <ArrivalsChart model={result.m1} colors={colors} />
        </ModelCard>

        <ModelCard title="M2 · M/M/c/K retry queue"
          description="Compare terminal counts at the configured queue capacity. The highlighted point is the configured count."
          summary={<>
            <Result label="Scenario terminals / capacity" value={`${result.m2.terminals} / ${result.m2.capacity}`} />
            <Result label="Effective arrivals / minute (with retries)" value={number(result.m2.effective_arrival_rate_per_min)} />
            <Result label="Modeled mean wait (minutes)" value={number(result.m2.mean_wait_minutes, 4)} />
            <Result label="Observed test scan false rejection rate" value={percent(result.m2.retry_false_rejection_rate)} />
            <Result label="Pₖ / blocking probability (not tardiness)" value={percent(result.m2.blocking_probability)} />
          </>}>
          <QueueCharts model={result.m2} colors={colors} />
        </ModelCard>

        <ModelCard title="M3 · Attendance-state DTMC and payroll scenario"
          description="Smoothed steady-state projections; pay and deduction policy are assumptions, not actual payroll."
          summary={<>
            <Result label="Modeled cohort / workdays" value={`${number(result.m3.modeled_employee_count, 0)} / ${number(result.m3.forecast_workdays, 0)}`} />
            <Result label="Expected lost time (man-hours)" value={number(result.m3.expected_lost_man_hours)} />
            <Result label="Expected daily deduction coefficient" value={percent(result.m3.expected_daily_pay_deduction_coefficient)} />
            <Result label="Illustrative payroll deductions (PHP)" value={number(result.m3.projected_payroll_deductions_php)} />
          </>}>
          <AttendanceChart model={result.m3} colors={colors} />
        </ModelCard>

        <ModelCard title="M4 · FAIR security-risk scenarios"
          description="Illustrative synthetic loss distributions and controls; these are not measured incidents or validated control effectiveness."
          summary={<>
            <Result label="Monte Carlo iterations per scenario" value={number(result.m4.iterations, 0)} />
            {result.m4.scenarios.map(scenario => (
              <div key={scenario.name}>
                <Result label={`${scenario.name} · analytic ALE (PHP)`} value={number(scenario.analytic_ale_php)} />
                <Result label={`${scenario.name} · estimated ALE (PHP)`} value={number(scenario.estimated_ale_php)} />
                <Result label={`${scenario.name} · 95% ALE confidence interval (PHP)`}
                  value={`${number(scenario.ale_ci95_php[0])} – ${number(scenario.ale_ci95_php[1])}`} />
                <Result label={`${scenario.name} · VaR 95% / CVaR 95% (PHP)`}
                  value={`${number(scenario.var95_php)} / ${number(scenario.cvar95_php)}`} />
                <Result label={`${scenario.name} · ALE after illustrative controls (PHP)`}
                  value={number(scenario.ale_after_controls_php)} />
                <Result label={`${scenario.name} · illustrative ROSI`} value={number(scenario.rosi)} />
              </div>
            ))}
          </>}>
          <RiskCharts model={result.m4} colors={colors} />
        </ModelCard>

        <ModelCard title="M5 · Inspection-game scenario"
          description="Equilibrium probabilities are assumption-based, not observed behavior or risk scores. The LP solver checks unilateral deviations."
          summary={<>
            <Result label="Illustrative game value (PHP)" value={number(result.m5.illustrative_game_value_php)} />
            <Result label="Maximum unilateral deviation gain (PHP)"
              value={number(result.m5.equilibrium_deviation_gain_php, 8)} />
          </>}>
          <StrategyCharts model={result.m5} colors={colors} strategyLabel={strategyLabel} />
        </ModelCard>

        <ModelCard title="M6 · Synthetic biometric entropy & ROC"
          description="Generated embeddings and token samples only; no employee biometrics or scanner samples are loaded."
          summary={<>
            <Result label="Quantised embedding entropy (bits)"
              value={`${number(result.m6.quantised_marginal_entropy_bits)} / ${number(result.m6.nominal_embedding_entropy_bits, 0)}`} />
            <Result label="Effective embedding dimensions" value={number(result.m6.participation_ratio_effective_dim)} />
            <Result label="Equal error rate (EER)" value={percent(result.m6.eer)} />
            <Result label="Target FMR / measured FMR" value={`${percent(result.m6.operating_point.target_fmr)} / ${percent(result.m6.operating_point.fmr)}`} />
            <Result label="FNMR at selected threshold" value={percent(result.m6.operating_point.fnmr)} />
            <Result label="Secure-token entropy (measured / nominal bits)"
              value={`${number(result.m6.token_entropy_bits_secure.measured)} / ${number(result.m6.token_entropy_bits_secure.nominal)}`} />
            <Result label="Weak-token entropy (measured / nominal bits)"
              value={`${number(result.m6.token_entropy_bits_weak.measured)} / ${number(result.m6.token_entropy_bits_weak.nominal)}`} />
            <Result label="Probability of success in 1,000 impostor attempts"
              value={percent(result.m6.probability_success_1000_guesses)} />
          </>}>
          <BiometricCharts model={result.m6} colors={colors} />
        </ModelCard>

        <ModelCard title="M7 · Push-sync reliability"
          description="Synthetic stage data, not a verified map of deployed infrastructure. The highlighted point is the configured buffer."
          summary={<>
            <Result label="Single-unit chain availability" value={percent(result.m7.single_unit_chain_availability)} />
            <Result label="Two-unit scenario availability" value={percent(result.m7.illustrative_two_unit_chain_availability)} />
            <Result label="Modeled buffer window (hours)" value={number(result.m7.buffer_hours, 0)} />
            <Result label="Steady-state buffered sync probability" value={percent(result.m7.buffered_sync_probability)} />
          </>}>
          <BufferChart model={result.m7} colors={colors} />
        </ModelCard>
      </div>

      <details className="qmodsim-inputs">
        <summary>View model inputs derived from the database</summary>
        <pre>{JSON.stringify(modelInputs, null, 2)}</pre>
      </details>
    </>}
  </section>
}
