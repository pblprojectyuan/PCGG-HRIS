import { useState, useEffect, useCallback, useRef } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import BackButton from '../../components/BackButton'
import { useModal } from '../../components/AppModals'
import { CalendarIcon, CheckCircleIcon, ClockIcon, UserIcon } from '../../components/Icons'
import useReconnectVersion from '../../hooks/useReconnectVersion'
import { MotionSwitch } from '../../motion/primitives'

function formatTime(timeStr) {
  if (!timeStr) return '—'
  return timeStr.substring(0, 5)
}

function getStatusBadgeClass(status) {
  switch (status) {
    case 'CLOCKED_OUT':
    case 'Present': return 'badge badge-success'
    case 'Work From Home': return 'badge badge-info'
    case 'CLOCKED_IN':
    case 'Late':    return 'badge badge-warning'
    case 'INCOMPLETE':
    case 'Absent':  return 'badge badge-danger'
    default:        return 'badge badge-warning'
  }
}

function formatTimestamp(value) {
  return value ? new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila', dateStyle: 'short', timeStyle: 'short',
  }).format(new Date(value)) : '—'
}

function timestampInput(value) {
  return value ? new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(value)).replace(' ', 'T') : ''
}

export default function TimeClock({ wfh = false }) {
  const reconnectVersion = useReconnectVersion()
  const { user, hasRole } = useAuth()
  const canTestAttendance = hasRole('Super Administrator')
  const [simulationMode, setSimulationMode] = useState(false)
  const [simulationTimeIn, setSimulationTimeIn] = useState('')
  const [simulationTimeOut, setSimulationTimeOut] = useState('')
  const [sessionEdits, setSessionEdits] = useState({})
  const [liveTimeEdit, setLiveTimeEdit] = useState(null)
  const simulationTimesInitialized = useRef(false)
  const simulationEnabled = canTestAttendance && simulationMode
  const mode = wfh ? 'wfh' : 'regular'
  const endpoint = simulationEnabled ? '/attendance/simulation' : wfh ? '/attendance/wfh' : '/attendance/clock'
  const simulationDate = simulationEnabled ? simulationTimeIn.slice(0, 10) : ''
  const { modal, showError, showConfirm } = useModal()
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [clocking, setClocking] = useState(false)
  const showErrorRef = useRef(showError)
  const statusRequest = useRef(0)
  showErrorRef.current = showError

  const loadStatus = useCallback(async () => {
    const request = ++statusRequest.current
    try {
      const query = simulationEnabled ? `?mode=${mode}${simulationDate ? `&date=${simulationDate}` : ''}` : ''
      const data = await apiGet(`${endpoint}/today${query}`)
      if (request !== statusRequest.current) return
      setStatus(data)
      setLoadError(null)
    } catch (err) {
      if (request !== statusRequest.current) return
      setLoadError(err.message)
      showErrorRef.current(err.message)
    } finally {
      if (request === statusRequest.current) setLoading(false)
    }
  }, [endpoint, simulationEnabled, simulationDate, mode])

  useEffect(() => {
    setLoading(true)
    setStatus(null)
    loadStatus()
    const interval = setInterval(loadStatus, 60000)
    return () => {
      clearInterval(interval)
      statusRequest.current++
    }
  }, [loadStatus, reconnectVersion])

  useEffect(() => {
    if (!simulationTimesInitialized.current && status?.date) {
      simulationTimesInitialized.current = true
      setSimulationTimeIn(`${status.date}T08:00`)
      setSimulationTimeOut(`${status.date}T17:00`)
    }
  }, [status?.date])

  const punchPayload = timestamp => {
    if (!simulationEnabled) return {}
    if (!timestamp) throw new Error('Select the simulated date and time.')
    return { mode, effective_timestamp: `${timestamp}:00+08:00` }
  }

  const handleClockIn = async () => {
    setClocking(true)
    try {
      const data = await apiPost(`${endpoint}/clock-in`, punchPayload(simulationTimeIn))
      statusRequest.current++
      setStatus(data)
    } catch (err) {
      showError(err.message)
    } finally {
      setClocking(false)
    }
  }

  const handleClockOut = async () => {
    setClocking(true)
    try {
      const data = await apiPost(`${endpoint}/clock-out`, punchPayload(simulationTimeOut))
      statusRequest.current++
      setStatus(data)
    } catch (err) {
      showError(err.message)
    } finally {
      setClocking(false)
    }
  }

  const handleResetSimulation = () => showConfirm({
    title: 'Reset Simulation',
    message: 'Archive all your Regular and WFH simulation sessions and their linked real attendance rows, including open sessions? Future payroll previews will change. Ordinary attendance and existing payroll records are not changed.',
    confirmLabel: 'Reset Test Logs',
    onConfirm: async () => {
      setClocking(true)
      try {
        const data = await apiPost('/attendance/simulation/reset', { mode, date: simulationDate || undefined })
        statusRequest.current++
        setStatus(data)
        setSessionEdits({})
        setLoadError(null)
      } catch (err) {
        showError(err.message)
      } finally {
        setClocking(false)
      }
    },
  })

  const editSessionField = (session, field, value) => {
    setSessionEdits(edits => ({
      ...edits,
      [session.id]: {
        timeIn: timestampInput(session.effective_time_in),
        timeOut: timestampInput(session.effective_time_out),
        ...edits[session.id],
        [field]: value,
      },
    }))
  }

  const handleSaveSession = async session => {
    const edit = sessionEdits[session.id] || {
      timeIn: timestampInput(session.effective_time_in),
      timeOut: timestampInput(session.effective_time_out),
    }
    if (!edit?.timeIn) {
      showError('Select the simulation time in before saving.')
      return
    }
    setClocking(true)
    try {
      const data = await apiPut(`/attendance/simulation/sessions/${session.id}`, {
        mode,
        effective_time_in: edit.timeIn === timestampInput(session.effective_time_in)
          ? session.effective_time_in : `${edit.timeIn}:00+08:00`,
        effective_time_out: edit.timeOut === timestampInput(session.effective_time_out)
          ? session.effective_time_out : edit.timeOut ? `${edit.timeOut}:00+08:00` : null,
      })
      statusRequest.current++
      setStatus(data)
      setSessionEdits(edits => {
        const next = { ...edits }
        delete next[session.id]
        return next
      })
    } catch (err) {
      showError(err.message)
    } finally {
      setClocking(false)
    }
  }

  const handleSaveLiveTimes = async (record, edit) => {
    if (!edit.timeIn || !edit.timeOut) {
      showError('Select both saved time in and time out.')
      return
    }
    setClocking(true)
    try {
      const data = await apiPut(`/attendance/clock/records/${record.id}`, {
        mode,
        time_in: edit.timeIn === record.time_in.slice(0, 5) ? record.time_in : edit.timeIn,
        time_out: edit.timeOut === record.time_out.slice(0, 5) ? record.time_out : edit.timeOut,
      })
      statusRequest.current++
      setStatus(current => ({ ...current, record: data.record }))
      setLiveTimeEdit(null)
    } catch (err) {
      showError(err.message)
    } finally {
      setClocking(false)
    }
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  const record = status?.record
  const isFriday = status?.isFriday
  const blocked = Boolean(status?.blockedReason)
  const isClockRecord = record?.source === (wfh ? 'Web WFH (Friday)' : 'Web Time Clock')
  const hasCompletedClock = isClockRecord && record?.time_in && record?.time_out
  const liveDraft = liveTimeEdit && liveTimeEdit.id === record?.id ? liveTimeEdit : {
    id: record?.id, timeIn: record?.time_in?.slice(0, 5) || '', timeOut: record?.time_out?.slice(0, 5) || '',
  }
  const actionHint = simulationEnabled
    ? blocked ? status.blockedReason : status?.canClockOut
      ? 'Set the effective clock-out date and time, then tap Time Out.'
      : 'Set the effective clock-in date and time, then tap Time In. No shift-hour restrictions apply.'
    : status?.flexibleTiming
      ? blocked ? status.blockedReason : hasCompletedClock
        ? 'Your live attendance is complete. Edit the saved times below for testing.'
        : status.canClockOut ? 'You can time out immediately. Saved times can be edited after time out.'
          : 'Super Administrator testing: time in at any hour without a shift-hour restriction.'
    : status?.canClockIn
    ? `Tap Time In when you start work today. Available from ${status.clockInAvailableAt} (Manila time).`
    : blocked
      ? status.blockedReason
      : status?.canClockOut
        ? 'Tap Time Out when you finish work for the day.'
        : record?.time_in && !record?.time_out && status?.clockOutAvailableAt
          ? `Time Out will be available at ${status.clockOutAvailableAt} (Manila time) after 1 minute.`
          : hasCompletedClock
            ? `You have completed today's ${wfh ? 'WFH ' : ''}attendance.`
            : !record && status?.clockInAvailableAt
              ? `Time In is available from ${status.clockInAvailableAt} (Manila time).`
              : 'Clocking is disabled right now.'

  return (
    <>
      {modal}
      <PageGuide pageId={wfh ? 'wfh-time-clock' : 'regular-time-clock'} />
      <BackButton fallback="/attendance" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>{wfh ? 'WFH Time Clock' : 'Regular Time Clock'}</h2>
          <p>{simulationEnabled ? 'Test flexible attendance using effective timestamps' : wfh
            ? status?.dailyDebug ? 'WFH day restriction is temporarily disabled' : 'Time in and time out on Fridays when working from home'
            : 'Record time in and time out for your regular attendance'} (Asia/Manila)</p>
        </div>
        <Link to={simulationEnabled && (status?.record?.date || simulationDate)
          ? `/attendance?month=${(status?.record?.date || simulationDate).slice(0, 7)}&emp_id=${encodeURIComponent(user.emp_id)}`
          : '/attendance'} className="btn btn-secondary">
          View Attendance Log
        </Link>
      </div>

      {canTestAttendance && (
        <div className="card" style={{ marginBottom: 'var(--space-md)' }}>
          <div className="card-body">
            <MotionSwitch checked={simulationEnabled} disabled={clocking} onChange={setSimulationMode}>
              Enable Simulation Mode
              <span className={simulationEnabled ? 'badge badge-warning' : 'badge badge-success'}>
                {simulationEnabled ? 'SIMULATED' : 'LIVE'}
              </span>
            </MotionSwitch>
            {simulationEnabled && (
              <>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 12 }}>
                  <label>
                    Simulated Time In (Asia/Manila)
                    <input type="datetime-local" className="form-control" value={simulationTimeIn}
                      disabled={clocking} onChange={event => setSimulationTimeIn(event.target.value)} />
                  </label>
                  <label>
                    Simulated Time Out (Asia/Manila)
                    <input type="datetime-local" className="form-control" value={simulationTimeOut}
                      disabled={clocking} onChange={event => setSimulationTimeOut(event.target.value)} />
                  </label>
                </div>
                <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                  Admin simulation writes real attendance used by Attendance Log, reports and future payroll previews.
                  Actual action timestamps are retained. Existing payroll records are not recalculated.
                  Older isolated logs are published when you save or clock them out.
                </p>
                <button type="button" className="btn btn-secondary" disabled={clocking}
                  onClick={handleResetSimulation}>Reset Simulation</button>
                {status?.resetCount !== undefined && (
                  <p role="status">Simulation reset: {status.resetCount} test sessions archived. You can start a new test.</p>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: 'var(--primary-bg)' }}>
              <ClockIcon style={{ stroke: 'var(--primary)' }} />
            </div>
            <div className="stat-card-label">Manila Time</div>
          </div>
          <div className="stat-card-value">{status?.manilaTime || '—'}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
            {status?.date}
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: 'var(--success-bg)' }}>
              <CheckCircleIcon style={{ stroke: 'var(--success)' }} />
            </div>
            <div className="stat-card-label">Time In</div>
          </div>
          <div className="stat-card-value">{formatTime(record?.time_in)}</div>
        </div>

        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: 'var(--warning-bg)' }}>
              <CalendarIcon style={{ stroke: 'var(--warning)' }} />
            </div>
            <div className="stat-card-label">Time Out</div>
          </div>
          <div className="stat-card-value">{formatTime(record?.time_out)}</div>
        </div>
      </div>

      {loadError && (
        <div className="alert alert-danger" style={{ marginTop: 'var(--space-md)' }}>
          Could not load time clock status: {loadError}.
          <button type="button" className="btn btn-secondary" onClick={loadStatus} style={{ marginLeft: 10 }}>Retry</button>
        </div>
      )}

      {!simulationEnabled && wfh && status && !isFriday && !status.dailyDebug && !status.flexibleTiming && (
        <div className="alert alert-info" style={{ marginTop: 'var(--space-md)' }}>
          WFH time clock is only available on Fridays. On other weekdays, use office biometric devices.
        </div>
      )}

      {blocked && (simulationEnabled || !wfh || isFriday || status?.dailyDebug) && (
        <div className="alert alert-warning" style={{ marginTop: 'var(--space-md)' }}>
          {status.blockedReason}
        </div>
      )}

      <div className="card" style={{ marginTop: 'var(--space-md)', width: '100%' }}>
        <div className="card-body">
          <div style={{ display: 'flex', gap: 'var(--space-md)', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div className="stat-card-icon" style={{ background: record ? 'var(--success-bg)' : 'var(--surface2)' }}>
                <UserIcon style={{ stroke: record ? 'var(--success)' : 'var(--text-muted)' }} />
              </div>
              <div>
                <div style={{ fontWeight: 600 }}>{user?.first_name} {user?.last_name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{user?.emp_id}</div>
              </div>
            </div>

            {record ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className={getStatusBadgeClass(record.status)}>
                  {record.status || 'Recorded'}
                </span>
                <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  {record.source || 'Attendance record'}
                </span>
              </div>
            ) : (
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                No attendance record for today yet
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 'var(--space-md)' }}>
        <div className="card-body">
          <div style={{ display: 'flex', gap: 'var(--space-md)', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem' }}>{wfh ? 'WFH Time In / Out' : 'Regular Time In / Out'}</h3>
              <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 13 }}>
                {actionHint}
              </p>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!status?.canClockIn || clocking || Boolean(loadError) || (simulationEnabled && !simulationTimeIn)}
                onClick={handleClockIn}
                style={{ minWidth: 130 }}
              >
                Time In
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!status?.canClockOut || clocking || Boolean(loadError) || (simulationEnabled && !simulationTimeOut)}
                onClick={handleClockOut}
                style={{ minWidth: 130 }}
              >
                Time Out
              </button>
            </div>
            {!simulationEnabled && canTestAttendance && status?.canEditTimes && hasCompletedClock && (
              <div style={{ width: '100%', marginTop: 'var(--space-md)' }}>
                <h3>Edit saved live attendance (Super Administrator testing)</h3>
                <p>Changes affect real attendance, reports and future payroll previews. Original times are retained in the audit trail.</p>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'end' }}>
                  <label>Saved Time In (Asia/Manila)
                    <input type="time" className="form-control" value={liveDraft.timeIn} disabled={clocking}
                      onChange={event => setLiveTimeEdit({ ...liveDraft, timeIn: event.target.value })} />
                  </label>
                  <label>Saved Time Out (Asia/Manila)
                    <input type="time" className="form-control" value={liveDraft.timeOut} disabled={clocking}
                      onChange={event => setLiveTimeEdit({ ...liveDraft, timeOut: event.target.value })} />
                  </label>
                  <button type="button" className="btn btn-secondary"
                    disabled={clocking || Boolean(loadError) || !liveDraft.timeIn || !liveDraft.timeOut}
                    onClick={() => handleSaveLiveTimes(record, liveDraft)}>Save Live Attendance Times</button>
                </div>
              </div>
            )}
            {simulationEnabled && status && (
              <div className="card" style={{ marginTop: 'var(--space-md)' }}>
                <div className="card-body">
                  <h3>Simulation log</h3>
                  <p>Confirmed hours for {status.date}: {status.formattedHours} ({status.durationMinutes} minutes)</p>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="table">
                      <thead><tr>
                        <th>Mode</th><th>Effective Time In</th><th>Effective Time Out</th>
                        <th>Actual Time In</th><th>Actual Time Out</th><th>Status</th><th>Minutes</th><th>Actions</th>
                      </tr></thead>
                      <tbody>
                        {(status.sessions || []).map(session => (
                          <tr key={session.id}>
                            <td><span className="badge badge-warning">SIMULATED</span>
                              <div>{session.affects_attendance ? 'REAL ATTENDANCE' : 'Save to publish'}</div></td>
                            <td>
                              <input type="datetime-local" aria-label={`Time In for simulation session ${session.id}`}
                                value={sessionEdits[session.id]?.timeIn ?? timestampInput(session.effective_time_in)}
                                disabled={clocking} onChange={event => editSessionField(session, 'timeIn', event.target.value)} />
                            </td>
                            <td>
                              <input type="datetime-local" aria-label={`Time Out for simulation session ${session.id}`}
                                value={sessionEdits[session.id]?.timeOut ?? timestampInput(session.effective_time_out)}
                                disabled={clocking} onChange={event => editSessionField(session, 'timeOut', event.target.value)} />
                            </td>
                            <td>{formatTimestamp(session.actual_time_in)}</td>
                            <td>{formatTimestamp(session.actual_time_out)}</td>
                            <td>{session.status}</td><td>{session.duration_minutes ?? '—'}</td>
                            <td>
                              <button type="button" className="btn btn-secondary"
                                aria-label={`Save simulation session ${session.id}`}
                                disabled={clocking || Boolean(loadError) || (session.affects_attendance && !sessionEdits[session.id]?.timeIn)}
                                onClick={() => handleSaveSession(session)}>Save</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
