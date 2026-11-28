import { Chart as ChartJS, BarElement, CategoryScale, LinearScale, LineElement, PointElement, Tooltip, Legend } from 'chart.js'
import { Bar, Line } from 'react-chartjs-2'

ChartJS.register(BarElement, CategoryScale, LinearScale, LineElement, PointElement, Tooltip, Legend)

const formatNumber = value => {
  if (!Number.isFinite(value)) return '—'
  if (value !== 0 && Math.abs(value) < 0.0001) return value.toExponential(2)
  return value.toLocaleString(undefined, { maximumFractionDigits: 4 })
}
const formatPercent = value => {
  if (!Number.isFinite(value)) return '—'
  if (value === 0) return '0.00%'
  if (value !== 0 && Math.abs(value) < 0.0001) return `${value.toExponential(2)}%`
  return `${value.toFixed(Math.abs(value) < 1 ? 4 : 2)}%`
}
const clockTime = minute => {
  const hour = Math.floor(minute / 60)
  const minutes = Math.round(minute % 60)
  return `${hour % 12 || 12}:${String(minutes).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`
}

function Plot({ title, description, points, xTitle, yTitle, colors, bar = false,
  percentY = false, timeX = false, zoomY = false, currentX }) {
  if (!Array.isArray(points) || !points.length) {
    return <div className="qmodsim-plot"><h4>{title}</h4><p>Chart data is unavailable.</p></div>
  }
  const xFormat = timeX ? clockTime : formatNumber
  const yFormat = percentY ? formatPercent : formatNumber
  const yValues = points.map(point => point.y)
  const minimum = Math.min(...yValues)
  const maximum = Math.max(...yValues)
  const padding = maximum > minimum ? (maximum - minimum) * 0.1 : Math.max(Math.abs(maximum) * 0.001, 0.0001)
  const zoomBounds = { min: Math.max(0, minimum - padding), max: Math.min(100, maximum + padding) }
  const axis = (titleText, formatter) => ({
    grid: { color: colors.grid },
    ticks: { color: colors.text, callback: value => formatter(Number(value)) },
    title: { display: true, text: titleText, color: colors.text },
  })
  const dataset = {
    label: yTitle,
    data: bar ? points.map(point => point.y) : points,
    borderColor: colors.attendees,
    backgroundColor: colors.attendees,
    borderWidth: 2.5,
    borderRadius: bar ? 4 : 0,
    pointRadius: context => context.raw?.x === currentX ? 5 : 0,
    pointHoverRadius: 5,
    tension: 0,
  }
  const options = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    indexAxis: bar ? 'y' : 'x',
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          title: items => bar ? points[items[0].dataIndex]?.x : `${xTitle}: ${xFormat(items[0].parsed.x)}`,
          label: context => `${yTitle}: ${yFormat(bar ? context.parsed.x : context.parsed.y)}`,
        },
      },
    },
    scales: bar ? {
      x: { ...axis(yTitle, yFormat), min: 0, max: percentY ? 100 : undefined },
      y: { grid: { display: false }, ticks: { color: colors.text, autoSkip: false } },
    } : {
      x: { type: 'linear', ...axis(xTitle, xFormat) },
      y: { ...axis(yTitle, yFormat), ...(percentY ? (zoomY ? zoomBounds : { min: 0, max: 100 }) : { beginAtZero: true }) },
    },
  }
  const data = bar ? { labels: points.map(point => point.x), datasets: [dataset] } : { datasets: [dataset] }
  const Chart = bar ? Bar : Line
  return <section className="qmodsim-plot" aria-label={title}>
    <h4>{title}</h4>
    <p>{description}</p>
    <div className="qmodsim-plot-scroll" role="region" aria-label={`${title} chart`} tabIndex={0}>
      <div className={`qmodsim-plot-canvas${bar ? ' qmodsim-plot-bars' : ''}`}>
        <Chart role="img" aria-label={`${title}. ${description} Values are available in the table below.`} data={data} options={options} />
      </div>
    </div>
    <details className="qmodsim-chart-data">
      <summary>View {title.toLowerCase()} data</summary>
      <div className="qmodsim-table-wrap">
        <table>
          <thead><tr><th scope="col">{xTitle}</th><th scope="col">{yTitle}</th></tr></thead>
          <tbody>{points.map((point, index) => <tr key={index}>
            <td>{bar ? point.x : xFormat(point.x)}</td><td>{yFormat(point.y)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </section>
}

export function ArrivalsChart({ model, colors }) {
  return <Plot title="Morning arrival intensity" description="Expected arrivals per minute across the modeled window."
    points={model.arrival_curve?.map(point => ({ x: point.minute, y: point.arrivals_per_minute }))}
    xTitle="Time" yTitle="Arrivals per minute" colors={colors} timeX />
}

export function QueueCharts({ model, colors }) {
  const scenarios = model.terminal_scenarios
  return <div className="qmodsim-plot-pair">
    <Plot title="Queue wait by terminals" description={`Mean wait for admitted scans; capacity fixed at ${model.capacity}.`}
      points={scenarios?.map(point => ({ x: point.terminals, y: point.mean_wait_minutes }))}
      xTitle="Terminals" yTitle="Mean wait (minutes)" colors={colors} currentX={model.terminals} />
    <Plot title="Blocking by terminals" description="Probability the queue is full, not tardiness. Vertical scale is zoomed."
      points={scenarios?.map(point => ({ x: point.terminals, y: point.blocking_probability * 100 }))}
      xTitle="Terminals" yTitle="Blocking probability" colors={colors} percentY zoomY currentX={model.terminals} />
  </div>
}

export function AttendanceChart({ model, colors }) {
  return <Plot title="Attendance state shares" description="Smoothed steady-state probabilities, not individual forecasts."
    points={Object.entries(model.stationary_state_share).map(([state, value]) => ({ x: state, y: value * 100 }))}
    xTitle="Attendance state" yTitle="State share" colors={colors} bar percentY />
}

export function StrategyCharts({ model, colors, strategyLabel }) {
  const points = mix => Object.entries(mix).map(([strategy, value]) => ({ x: strategyLabel(strategy), y: value * 100 }))
  return <div className="qmodsim-plot-pair">
    <Plot title="Employee strategy mix" description="Illustrative equilibrium strategy probabilities."
      points={points(model.synthetic_employee_strategy_mix)} xTitle="Strategy" yTitle="Probability"
      colors={colors} bar percentY />
    <Plot title="Admin strategy mix" description="Illustrative equilibrium control probabilities."
      points={points(model.synthetic_control_strategy_mix)} xTitle="Strategy" yTitle="Probability"
      colors={colors} bar percentY />
  </div>
}

export function RiskCharts({ model, colors }) {
  return <div className="qmodsim-plot-pair">
    {model.scenarios.map(scenario => (
      <Plot key={scenario.name}
        title={`${scenario.name} loss exceedance`}
        description="Illustrative annual loss exceedance curve from synthetic FAIR scenarios."
        points={scenario.loss_exceedance_curve?.map(point => ({
          x: point.annual_loss_php,
          y: point.probability * 100,
        }))}
        xTitle="Annual loss (PHP)" yTitle="Exceedance probability" colors={colors} percentY zoomY />
    ))}
  </div>
}

export function BiometricCharts({ model, colors }) {
  return <Plot title="Synthetic biometric ROC"
    description="False-match rate versus genuine-accept rate on generated embeddings; no employee biometrics are used."
    points={model.roc_curve?.map(point => ({
      x: point.fmr * 100,
      y: point.genuine_accept_rate * 100,
    }))}
    xTitle="False match rate (%)" yTitle="Genuine accept rate (%)" colors={colors} percentY zoomY />
}

export function BufferChart({ model, colors }) {
  return <Plot title="Sync probability by buffer duration"
    description="Steady-state approximation. Vertical scale is zoomed to show small differences."
    points={model.buffer_scenarios?.map(point => ({ x: point.buffer_hours, y: point.sync_probability * 100 }))}
    xTitle="Buffer duration (hours)" yTitle="Sync probability" colors={colors} percentY zoomY currentX={model.buffer_hours} />
}
