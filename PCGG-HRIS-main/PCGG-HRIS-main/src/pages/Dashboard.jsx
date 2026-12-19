import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { Link, Navigate } from 'react-router-dom'
import { apiGet, formatDate } from '../utils/api'
import PageGuide from '../components/PageGuide'
import { Chart as ChartJS, ArcElement, CategoryScale, LinearScale, Title, Tooltip, Legend } from 'chart.js'
import { Line } from 'react-chartjs-2'
import { buildRetirementForecast, formatRetirementDate, COMPULSORY_RETIREMENT_AGE } from '../modules/core-hr/retirement-forecast'
import { categoryCounts, genderCategory, plantillaCategory } from '../modules/core-hr/workforce-distribution'
import './Dashboard.css'
import DashboardRequests from './DashboardRequests'
import useVisibleRefresh from '../hooks/useVisibleRefresh'
import useReconnectVersion from '../hooks/useReconnectVersion'
import { LIVE_REFRESH_EVENT, isLiveRefreshConnected } from '../utils/live-refresh-events'
import EmployeeTable from '../components/EmployeeTable'
import DashboardMetricDetails from './DashboardMetricDetails'
import WorkforceDemographics from './WorkforceDemographics'
import { useTheme } from '../context/ThemeContext'
import { CHART_THEMES } from '../utils/chart-theme'
import PdsComplianceNotice from '../components/PdsComplianceNotice'
import { isAttendedStatus, isOnTimeStatus } from '../modules/attendance/attendance-presence'
import QmodsimAnalytics from './QmodsimAnalytics'

ChartJS.register(ArcElement, CategoryScale, LinearScale, Title, Tooltip, Legend)
ChartJS.defaults.font.family = "'Mulish Variable', 'Mulish', system-ui, sans-serif"

function currentAttendanceMonth() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const CHART_COLORS = {
  navy: '#002366',
  gold: '#E1AD01',
  navyTint: '#8091B3',
  goldTint: '#F0D680',
  navyLight: '#B3BDD1',
  goldLight: '#F6E6B3',
}

// Icon Components
const UsersIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28">
    <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/>
  </svg>
)

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28">
    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
  </svg>
)

const ClipboardIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28">
    <path d="M19 3h-4.18C14.4 1.84 13.3 1 12 1c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm2 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/>
  </svg>
)

const CalendarIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28">
    <path d="M20 3h-1V1h-2v2H7V1H5v2H4c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 18H4V8h16v13z"/>
  </svg>
)

const BriefcaseIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28">
    <path d="M20 6h-4V4c0-1.11-.89-2-2-2h-4c-1.11 0-2 .89-2 2v2H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-6 0h-4V4h4v2z"/>
  </svg>
)

const HeartIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28">
    <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
  </svg>
)

const MoneyIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28">
    <path d="M11.8 10.9c-2.27-.59-3-1.2-3-2.15 0-1.09 1.01-1.85 2.7-1.85 1.78 0 2.44.85 2.5 2.1h2.21c-.07-1.72-1.12-3.3-3.21-3.81V3h-3v2.16c-1.94.42-3.5 1.68-3.5 3.61 0 2.31 1.91 3.46 4.7 4.13 2.5.6 3 1.48 3 2.41 0 .69-.49 1.79-2.7 1.79-2.06 0-2.87-.92-2.98-2.1h-2.2c.12 2.19 1.76 3.42 3.68 3.83V21h3v-2.15c1.95-.37 3.5-1.5 3.5-3.55 0-2.84-2.43-3.81-4.7-4.4z"/>
  </svg>
)

const BuildingIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28">
    <path d="M12 7V3H2v18h20V7H12zM6 19H4v-2h2v2zm0-4H4v-2h2v2zm0-4H4V9h2v2zm0-4H4V5h2v2zm4 12H8v-2h2v2zm0-4H8v-2h2v2zm0-4H8V9h2v2zm0-4H8V5h2v2zm10 12h-8v-2h2v-2h-2v-2h2v-2h-2V9h8v10zm-2-8h-2v2h2v-2zm0 4h-2v2h2v-2z"/>
  </svg>
)

