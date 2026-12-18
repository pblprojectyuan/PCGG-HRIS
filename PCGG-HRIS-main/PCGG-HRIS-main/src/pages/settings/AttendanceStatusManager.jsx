import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import useReconnectVersion from '../../hooks/useReconnectVersion'

export default function AttendanceStatusManager() {
  const reconnectVersion = useReconnectVersion()
  const [statuses, setStatuses] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingStatus, setEditingStatus] = useState(null)
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    let active = true
    loadStatuses(() => active)
    return () => { active = false }
  }, [reconnectVersion])

  const loadStatuses = async (isActive = () => true) => {
    try {
      const data = await apiGet('/attendance-statuses?include_inactive=true')
      if (isActive()) setStatuses(data)
    } catch (err) {
      if (isActive()) showError(err.message, 'Error Loading Attendance Statuses')
    } finally {
      if (isActive()) setLoading(false)
    }
  }

  const setActive = async (status, isActive) => {
    try {
      await apiPut(`/attendance-statuses/${status.id}`, { is_active: isActive })
      loadStatuses()
    } catch (err) {
      showError(err.message, `Error ${isActive ? 'Activating' : 'Deactivating'} Attendance Status`)
    }
  }

  // Statuses are never deleted: attendance records keep the value they were saved with.
  const handleDeactivate = (status) => {
    showConfirm({
      title: 'Deactivate Attendance Status',
      message: `Deactivate "${status.name}"? It will no longer be offered when marking attendance. `
        + `${status.record_count > 0 ? `The ${status.record_count} attendance record(s) that already use it keep this status. ` : ''}`
        + 'You can activate it again at any time.',
      confirmLabel: 'Deactivate',
      onConfirm: () => setActive(status, false),
    })
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="attendance-status-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Attendance Statuses</h2>
          <p>Manage the statuses an attendance record can carry and the remarks a Daily Time Record can show</p>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditingStatus(null); setShowModal(true) }}>
          + Add Attendance Status
        </button>
      </div>

      <div className="card" style={{ marginBottom: 'var(--space-md)' }}>
        <div className="card-body" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          A status is set on an attendance record under <strong>Attendance › Change status</strong>, and it appears as the
          Remarks on that day of the employee&rsquo;s DTR. The five standard statuses cannot be renamed or deactivated.
          Late is calculated from the time-in and is not a status you can add.
        </div>
      </div>

      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Description</th>
                <th style={{ textAlign: 'center' }}>Records</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th style={{ textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {statuses.map(status => (
                <tr key={status.id}>
                  <td><code style={{ fontSize: 11 }}>{status.code}</code></td>
                  <td style={{ fontWeight: 500 }}>
                    {status.name}
                    {status.is_system && <span className="badge badge-info" style={{ marginLeft: 8 }}>Standard</span>}
                  </td>
                  <td style={{ color: 'var(--text-muted)', fontSize: 13, maxWidth: 360 }}>
                    {status.description || '—'}
                  </td>
                  <td style={{ textAlign: 'center' }}>{status.record_count || 0}</td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={`badge badge-${status.is_active ? 'success' : 'default'}`}>
                      {status.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        aria-label={`Edit ${status.name}`}
                        onClick={() => { setEditingStatus(status); setShowModal(true) }}
                      >
                        Edit
                      </button>
                      {status.is_active ? (
                        <button
                          className="btn btn-danger btn-sm"
                          aria-label={`Deactivate ${status.name}`}
                          onClick={() => handleDeactivate(status)}
                          disabled={status.is_system}
                          title={status.is_system
                            ? 'A standard status cannot be deactivated'
                            : 'Stop offering this status for new attendance records'}
                        >
                          Deactivate
                        </button>
                      ) : (
                        <button
                          className="btn btn-secondary btn-sm"
                          aria-label={`Activate ${status.name}`}
                          onClick={() => setActive(status, true)}
                        >
                          Activate
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {statuses.length === 0 && (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                    No attendance statuses found. Add your first one to get started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <AttendanceStatusModal
          status={editingStatus}
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            loadStatuses()
            setShowModal(false)
          }}
        />
      )}
    </>
  )
}

function AttendanceStatusModal({ status, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    name: status?.name || '',
    description: status?.description || '',
    sort_order: status?.sort_order ?? '',
    is_active: status?.is_active ?? true,
  })
  const [loading, setLoading] = useState(false)
  const [nameError, setNameError] = useState('')
  const { modal, showError } = useModal()
  const locked = Boolean(status?.is_system)

  const handleSubmit = async (e) => {
    e.preventDefault()
    const name = formData.name.trim()
    if (name.length < 2 || name.length > 20) {
      setNameError('Enter a name of 2 to 20 characters.')
      return
    }
    setNameError('')
    setLoading(true)

    try {
      const payload = {
        name,
        description: formData.description.trim(),
        ...(formData.sort_order === '' ? {} : { sort_order: Number(formData.sort_order) }),
      }
      if (status) {
        await apiPut(`/attendance-statuses/${status.id}`, { ...payload, ...(locked ? {} : { is_active: formData.is_active }) })
      } else {
        await apiPost('/attendance-statuses', payload)
      }
      onSuccess()
    } catch (err) {
      showError(err.message, `Error ${status ? 'Updating' : 'Creating'} Attendance Status`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" role="dialog" aria-modal="true" aria-label={status ? 'Edit attendance status' : 'Add attendance status'} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{status ? 'Edit Attendance Status' : 'Add New Attendance Status'}</h3>
          <button className="close-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} noValidate>
          <div className="modal-body">
            {status && (
              <div className="form-group">
                <label htmlFor="status-code">Code</label>
                <input id="status-code" value={status.code} disabled />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Generated from the name and fixed after creation
                </small>
              </div>
            )}

            <div className="form-group">
              <label htmlFor="status-name">Name *</label>
              <input
                id="status-name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., Training"
                maxLength={20}
                disabled={locked}
                aria-invalid={nameError ? 'true' : undefined}
                aria-describedby="status-name-help"
              />
              <small id="status-name-help" style={{ fontSize: 11, color: nameError ? 'var(--danger)' : 'var(--text-muted)' }} role={nameError ? 'alert' : undefined}>
                {nameError || (locked
                  ? 'The standard statuses keep their names'
                  : '2 to 20 characters. Shown as the Remarks on the DTR.')}
              </small>
            </div>

            <div className="form-group">
              <label htmlFor="status-description">Description</label>
              <textarea
                id="status-description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows="3"
                maxLength={200}
                placeholder="When this status applies"
              />
            </div>

            <div className="form-group">
              <label htmlFor="status-sort">Sort Order</label>
              <input
                id="status-sort"
                type="number"
                min="0"
                max="9999"
                value={formData.sort_order}
                onChange={(e) => setFormData({ ...formData, sort_order: e.target.value })}
                placeholder={status ? '' : 'After the last status'}
              />
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Controls the order options appear in dropdowns (lowest first)
              </small>
            </div>

            <div className="form-group">
              <label style={{ display: 'flex', alignItems: 'center', cursor: locked ? 'not-allowed' : 'pointer' }}>
                <input
                  type="checkbox"
                  checked={formData.is_active}
                  disabled={locked}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                  style={{ marginRight: 8 }}
                />
                <span>Active</span>
              </label>
              <small style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 24 }}>
                Inactive statuses won't be offered when marking attendance. Records already saved keep them.
              </small>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : status ? 'Update Attendance Status' : 'Create Attendance Status'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
