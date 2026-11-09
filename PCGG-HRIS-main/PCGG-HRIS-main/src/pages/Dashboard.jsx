import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { Link } from 'react-router-dom'
import { formatDate } from '../utils/api'
import PageGuide from '../components/PageGuide'
import { Chart as ChartJS, ArcElement, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend } from 'chart.js'
import { Pie, Bar } from 'react-chartjs-2'
import { buildRetirementForecast, formatRetirementDate, COMPULSORY_RETIREMENT_AGE } from '../modules/core-hr/retirement-forecast'
import './Dashboard.css'

ChartJS.register(ArcElement, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend)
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

// Tints keep multi-category charts distinct and visible on the navy cards.
const CHART_SERIES = [
  CHART_COLORS.gold, CHART_COLORS.navyTint, CHART_COLORS.goldTint,
  CHART_COLORS.navyLight, '#C7A23C', '#99A7C2', CHART_COLORS.goldLight, '#CCD3E0'
]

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

const ChartIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28">
    <path d="M3.5 18.49l6-6.01 4 4L22 6.92l-1.41-1.41-7.09 7.97-4-4L2 16.99z"/>
  </svg>
)

const BuildingIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28">
    <path d="M12 7V3H2v18h20V7H12zM6 19H4v-2h2v2zm0-4H4v-2h2v2zm0-4H4V9h2v2zm0-4H4V5h2v2zm4 12H8v-2h2v2zm0-4H8v-2h2v2zm0-4H8V9h2v2zm0-4H8V5h2v2zm10 12h-8v-2h2v-2h-2v-2h2v-2h-2V9h8v10zm-2-8h-2v2h2v-2zm0 4h-2v2h2v-2z"/>
  </svg>
)