function MetricCard({ icon, value, label, subtitle, trend, status, detailTrigger, textValue = false }) {
  return (
    <div {...detailTrigger} style={{
      background: CHART_COLORS.navy,
      borderRadius: 16,
      padding: 16,
      color: 'white',
      position: 'relative',
      overflow: 'hidden',
      boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
        <div style={{
          width: 38,
          height: 38,
          borderRadius: 10,
          background: 'rgba(255,255,255,0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: CHART_COLORS.gold,
          fontSize: 18
        }}>
          {icon}
        </div>
        {trend && (
          <div style={{
            background: 'rgba(225, 173, 1, 0.15)',
            padding: '4px 10px',
            borderRadius: 20,
            fontSize: 11,
            fontWeight: 600,
            color: CHART_COLORS.gold,
            display: 'flex',
            alignItems: 'center',
            gap: 4
          }}>
            <span style={{ fontSize: 13 }}>↗</span> {trend}
          </div>
        )}
        {status && !trend && (
          <div style={{
            background: 'rgba(225, 173, 1, 0.12)',
            padding: '4px 10px',
            borderRadius: 20,
            fontSize: 10,
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.5px',
            color: CHART_COLORS.gold
          }}>
            {status === 'success' && '● Active'}
            {status === 'warning' && '⚠ Pending'}
            {status === 'danger' && '▲ Alert'}
            {status === 'info' && '● Info'}
          </div>
        )}
      </div>
      <div style={{ fontSize: textValue ? 20 : 32, fontWeight: 700, marginBottom: 6, lineHeight: textValue ? 1.3 : 1, letterSpacing: '-0.5px', overflowWrap: 'anywhere' }}>{value}</div>
      <div style={{ fontSize: 13, opacity: 0.7, marginBottom: 10, fontWeight: 500 }}>{label}</div>
      {subtitle && (
        <div style={{ 
          background: 'rgba(225, 173, 1, 0.12)',
          padding: '5px 12px',
          borderRadius: 10,
          fontSize: 12,
          fontWeight: 600,
          color: CHART_COLORS.gold,
          display: 'inline-block'
        }}>
          {subtitle}
        </div>
      )}
    </div>
  )
}

function EmployeeDashboard({ user }) {
  const reconnectVersion = useReconnectVersion()
  const { getAttendance, getPayrollRecords } = useData()
  const [attendance, setAttendance] = useState([])
  const [payrolls, setPayrolls] = useState([])
  const [requests, setRequests] = useState([])
  const [activityError, setActivityError] = useState('')
  const [recordsError, setRecordsError] = useState('')
  const [leaveCredits, setLeaveCredits] = useState(null)
  const activitySequence = useRef(0)
  const leaveSequence = useRef(0)

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const [att, pay] = await Promise.all([
          getAttendance({ emp_id: user.emp_id, month: currentAttendanceMonth() }),
          getPayrollRecords({ emp_id: user.emp_id })
        ])
        if (active) {
          setAttendance(att)
          setPayrolls(pay)
          setRecordsError('')
        }
      } catch (err) {
        if (active) {
          console.error('Dashboard load error:', err)
          setRecordsError('Attendance and payslips could not be loaded.')
        }
      }
    }
    load()
    return () => { active = false }
  }, [user.emp_id, reconnectVersion])

  const loadActivity = async () => {
    const sequence = ++activitySequence.current
    try {
      const [overtime, corrections, slips, history] = await Promise.all([
        apiGet('/overtime'),
        apiGet('/dtr-corrections'),
        apiGet('/pass-slips'),
        apiGet(`/employment-history/${encodeURIComponent(user.emp_id)}`),
      ])
      if (sequence !== activitySequence.current) return
      setRequests([
        ...overtime.filter(item => item.emp_id === user.emp_id).map(item => ({ type: 'Overtime', id: item.overtime_id, date: item.overtime_date, status: item.status })),
        ...corrections.filter(item => item.emp_id === user.emp_id).map(item => ({ type: 'DTR correction', id: item.id, date: item.correction_date, status: item.status })),
        ...slips.filter(item => item.emp_id === user.emp_id).map(item => ({ type: 'O.B. slip', id: item.id, date: item.date, status: item.status })),
        ...history.map(item => ({ type: 'Service record', id: item.id, date: item.effective_date, status: item.change_type.replaceAll('_', ' ') })),
      ].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 8))
      setActivityError('')
    } catch (err) {
      if (sequence === activitySequence.current) setActivityError(err.message || 'Recent activity could not be loaded.')
    }
  }

  useEffect(() => {
    loadActivity()
    return () => { activitySequence.current++ }
  }, [user.emp_id])

  useVisibleRefresh(loadActivity, 20000, ['dtr', 'overtime', 'pass-slips'], Boolean(activityError))

  // Leave credits come from the live leave summary; the credits saved at sign-in are the fallback.
  const loadLeaveCredits = async () => {
    const sequence = ++leaveSequence.current
    try {
      const summary = await apiGet('/leave/summary')
      if (sequence === leaveSequence.current && summary?.balances) setLeaveCredits(summary.balances)
    } catch {
      // Keep showing the credits from sign-in; the Leave page reports errors.
    }
  }
  useEffect(() => {
    loadLeaveCredits()
    return () => { leaveSequence.current++ }
  }, [user.emp_id])
  useVisibleRefresh(loadLeaveCredits, 30000, ['leave'], false)

  const presentDays = attendance.filter(a => isAttendedStatus(a.status)).length
  const lateDays = attendance.filter(a => a.status === 'Late').length

  return (
    <>
      <PageGuide pageId="dashboard" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h1>My Updates</h1>
        </div>
      </div>

      <PdsComplianceNotice />
      {recordsError && <p role="alert">{recordsError}</p>}

      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
        gap: 20, 
        marginBottom: 32 
      }}>
        <MetricCard
          icon={<BriefcaseIcon />} 
          value={user.position} 
          textValue
          label="Current Position"
          subtitle={user.department}
          status="info"
        />
        <MetricCard
          icon={<CalendarIcon />} 
          value={presentDays} 
          label="Days Present (This Month)"
          subtitle={`${lateDays} late arrivals`}
          status="success"
        />
        <MetricCard
          icon={<CalendarIcon />} 
          value={leaveCredits?.vacation_leave ?? user.leave_balances?.vacation_leave ?? 0} 
          label="Vacation Leave Balance"
          subtitle="days remaining"
          status="info"
        />
        <MetricCard 
          icon={<HeartIcon />} 
          value={leaveCredits?.sick_leave ?? user.leave_balances?.sick_leave ?? 0} 
          label="Sick Leave Balance"
          subtitle="days remaining"
          status="info"
        />
      </div>

      <p style={{ margin: '4px 0 16px' }}>
        <Link to="/leave">View leave credits and history</Link>
      </p>

      <h2 className="employee-activity-heading">Recent activity</h2>

      <div className="employee-activity-grid">
        <div className="card">
          <div className="card-header"><h3>Requirements and security</h3></div>
          <div className="card-body">
            <p>Email: {user.email_verified ? 'Verified' : 'Verification required'}</p>
            <Link to="/account/security" className="btn btn-secondary btn-sm">Account Security</Link>
            <p><Link to="/my-profile?tab=pds">Review your PDS and supporting documents</Link></p>
          </div>
        </div>
        <div className="card">
          <div className="card-header"><h3>Recent requests and service history</h3></div>
          <div className="card-body">
            {activityError ? <p role="alert">{activityError}</p> : requests.length === 0
              ? <p>No recent activity.</p>
              : <ul className="dashboard-activity-list">{requests.map(item => <li key={`${item.type}-${item.id}`}><strong>{item.type}</strong><span>{formatDate(item.date)}</span><span>{item.status}</span></li>)}</ul>}
            <div className="dashboard-activity-links"><Link to="/overtime">Overtime</Link><Link to="/dtr-corrections">DTR corrections</Link><Link to="/pass-slips">O.B. slips</Link></div>
          </div>
        </div>
        <div className="card">
          <div className="card-header">
            <h3>Recent payslips</h3>
            <Link to="/my-payslips">
              View All <span style={{ fontSize: 16 }}>→</span>
            </Link>
          </div>
          <div className="card-body dashboard-payslips">
            {recordsError ? <p>Payroll records are unavailable.</p> : payrolls.slice(0, 4).length === 0 ? (
              <p>No payroll records.</p>
            ) : payrolls.slice(0, 4).map(p => (
              <div key={p.payroll_id} className="dashboard-payslip">
                <div>
                  <p>{p.period_start} – {p.period_end}</p>
                  <strong>₱{parseFloat(p.net_pay).toLocaleString()}</strong>
                </div>
                <StatusBadge status={p.status} />
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="card-header"><h3>Recent attendance</h3></div>
          <div className="card-body">
            {recordsError ? <p>Attendance is unavailable.</p> : attendance.length === 0 ? <p>No attendance records this month.</p>
              : <div className="dashboard-attendance-scroll"><table className="dashboard-attendance-table">
                <thead><tr><th>Date</th><th>Name</th><th>Time in</th><th>Time out</th></tr></thead>
                <tbody>{attendance.slice(0, 5).map(item => <tr key={item.log_id}><td>{formatDate(item.date)}</td><td>{[user.first_name, user.last_name].filter(Boolean).join(' ')}</td><td>{item.time_in || '—'}</td><td>{item.time_out || '—'}</td></tr>)}</tbody>
              </table></div>}
            <Link to="/attendance">View attendance</Link>
          </div>
        </div>
      </div>
    </>
  )
}

function RetirementStat({ label, value }) {
  return (
    <div className="retirement-stat">
      <div className="retirement-stat-value">{value}</div>
      <div className="retirement-stat-label">{label}</div>
    </div>
  )
}

function RetirementForecastChart({ forecast, colors }) {
  const { byYear, upcomingCount, lastYear } = forecast
  return (
        <div className="dashboard-forecast-chart">
          <Line role="img" aria-label={`Retirement Forecast: ${byYear.map(item => `${item.year}: ${item.count} employees`).join(', ')}`}
            data={{
              labels: byYear.map(item => String(item.year)),
              datasets: [{
                label: 'Retiring Employees',
                data: byYear.map(item => item.count),
                borderColor: colors.attendees,
                backgroundColor: colors.attendees,
                pointBackgroundColor: colors.surface,
                pointBorderWidth: 2,
                borderWidth: 3,
                pointRadius: 4,
                pointHoverRadius: 6,
                tension: 0,
                fill: false,
              }]
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              animation: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? false : { duration: 250 },
              plugins: {
                legend: { display: false },
                tooltip: {
                  backgroundColor: '#232a36',
                  padding: 12,
                  titleColor: '#fff',
                  bodyColor: '#fff',
                  borderColor: colors.grid,
                  borderWidth: 1,
                  callbacks: {
                    afterBody: () => [`Total: ${upcomingCount} employees retiring by ${lastYear}`]
                  }
                }
              },
              scales: {
                x: { grid: { display: false }, border: { color: colors.grid },
                  ticks: { color: colors.text, font: { size: 11 } },
                  title: { display: true, text: 'Year', color: colors.text } },
                y: {
                  grid: { color: colors.grid },
                  border: { display: false },
                  ticks: { color: colors.text, font: { size: 11 }, stepSize: 1 },
                  beginAtZero: true,
                  title: { display: true, text: 'Retiring employees', color: colors.text }
                }
              }
            }}
          />
        </div>
  )
}

function RetirementForecastBody({ forecast }) {
  const { entries, upcomingCount, reachedCount, missingBirthDate, firstYear, lastYear } = forecast

  return (
    <div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <RetirementStat label={`Retiring ${firstYear} to ${lastYear}`} value={upcomingCount} />
        <RetirementStat label={`Already reached ${COMPULSORY_RETIREMENT_AGE}`} value={reachedCount} />
      </div>
      {entries.length > 0 ? (
        <div role="region" aria-label="Employees in retirement forecast" tabIndex={0}>
          <EmployeeTable rows={entries} label="retirement forecast" dateKey="retirementDate" dateLabel="retirement date" defaultSort="oldest">
            {rows => (
          <table className="retirement-table" aria-label="Compulsory retirement forecast">
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Office</th>
                <th scope="col">Retirement date</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(entry => (
                <tr key={entry.emp_id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{entry.name}</div>
                    <div style={{ fontSize: 11, opacity: 0.6 }}>{entry.position || entry.emp_id}</div>
                  </td>
                  <td>{entry.office || 'Not assigned'}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{formatRetirementDate(entry.retirementDate)}</div>
                    {entry.reached && (
                      <span className="retirement-status">
                        PAST {COMPULSORY_RETIREMENT_AGE}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
            )}
          </EmployeeTable>
        </div>
      ) : (
        <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '40px 0' }}>
          <p style={{ fontSize: 14 }}>No employees reach age {COMPULSORY_RETIREMENT_AGE} in {firstYear} to {lastYear}</p>
          <p style={{ fontSize: 12, marginTop: 8 }}>Succession planning not immediately required</p>
        </div>
      )}

      <p style={{ fontSize: 11, marginTop: 14, lineHeight: 1.5 }}>
        Estimate from each active employee's birth date. Optional or early retirement and
        service extensions are not included.
        {missingBirthDate > 0 && ` ${missingBirthDate} active employee${missingBirthDate === 1 ? '' : 's'} without a valid birth date ${missingBirthDate === 1 ? 'is' : 'are'} excluded.`}
      </p>
    </div>
  )
}

function HRDashboard({ user, view = 'updates' }) {
  const reconnectVersion = useReconnectVersion()
  const { getEmployees, getPayrollSummary } = useData()
  const { theme } = useTheme()
  const chartColors = CHART_THEMES[theme]
  const [employees, setEmployees] = useState([])
  const [payrollSummary, setPayrollSummary] = useState({ draft_count: 0 })
  const [detailsLoading, setDetailsLoading] = useState(true)
  const [detailsError, setDetailsError] = useState('')
  const detailsLoaded = useRef(false)
  const detailsView = useRef(view)
  const [resetCount, setResetCount] = useState(null)
  const [resetError, setResetError] = useState('')

  useEffect(() => {
    if (view !== 'updates') return
    let active = true
    let inFlight = false
    let pending = false
    let failed = false
    const load = async (queue = false) => {
      if (inFlight) { if (queue) pending = true; return }
      inFlight = true
      try {
        const rows = await apiGet('/auth/password-reset-requests')
        if (active) { setResetCount(rows.length); setResetError(''); failed = false }
      } catch {
        if (active) { setResetError('Password reset notifications could not be loaded.'); failed = true }
      } finally {
        inFlight = false
        if (pending && active) { pending = false; load() }
      }
    }
    const onUpdate = event => {
      if (document.visibilityState === 'visible' && ['*', 'password-resets'].includes(event.detail)) load(true)
    }
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    load()
    const timer = setInterval(() => {
      if (!isLiveRefreshConnected() || failed) onVisible()
    }, 15000)
    window.addEventListener(LIVE_REFRESH_EVENT, onUpdate)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener(LIVE_REFRESH_EVENT, onUpdate)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [view])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (!detailsLoaded.current || detailsView.current !== view) setDetailsLoading(true)
      detailsView.current = view
      setDetailsError('')
      try {
        const [emp, summary] = await Promise.all([
          getEmployees(), view === 'updates' ? getPayrollSummary() : Promise.resolve(null)
        ])
        if (cancelled) return
        detailsLoaded.current = true
        setEmployees(emp)
        if (summary) setPayrollSummary(summary)
      } catch (err) {
        if (cancelled) return
        console.error('HR Dashboard load error:', err)
        setDetailsError('Workforce details could not be loaded. Reload the dashboard to try again.')
      } finally { if (!cancelled) setDetailsLoading(false) }
    }
    load()
    return () => { cancelled = true }
  }, [view, reconnectVersion])

  const analyticsEmployees = employees
  const active = analyticsEmployees.filter(e => e.status === 'Active')
  const retirementForecast = buildRetirementForecast(analyticsEmployees)
  const draftCount = payrollSummary.draft_count

  const byGender = categoryCounts(active, genderCategory)

  // Employment Type Distribution
  const byType = active.reduce((acc, e) => {
    const type = e.employee_type || 'Permanent'
    acc[type] = (acc[type] || 0) + 1
    return acc
  }, {})

  const byPlantilla = categoryCounts(active, plantillaCategory)

  return (
    <>
      <PageGuide pageId="dashboard" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h1>{view === 'analytics' ? 'Workforce Analytics' : 'Workforce Updates'}</h1>
          <p>{view === 'analytics'
            ? 'Demographics, forecasts and workforce trends'
            : 'Workforce status, pending approvals and documentation follow-up'}</p>
        </div>
      </div>

      {view === 'updates' && (
        <>
        {detailsLoaded.current && detailsError && <p role="alert">{detailsError}</p>}
        {resetError ? <p role="alert">{resetError}</p> : resetCount > 0 &&
          <div className="alert alert-warning">Password reset requests awaiting review: {resetCount}. <Link to="/account/security">Review requests</Link></div>}
        <div className="dashboard-updates-layout">
          <div className="dashboard-updates-grid">
            <DashboardMetricDetails label="Total Headcount" employees={employees} loading={detailsLoading} error={detailsLoaded.current ? '' : detailsError}>
            {detailTrigger => <MetricCard detailTrigger={detailTrigger}
              icon={<UsersIcon />}
              value={employees.length}
              label="Total Headcount"
              subtitle={`${active.length} active`}
              trend="+4.2%"
            />}
            </DashboardMetricDetails>
            <DashboardMetricDetails label="Active Employees" employees={active} loading={detailsLoading} error={detailsLoaded.current ? '' : detailsError}>
            {detailTrigger => <MetricCard detailTrigger={detailTrigger}
              icon={<CheckIcon />}
              value={active.length}
              label="Active Employees"
              subtitle={employees.length ? `${((active.length / employees.length) * 100).toFixed(1)}% of total` : 'No employees yet'}
              status="success"
            />}
            </DashboardMetricDetails>
            <DashboardMetricDetails label="Draft Payrolls" employees={employees} drafts loading={detailsLoading} error={detailsLoaded.current ? '' : detailsError}>
            {detailTrigger => <MetricCard detailTrigger={detailTrigger}
              icon={<ClipboardIcon />}
              value={draftCount}
              label="Draft Payrolls"
              subtitle="Awaiting approval"
              status={draftCount > 0 ? "warning" : "success"}
            />}
            </DashboardMetricDetails>
          </div>
          <DashboardRequests />
        </div>
        </>
      )}

      {view === 'analytics' && (<>
      {detailsLoading && <p role="status">Loading workforce analytics...</p>}
      {detailsError && <p role="alert">{detailsError}</p>}
      <div style={{ marginBottom: 24 }}>
        <h2 className="dashboard-analytics-heading">
          WORKFORCE DEMOGRAPHICS
        </h2>
      </div>

      <WorkforceDemographics gender={byGender} employment={byType} plantilla={byPlantilla} employees={active} />

      <div style={{ marginBottom: 24, marginTop: 32 }}>
        <h2 className="dashboard-analytics-heading">
          PREDICTIVE ANALYSIS
        </h2>
      </div>

      <div className="dashboard-forecast-grid">
        <div className="workforce-chart dashboard-retirement-card workforce-analytics-outlined">
          <div className="dashboard-retirement-header">
            <div>
              <h3>Retirement Forecast (Next 5 Years)</h3>
              <p>Compulsory retirement at age {COMPULSORY_RETIREMENT_AGE} (Civil Service Commission) - Succession Planning</p>
            </div>
            <div className="dashboard-retirement-icon" aria-hidden="true">
              <CalendarIcon />
            </div>
          </div>
          <RetirementForecastChart forecast={retirementForecast} colors={chartColors} />
        </div>

      </div>

      <QmodsimAnalytics />

      <section className="workforce-chart dashboard-retirement-details workforce-analytics-outlined" aria-labelledby="retirement-employees-heading">
        <h3 id="retirement-employees-heading" style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>
          Compulsory Retirement Employee List
        </h3>
        <RetirementForecastBody forecast={retirementForecast} />
      </section>

      </>)}

    </>
  )
}

function SupervisorDashboard({ user }) {
  const reconnectVersion = useReconnectVersion()
  const { getEmployees, getAttendance } = useData()
  const [teamAttendance, setTeamAttendance] = useState([])
  const [employees, setEmployees] = useState([])

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const [att, emp] = await Promise.all([
          getAttendance({ month: currentAttendanceMonth() }),
          getEmployees()
        ])
        if (active) {
          setTeamAttendance(att)
          setEmployees(emp)
        }
      } catch (err) { if (active) console.error('Supervisor Dashboard load error:', err) }
    }
    load()
    return () => { active = false }
  }, [reconnectVersion])

  const teamSize = employees.filter(e => e.department === user.department && e.status === 'Active').length
  const presentToday = teamAttendance.filter(a => isOnTimeStatus(a.status)).length
  const lateToday = teamAttendance.filter(a => a.status === 'Late').length

  return (
    <>
      <PageGuide pageId="dashboard" />
      
      <div style={{ marginBottom: 32 }}>
        <h1 style={{ fontSize: 32, fontWeight: 700, marginBottom: 8, color: CHART_COLORS.navy }}>
          Team Updates
        </h1>
        <p style={{ color: '#64748b', fontSize: 14 }}>
          {user.department} — PRESIDENTIAL COMMISSION ON GOOD GOVERNMENT
        </p>
      </div>

      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
        gap: 20, 
        marginBottom: 32 
      }}>
        <MetricCard 
          icon={<BriefcaseIcon />} 
          value={user.position} 
          label="Your Position"
          subtitle={user.department}
          status="info"
        />
        <MetricCard 
          icon={<UsersIcon />} 
          value={teamSize} 
          label={`${user.department} Team Size`}
          subtitle="Active members"
          status="success"
        />
        <MetricCard 
          icon={<CheckIcon />} 
          value={presentToday} 
          label="Team Present (Nov)"
          subtitle={`${lateToday} late arrivals`}
          status="success"
        />
      </div>

    </>
  )
}

