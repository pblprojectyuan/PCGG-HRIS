import { useState } from 'react'
import { Chart as ChartJS, Filler, LineElement, PointElement } from 'chart.js'
import { Line, Pie } from 'react-chartjs-2'
import { useTheme } from '../context/ThemeContext'
import { CHART_THEMES } from '../utils/chart-theme'
import { ageSummaryWavePoints, departmentAgeDistribution, distributionStatistics, totalWavePoints, workforceDepartmentCounts, workforceEmploymentCounts } from '../modules/core-hr/workforce-distribution'
import './WorkforceDemographics.css'

ChartJS.register(LineElement, PointElement, Filler)

const COLORS = ['#7152a3', '#91cff2', '#f0d969', '#81cba5', '#af97d5', '#eaa778', '#6ca8ab', '#cda2b6']

// Draw the same arcs beneath the surface to give the exploded pie visible depth.
export const layeredPie = {
  id: 'workforcePieDepth',
  beforeDatasetsDraw(chart) {
    const { ctx } = chart
    const arcs = chart.getDatasetMeta(0).data
    ctx.save()
    ctx.filter = 'brightness(.70)'
    for (let depth = 14; depth > 0; depth -= 2) {
      ctx.save()
      ctx.translate(0, depth)
      arcs.forEach(arc => arc.draw(ctx))
      ctx.restore()
    }
    ctx.restore()
  },
  afterDatasetsDraw(chart, args, options) {
    const { ctx } = chart
    const dataset = chart.data.datasets[0]
    ctx.save()
    ctx.font = "600 11px 'Mulish Variable', system-ui, sans-serif"
    ctx.fillStyle = options?.label || '#59616d'
    ctx.strokeStyle = options?.line || '#b7bdc7'
    ctx.lineWidth = 1
    chart.getDatasetMeta(0).data.forEach((arc, index) => {
      if (!dataset.data[index] || !chart.getDataVisibility(index)) return
      const { x, y, startAngle, endAngle, outerRadius } = arc.getProps(['x', 'y', 'startAngle', 'endAngle', 'outerRadius'], true)
      const angle = (startAngle + endAngle) / 2
      const radius = outerRadius + arc.options.offset / 2
      const right = Math.cos(angle) >= 0
      const startX = x + Math.cos(angle) * radius
      const startY = y + Math.sin(angle) * radius
      const endX = x + Math.cos(angle) * (radius + 12)
      const endY = y + Math.sin(angle) * (radius + 12)
      ctx.beginPath()
      ctx.moveTo(startX, startY)
      ctx.lineTo(endX, endY)
      ctx.lineTo(endX + (right ? 8 : -8), endY)
      ctx.stroke()
      ctx.textAlign = right ? 'left' : 'right'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(dataset.data[index]), endX + (right ? 11 : -11), endY)
    })
    ctx.restore()
  },
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const departmentBands = {
  id: 'departmentAgeBands',
  beforeDraw({ ctx, chartArea, scales }) {
    if (!chartArea) return
    ctx.save()
    ctx.fillStyle = 'rgba(80, 120, 155, .035)'
    const band = (chartArea.right - chartArea.left) / 12
    for (let index = 0; index < 12; index += 2) {
      ctx.fillRect(chartArea.left + index * band, chartArea.top, band, chartArea.bottom - chartArea.top)
    }
    ctx.restore()
  },
}

function DepartmentFilter({ title, departments, value, onChange }) {
  return <label className="workforce-department-filter">Department
    <select aria-label={title} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">All departments</option>
      {departments.map(department => <option key={department} value={department}>{department}</option>)}
    </select>
  </label>
}