function MetricCard({ icon, value, label, subtitle, trend, status }) {
  return (
    <div style={{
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
      <div style={{ fontSize: 32, fontWeight: 700, marginBottom: 6, lineHeight: 1, letterSpacing: '-0.5px' }}>{value}</div>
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
  const { getAttendance, getPayrollRecords } = useData()
  const [attendance, setAttendance] = useState([])
  const [payrolls, setPayrolls] = useState([])

  useEffect(() => {
    const load = async () => {
      try {
        const [att, pay] = await Promise.all([
          getAttendance({ emp_id: user.emp_id, month: currentAttendanceMonth() }),
          getPayrollRecords({ emp_id: user.emp_id })
        ])
        setAttendance(att)
        setPayrolls(pay)
      } catch (err) { console.error('Dashboard load error:', err) }
    }
    load()
  }, [])

  const presentDays = attendance.filter(a => a.status === 'Present' || a.status === 'Late').length
  const lateDays = attendance.filter(a => a.status === 'Late').length

  return (
    <>
      <PageGuide pageId="dashboard" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h1>My Dashboard</h1>
        </div>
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
          label="Current Position"
          subtitle={user.department}
          status="info"
        />
        <MetricCard 
          icon={<CalendarIcon />} 
          value={presentDays} 
          label="Days Present (Nov)"
          subtitle={`${lateDays} late arrivals`}
          status="success"
        />
        <MetricCard 
          icon={<CalendarIcon />} 
          value={user.leave_balances?.vacation_leave ?? 0} 
          label="Vacation Leave Balance"
          subtitle="days remaining"
          status="info"
        />
        <MetricCard 
          icon={<HeartIcon />} 
          value={user.leave_balances?.sick_leave ?? 0} 
          label="Sick Leave Balance"
          subtitle="days remaining"
          status="info"
        />
      </div>

      <div style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 16, color: CHART_COLORS.navy }}>
          RECENT ACTIVITY
        </h2>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 400px), 1fr))', gap: 20 }}>
        <div style={{
          background: CHART_COLORS.navy,
          borderRadius: 24,
          padding: 28,
          color: 'white',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
            <h3 style={{ fontSize: 16, fontWeight: 600 }}>Recent Payslips</h3>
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {payrolls.slice(0, 4).length === 0 ? (
              <p style={{ opacity: 0.6, fontSize: 14 }}>No payroll records.</p>
            ) : payrolls.slice(0, 4).map(p => (
              <div key={p.payroll_id} style={{
                background: 'rgba(255,255,255,0.06)',
                borderRadius: 12,
                padding: 14,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                border: '1px solid rgba(255,255,255,0.08)'
              }}>
                <div>
                  <p style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>{p.period_start} – {p.period_end}</p>
                  <p style={{ fontSize: 15, color: CHART_COLORS.gold, fontWeight: 700 }}>₱{parseFloat(p.net_pay).toLocaleString()}</p>
                </div>
                <StatusBadge status={p.status} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}

function RetirementStat({ label, value }) {
  return (
    <div style={{ background: 'rgba(255,255,255,0.06)', borderRadius: 12, padding: '10px 16px', minWidth: 140 }}>
      <div style={{ fontSize: 24, fontWeight: 700, color: CHART_COLORS.gold, lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: 11, opacity: 0.7, marginTop: 4 }}>{label}</div>
    </div>
  )
}

function RetirementForecastChart({ forecast }) {
  const { byYear, upcomingCount, lastYear } = forecast
  return (
        <div className="dashboard-forecast-chart">
          <Bar
            data={{
              labels: byYear.map(item => String(item.year)),
              datasets: [{
                label: 'Retiring Employees',
                data: byYear.map(item => item.count),
                backgroundColor: CHART_SERIES,
                borderRadius: 8,
                barThickness: 40
              }]
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: { display: false },
                tooltip: {
                  backgroundColor: 'rgba(0,0,0,0.8)',
                  padding: 12,
                  titleColor: '#fff',
                  bodyColor: '#fff',
                  borderColor: 'rgba(225, 173, 1, 0.3)',
                  borderWidth: 1,
                  callbacks: {
                    afterBody: () => [`Total: ${upcomingCount} employees retiring by ${lastYear}`]
                  }
                }
              },
              scales: {
                x: { grid: { display: false }, ticks: { color: '#fff', font: { size: 11 } } },
                y: {
                  grid: { color: 'rgba(255,255,255,0.1)' },
                  ticks: { color: '#fff', font: { size: 11 }, stepSize: 1 },
                  beginAtZero: true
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
        <div className="retirement-list" role="region" aria-label="Employees in retirement forecast" tabIndex={0}>
          <table className="retirement-table" aria-label="Compulsory retirement forecast">
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Office</th>
                <th scope="col">Retirement date</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(entry => (
                <tr key={entry.emp_id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{entry.name}</div>
                    <div style={{ fontSize: 11, opacity: 0.6 }}>{entry.position || entry.emp_id}</div>
                  </td>
                  <td>{entry.office || 'Not assigned'}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{formatRetirementDate(entry.retirementDate)}</div>
                    {entry.reached && (
                      <span style={{
                        background: CHART_COLORS.gold, color: CHART_COLORS.navy, borderRadius: 8,
                        padding: '1px 8px', fontSize: 10, fontWeight: 700, display: 'inline-block', marginTop: 3
                      }}>
                        PAST {COMPULSORY_RETIREMENT_AGE}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ textAlign: 'center', opacity: 0.6, padding: '40px 0' }}>
          <p style={{ fontSize: 14 }}>No employees reach age {COMPULSORY_RETIREMENT_AGE} in {firstYear} to {lastYear}</p>
          <p style={{ fontSize: 12, marginTop: 8 }}>Succession planning not immediately required</p>
        </div>
      )}

      <p style={{ fontSize: 11, opacity: 0.6, marginTop: 14, lineHeight: 1.5 }}>
        Estimate from each active employee's birth date. Optional or early retirement and
        service extensions are not included.
        {missingBirthDate > 0 && ` ${missingBirthDate} active employee${missingBirthDate === 1 ? '' : 's'} without a valid birth date ${missingBirthDate === 1 ? 'is' : 'are'} excluded.`}
      </p>
    </div>
  )
}

function HRDashboard({ user }) {
  const { getEmployees, getPayrollSummary } = useData()
  const [employees, setEmployees] = useState([])
  const [payrollSummary, setPayrollSummary] = useState({ draft_count: 0 })

  useEffect(() => {
    const load = async () => {
      try {
        const [emp, summary] = await Promise.all([
          getEmployees(), getPayrollSummary()
        ])
        setEmployees(emp)
        setPayrollSummary(summary)
      } catch (err) { console.error('HR Dashboard load error:', err) }
    }
    load()
  }, [])

  const active = employees.filter(e => e.status === 'Active')
  const retirementForecast = buildRetirementForecast(employees)
  const draftCount = payrollSummary.draft_count

  // Gender Distribution
  const byGender = active.reduce((acc, e) => {
    const gender = e.pds?.sex || 'Not Specified'
    acc[gender] = (acc[gender] || 0) + 1
    return acc
  }, {})

  // Employment Type Distribution
  const byType = active.reduce((acc, e) => {
    const type = e.employee_type || 'Permanent'
    acc[type] = (acc[type] || 0) + 1
    return acc
  }, {})

  // Department Distribution
  const byDept = active.reduce((acc, e) => {
    acc[e.department] = (acc[e.department] || 0) + 1
    return acc
  }, {})

  // Plantilla Distribution — by the seat's official department
  const byPlantilla = active.reduce((acc, e) => {
    const key = e.plantilla_id ? (e.official_department_name || 'Unassigned Office') : 'No Plantilla Item'
    acc[key] = (acc[key] || 0) + 1
    return acc
  }, {})

  // Age Distribution
  const byAge = active.reduce((acc, e) => {
    if (e.pds?.date_of_birth) {
      const age = new Date().getFullYear() - new Date(e.pds.date_of_birth).getFullYear()
      if (age < 30) acc['20-29'] = (acc['20-29'] || 0) + 1
      else if (age < 40) acc['30-39'] = (acc['30-39'] || 0) + 1
      else if (age < 50) acc['40-49'] = (acc['40-49'] || 0) + 1
      else if (age < 60) acc['50-59'] = (acc['50-59'] || 0) + 1
      else acc['60+'] = (acc['60+'] || 0) + 1
    }
    return acc
  }, {})

  // Civil Status Distribution
  const byCivilStatus = active.reduce((acc, e) => {
    const status = e.pds?.civil_status || 'Not Specified'
    acc[status] = (acc[status] || 0) + 1
    return acc
  }, {})

  return (
    <>
      <PageGuide pageId="dashboard" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h1>Workforce Dashboard</h1>
        </div>
      </div>

      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
        gap: 20, 
        marginBottom: 32 
      }}>
        <MetricCard 
          icon={<UsersIcon />} 
          value={employees.length} 
          label="Total Headcount"
          subtitle={`${active.length} active`}
          trend="+4.2%"
        />
        <MetricCard 
          icon={<CheckIcon />} 
          value={active.length} 
          label="Active Employees"
          subtitle={`${((active.length / employees.length) * 100).toFixed(1)}% of total`}
          status="success"
        />
        <MetricCard 
          icon={<ClipboardIcon />} 
          value={draftCount} 
          label="Draft Payrolls"
          subtitle="Awaiting approval"
          status={draftCount > 0 ? "warning" : "success"}
        />
      </div>

      <div style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 16, color: CHART_COLORS.navy }}>
          WORKFORCE DEMOGRAPHICS
        </h2>
      </div>

      {/* Demographics: 3 cards per row */}
      <div className="responsive-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 20, marginBottom: 32 }}>
        <div style={{
          background: CHART_COLORS.navy,
          borderRadius: 24,
          padding: 18,
          color: 'white',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Gender Distribution</h3>
              <p style={{ fontSize: 12, opacity: 0.6 }}>Male vs Female — Total: {active.length}</p>
            </div>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'rgba(225, 173, 1, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: CHART_COLORS.gold
            }}>
              <UsersIcon />
            </div>
          </div>
          <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Pie
              data={{
                labels: Object.keys(byGender),
                datasets: [{
                  data: Object.values(byGender),
                  backgroundColor: CHART_SERIES,
                  borderWidth: 0
                }]
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: {
                    position: 'bottom',
                    labels: {
                      color: '#fff',
                      padding: 15,
                      font: { size: 12 },
                      usePointStyle: true,
                      pointStyle: 'circle'
                    }
                  },
                  tooltip: {
                    backgroundColor: 'rgba(0,0,0,0.8)',
                    padding: 12,
                    titleColor: '#fff',
                    bodyColor: '#fff',
                    borderColor: 'rgba(225, 173, 1, 0.3)',
                    borderWidth: 1,
                    callbacks: {
                      label: function(context) {
                        const total = context.dataset.data.reduce((a, b) => a + b, 0)
                        const percentage = ((context.parsed / total) * 100).toFixed(1)
                        return `${context.label}: ${context.parsed} (${percentage}%)`
                      }
                    }
                  }
                }
              }}
            />
          </div>
        </div>

        <div style={{
          background: CHART_COLORS.navy,
          borderRadius: 24,
          padding: 18,
          color: 'white',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Employment Status</h3>
              <p style={{ fontSize: 12, opacity: 0.6 }}>Permanent, Contractual, Casual, etc.</p>
            </div>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'rgba(225, 173, 1, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: CHART_COLORS.gold
            }}>
              <BriefcaseIcon />
            </div>
          </div>
          <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Bar
              data={{
                labels: Object.keys(byType),
                datasets: [{
                  label: 'Employees',
                  data: Object.values(byType),
                  backgroundColor: CHART_SERIES,
                  borderRadius: 8,
                  barThickness: 50
                }]
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { display: false },
                  tooltip: {
                    backgroundColor: 'rgba(0,0,0,0.8)',
                    padding: 12,
                    titleColor: '#fff',
                    bodyColor: '#fff',
                    borderColor: 'rgba(225, 173, 1, 0.3)',
                    borderWidth: 1
                  }
                },
                scales: {
                  x: {
                    grid: { display: false },
                    ticks: { color: '#fff', font: { size: 11 } }
                  },
                  y: {
                    grid: { color: 'rgba(255,255,255,0.1)' },
                    ticks: { color: '#fff', font: { size: 11 } },
                    beginAtZero: true
                  }
                }
              }}
            />
          </div>
        </div>
      {/* Row 2: Department & Cost Centers — continued in same grid */}
        <div style={{
          background: CHART_COLORS.navy,
          borderRadius: 24,
          padding: 18,
          color: 'white',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Headcount by Department</h3>
              <p style={{ fontSize: 12, opacity: 0.6 }}>Active employees per department</p>
            </div>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'rgba(225, 173, 1, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: CHART_COLORS.gold
            }}>
              <BuildingIcon />
            </div>
          </div>
          <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Pie
              data={{
                labels: Object.keys(byDept).slice(0, 8),
                datasets: [{
                  data: Object.values(byDept).slice(0, 8),
                  backgroundColor: CHART_SERIES,
                  borderWidth: 0
                }]
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: {
                    position: 'bottom',
                    labels: {
                      color: '#fff',
                      padding: 12,
                      font: { size: 10 },
                      usePointStyle: true,
                      pointStyle: 'circle'
                    }
                  },
                  tooltip: {
                    backgroundColor: 'rgba(0,0,0,0.8)',
                    padding: 12,
                    titleColor: '#fff',
                    bodyColor: '#fff',
                    borderColor: 'rgba(225, 173, 1, 0.3)',
                    borderWidth: 1,
                    callbacks: {
                      label: function(context) {
                        const total = context.dataset.data.reduce((a, b) => a + b, 0)
                        const percentage = ((context.parsed / total) * 100).toFixed(1)
                        return `${context.label}: ${context.parsed} (${percentage}%)`
                      }
                    }
                  }
                }
              }}
            />
          </div>
        </div>

        <div style={{
          background: CHART_COLORS.navy,
          borderRadius: 24,
          padding: 18,
          color: 'white',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Plantilla Distribution</h3>
              <p style={{ fontSize: 12, opacity: 0.6 }}>Employees by plantilla office</p>
            </div>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'rgba(225, 173, 1, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: CHART_COLORS.gold
            }}>
              <MoneyIcon />
            </div>
          </div>
          <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Bar
              data={{
                labels: Object.keys(byPlantilla).slice(0, 7),
                datasets: [{
                  label: 'Employees',
                  data: Object.values(byPlantilla).slice(0, 7),
                  backgroundColor: CHART_SERIES,
                  borderRadius: 8,
                  barThickness: 20
                }]
              }}
              options={{
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { display: false },
                  tooltip: {
                    backgroundColor: 'rgba(0,0,0,0.8)',
                    padding: 12,
                    titleColor: '#fff',
                    bodyColor: '#fff',
                    borderColor: 'rgba(225, 173, 1, 0.3)',
                    borderWidth: 1
                  }
                },
                scales: {
                  x: {
                    grid: { color: 'rgba(255,255,255,0.1)' },
                    ticks: { color: '#fff', font: { size: 11 }, precision: 0 },
                    beginAtZero: true
                  },
                  y: {
                    grid: { display: false },
                    ticks: { color: '#fff', font: { size: 11 } }
                  }
                }
              }}
            />
          </div>
        </div>
      {/* Row 3: Age Distribution & Civil Status — continued in same grid */}
        <div style={{
          background: CHART_COLORS.navy,
          borderRadius: 24,
          padding: 18,
          color: 'white',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Age Group Distribution</h3>
              <p style={{ fontSize: 12, opacity: 0.6 }}>20-30, 31-40, 41-50, 51-60, 60+</p>
            </div>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'rgba(225, 173, 1, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: CHART_COLORS.gold
            }}>
              <CalendarIcon />
            </div>
          </div>
          <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Bar
              data={{
                labels: ['20-29', '30-39', '40-49', '50-59', '60+'],
                datasets: [{
                  label: 'Employees',
                  data: [
                    byAge['20-29'] || 0,
                    byAge['30-39'] || 0,
                    byAge['40-49'] || 0,
                    byAge['50-59'] || 0,
                    byAge['60+'] || 0
                  ],
                  backgroundColor: CHART_SERIES,
                  borderRadius: 8,
                  barThickness: 50
                }]
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { display: false },
                  tooltip: {
                    backgroundColor: 'rgba(0,0,0,0.8)',
                    padding: 12,
                    titleColor: '#fff',
                    bodyColor: '#fff',
                    borderColor: 'rgba(225, 173, 1, 0.3)',
                    borderWidth: 1
                  }
                },
                scales: {
                  x: {
                    grid: { display: false },
                    ticks: { color: '#fff', font: { size: 11 } }
                  },
                  y: {
                    grid: { color: 'rgba(255,255,255,0.1)' },
                    ticks: { color: '#fff', font: { size: 11 } },
                    beginAtZero: true
                  }
                }
              }}
            />
          </div>
        </div>

        <div style={{
          background: CHART_COLORS.navy,
          borderRadius: 24,
          padding: 18,
          color: 'white',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Civil Status</h3>
              <p style={{ fontSize: 12, opacity: 0.6 }}>Single, Married, Widowed, Separated</p>
            </div>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'rgba(225, 173, 1, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: CHART_COLORS.gold
            }}>
              <HeartIcon />
            </div>
          </div>
          <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Pie
              data={{
                labels: Object.keys(byCivilStatus),
                datasets: [{
                  data: Object.values(byCivilStatus),
                  backgroundColor: CHART_SERIES,
                  borderWidth: 0
                }]
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: {
                    position: 'bottom',
                    labels: {
                      color: '#fff',
                      padding: 15,
                      font: { size: 11 },
                      usePointStyle: true,
                      pointStyle: 'circle'
                    }
                  },
                  tooltip: {
                    backgroundColor: 'rgba(0,0,0,0.8)',
                    padding: 12,
                    titleColor: '#fff',
                    bodyColor: '#fff',
                    borderColor: 'rgba(225, 173, 1, 0.3)',
                    borderWidth: 1,
                    callbacks: {
                      label: function(context) {
                        const total = context.dataset.data.reduce((a, b) => a + b, 0)
                        const percentage = ((context.parsed / total) * 100).toFixed(1)
                        return `${context.label}: ${context.parsed} (${percentage}%)`
                      }
                    }
                  }
                }
              }}
            />
          </div>
        </div>
      </div>

      <div style={{ marginBottom: 24, marginTop: 32 }}>
        <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 16, color: CHART_COLORS.navy }}>
          PREDICTIVE ANALYTICS & INSIGHTS
        </h2>
      </div>

      {/* Row 4: Retirement Forecast & Tenure Distribution */}
      <div className="dashboard-forecast-grid">
        <div style={{
          background: CHART_COLORS.navy,
          borderRadius: 24,
          padding: 28,
          color: 'white',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Retirement Forecast (Next 5 Years)</h3>
              <p style={{ fontSize: 12, opacity: 0.6 }}>Compulsory retirement at age {COMPULSORY_RETIREMENT_AGE} (Civil Service Commission) - Succession Planning</p>
            </div>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'rgba(225, 173, 1, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: CHART_COLORS.gold
            }}>
              <CalendarIcon />
            </div>
          </div>
          <RetirementForecastChart forecast={retirementForecast} />
        </div>

        <div style={{
          background: CHART_COLORS.navy,
          borderRadius: 24,
          padding: 28,
          color: 'white',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Tenure Distribution</h3>
              <p style={{ fontSize: 12, opacity: 0.6 }}>Years of service — Retention insights</p>
            </div>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'rgba(225, 173, 1, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: CHART_COLORS.gold
            }}>
              <BriefcaseIcon />
            </div>
          </div>
          <div className="dashboard-forecast-chart">
            {(() => {
              const tenureData = active.reduce((acc, e) => {
                if (e.date_hired) {
                  const years = Math.floor((new Date() - new Date(e.date_hired)) / (365.25 * 24 * 60 * 60 * 1000))
                  if (years < 1) acc['< 1 year'] = (acc['< 1 year'] || 0) + 1
                  else if (years < 3) acc['1-2 years'] = (acc['1-2 years'] || 0) + 1
                  else if (years < 5) acc['3-4 years'] = (acc['3-4 years'] || 0) + 1
                  else if (years < 10) acc['5-9 years'] = (acc['5-9 years'] || 0) + 1
                  else acc['10+ years'] = (acc['10+ years'] || 0) + 1
                }
                return acc
              }, {})
              
              const labels = ['< 1 year', '1-2 years', '3-4 years', '5-9 years', '10+ years']
              const data = labels.map(l => tenureData[l] || 0)
              
              return (
                <Bar
                  data={{
                    labels,
                    datasets: [{
                      label: 'Employees',
                      data,
                      backgroundColor: CHART_SERIES,
                      borderRadius: 8,
                      barThickness: 45
                    }]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                      legend: { display: false },
                      tooltip: {
                        backgroundColor: 'rgba(0,0,0,0.8)',
                        padding: 12,
                        titleColor: '#fff',
                        bodyColor: '#fff',
                        borderColor: 'rgba(225, 173, 1, 0.3)',
                        borderWidth: 1,
                        callbacks: {
                          afterBody: (items) => {
                            const newHires = tenureData['< 1 year'] || 0
                            const atRisk = tenureData['1-2 years'] || 0
                            return newHires > 5 ? [`⚠ ${newHires} new hires in first year of service`] :
                                   atRisk > 10 ? [`⚠ ${atRisk} employees in critical retention period`] : []
                          }
                        }
                      }
                    },
                    scales: {
                      x: {
                        grid: { display: false },
                        ticks: { color: '#fff', font: { size: 10 } }
                      },
                      y: {
                        grid: { color: 'rgba(255,255,255,0.1)' },
                        ticks: { color: '#fff', font: { size: 11 } },
                        beginAtZero: true
                      }
                    }
                  }}
                />
              )
            })()}
          </div>
        </div>
      </div>

      <section className="dashboard-retirement-details" aria-labelledby="retirement-employees-heading">
        <h3 id="retirement-employees-heading" style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>
          Compulsory Retirement Employee List
        </h3>
        <RetirementForecastBody forecast={retirementForecast} />
      </section>

      {/* Row 5: Leave Utilization & Attrition Risk */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 400px), 1fr))', gap: 20, marginBottom: 32 }}>
        <div style={{
          background: CHART_COLORS.navy,
          borderRadius: 24,
          padding: 28,
          color: 'white',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Leave Utilization Rate</h3>
              <p style={{ fontSize: 12, opacity: 0.6 }}>Average leave balance by department</p>
            </div>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'rgba(225, 173, 1, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: CHART_COLORS.gold
            }}>
              <HeartIcon />
            </div>
          </div>
          <div style={{ height: 280, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {(() => {
              const leaveByDept = active.reduce((acc, e) => {
                if (e.leave_balances) {
                  if (!acc[e.department]) acc[e.department] = { total: 0, count: 0 }
                  const totalLeave = (e.leave_balances.vacation_leave || 0) + (e.leave_balances.sick_leave || 0)
                  acc[e.department].total += totalLeave
                  acc[e.department].count += 1
                }
                return acc
              }, {})
              
              const deptData = Object.entries(leaveByDept)
                .map(([dept, data]) => ({ dept, avg: data.total / data.count }))
                .sort((a, b) => b.avg - a.avg)
                .slice(0, 6)
              
              return deptData.length > 0 ? (
                <Bar
                  data={{
                    labels: deptData.map(d => d.dept),
                    datasets: [{
                      label: 'Avg Leave Days',
                      data: deptData.map(d => d.avg.toFixed(1)),
                      backgroundColor: deptData.map(d => 
                        d.avg > 30 ? CHART_COLORS.navyLight : d.avg > 20 ? CHART_COLORS.goldTint : CHART_COLORS.gold
                      ),
                      borderRadius: 8,
                      barThickness: 40
                    }]
                  }}
                  options={{
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                      legend: { display: false },
                      tooltip: {
                        backgroundColor: 'rgba(0,0,0,0.8)',
                        padding: 12,
                        titleColor: '#fff',
                        bodyColor: '#fff',
                        borderColor: 'rgba(225, 173, 1, 0.3)',
                        borderWidth: 1,
                        callbacks: {
                          label: (context) => `${context.parsed.x} days average`,
                          afterBody: (items) => {
                            const val = parseFloat(items[0].parsed.x)
                            return val < 15 ? ['⚠ Low leave balance - burnout risk'] :
                                   val > 35 ? ['✓ Healthy work-life balance'] : []
                          }
                        }
                      }
                    },
                    scales: {
                      x: {
                        grid: { color: 'rgba(255,255,255,0.1)' },
                        ticks: { color: '#fff', font: { size: 11 } },
                        beginAtZero: true,
                        max: 40
                      },
                      y: {
                        grid: { display: false },
                        ticks: { color: '#fff', font: { size: 10 } }
                      }
                    }
                  }}
                />
              ) : (
                <div style={{ textAlign: 'center', opacity: 0.6 }}>
                  <p style={{ fontSize: 14 }}>No leave balance data available</p>
                </div>
              )
            })()}
          </div>
        </div>

        <div style={{
          background: CHART_COLORS.navy,
          borderRadius: 24,
          padding: 28,
          color: 'white',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Attrition Risk Indicators</h3>
              <p style={{ fontSize: 12, opacity: 0.6 }}>Departments with high turnover potential</p>
            </div>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'rgba(225, 173, 1, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: CHART_COLORS.gold
            }}>
              <UsersIcon />
            </div>
          </div>
          <div style={{ height: 280, display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
            {(() => {
              const riskFactors = Object.entries(byDept).map(([dept, count]) => {
                const deptEmployees = active.filter(e => e.department === dept)
                const avgTenure = deptEmployees.reduce((sum, e) => {
                  if (e.date_hired) {
                    return sum + Math.floor((new Date() - new Date(e.date_hired)) / (365.25 * 24 * 60 * 60 * 1000))
                  }
                  return sum
                }, 0) / deptEmployees.length
                
                const newHires = deptEmployees.filter(e => {
                  if (e.date_hired) {
                    const years = Math.floor((new Date() - new Date(e.date_hired)) / (365.25 * 24 * 60 * 60 * 1000))
                    return years < 2
                  }
                  return false
                }).length
                
                const riskScore = (newHires / count) * 100 + (avgTenure < 3 ? 30 : 0)
                
                return { dept, count, avgTenure: avgTenure.toFixed(1), newHires, riskScore }
              }).sort((a, b) => b.riskScore - a.riskScore).slice(0, 5)
              
              return riskFactors.map(r => (
                <div key={r.dept} style={{
                  background: 'rgba(255,255,255,0.06)',
                  borderRadius: 12,
                  padding: 16,
                  border: `2px solid ${r.riskScore > 50 ? CHART_COLORS.gold : r.riskScore > 30 ? CHART_COLORS.goldTint : CHART_COLORS.navyLight}`
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <h4 style={{ fontSize: 14, fontWeight: 600 }}>{r.dept}</h4>
                    <span style={{
                      background: r.riskScore > 50 ? CHART_COLORS.gold : r.riskScore > 30 ? CHART_COLORS.goldTint : CHART_COLORS.navyLight,
                      color: CHART_COLORS.navy,
                      padding: '4px 10px',
                      borderRadius: 12,
                      fontSize: 10,
                      fontWeight: 700
                    }}>
                      {r.riskScore > 50 ? 'HIGH RISK' : r.riskScore > 30 ? 'MEDIUM' : 'LOW RISK'}
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, fontSize: 11, opacity: 0.8 }}>
                    <div>
                      <div style={{ opacity: 0.6 }}>Headcount</div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{r.count}</div>
                    </div>
                    <div>
                      <div style={{ opacity: 0.6 }}>Avg Tenure</div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{r.avgTenure}y</div>
                    </div>
                    <div>
                      <div style={{ opacity: 0.6 }}>New Hires</div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{r.newHires}</div>
                    </div>
                  </div>
                  {r.riskScore > 50 && (
                    <div style={{ marginTop: 8, fontSize: 11, color: CHART_COLORS.gold, fontWeight: 600 }}>
                      ⚠ Action needed: Review retention strategies
                    </div>
                  )}
                </div>
              ))
            })()}
          </div>
        </div>
      </div>

    </>
  )
}

function SupervisorDashboard({ user }) {
  const { getEmployees, getAttendance } = useData()
  const [teamAttendance, setTeamAttendance] = useState([])
  const [employees, setEmployees] = useState([])

  useEffect(() => {
    const load = async () => {
      try {
        const [att, emp] = await Promise.all([
          getAttendance({ month: currentAttendanceMonth() }),
          getEmployees()
        ])
        setTeamAttendance(att)
        setEmployees(emp)
      } catch (err) { console.error('Supervisor Dashboard load error:', err) }
    }
    load()
  }, [])

  const teamSize = employees.filter(e => e.department === user.department && e.status === 'Active').length
  const presentToday = teamAttendance.filter(a => a.status === 'Present').length
  const lateToday = teamAttendance.filter(a => a.status === 'Late').length

  return (
    <>
      <PageGuide pageId="dashboard" />
      
      <div style={{ marginBottom: 32 }}>
        <h1 style={{ fontSize: 32, fontWeight: 700, marginBottom: 8, color: CHART_COLORS.navy }}>
          Team Dashboard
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
  const { getPayrollSummary, getEmployees } = useData()
  const [summary, setSummary] = useState({ draft_count: 0, released_count: 0, released_net_total: 0, recent: [] })
  const [employees, setEmployees] = useState([])

  useEffect(() => {
    const load = async () => {
      try {
        const [pay, emp] = await Promise.all([getPayrollSummary(), getEmployees()])
        setSummary(pay)
        setEmployees(emp)
      } catch (err) { console.error('Payroll Dashboard load error:', err) }
    }
    load()
  }, [])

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
          Payroll Dashboard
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

export default function Dashboard() {
  const { user } = useAuth()
  useEffect(() => {
    let active = true
    // Canvas text needs a redraw if the bundled font finishes loading after a chart.
    document.fonts?.ready.then(() => {
      if (active) Object.values(ChartJS.instances).forEach(chart => chart.update('none'))
    })
    return () => { active = false }
  }, [])
  if (!user) return null
  const role = user.role
  if (role === 'HR Administrator' || role === 'Super Administrator') return <HRDashboard user={user} />
  if (role === 'Department Supervisor') return <SupervisorDashboard user={user} />
  if (role === 'Payroll Officer' || role === 'Finance / Auditor') return <PayrollDashboard user={user} />
  return <EmployeeDashboard user={user} />
}
