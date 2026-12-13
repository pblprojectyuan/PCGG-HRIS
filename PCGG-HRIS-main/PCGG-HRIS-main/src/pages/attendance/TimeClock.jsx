import { useState, useEffect, useCallback, useRef } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, apiPost } from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import { CalendarIcon, CheckCircleIcon, ClockIcon, UserIcon } from '../../components/Icons'
import useReconnectVersion from '../../hooks/useReconnectVersion'

function formatTime(timeStr) {
  if (!timeStr) return '—'
  return timeStr.substring(0, 5)
}

function getStatusBadgeClass(status) {
  switch (status) {
    case 'Present': return 'badge badge-success'
    case 'Late':    return 'badge badge-warning'
    case 'Absent':  return 'badge badge-danger'
    default:        return 'badge badge-warning'
  }
}

export default function TimeClock({ wfh = false }) {
  const reconnectVersion = useReconnectVersion()
  const endpoint = wfh ? '/attendance/wfh' : '/attendance/clock'
  const { user } = useAuth()
  const { modal, showError } = useModal()
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [clocking, setClocking] = useState(false)
  const showErrorRef = useRef(showError)
  showErrorRef.current = showError

  const loadStatus = useCallback(async () => {
    try {
      const data = await apiGet(`${endpoint}/today`)
      setStatus(data)
      setLoadError(null)
    } catch (err) {
      setLoadError(err.message)
      showErrorRef.current(err.message)
    } finally {
      setLoading(false)
    }
  }, [endpoint])

  useEffect(() => {
    loadStatus()
    const interval = setInterval(loadStatus, 60000)
    return () => clearInterval(interval)
  }, [loadStatus, reconnectVersion])

  const handleClockIn = async () => {
    setClocking(true)
    try {
      const data = await apiPost(`${endpoint}/clock-in`, {})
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
      const data = await apiPost(`${endpoint}/clock-out`, {})
      setStatus(data)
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
  const actionHint = status?.canClockIn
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

      <div className="page-header">
        <div className="page-header-left">
          <h2>{wfh ? 'WFH Time Clock' : 'Regular Time Clock'}</h2>
          <p>{wfh
            ? status?.dailyDebug ? 'WFH day restriction is temporarily disabled' : 'Time in and time out on Fridays when working from home'
            : 'Record time in and time out for your regular attendance'} (Asia/Manila)</p>
        </div>
        <Link to="/attendance" className="btn btn-secondary">
          View Attendance Log
        </Link>
      </div>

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

      {wfh && status && !isFriday && !status.dailyDebug && (
        <div className="alert alert-info" style={{ marginTop: 'var(--space-md)' }}>
          WFH time clock is only available on Fridays. On other weekdays, use office biometric devices.
        </div>
      )}

      {blocked && (!wfh || isFriday || status?.dailyDebug) && (
        <div className="alert alert-warning" style={{ marginTop: 'var(--space-md)' }}>
          {status.blockedReason}
        </div>
      )}

      <div className="card" style={{ marginTop: 'var(--space-md)' }}>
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
                disabled={!status?.canClockIn || clocking || Boolean(loadError)}
                onClick={handleClockIn}
                style={{ minWidth: 130 }}
              >
                Time In
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!status?.canClockOut || clocking || Boolean(loadError)}
                onClick={handleClockOut}
                style={{ minWidth: 130 }}
              >
                Time Out
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