function DepartmentAgeLine({ title, distribution, departments, className, colors }) {
  const [selectedDepartment, setSelectedDepartment] = useState('')
  const { series, excluded, included } = distribution
  const visibleSeries = series.filter(item => !selectedDepartment || item.department === selectedDepartment)
  const allAges = series.flatMap(item => item.summaryPoints.map(point => point.y))
  const minAge = allAges.length ? Math.max(0, Math.floor(Math.min(...allAges) / 5) * 5 - 5) : 0
  const maxAge = allAges.length ? Math.ceil(Math.max(...allAges) / 5) * 5 + 5 : 5
  const datasets = visibleSeries.map(({ department, median, modes }) => {
    const index = series.findIndex(item => item.department === department)
    const color = `hsl(${(205 + index * 137.508) % 360} 58% ${colors.lightness}%)`
    return {
      label: department, data: ageSummaryWavePoints(median, modes, minAge, maxAge, index), borderColor: color,
      backgroundColor: color.replace('hsl(', 'hsla(').replace(')', ' / 0.07)'),
      pointBackgroundColor: colors.surface, pointBorderColor: color,
      pointRadius: context => context.raw?.statistic ? 3 : 0, pointHoverRadius: 5, borderWidth: 2.5,
      tension: .35, cubicInterpolationMode: 'monotone', fill: 'origin',
    }
  })
  return <section className={`workforce-chart workforce-line-card ${className}`} aria-label={title}>
    <header><div><h3>{title}</h3><p>Horizontal department waves centered on median age, with median/mode markers on X and Y hidden. Wave height and width are decorative, not employee counts or an age distribution.</p></div>
      <DepartmentFilter title="Filter age chart by department" departments={departments}
        value={selectedDepartment} onChange={setSelectedDepartment} /></header>
    <div key={selectedDepartment} className="workforce-filter-result">
    <p>Summarizing {visibleSeries.reduce((sum, item) => sum + item.count, 0)} of {included} employees with valid ages. No mode when no age repeats.</p>
    {excluded > 0 && <p className="workforce-age-excluded">{excluded} active employees excluded: missing or invalid birth date, future birth date, or age above 120.</p>}
    {included ? <div className="workforce-line-scroll" tabIndex={0} role="region" aria-label={`Scrollable ${title} chart`}>
      <div className="workforce-line-canvas" style={{ minWidth: 560 }}>
        <Line role="img" aria-label={`${title}: median and mode ages on X; Y-axis hidden; one summary wave per department. Department statistics below.`}
          plugins={[departmentBands]} data={{ labels: [], datasets }} options={{
            indexAxis: 'x', responsive: true, maintainAspectRatio: false,
            animation: reducedMotion() ? false : { duration: 450 },
            interaction: { intersect: false, mode: 'nearest' },
            plugins: {
              legend: { position: 'bottom', labels: { color: colors.text, usePointStyle: true, padding: 16 } },
              tooltip: { backgroundColor: '#232a36', padding: 12, callbacks: {
                title: items => items[0].dataset.label,
                label: context => {
                  const item = series.find(item => item.department === context.dataset.label)
                  return [`Median: ${item.median} years`, item.modes.length ? `Mode: ${item.modes.join(', ')} years` : 'No mode']
                },
              } },
            },
            scales: {
              y: { type: 'linear', display: false, min: 0, max: 1.1 },
              x: { type: 'linear', min: minAge, max: maxAge,
                ticks: { precision: 0, color: colors.text }, grid: { color: colors.grid },
                title: { display: true, text: 'Age (years)', color: colors.text } },
            },
          }} />
      </div>
    </div> : <p className="workforce-chart-empty">No active employee data to display.</p>}
    <details className="workforce-chart-data"><summary>View median and mode by department</summary>
      {visibleSeries.map(item => <div key={item.department}><h4>{item.department}</h4>
        {item.count ? <ul>
          <li><span>Median age</span><strong>{item.median} years</strong></li>
          <li><span>Mode age{item.modes.length > 1 ? 's' : ''}</span><strong>{item.modes.length ? `${item.modes.join(', ')} years` : 'No mode'}</strong></li>
          <li><span>Employees with valid ages</span><strong>{item.count}</strong></li>
        </ul> : <p>No valid birth dates for this department.</p>}
      </div>)}
    </details>
    </div>
  </section>
}

