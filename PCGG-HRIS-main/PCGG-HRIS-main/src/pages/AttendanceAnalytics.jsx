import { useEffect, useMemo, useState } from 'react'
import { Chart as ChartJS, BarElement, CategoryScale, LinearScale, Legend, Tooltip } from 'chart.js'
import { Bar } from 'react-chartjs-2'
import { useData } from '../context/DataContext'
import { useTheme } from '../context/ThemeContext'
import { CHART_THEMES } from '../utils/chart-theme'
import { buildAnalyticsDemoAttendance } from '../modules/core-hr/analytics-demo'
import { attendanceMonthDays, attendanceRangeMonths, philippineToday, summarizeAttendanceRange } from '../modules/core-hr/attendance-analytics'
import AttendanceDateRange, { formatAttendanceDate } from '../components/AttendanceDateRange'
import useReconnectVersion from '../hooks/useReconnectVersion'
import './WorkforceDemographics.css'
import './AttendanceAnalytics.css'

ChartJS.register(BarElement, CategoryScale, LinearScale, Legend, Tooltip)

const initialRange = () => {
  const month = philippineToday().slice(0, 7)
  return { from: `${month}-01`, to: attendanceMonthDays(month).at(-1).date }
}

export default function AttendanceAnalytics({ demo, employees }) {
  const reconnectVersion = useReconnectVersion()
  const { getAttendance } = useData()
  const { theme } = useTheme()
  const themeColors = CHART_THEMES[theme]
  const [{ from, to }, setRange] = useState(initialRange)
  const [response, setResponse] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [metric, setMetric] = useState('both')
  const monthsKey = attendanceRangeMonths(from, to).join(',')

  useEffect(() => {
    if (demo) return
    let cancelled = false
    setResponse(null)
    setError('')
    async function load() {
      try {
        const months = monthsKey.split(',')
        let records = []
        for (let index = 0; index < months.length; index += 3) {
          if (cancelled) return
          const batch = await Promise.all(months.slice(index, index + 3).map(month => getAttendance({ month })))
          records = records.concat(...batch)
        }
        if (!cancelled) setResponse({ monthsKey, records })
      } catch (err) {
        if (cancelled) return
        console.error('Attendance analytics load error:', err)
        setError('Attendance could not be loaded. Please try again.')
      }
    }
    load()
    return () => { cancelled = true }
  }, [demo, monthsKey, retry, getAttendance, reconnectVersion])

  const summary = useMemo(() => {
    const records = demo ? monthsKey.split(',').flatMap(month => buildAnalyticsDemoAttendance(employees, month))
      : response?.monthsKey === monthsKey ? response.records : []
    return summarizeAttendanceRange(records, from, to)
  }, [demo, employees, monthsKey, response, from, to])
  const loading = !demo && !error && response?.monthsKey !== monthsKey
  const ready = !loading && (demo || !error)
  const chartDays = summary.days.filter(day => day.inRange)
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const formatChartDate = date => formatAttendanceDate(date, {
    day: 'numeric', includeYear: date.slice(0, 4) !== from.slice(0, 4),
  })

  return <section className="attendance-analytics" aria-labelledby="attendance-analytics-heading">
    <div className="attendance-section-heading">
      <div><h2 id="attendance-analytics-heading">ATTENDANCE &amp; ABSENTEES</h2>
        <p>{demo ? 'Demo preview — synthetic attendance, not official records.' : 'Recorded attendance — no absences inferred from missing records.'}</p></div>
      <div className="attendance-filters">
        <AttendanceDateRange from={from} to={to} onChange={setRange} />
        <label className="attendance-month attendance-metric-filter"><span className="sr-only">Show</span>
          <select aria-label="Attendance or absence filter" value={metric} onChange={event => setMetric(event.target.value)}>
            <option value="both">Attendance &amp; Absence</option><option value="attendees">Attendance only</option><option value="absentees">Absence only</option>
          </select>
        </label>
      </div>
    </div>
    <div key={`${demo}-${from}-${to}-${metric}`} className="workforce-filter-result" aria-busy={loading}>
      {loading && <p role="status">Loading attendance for {from} to {to}...</p>}
      {!demo && error && <div className="attendance-error" role="alert">{error}
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRetry(value => value + 1)}>Retry attendance</button>
      </div>}
      {ready && <>
        <div className="attendance-averages">
          <div className="workforce-chart"><span>Average daily attendees</span><strong className="attendance-attendees">{summary.averageAttendees?.toFixed(1) ?? '—'}</strong><small>Present + Late</small></div>
          <div className="workforce-chart"><span>Average daily absentees</span><strong className="attendance-absentees">{summary.averageAbsentees?.toFixed(1) ?? '—'}</strong><small>Explicit Absent records only</small></div>
          <div className="workforce-chart"><span>Recorded working days</span><strong>{summary.recordedDays}</strong><small>Weekdays with attendance records</small></div>
        </div>
        <p className="attendance-method">Selected period: {from} → {to} · Philippine time (UTC+08:00). Averages use recorded weekdays within this range only; missing days and weekends are excluded. Employees count once per day; Present/Late overrides duplicate Absent records.</p>
        {summary.excluded > 0 && <p className="attendance-method">{summary.excluded} records excluded: invalid date, missing employee ID, or unsupported status.</p>}
        <section aria-label="Attendance and Absence bar chart" className="workforce-chart attendance-bars">
            <header><div><h3>Attendance &amp; Absence</h3><p>{formatChartDate(from)} → {formatChartDate(to)}</p></div><span className="workforce-chart-tag">{demo ? 'DEMO DATA' : 'RECORDED DATA'}</span></header>
            {summary.recordedDays ? <div className="workforce-line-scroll" tabIndex={0} role="region" aria-label="Scrollable attendance and absence trend chart">
              <div className="workforce-line-canvas" style={{ minWidth: Math.max(460, chartDays.length * 32) }}>
                <Bar role="img" aria-label={`${metric === 'both' ? 'Attendance and Absence' : metric === 'attendees' ? 'Attendance' : 'Absence'} grouped bars from ${from} to ${to}; average ${summary.averageAttendees.toFixed(1)} attendees and ${summary.averageAbsentees.toFixed(1)} absentees per recorded weekday`}
                  data={{
                    labels: chartDays.map(day => day.date),
                    datasets: [
                      { label: 'Attendees', key: 'attendees', color: themeColors.attendees },
                      { label: 'Absentees', key: 'absentees', color: themeColors.absentees },
                    ].filter(item => metric === 'both' || metric === item.key).map(item => ({
                      label: item.label, data: chartDays.map(day => day.recorded && !day.weekend ? day[item.key] : null),
                      backgroundColor: item.color, hoverBackgroundColor: item.color,
                      borderWidth: 0, borderRadius: 0, maxBarThickness: 12,
                      categoryPercentage: .6, barPercentage: .85,
                    })),
                  }}
                  options={{
                    responsive: true, maintainAspectRatio: false, animation: reducedMotion ? false : { duration: 250 },
                    interaction: { intersect: false, mode: 'index' },
                    plugins: {
                      legend: { position: 'bottom', labels: { color: themeColors.text, usePointStyle: true } },
                      tooltip: { backgroundColor: '#232a36', padding: 12, callbacks: {
                        title: items => formatChartDate(items[0].label),
                        label: context => `${context.dataset.label}: ${context.parsed.y} employees`,
                      } },
                    },
                    scales: {
                      x: { stacked: false, grid: { display: false }, ticks: {
                          color: themeColors.text, maxTicksLimit: 12, callback: value => formatChartDate(chartDays[value].date),
                        },
                        title: { display: true, text: 'Date', color: themeColors.text } },
                      y: { stacked: false, beginAtZero: true, ticks: { precision: 0, color: themeColors.text },
                        border: { display: false, dash: [4, 4] }, grid: { color: themeColors.grid },
                        title: { display: true, text: 'Employees', color: themeColors.text } },
                    },
                  }} />
              </div>
            </div> : <p className="workforce-chart-empty">No recorded working days for this period. Missing records are not absences.</p>}
        </section>
      </>}
    </div>
  </section>
}
