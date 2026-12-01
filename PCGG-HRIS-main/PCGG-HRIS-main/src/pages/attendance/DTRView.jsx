import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { apiGet } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import useReconnectVersion from '../../hooks/useReconnectVersion'
import BackButton from '../../components/BackButton'

// Leave type → short label and color
const LEAVE_STYLE = {
  'Vacation Leave':    { label: 'VL', bg: '#dbeafe', color: '#1d4ed8' },
  'Sick Leave':        { label: 'SL', bg: '#dcfce7', color: '#15803d' },
  'Maternity Leave':   { label: 'ML', bg: '#fce7f3', color: '#be185d' },
  'Paternity Leave':   { label: 'PL', bg: '#e0f2fe', color: '#0369a1' },
  'Bereavement Leave': { label: 'BL', bg: '#fef3c7', color: '#92400e' },
  'Special Leave':     { label: 'SPL', bg: '#f3e8ff', color: '#7e22ce' },
}
const defaultLeaveStyle = { label: 'LV', bg: '#f1f5f9', color: '#475569' }

export default function DTRView() {
  const reconnectVersion = useReconnectVersion()
  const { empId, month } = useParams()
  const { getEmployee, getAttendance } = useData()
  const [emp, setEmp] = useState(null)
  const [records, setRecords] = useState([])
  const [shift, setShift] = useState(null)
  const [holidayMap, setHolidayMap] = useState({})
  const [leaveMap, setLeaveMap] = useState({})   // date → { leave_type, status }
  const [overtimeMap, setOvertimeMap] = useState({}) // date → { hours, status }
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const [empData, attData, shiftData, holidayData, leaveData, overtimeData] = await Promise.all([
          getEmployee(empId),
          getAttendance({ emp_id: empId, month }),
          apiGet(`/shifts/current/${empId}`).catch(() => null),
          apiGet(`/holidays?year=${month.split('-')[0]}`).catch(() => []),
          apiGet(`/leaves?emp_id=${empId}`).catch(() => []),
          apiGet(`/overtime?emp_id=${empId}`).catch(() => []),
        ])
        if (!active) return
        setEmp(empData)
        setRecords(attData)
        setShift(shiftData)

        // Build holiday map
        const hMap = {}
        ;(holidayData || []).forEach(h => {
          const d = h.holiday_date?.split('T')[0] || h.holiday_date
          if (d) hMap[d] = h
        })
        setHolidayMap(hMap)

        // Build leave map — approved AND pending leaves that overlap this month
        const [year, mon] = month.split('-')
        const monthStart = `${year}-${mon}-01`
        const lastDay = new Date(parseInt(year), parseInt(mon), 0).getDate()
        const monthEnd = `${year}-${mon}-${String(lastDay).padStart(2, '0')}`

        const lMap = {}
        ;(leaveData || []).forEach(leave => {
          if (leave.status === 'Rejected') return
          const start = leave.start_date?.split('T')[0] || leave.start_date
          const end   = leave.end_date?.split('T')[0]   || leave.end_date
          if (!start || !end) return
          const s = new Date(Math.max(new Date(start), new Date(monthStart)))
          const e = new Date(Math.min(new Date(end),   new Date(monthEnd)))
          for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
            const dateStr = d.toISOString().split('T')[0]
            lMap[dateStr] = {
              leave_type: leave.leave_type,
              leave_status: leave.status,
              days_with_pay: leave.hr_action?.approved_days_with_pay || 0,
              days_without_pay: leave.hr_action?.approved_days_without_pay || 0,
            }
          }
        })
        setLeaveMap(lMap)

        // Build overtime map — approved overtime for this month
        const oMap = {}
        ;(overtimeData || []).forEach(ot => {
          if (ot.status !== 'Approved' || ot.actual_hours == null || Number(ot.actual_hours) <= 0) return
          const d = ot.overtime_date?.split('T')[0] || ot.overtime_date
          if (!d || !d.startsWith(month)) return
          oMap[d] = {
            hours: Number(ot.actual_hours),
            compensation_type: ot.compensation_type || 'Pay',
            overtime_id: ot.overtime_id,
          }
        })
        setOvertimeMap(oMap)
      } catch (err) { if (active) console.error('Load DTR error:', err) }
      if (active) setLoading(false)
    }
    load()
    return () => { active = false }
  }, [empId, month, reconnectVersion])

  if (loading) return <p>Loading...</p>
  if (!emp) return <p>Employee not found.</p>

  const [year, mon] = month.split('-')
  const monthNames = ['','January','February','March','April','May','June','July','August','September','October','November','December']
  const monthName = monthNames[parseInt(mon)]

  const getByDate = (date) => records.find(r => r.date === date) || null

  const daysInMonth = new Date(parseInt(year), parseInt(mon), 0).getDate()
  const days = []
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${mon}-${String(d).padStart(2, '0')}`
    const rec = getByDate(dateStr)
    const dow = new Date(dateStr).getDay()
    const isWeekend = dow === 0 || dow === 6
    const holiday = holidayMap[dateStr] || null
    const leave   = leaveMap[dateStr]   || null
    const overtime = overtimeMap[dateStr] || null
    days.push({ day: d, dateStr, rec, isWeekend, holiday, leave, overtime })
  }

  // Derive official hours from shift or fall back to standard 8-5
  const officialTimeIn  = shift?.time_in  ? shift.time_in.slice(0, 5)  : '08:00'
  const officialTimeOut = shift?.time_out ? shift.time_out.slice(0, 5) : '17:00'
  const breakDuration   = shift?.break_duration ?? 60 // minutes

  // Compute lunch break midpoint for AM-out / PM-in columns
  // Standard: 12:00 / 13:00. For non-standard shifts, split break around midpoint of shift.
  let amOut = '12:00'
  let pmIn  = '13:00'
  if (shift?.time_in && shift?.time_out) {
    const [inH, inM]   = shift.time_in.split(':').map(Number)
    const [outH, outM] = shift.time_out.split(':').map(Number)
    const midMinutes   = Math.round(((inH * 60 + inM) + (outH * 60 + outM)) / 2)
    const halfBreak    = Math.round(breakDuration / 2)
    const amOutMin     = midMinutes - halfBreak
    const pmInMin      = midMinutes + halfBreak
    amOut = `${String(Math.floor(amOutMin / 60)).padStart(2, '0')}:${String(amOutMin % 60).padStart(2, '0')}`
    pmIn  = `${String(Math.floor(pmInMin / 60)).padStart(2, '0')}:${String(pmInMin % 60).padStart(2, '0')}`
  }

  const officialHoursLabel = shift
    ? `${shift.shift_name} (${officialTimeIn} – ${officialTimeOut})`
    : '8:00 AM – 5:00 PM'

  const totalPresent = records.filter(r => r.status === 'Present' || r.status === 'Late').length
  const totalLate = records.filter(r => r.status === 'Late').length
  const totalAbsent = records.filter(r => r.status === 'Absent').length
  const totalOnLeaveApproved = Object.entries(leaveMap).filter(([d, l]) => d.startsWith(`${year}-${mon}`) && l.leave_status === 'Approved').length
  const totalOnLeavePending  = Object.entries(leaveMap).filter(([d, l]) => d.startsWith(`${year}-${mon}`) && l.leave_status === 'Pending').length
  const totalHolidays = Object.keys(holidayMap).filter(d => d.startsWith(`${year}-${mon}`)).length
  const totalOvertimeHours = Object.values(overtimeMap).reduce((sum, ot) => sum + (ot.hours || 0), 0)

  return (
    <>
      <PageGuide pageId="dtr-view" />
      
      {/* Override @page for DTR: long bond landscape, content on left half */}
      <style>{`
        @media print {
          @page { size: 330mm 216mm landscape; margin: 4mm 5mm; }
          .dtr-print {
            width: 48% !important;
            max-width: 48% !important;
            float: left !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
      `}</style>

      <BackButton fallback="/attendance" />
      <div className="breadcrumb no-print">
        <Link to="/attendance">Attendance</Link>
        <span>›</span>
        <span>DTR — {emp.first_name} {emp.last_name}</span>
      </div>

      <div className="page-header no-print">
        <div className="page-header-left">
          <h2>Daily Time Record (DTR)</h2>
          <p>CSC Form No. 48 — {monthName} {year}</p>
        </div>
        <button className="btn btn-primary" onClick={() => window.print()}>Print DTR</button>
      </div>

      <div className="card dtr-print">
        <div className="card-body">
          <div style={{ textAlign: 'center', marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
              <img src="/pcgg-logo.png" alt="PCGG Logo" style={{ height: 50, marginRight: 16 }} />
              <div>
                <p style={{ fontSize: 12, letterSpacing: 2, color: 'var(--text-muted)', margin: 0 }}>Civil Service Form No. 48</p>
                <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 4, margin: 0 }}>DAILY TIME RECORD</h2>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>Presidential Commission on Good Government (PCGG)</p>
              </div>
            </div>
          </div>

          <div className="responsive-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20, padding: '12px 16px', background: 'var(--surface2)', borderRadius: 8 }}>
            <div><div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Name</div><div style={{ fontWeight: 600 }}>{emp.last_name}, {emp.first_name}</div></div>
            <div><div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Employee ID</div><div style={{ fontWeight: 600 }}>{emp.emp_id}</div></div>
            <div><div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Department</div><div style={{ fontWeight: 500 }}>{emp.department}</div></div>
            <div><div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Position</div><div style={{ fontWeight: 500 }}>{emp.position}</div></div>
            <div><div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Period</div><div style={{ fontWeight: 500 }}>{monthName} {year}</div></div>
            <div><div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Official Hours</div><div style={{ fontWeight: 500 }}>{officialHoursLabel}</div></div>
          </div>

          <div className="table-wrapper">
            <table style={{ fontSize: 13 }}>
              <thead>
                <tr style={{ background: 'var(--primary-dark)', color: 'white' }}>
                  <th style={{ color: 'white', width: 40 }}>Day</th>
                  <th style={{ color: 'white' }}>A.M. IN</th>
                  <th style={{ color: 'white' }}>A.M. OUT</th>
                  <th style={{ color: 'white' }}>P.M. IN</th>
                  <th style={{ color: 'white' }}>P.M. OUT</th>
                  <th style={{ color: 'white' }}>Undertime</th>
                  <th style={{ color: 'white' }}>OT Hrs</th>
                  <th style={{ color: 'white' }}>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {days.map(({ day, dateStr, rec, isWeekend, holiday, leave, overtime }) => {
                  const isHoliday = !!holiday
                  const isOnLeave = !!leave
                  const isPendingLeave = leave?.leave_status === 'Pending'
                  const leaveStyle = leave ? (LEAVE_STYLE[leave.leave_type] || defaultLeaveStyle) : null
                  const rowBg = isHoliday ? '#f5f3ff'
                    : (isOnLeave && (!rec || rec.status === 'Absent'))
                      ? isPendingLeave ? '#f8fafc' : (leaveStyle?.bg + '55' || '#eff6ff')
                    : isWeekend ? '#f8fafc'
                    : 'white'

                  // OT cell — shown on any row that has approved overtime
                  const otCell = overtime
                    ? <td style={{ textAlign: 'center', fontSize: 11, fontWeight: 600, color: '#7c3aed' }}>
                        {overtime.hours}h
                      </td>
                    : <td style={{ color: 'var(--text-muted)', textAlign: 'center', fontSize: 11 }}>—</td>

                  return (
                    <tr key={day} style={{ background: rowBg }}>
                      <td style={{ textAlign: 'center', fontWeight: (isWeekend || isHoliday) ? 300 : 500, color: (isWeekend || isHoliday) ? 'var(--text-muted)' : 'inherit' }}>{day}</td>
                      {isHoliday ? (
                        rec ? (
                          <>
                            <td>{rec.time_in ? rec.time_in.split(':').slice(0, 2).join(':') : '—'}</td>
                            <td>{amOut}</td>
                            <td>{pmIn}</td>
                            <td>{rec.time_out ? rec.time_out.split(':').slice(0, 2).join(':') : '—'}</td>
                            <td>—</td>
                            {otCell}
                            <td style={{ fontSize: 11 }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ background: '#ede9fe', color: '#7c3aed', borderRadius: 4, padding: '1px 5px', fontWeight: 600 }}>
                                  {holiday.holiday_name}
                                </span>
                                <span style={{ background: '#fef3c7', color: '#92400e', borderRadius: 4, padding: '1px 5px', fontWeight: 600, fontSize: 10 }}>
                                  No Pay (Holiday)
                                </span>
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td colSpan="5" style={{ textAlign: 'center', color: '#7c3aed', fontSize: 12, fontStyle: 'italic' }}>
                              {holiday.holiday_name}
                            </td>
                            {otCell}
                            <td style={{ fontSize: 12 }}>
                              <span style={{ background: '#ede9fe', color: '#7c3aed', borderRadius: 4, padding: '2px 6px', fontSize: 11, fontWeight: 500 }}>
                                {holiday.holiday_type}
                              </span>
                            </td>
                          </>
                        )
                      ) : isWeekend ? (
                        <>
                          <td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 12, fontStyle: 'italic' }}>
                            {new Date(dateStr).getDay() === 0 ? 'Sunday' : 'Saturday'}
                          </td>
                          {otCell}
                          <td></td>
                        </>
                      ) : rec ? (
                        <>
                          <td>{rec.time_in ? rec.time_in.split(':').slice(0, 2).join(':') : '—'}</td>
                          <td>{rec.time_in ? amOut : '—'}</td>
                          <td>{rec.time_in ? pmIn  : '—'}</td>
                          <td>{rec.time_out ? rec.time_out.split(':').slice(0, 2).join(':') : '—'}</td>
                          <td>—</td>
                          {otCell}
                          <td style={{ fontSize: 12 }}>
                            {isOnLeave && rec.status === 'Absent' ? (
                              <span style={{
                                background: isPendingLeave ? 'transparent' : leaveStyle.bg,
                                color: isPendingLeave ? '#64748b' : leaveStyle.color,
                                borderRadius: 4, padding: '2px 6px', fontSize: 11, fontWeight: 600,
                                border: isPendingLeave ? '1px dashed #94a3b8' : 'none',
                              }}>
                                {leaveStyle.label} — {leave.leave_type}
                                {isPendingLeave ? ' (Pending)' : leave.days_without_pay > 0 ? ' (LWOP)' : ' (w/ pay)'}
                              </span>
                            ) : (
                              <span className={`badge badge-${rec.status === 'Present' ? 'success' : rec.status === 'Late' ? 'warning' : 'danger'}`} style={{ fontSize: 11 }}>
                                {rec.status}
                              </span>
                            )}
                          </td>
                        </>
                      ) : (
                        <>
                          <td style={{ color: 'var(--text-muted)' }}>—</td>
                          <td style={{ color: 'var(--text-muted)' }}>—</td>
                          <td style={{ color: 'var(--text-muted)' }}>—</td>
                          <td style={{ color: 'var(--text-muted)' }}>—</td>
                          <td style={{ color: 'var(--text-muted)' }}>—</td>
                          {otCell}
                          <td style={{ fontSize: 12 }}>
                            {isOnLeave ? (
                              <span style={{
                                background: isPendingLeave ? 'transparent' : leaveStyle.bg,
                                color: isPendingLeave ? '#64748b' : leaveStyle.color,
                                borderRadius: 4, padding: '2px 6px', fontSize: 11, fontWeight: 600,
                                border: isPendingLeave ? '1px dashed #94a3b8' : 'none',
                              }}>
                                {leaveStyle.label} — {leave.leave_type}
                                {isPendingLeave ? ' (Pending)' : leave.days_without_pay > 0 ? ' (LWOP)' : ' (w/ pay)'}
                              </span>
                            ) : (
                              <span className="badge badge-default" style={{ fontSize: 11 }}>No Record</span>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="responsive-grid" style={{ marginTop: 20, display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 12 }}>
            <div style={{ padding: '12px 16px', background: 'var(--success-bg)', borderRadius: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--success)', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>Days Present</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--success)' }}>{totalPresent}</div>
            </div>
            <div style={{ padding: '12px 16px', background: 'var(--warning-bg)', borderRadius: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--warning)', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>Late Arrivals</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--warning)' }}>{totalLate}</div>
            </div>
            <div style={{ padding: '12px 16px', background: 'var(--danger-bg)', borderRadius: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--danger)', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>Absences</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--danger)' }}>{totalAbsent}</div>
            </div>
            <div style={{ padding: '12px 16px', background: '#dbeafe', borderRadius: 8 }}>
              <div style={{ fontSize: 11, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>On Leave</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: '#1d4ed8' }}>{totalOnLeaveApproved}</div>
              {totalOnLeavePending > 0 && (
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>+{totalOnLeavePending} pending</div>
              )}
            </div>
            <div style={{ padding: '12px 16px', background: '#f5f3ff', borderRadius: 8 }}>
              <div style={{ fontSize: 11, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>Holidays</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: '#7c3aed' }}>{totalHolidays}</div>
            </div>
            <div style={{ padding: '12px 16px', background: '#fdf4ff', borderRadius: 8, border: '1px solid #e9d5ff' }}>
              <div style={{ fontSize: 11, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>OT Hours</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: '#7c3aed' }}>{totalOvertimeHours}</div>
            </div>
          </div>

          <div className="responsive-grid" style={{ marginTop: 32, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 32 }}>
            <div>
              <div style={{ borderTop: '1px solid var(--text)', paddingTop: 8, marginTop: 40, textAlign: 'center' }}>
                <p style={{ fontWeight: 600 }}>{emp.first_name} {emp.last_name}</p>
                <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Employee Signature / Date</p>
              </div>
            </div>
            <div>
              <div style={{ borderTop: '1px solid var(--text)', paddingTop: 8, marginTop: 40, textAlign: 'center' }}>
                <p style={{ fontWeight: 600 }}>HR Administrator</p>
                <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Authorized Approver / Date</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
