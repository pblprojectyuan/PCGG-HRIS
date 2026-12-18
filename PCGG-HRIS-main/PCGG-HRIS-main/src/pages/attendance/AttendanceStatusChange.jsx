import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiGet, apiPut } from '../../utils/api'

export default function AttendanceStatusChange({ record, employeeName, onClose, onChanged }) {
  const [statuses, setStatuses] = useState([])
  const [status, setStatus] = useState(record.status || '')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const selectRef = useRef(null)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      setStatuses(await apiGet('/attendance-statuses'))
    } catch (err) {
      setError(`The attendance statuses could not be loaded: ${err.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => { if (!loading) selectRef.current?.focus() }, [loading])

  const save = async event => {
    event.preventDefault()
    if (status === record.status) {
      onClose()
      return
    }
    setSaving(true)
    setError('')
    try {
      onChanged(await apiPut(`/attendance/${record.id}/status`, { status }))
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  // "Late" is calculated from the time-in, so it is shown for the current value but not offered.
  const choices = statuses.map(item => item.name)
  if (record.status && !choices.includes(record.status)) choices.unshift(record.status)

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Change attendance status"
        style={{ maxWidth: 440, width: '100%' }}
        onClick={event => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>Change Attendance Status</h3>
          <button type="button" className="close-btn" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <form onSubmit={save}>
          <div className="modal-body">
            <div style={{ background: 'var(--bg-secondary)', borderRadius: 6, padding: '10px 14px', marginBottom: 16, fontSize: 13 }}>
              <div><strong>Employee:</strong> {employeeName} ({record.emp_id})</div>
              <div><strong>Date:</strong> {record.date}</div>
              <div><strong>Time:</strong> {record.time_in || '—'} to {record.time_out || '—'}</div>
              <div><strong>Current status:</strong> {record.status || '—'}</div>
            </div>
            {loading && <p role="status">Loading statuses...</p>}
            {!loading && (
              <div className="form-group">
                <label htmlFor="attendance-new-status">New status *</label>
                <select
                  id="attendance-new-status"
                  ref={selectRef}
                  value={status}
                  onChange={event => setStatus(event.target.value)}
                  aria-describedby="attendance-status-change-error"
                >
                  {choices.map(name => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  Add more under Attendance › Attendance Statuses. Late is calculated from the time-in.
                </div>
              </div>
            )}
            <div id="attendance-status-change-error" aria-live="polite" style={{ minHeight: 20, fontSize: 13 }}>
              {error && (
                <span role="alert" style={{ color: 'var(--danger)' }}>
                  {error} {statuses.length === 0 && <button type="button" className="btn btn-sm" onClick={load}>Retry</button>}
                </span>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading || saving || statuses.length === 0}>
              {saving ? 'Saving...' : 'Save status'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  )
}