function PayrollDashboard({ user }) {
  const reconnectVersion = useReconnectVersion()
  const { getPayrollSummary, getEmployees } = useData()
  const [summary, setSummary] = useState({ draft_count: 0, released_count: 0, released_net_total: 0, recent: [] })
  const [employees, setEmployees] = useState([])

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const [pay, emp] = await Promise.all([getPayrollSummary(), getEmployees()])
        if (active) {
          setSummary(pay)
          setEmployees(emp)
        }
      } catch (err) { if (active) console.error('Payroll Dashboard load error:', err) }
    }
    load()
    return () => { active = false }
  }, [reconnectVersion])

  const releasedCount = summary.released_count
  const draftCount = summary.draft_count
  const totalNet = summary.released_net_total
  const recentPayrolls = summary.recent
  const activeEmployees = employees.filter(e => e.status === 'Active').length

  return (
    <>
      <PageGuide pageId="dashboard" />
      
      <div style={{ marginBottom: 32 }}>
        <h1 style={{ fontSize: 32, fontWeight: 700, marginBottom: 8, color: CHART_COLORS.navy }}>
          Payroll Updates
        </h1>
        <p style={{ color: '#64748b', fontSize: 14 }}>
          PRESIDENTIAL COMMISSION ON GOOD GOVERNMENT
        </p>
      </div>

      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
        gap: 20, 
        marginBottom: 32 
      }}>
        <MetricCard 
          icon={<UsersIcon />} 
          value={activeEmployees} 
          label="Active Employees"
          subtitle="Eligible for payroll"
          status="success"
        />
        <MetricCard 
          icon={<CheckIcon />} 
          value={releasedCount} 
          label="Released Payslips"
          subtitle="Current period"
          status="success"
        />
        <MetricCard 
          icon={<ClipboardIcon />} 
          value={draftCount} 
          label="Draft Payrolls"
          subtitle={draftCount > 0 ? "Awaiting approval" : "All processed"}
          status={draftCount > 0 ? "warning" : "success"}
        />
        <MetricCard 
          icon={<MoneyIcon />} 
          value={`₱${(totalNet / 1000000).toFixed(2)}M`} 
          label="Total Net Pay"
          subtitle="Released payrolls"
          status="info"
        />
      </div>

      <div style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 16, color: CHART_COLORS.navy }}>
          RECENT PAYROLL RECORDS
        </h2>
      </div>

      <div style={{
        background: CHART_COLORS.navy,
        borderRadius: 24,
        padding: 28,
        color: 'white',
        boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <h3 style={{ fontSize: 16, fontWeight: 600 }}>Latest Payroll Entries</h3>
          <Link to="/payroll" style={{ 
            color: CHART_COLORS.gold,
            fontSize: 13, 
            textDecoration: 'none',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 4
          }}>
            View All <span style={{ fontSize: 16 }}>→</span>
          </Link>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {recentPayrolls.map(p => (
            <div key={p.payroll_id} style={{
              background: 'rgba(255, 255, 255, 0.05)',
              borderRadius: 10,
              padding: '12px 16px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              transition: 'all 0.2s ease',
              cursor: 'pointer',
              border: '1px solid rgba(255, 255, 255, 0.08)'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(225, 173, 1, 0.1)'
              e.currentTarget.style.borderColor = 'rgba(225, 173, 1, 0.3)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)'
              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)'
            }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>{p.emp_id}</div>
                <div style={{ fontSize: 11, opacity: 0.6 }}>{p.period_start} → {p.period_end}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 16, fontWeight: 700, color: CHART_COLORS.gold }}>₱{parseFloat(p.net_pay).toLocaleString()}</div>
                  <div style={{ fontSize: 9, opacity: 0.5, marginTop: 1 }}>NET PAY</div>
                </div>
                <StatusBadge status={p.status} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

function StatusBadge({ status }) {
  const statusConfig = {
    'Active': { bg: CHART_COLORS.navyLight, text: 'Active' },
    'Present': { bg: CHART_COLORS.navyLight, text: 'Present' },
    'Approved': { bg: CHART_COLORS.navyLight, text: 'Approved' },
    'Released': { bg: CHART_COLORS.navyLight, text: 'Released' },
    'Pending': { bg: CHART_COLORS.gold, text: 'Pending' },
    'Late': { bg: CHART_COLORS.gold, text: 'Late' },
    'Draft': { bg: CHART_COLORS.gold, text: 'Draft' },
    'Pending Supervisor Approval': { bg: CHART_COLORS.gold, text: 'Pending' },
    'Inactive': { bg: CHART_COLORS.navyLight, text: 'Inactive' },
    'Absent': { bg: CHART_COLORS.gold, text: 'Absent' },
    'Rejected': { bg: CHART_COLORS.gold, text: 'Rejected' },
  }
  
  const config = statusConfig[status] || { bg: CHART_COLORS.navyLight, text: status }
  
  return (
    <span style={{
      background: config.bg,
      color: CHART_COLORS.navy,
      padding: '4px 12px',
      borderRadius: 12,
      fontSize: 11,
      fontWeight: 600,
      textTransform: 'uppercase',
      letterSpacing: '0.5px',
      display: 'inline-block'
    }}>
      {config.text}
    </span>
  )
}

const isWorkforceRole = role => role === 'HR Administrator' || role === 'Super Administrator'

// Canvas text needs a redraw if the bundled font finishes loading after a chart.
function useChartFontRedraw() {
  useEffect(() => {
    let active = true
    document.fonts?.ready.then(() => {
      if (active) Object.values(ChartJS.instances).forEach(chart => chart.update('none'))
    })
    return () => { active = false }
  }, [])
}

// Dashboard module 1 (/dashboard): current figures and recent items for each role.
export default function Dashboard() {
  const { user } = useAuth()
  useChartFontRedraw()
  if (!user) return null
  const role = user.role
  if (isWorkforceRole(role)) return <HRDashboard user={user} view="updates" />
  if (role === 'Department Supervisor') return <SupervisorDashboard user={user} />
  if (role === 'Payroll Officer' || role === 'Finance / Auditor') return <PayrollDashboard user={user} />
  return <EmployeeDashboard user={user} />
}

// Dashboard module 2 (/dashboard/analytics): the charts.
export function DashboardAnalytics() {
  const { user } = useAuth()
  useChartFontRedraw()
  if (!user) return null
  if (isWorkforceRole(user.role) || user.role === 'Department Supervisor') return <HRDashboard user={user} view="analytics" />
  return <Navigate to="/dashboard" replace />
}