function TotalWaves({ title, counts, departments, employees, statistics = false, className = '', colors }) {
  const [selectedDepartment, setSelectedDepartment] = useState('')
  const visibleCounts = !selectedDepartment ? counts : statistics
    ? workforceEmploymentCounts(employees, selectedDepartment)
    : { [selectedDepartment]: counts[selectedDepartment] }
  const labels = Object.keys(visibleCounts)
  const values = Object.values(visibleCounts)
  const stats = distributionStatistics(visibleCounts)
  const reference = (label, value, color) => ({
    label, data: [{ x: 0, y: value }, { x: 8, y: value }], borderColor: color, backgroundColor: color,
    borderWidth: 2, borderDash: [6, 5], pointRadius: 0, pointHoverRadius: 0,
  })
  const datasets = labels.map((label, index) => {
    const categoryIndex = Object.keys(counts).indexOf(label)
    const hue = (205 + categoryIndex * 137.508) % 360
    const color = `hsl(${hue} 58% ${colors.lightness}%)`
    return {
      label, data: totalWavePoints(values[index], categoryIndex), borderColor: color,
      backgroundColor: `hsl(${hue} 58% ${colors.lightness}% / .09)`,
      pointBackgroundColor: colors.surface, pointBorderColor: color, pointBorderWidth: 2,
      pointRadius: context => context.parsed.y === values[index] ? 4 : 0,
      pointHoverRadius: 5, borderWidth: 2.5, tension: .4, cubicInterpolationMode: 'monotone', fill: 'origin',
    }
  })
  if (statistics) datasets.push(reference('Mean', stats.mean, colors.mean), reference('Median', stats.median, colors.median))
  return <section className={`workforce-chart workforce-line-card ${className}`} aria-label={title}>
    <header><div><h3>{title}</h3><p>One horizontal wave per {statistics ? 'employment type' : 'department'}. Peak height = employee total.</p></div>
      <DepartmentFilter title={`Filter ${title} by department`} departments={departments}
        value={selectedDepartment} onChange={setSelectedDepartment} /></header>
    <div key={selectedDepartment} className="workforce-filter-result">
    <p className="workforce-wave-note">Decorative wave shapes, not time trends or measurements between peaks. Only the Y-axis represents data.</p>
    {statistics && <div className="workforce-statistics">
      <span>Mean <strong>{stats.mean.toFixed(1)}</strong></span>
      <span>Median <strong>{stats.median.toFixed(1)}</strong></span>
      <span>Mode (most common type) <strong>{stats.modes.join(', ') || 'No data'}</strong></span>
      <small>Mean and median measure employees per recorded employment type.</small>
    </div>}
    {labels.length ? <div className="workforce-line-scroll" tabIndex={0} role="region" aria-label={`Scrollable ${title} chart`}><div className="workforce-line-canvas" style={{ minWidth: 460 }}>
      <Line role="img" aria-label={`${title}: ${labels.map((label, index) => `${label} ${values[index]}`).join(', ')}`}
        plugins={[departmentBands]} data={{ labels: [], datasets }} options={{
          responsive: true, maintainAspectRatio: false, animation: reducedMotion() ? false : { duration: 450 },
          interaction: { intersect: false, mode: 'nearest' },
          plugins: {
            legend: { display: false },
            tooltip: { backgroundColor: '#232a36', padding: 12, callbacks: {
              title: () => 'Employee total',
              label: context => context.datasetIndex < labels.length
                ? `${context.dataset.label}: ${values[context.datasetIndex]} ${values[context.datasetIndex] === 1 ? 'employee' : 'employees'}`
                : `${context.dataset.label}: ${context.parsed.y.toFixed(1)} employees per type`,
            } },
          },
          scales: {
            x: { type: 'linear', display: false, min: 0, max: 8 },
            y: { beginAtZero: true, border: { display: false, dash: [4, 4] }, grid: { color: colors.grid },
              ticks: { color: colors.text, precision: 0 }, title: { display: true, text: 'Employees', color: colors.text } },
          },
        }} />
    </div></div> : <p className="workforce-chart-empty">No active employee data to display.</p>}
    <ul className="workforce-wave-legend" aria-label={`${title} employee totals`}>
      {labels.map((label, index) => <li key={label}>
        <i style={{ backgroundColor: datasets[index].borderColor }} aria-hidden="true" />
        <span>{label}</span><strong>{values[index]} {values[index] === 1 ? 'employee' : 'employees'}</strong>
      </li>)}
      {statistics && labels.length > 0 && <><li><i style={{ backgroundColor: colors.mean }} aria-hidden="true" /><span>Mean (dashed)</span><strong>{stats.mean.toFixed(1)}</strong></li>
        <li><i style={{ backgroundColor: colors.median }} aria-hidden="true" /><span>Median (dashed)</span><strong>{stats.median.toFixed(1)}</strong></li></>}
    </ul>
    </div>
  </section>
}

