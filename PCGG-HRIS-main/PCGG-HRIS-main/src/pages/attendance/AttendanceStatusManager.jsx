import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiGet, apiPost, apiPut } from '../../utils/api'

export default function AttendanceStatusManager({ onClose }) {
  const [statuses, setStatuses] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const nameRef = useRef(null)

  const load = async () => {
    setLoadError('')
    try {
      setStatuses(await apiGet('/attendance-statuses?include_inactive=true'))
    } catch (error) {
      setLoadError(`The attendance statuses could not be loaded: ${error.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  useEffect(() => {
    nameRef.current?.focus()
    const onKey = event => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const add = async event => {
    event.preventDefault()
    setNotice('')
    const trimmed = name.trim()
    if (trimmed.length < 2 || trimmed.length > 20) {
      setFormError('Enter a status name of 2 to 20 characters.')
      return
    }
    setFormError('')
    setSaving(true)
    try {
      const created = await apiPost('/attendance-statuses', { name: trimmed, description: description.trim() })
      setStatuses(current => [...current, created])
      setName('')
      setDescription('')
      setNotice(`"${created.name}" was added. It can now be used when recording attendance.`)
    } catch (error) {
      setFormError(error.message)
    } finally {
      setSaving(false)
    }
  }

  const toggle = async status => {
    setNotice('')
    setFormError('')
    setBusyId(status.id)
    try {
      const updated = await apiPut(`/attendance-statuses/${status.id}/active`, { is_active: !status.is_active })
      setStatuses(current => current.map(item => (item.id === updated.id ? updated : item)))
      setNotice(`"${updated.name}" was ${updated.is_active ? 'activated' : 'deactivated'}.`)
    } catch (error) {
      setFormError(error.message)
    } finally {
      setBusyId(null)
    }
  }

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Attendance statuses"
        style={{ maxWidth: 620, width: '100%' }}
        onClick={event => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>Attendance Statuses</h3>
          <button type="button" className="close-btn" aria-label="Close attendance statuses" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <p style={{ marginTop: 0, fontSize: 13, color: 'var(--text-muted)' }}>
            These are the remarks a Daily Time Record can show. The five standard statuses cannot be removed.
            Statuses are never deleted: deactivating one only stops it being chosen for new records.
          </p>

          {loading && <p role="status">Loading statuses...</p>}
          {loadError && (
            <p role="alert">{loadError} <button type="button" className="btn btn-sm" onClick={load}>Retry</button></p>
          )}
          {!loading && !loadError && (
            <table style={{ width: '100%', marginBottom: 16 }}>
              <thead>
                <tr><th scope="col">Status</th><th scope="col">Type</th><th scope="col">State</th><th scope="col"><span className="sr-only" style={{ position: 'absolute', left: -9999 }}>Action</span></th></tr>
              </thead>
              <tbody>
                {statuses.map(status => (
                  <tr key={status.id}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{status.name}</div>
                      {status.description && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{status.description}</div>}
                    </td>
                    <td>{status.is_system ? 'Standard' : 'Added by HR'}</td>
                    <td>{status.is_active ? 'Active' : 'Inactive'}</td>
                    <td style={{ textAlign: 'right' }}>
                      {!status.is_system && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busyId === status.id}
                          aria-label={`${status.is_active ? 'Deactivate' : 'Activate'} ${status.name}`}
                          onClick={() => toggle(status)}
                        >
                          {status.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <form onSubmit={add} noValidate>
            <div className="form-group">
              <label htmlFor="attendance-status-name">New status name *</label>
              <input
                id="attendance-status-name"
                ref={nameRef}
                type="text"
                value={name}
                maxLength={20}
                aria-describedby="attendance-status-feedback"
                onChange={event => setName(event.target.value)}
                placeholder="e.g. Training"
              />
            </div>
            <div className="form-group">
              <label htmlFor="attendance-status-description">Description (optional)</label>
              <input
                id="attendance-status-description"
                type="text"
                value={description}
                maxLength={200}
                onChange={event => setDescription(event.target.value)}
              />
            </div>
            <div id="attendance-status-feedback" aria-live="polite" style={{ minHeight: 20, fontSize: 13 }}>
              {formError && <span role="alert" style={{ color: 'var(--danger)' }}>{formError}</span>}
              {!formError && notice && <span role="status">{notice}</span>}
            </div>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Adding...' : 'Add status'}</button>
          </form>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>,
    document.body
  )
}
