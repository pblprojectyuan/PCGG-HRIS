import { useState, useEffect } from 'react'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'

export default function BiometricSimulator() {
  const { getEmployees, getAttendance } = useData()
  const { isHR } = useAuth()
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0])
  const [generating, setGenerating] = useState(false)
  const [success, setSuccess] = useState('')
  const [employees, setEmployees] = useState([])
  const [shiftMap, setShiftMap] = useState({}) // emp_id → shift template
  const [flexible, setFlexible] = useState(true)
  const [inFrom, setInFrom] = useState('07:00')
  const [inTo, setInTo] = useState('10:00')
  const [outFrom, setOutFrom] = useState('16:00')
  const [outTo, setOutTo] = useState('19:00')
  const { modal, showAlert, showError, showConfirm } = useModal()

  useEffect(() => {
    const load = async () => {
      try {
        const emps = await getEmployees()
        setEmployees(emps)

        // Load current shift assignment for every active employee
        const active = emps.filter(e => e.status === 'Active')
        const map = {}
        // Sequential to avoid hammering the server and to catch individual failures
        for (const emp of active) {
          try {
            const shift = await apiGet(`/shifts/current/${emp.emp_id}`)
            if (shift && shift.shift_type) {
              map[emp.emp_id] = shift
            }
          } catch {
            // No shift assigned — will use default fixed 8-5
          }
        }
        console.log(`[Simulator] Loaded shifts for ${Object.keys(map).length}/${active.length} employees`)
        console.log('[Simulator] Shift map sample:', Object.entries(map).slice(0, 3).map(([id, s]) => `${id}→${s.shift_type}(${s.shift_name})`))
        setShiftMap(map)
      } catch (err) {
        console.error('[Simulator] Failed to load employees/shifts:', err)
      }
    }
    load()
  }, [])

  // Hooks first: React requires the same hooks on every render, before any early return.
  const [clearDate, setClearDate] = useState(new Date().toISOString().split('T')[0])
  const [clearMode, setClearMode] = useState('date') // 'date' | 'month'
  const [clearMonth, setClearMonth] = useState(new Date().toISOString().slice(0, 7))
  const [clearing, setClearing] = useState(false)

  if (!isHR()) {
    return (
      <div className="page-content">
        <div className="alert alert-danger">Access Denied: Only HR Administrators can simulate biometric data.</div>
      </div>
    )
  }

  const generateRandomTime = (baseHour, baseMinute, variance = 15) => {
    const totalMinutes = baseHour * 60 + baseMinute + (Math.random() * variance * 2 - variance)
    const hours = Math.floor(Math.max(0, totalMinutes) / 60)
    const minutes = Math.floor(Math.max(0, totalMinutes) % 60)
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
  }

  /**
   * Generate a realistic clock-in time for an employee based on their shift.
   * - FLEXI: random within the allowed window (flexi_window_start → cutoff),
   *          with ~10% chance of being slightly late (after cutoff)
   * - FIXED: random around the official start time ±20 min,
   *          with ~10% chance of being late
   */
  const generateTimeIn = (shift) => {
    const isFlexiShift = shift?.shift_type === 'FLEXI'

    if (isFlexiShift) {
      // Parse window start (default 07:00) and cutoff (e.g. 10:00)
      const windowStartStr = shift.flexi_window_start || '07:00'
      const cutoffStr      = shift.time_in            || '10:00'
      const [wsH, wsM]     = windowStartStr.split(':').map(Number)
      const [coH, coM]     = cutoffStr.split(':').map(Number)
      const windowStart    = wsH * 60 + wsM  // e.g. 420 (7:00)
      const cutoff         = coH * 60 + coM  // e.g. 600 (10:00)
      const windowSize     = cutoff - windowStart // e.g. 180 min

      const isLate = Math.random() < 0.08 // ~8% chance of being late
      let totalMinutes
      if (isLate) {
        // 1–15 minutes after cutoff
        totalMinutes = cutoff + Math.floor(Math.random() * 15) + 1
      } else {
        // Uniformly distributed within the flexi window
        totalMinutes = windowStart + Math.floor(Math.random() * windowSize)
      }
      const h = Math.floor(totalMinutes / 60)
      const m = Math.floor(totalMinutes % 60)
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    } else {
      // FIXED shift — random around official start ±20 min
      const officialStr = shift?.time_in || '08:00'
      const [oH, oM]    = officialStr.split(':').map(Number)
      const official    = oH * 60 + oM
      const isLate      = Math.random() < 0.10
      const variance    = isLate
        ? Math.floor(Math.random() * 30) + 11  // 11–40 min late
        : Math.floor(Math.random() * 20) - 5   // -5 to +15 min (mostly on time)
      const total = official + variance
      const h = Math.floor(total / 60)
      const m = Math.floor(total % 60)
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    }
  }

  /**
   * Generate a realistic clock-out time based on clock-in and shift.
   * - FLEXI: time_out = time_in + required_hours + break + small variance
   * - FIXED: random around official end time ±20 min
   */
  const generateTimeOut = (timeIn, shift) => {
    const isFlexiShift = shift?.shift_type === 'FLEXI'
    const [inH, inM]   = timeIn.split(':').map(Number)
    const inMinutes    = inH * 60 + inM

    if (isFlexiShift) {
      const requiredHours = parseFloat(shift.required_hours ?? 8)
      const breakMins     = parseInt(shift.break_duration ?? 60)
      const requiredMins  = requiredHours * 60
      // Add required work time + break + small variance (-10 to +20 min)
      const variance  = Math.floor(Math.random() * 30) - 10
      const outMinutes = inMinutes + requiredMins + breakMins + variance
      const h = Math.floor(outMinutes / 60)
      const m = Math.floor(outMinutes % 60)
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    } else {
      const officialStr = shift?.time_out || '17:00'
      const [oH, oM]    = officialStr.split(':').map(Number)
      const official    = oH * 60 + oM
      const variance    = Math.floor(Math.random() * 40) - 10 // -10 to +30 min
      const outMinutes  = official + variance
      const h = Math.floor(outMinutes / 60)
      const m = Math.floor(outMinutes % 60)
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    }
  }

  /**
   * Determine attendance status using the employee's actual shift rules.
   * - FLEXI: Late only if time_in > cutoff (shift.time_in)
   * - FIXED: Late if time_in > official start + 10 min grace
   */
  const determineStatus = (timeIn, shift) => {
    const [h, m]   = timeIn.split(':').map(Number)
    const inMins   = h * 60 + m
    const isFlexiShift = shift?.shift_type === 'FLEXI'

    if (isFlexiShift) {
      const cutoffStr = shift.time_in || '10:00'
      const [cH, cM]  = cutoffStr.split(':').map(Number)
      const cutoff    = cH * 60 + cM
      return inMins > cutoff ? 'Late' : 'Present'
    } else {
      const officialStr = shift?.time_in || '08:00'
      const [oH, oM]    = officialStr.split(':').map(Number)
      const official    = oH * 60 + oM
      const GRACE       = 10
      return inMins > official + GRACE ? 'Late' : 'Present'
    }
  }

  const toMinutes = (value) => {
    const [h, m] = value.split(':').map(Number)
    return h * 60 + m
  }
  const fromMinutes = (total) => `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  const randomBetween = (from, to) => from + Math.floor(Math.random() * (to - from + 1))

  const flexibleRangeError = () => {
    if (!flexible) return ''
    if (!inFrom || !inTo || !outFrom || !outTo) return 'Enter every time-in and time-out limit.'
    if (toMinutes(inFrom) > toMinutes(inTo)) return 'Earliest time-in must not be after latest time-in.'
    if (toMinutes(outFrom) > toMinutes(outTo)) return 'Earliest time-out must not be after latest time-out.'
    if (toMinutes(outFrom) <= toMinutes(inTo)) return 'Earliest time-out must be after the latest time-in.'
    return ''
  }

  // Flexible mode ignores shift and late rules; every present record is simply Present.
  const generateDay = (shift) => {
    if (flexible) {
      return {
        timeIn: fromMinutes(randomBetween(toMinutes(inFrom), toMinutes(inTo))),
        timeOut: fromMinutes(randomBetween(toMinutes(outFrom), toMinutes(outTo))),
        status: 'Present',
      }
    }
    const timeIn = generateTimeIn(shift)
    return { timeIn, timeOut: generateTimeOut(timeIn, shift), status: determineStatus(timeIn, shift) }
  }

  const handleGenerate = async () => {
    const rangeError = flexibleRangeError()
    if (rangeError) {
      showError(rangeError, 'Invalid Time Range')
      return
    }
    setGenerating(true)
    setSuccess('')
    try {
      const activeEmps = employees.filter(e => e.status === 'Active')
      const existingLogs = await getAttendance({ month: selectedDate.substring(0, 7) })
      const existingForDate = existingLogs.filter(log => log.date === selectedDate)
      if (existingForDate.length > 0) {
        showAlert(`Attendance data already exists for ${selectedDate}. Found ${existingForDate.length} records.`, 'Already Generated')
        setGenerating(false)
        return
      }
      let count = 0
      for (const emp of activeEmps) {
        const shift    = shiftMap[emp.emp_id] || null
        const isPresent = Math.random() > 0.1
        const generated = isPresent ? generateDay(shift) : null
        const timeIn   = generated?.timeIn ?? null
        const timeOut  = generated?.timeOut ?? null
        const status   = generated?.status ?? 'Absent'
        await apiPost('/attendance', {
          emp_id: emp.emp_id, date: selectedDate,
          time_in: timeIn, time_out: timeOut, status,
          source: 'ZKTeco Biometrics (Simulated)'
        })
        count++
      }
      setSuccess(`Successfully generated ${count} attendance records for ${selectedDate}!`)
    } catch (err) {
      showError(err.message, 'Error Generating Attendance')
    }
    setGenerating(false)
  }

  const handleBulkGenerate = () => {
    const rangeError = flexibleRangeError()
    if (rangeError) {
      showError(rangeError, 'Invalid Time Range')
      return
    }
    showConfirm({
      title: 'Generate Entire Month',
      message: 'Generate attendance data for the entire month? This will create records for all working days.',
      confirmLabel: 'Generate',
      confirmClass: 'btn-primary',
      onConfirm: async () => {
        setGenerating(true)
        setSuccess('')
        try {
          const [year, month] = selectedDate.split('-').map(Number)
          const daysInMonth = new Date(year, month, 0).getDate()
          const activeEmps = employees.filter(e => e.status === 'Active')
          const existingLogs = await getAttendance({ month: `${year}-${String(month).padStart(2, '0')}` })
          let totalGenerated = 0
          for (let day = 1; day <= daysInMonth; day++) {
            const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
            const dayOfWeek = new Date(date).getDay()
            if (dayOfWeek === 0 || dayOfWeek === 6) continue
            if (existingLogs.some(log => log.date === date)) continue
            for (const emp of activeEmps) {
              const shift     = shiftMap[emp.emp_id] || null
              const isPresent = Math.random() > 0.05
              const generated = isPresent ? generateDay(shift) : null
              const timeIn    = generated?.timeIn ?? null
              const timeOut   = generated?.timeOut ?? null
              const status    = generated?.status ?? 'Absent'
              await apiPost('/attendance', {
                emp_id: emp.emp_id, date,
                time_in: timeIn, time_out: timeOut, status,
                source: 'ZKTeco Biometrics (Simulated)'
              })
              totalGenerated++
            }
          }
          setSuccess(`Successfully generated ${totalGenerated} attendance records for the entire month!`)
        } catch (err) {
          showError(err.message, 'Error Generating Bulk Attendance')
        }
        setGenerating(false)
      }
    })
  }


  const handleClearAttendance = () => {
    const target = clearMode === 'date' ? clearDate : clearMonth
    const label  = clearMode === 'date' ? `date ${clearDate}` : `month ${clearMonth}`
    showConfirm({
      title: 'Clear Attendance Data',
      message: `This will permanently delete all attendance records for ${label}. This cannot be undone. Continue?`,
      confirmLabel: 'Delete Records',
      confirmClass: 'btn-danger',
      onConfirm: async () => {
        setClearing(true)
        try {
          const param = clearMode === 'date' ? `date=${clearDate}` : `month=${clearMonth}`
          const result = await apiPut(`/attendance/bulk-archive?${param}`)
          const correctionText = result.dtr_corrections_deleted
            ? ` Also deleted ${result.dtr_corrections_deleted} linked DTR correction${result.dtr_corrections_deleted !== 1 ? 's' : ''}.`
            : ''
          showAlert(`Deleted ${result.deleted} attendance record${result.deleted !== 1 ? 's' : ''} for ${label}.${correctionText}`, 'Cleared')
        } catch (err) {
          showError(err.message, 'Error Clearing Attendance')
        } finally {
          setClearing(false)
        }
      }
    })
  }

  // Build a summary of shift types for the info box
  const flexiCount = employees.filter(e => e.status === 'Active' && shiftMap[e.emp_id]?.shift_type === 'FLEXI').length
  const fixedCount = employees.filter(e => e.status === 'Active' && shiftMap[e.emp_id]?.shift_type === 'FIXED').length
  const noShiftCount = employees.filter(e => e.status === 'Active' && !shiftMap[e.emp_id]).length

  return (
    <>
      {modal}
      <PageGuide pageId="biometric-simulator" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Biometric Data Simulator</h2>
          <p>Simulate ZKTeco biometric attendance for testing</p>
        </div>
      </div>

      {success && <div className="alert alert-success">{success}</div>}

      <div className="alert alert-info" style={{ marginBottom: 20 }}>
        <strong>Demo Mode:</strong> This simulator generates realistic biometric attendance data for testing the automated payroll system.
        In production, this will be replaced with real-time ZKTeco ADMS API integration.
      </div>

      <div className="card">
        <div className="card-header"><h3>Generate Simulated Attendance Data</h3></div>
        <div className="card-body">
          <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
            <div className="form-group">
              <label>Select Date</label>
              <input type="date" value={selectedDate} onChange={e => setSelectedDate(e.target.value)} />
            </div>
            <div className="form-group" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-primary" onClick={handleGenerate} disabled={generating} style={{ width: '100%' }}>
                {generating ? 'Generating...' : 'Generate Single Day'}
              </button>
            </div>
            <div className="form-group" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={handleBulkGenerate} disabled={generating} style={{ width: '100%' }}>
                {generating ? 'Generating...' : 'Generate Entire Month'}
              </button>
            </div>
          </div>

          <div style={{ marginTop: 20, padding: 16, background: 'var(--surface2)', borderRadius: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
              <input type="checkbox" checked={flexible} onChange={e => setFlexible(e.target.checked)} />
              Flexible time in/out (ignore shift and late rules)
            </label>
            {flexible && (
              <div className="form-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginTop: 12 }}>
                <div className="form-group">
                  <label htmlFor="sim-in-from">Earliest time in</label>
                  <input id="sim-in-from" type="time" value={inFrom} onChange={e => setInFrom(e.target.value)} />
                </div>
                <div className="form-group">
                  <label htmlFor="sim-in-to">Latest time in</label>
                  <input id="sim-in-to" type="time" value={inTo} onChange={e => setInTo(e.target.value)} />
                </div>
                <div className="form-group">
                  <label htmlFor="sim-out-from">Earliest time out</label>
                  <input id="sim-out-from" type="time" value={outFrom} onChange={e => setOutFrom(e.target.value)} />
                </div>
                <div className="form-group">
                  <label htmlFor="sim-out-to">Latest time out</label>
                  <input id="sim-out-to" type="time" value={outTo} onChange={e => setOutTo(e.target.value)} />
                </div>
              </div>
            )}
          </div>

          <div style={{ marginTop: 20, padding: 16, background: 'var(--surface2)', borderRadius: 8, opacity: flexible ? 0.6 : 1 }}>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>Simulation Parameters (shift-aware{flexible ? ', used only when flexible times are off' : ''}):</h4>
            <ul style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0, paddingLeft: 20, lineHeight: 1.8 }}>
              <li>
                <strong>Flexi employees ({flexiCount}):</strong> Clock-in spread across the flexi window.
                Late only if after the cutoff time. Clock-out = clock-in + required hours + break.
              </li>
              <li>
                <strong>Fixed-shift employees ({fixedCount}):</strong> Clock-in around official start ±20 min.
                Late after 10-min grace period. Clock-out around official end ±20 min.
              </li>
              {noShiftCount > 0 && (
                <li>
                  <strong>No shift assigned ({noShiftCount}):</strong> Defaults to 8:00 AM – 5:00 PM fixed rules.
                </li>
              )}
              <li>Attendance Rate: ~90–95% (realistic absence rate)</li>
              <li>Source: Tagged as "ZKTeco Biometrics (Simulated)"</li>
            </ul>
          </div>
        </div>
      </div>

      {/* ── Clear Attendance ── */}
      <div className="card" style={{ marginTop: 20, borderColor: 'var(--danger, #dc2626)' }}>
        <div className="card-header" style={{ background: '#fef2f2' }}>
          <h3 style={{ color: 'var(--danger, #dc2626)', margin: 0 }}>Clear Attendance Data</h3>
        </div>
        <div className="card-body">
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
            Permanently delete simulated attendance records so you can regenerate them with the correct shift settings.
          </p>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div className="form-group" style={{ margin: 0 }}>
              <label>Delete by</label>
              <select value={clearMode} onChange={e => setClearMode(e.target.value)}>
                <option value="date">Single Date</option>
                <option value="month">Entire Month</option>
              </select>
            </div>
            {clearMode === 'date' ? (
              <div className="form-group" style={{ margin: 0 }}>
                <label>Date</label>
                <input type="date" value={clearDate} onChange={e => setClearDate(e.target.value)} />
              </div>
            ) : (
              <div className="form-group" style={{ margin: 0 }}>
                <label>Month</label>
                <input type="month" value={clearMonth} onChange={e => setClearMonth(e.target.value)} />
              </div>
            )}
            <button
              className="btn btn-danger"
              onClick={handleClearAttendance}
              disabled={clearing}
            >
              {clearing ? 'Deleting...' : 'Delete Records'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