function DistributionPie({ title, counts, className = '', colors: theme }) {
  const labels = Object.keys(counts)
  const values = Object.values(counts)
  const total = values.reduce((sum, count) => sum + count, 0)
  const largest = Math.max(...values)
  const colors = labels.map((_, index) => index % COLORS.length === 0 ? theme.piePrimary : COLORS[index % COLORS.length])
  return <section className={`workforce-chart workforce-pie-card ${className}`} aria-label={title}>
    <header><div><h3>{title}</h3><p>{total} active employees · layered distribution</p></div></header>
    {total ? <>
      <div className="workforce-pie-canvas">
        <Pie role="img" aria-label={`${title}: ${labels.map((label, index) => `${label} ${values[index]}`).join(', ')}`}
          plugins={[layeredPie]} data={{ labels, datasets: [{
            data: values, backgroundColor: colors, borderColor: theme.surface, borderWidth: 2,
            offset: values.map(count => count === largest ? 18 : 5), hoverOffset: 10,
          }] }} options={{
            responsive: true, maintainAspectRatio: false, layout: { padding: { top: 24, bottom: 40, left: 24, right: 24 } },
            animation: reducedMotion() ? false : { duration: 500 },
            plugins: { legend: { display: false }, tooltip: { backgroundColor: '#232a36', padding: 12,
              callbacks: { label: context => `${context.label}: ${context.parsed} (${(context.parsed / total * 100).toFixed(1)}%)` } },
              workforcePieDepth: { label: theme.pieLabel, line: theme.pieLine } },
          }} />
      </div>
      <ul className="workforce-pie-legend">{labels.map((label, index) => <li key={label}>
        <i style={{ backgroundColor: colors[index] }} aria-hidden="true" /><span>{label}</span>
        <strong>{values[index]}</strong><small>{(values[index] / total * 100).toFixed(1)}%</small>
      </li>)}</ul>
    </> : <p className="workforce-chart-empty">No active employee data to display.</p>}
  </section>
}

export default function WorkforceDemographics({ gender, employment, plantilla, employees }) {
  const { theme } = useTheme()
  const colors = CHART_THEMES[theme]
  const ageDistribution = departmentAgeDistribution(employees)
  const departments = workforceDepartmentCounts(employees)
  const departmentNames = Object.keys(departments).sort((a, b) => a.localeCompare(b))
  return <div className="workforce-demographics-grid">
    <DistributionPie title="Gender Distribution" counts={gender} className="workforce-gender" colors={colors} />
    <TotalWaves title="Employment Status" counts={employment} departments={departmentNames} employees={employees} statistics className="workforce-employment" colors={colors} />
    <TotalWaves title="Headcount by Department" counts={departments} departments={departmentNames} className="workforce-departments" colors={colors} />
    <DistributionPie title="Plantilla Distribution" counts={plantilla} className="workforce-plantilla" colors={colors} />
    <DepartmentAgeLine title="Age Group Distribution" distribution={ageDistribution} departments={departmentNames} className="workforce-age" colors={colors} />
  </div>
}
