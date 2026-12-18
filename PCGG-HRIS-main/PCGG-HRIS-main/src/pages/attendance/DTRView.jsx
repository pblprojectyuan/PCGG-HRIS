import { useState, useEffect, useMemo } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { apiGet } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import useReconnectVersion from '../../hooks/useReconnectVersion'
import BackButton from '../../components/BackButton'
import {
  approvedLeaveDates, approvedOvertimeHours, buildDtr, formatFraction, formatHHMM, periodBounds,
} from '../../modules/attendance/dtr-computation'

const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const PERIODS = { all: 'Whole month', 1: '1st – 15th', 2: '16th – end of month' }

function longDate(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number)
  return `${MONTH_NAMES[month]} ${day}, ${year}`
}

function todayInManila() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
}

export default function DTRView() {
  const reconnectVersion = useReconnectVersion()
  const { empId, month } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const period = ['1', '2'].includes(searchParams.get('period')) ? searchParams.get('period') : 'all'
  const { getEmployee, getAttendance } = useData()
  const [emp, setEmp] = useState(null)
  const [records, setRecords] = useState([])
  const [shift, setShift] = useState(null)
  const [holidayMap, setHolidayMap] = useState({})
  const [leaves, setLeaves] = useState([])
  const [overtime, setOvertime] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoadError('')
      try {
        const [empData, attData, shiftData, holidayData, leaveData, overtimeData] = await Promise.all([
          getEmployee(empId),
          getAttendance({ emp_id: empId, month }),
          apiGet(`/shifts/current/${empId}`).catch(() => null),
          apiGet(`/holidays?year=${month.split('-')[0]}`).catch(() => []),
          apiGet(`/leave?emp_id=${encodeURIComponent(empId)}`).catch(() => []),
          apiGet('/overtime').catch(() => []),
        ])
        if (!active) return
        setEmp(empData)
        setRecords(attData)
        setShift(shiftData)
        const holidays = {}
        ;(holidayData || []).forEach(holiday => {
          const date = holiday.holiday_date?.split('T')[0] || holiday.holiday_date
          if (date) holidays[date] = holiday
        })
        setHolidayMap(holidays)
        setLeaves(Array.isArray(leaveData) ? leaveData : [])
        // /overtime is role-scoped, not employee-scoped: keep only this employee's requests.
        setOvertime((overtimeData || []).filter(request => request.emp_id === empId))
      } catch (err) {
        console.error('Load DTR error:', err)
        if (active) setLoadError('The daily time record could not be loaded. Check your connection and try again.')
      }
      if (active) setLoading(false)
    }
    load()
    return () => { active = false }
  }, [empId, month, reconnectVersion])

  const { start, end } = useMemo(() => periodBounds(month, period), [month, period])
  const dtr = useMemo(() => buildDtr({
    start,
    end,
    records,
    shift,
    holidays: holidayMap,
    leaveDates: approvedLeaveDates(leaves),
    overtimeHours: approvedOvertimeHours(overtime),
    today: todayInManila(),
  }), [start, end, records, shift, holidayMap, leaves, overtime])

  if (loading) return <p role="status">Loading...</p>
  if (loadError) return <p role="alert">{loadError}</p>
  if (!emp) return <p>Employee not found.</p>

  const [year, mon] = month.split('-')
  const periodLabel = `${longDate(start)} – ${longDate(end)}`
  const employeeName = `${emp.last_name}, ${emp.first_name}`

  return (
    <>
      <PageGuide pageId="dtr-view" />

      <style>{`
        .dtr-sheet { background: #fff; color: #000; max-width: 820px; margin: 0 auto; padding: 24px 28px; font-size: 12px; }
        .dtr-head { display: flex; align-items: center; gap: 14px; margin-bottom: 28px; }
        .dtr-head img { height: 64px; }
        .dtr-head h3 { margin: 0; font-size: 15px; letter-spacing: 0.2px; }
        .dtr-head p { margin: 2px 0 0; font-size: 11px; }
        .dtr-meta { margin-bottom: 8px; line-height: 1.35; }
        .dtr-meta strong { font-size: 13px; }
        .dtr-table { width: 100%; border-collapse: collapse; font-size: 11px; }
        .dtr-table th { text-align: left; font-weight: 700; padding: 4px 4px; border-bottom: 1px solid #000; white-space: nowrap; }
        .dtr-table td { padding: 3px 4px; border-bottom: 1px dotted #999; white-space: nowrap; }
        .dtr-table .num { text-align: right; font-variant-numeric: tabular-nums; }
        .dtr-table tfoot td { border-bottom: 0; border-top: 1px solid #000; font-weight: 700; padding-top: 5px; }
        .dtr-certify { margin: 28px 0 0; text-align: center; font-style: italic; }
        .dtr-sign { display: flex; justify-content: space-between; align-items: flex-end; gap: 32px; margin-top: 56px; }
        .dtr-sign div { flex: 1; text-align: center; border-top: 1px solid #000; padding-top: 4px; }
        .dtr-sign .incharge { text-align: left; font-style: italic; }
        @media print {
          @page { size: portrait; margin: 12mm; }
          .dtr-sheet { max-width: none; padding: 0; }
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
          <p>{MONTH_NAMES[Number(mon)]} {year}</p>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            Period
            <select
              aria-label="Period"
              className="filter-select"
              value={period}
              onChange={event => setSearchParams(event.target.value === 'all' ? {} : { period: event.target.value }, { replace: true })}
            >
              {Object.entries(PERIODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button className="btn btn-primary" onClick={() => window.print()}>Print DTR</button>
        </div>
      </div>

      <div className="card">
        <div className="card-body" style={{ overflowX: 'auto' }}>
          <div className="dtr-sheet">
            <div className="dtr-head">
              <img src="/pcgg-logo.png" alt="PCGG seal" />
              <div>
                <h3>PRESIDENTIAL COMMISSION ON GOOD GOVERNMENT</h3>
                <p><strong>THE JMT CORPORATE CONDOMINIUM, 27 ADB AVENUE, ORTIGAS CENTER</strong></p>
                <p>Tel. Nos. 725-6983</p>
              </div>
            </div>

            <div className="dtr-meta">
              <strong>Daily Time Record</strong><br />
              for the period of {periodLabel}<br />
              <strong>Code/Name</strong> {emp.emp_id} — {employeeName}
            </div>

            <table className="dtr-table">
              <caption className="sr-only" style={{ position: 'absolute', left: -9999 }}>
                Daily time record for {employeeName}, {periodLabel}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">In</th>
                  <th scope="col">Out</th>
                  <th scope="col">In</th>
                  <th scope="col">Out</th>
                  <th scope="col" className="num">Hour</th>
                  <th scope="col" className="num">Late</th>
                  <th scope="col" className="num">Late Conv</th>
                  <th scope="col" className="num">UT</th>
                  <th scope="col" className="num">UT Conv</th>
                  <th scope="col" className="num">OT</th>
                  <th scope="col">Remarks</th>
                </tr>
              </thead>
              <tbody>
                {dtr.rows.map(row => (
                  <tr key={row.date}>
                    <th scope="row" style={{ fontWeight: 400, borderBottom: '1px dotted #999' }}>{row.label}</th>
                    <td>{row.timeIn}</td>
                    <td></td>
                    <td></td>
                    <td>{row.timeOut}</td>
                    <td className="num">{row.workedMinutes ? formatHHMM(row.workedMinutes) : ''}</td>
                    <td className="num">{formatHHMM(row.lateMinutes)}</td>
                    <td className="num">{formatFraction(row.lateFraction)}</td>
                    <td className="num">{formatHHMM(row.undertimeMinutes)}</td>
                    <td className="num">{formatFraction(row.undertimeFraction)}</td>
                    <td className="num">{formatFraction(row.overtimeHours)}</td>
                    <td>{row.remarks}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan="5">TOTAL...............................</td>
                  <td className="num">{formatHHMM(dtr.totals.workedMinutes)}</td>
                  <td className="num">{formatHHMM(dtr.totals.lateMinutes)}</td>
                  <td className="num">{formatFraction(dtr.totals.lateFraction)}</td>
                  <td className="num">{formatHHMM(dtr.totals.undertimeMinutes)}</td>
                  <td className="num">{formatFraction(dtr.totals.undertimeFraction)}</td>
                  <td className="num">{formatFraction(dtr.totals.overtimeHours)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>

            <p className="dtr-certify">I hereby certify that the above record are true and correct</p>

            <div className="dtr-sign">
              <div className="incharge">Verified as to the prescribed office hours (Incharge)</div>
              <div>Employee's Signature</div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
