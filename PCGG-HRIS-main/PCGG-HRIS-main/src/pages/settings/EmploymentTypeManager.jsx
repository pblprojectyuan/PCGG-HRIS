import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import useReconnectVersion from '../../hooks/useReconnectVersion'

export default function EmploymentTypeManager() {
  const reconnectVersion = useReconnectVersion()
  const [types, setTypes] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingType, setEditingType] = useState(null)
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    let active = true
    loadTypes(() => active)
    return () => { active = false }
  }, [reconnectVersion])

  const loadTypes = async (isActive = () => true) => {
    try {
      const data = await apiGet('/employment-types')
      if (isActive()) setTypes(data)
    } catch (err) {
      if (isActive()) showError(err.message, 'Error Loading Employment Types')
    } finally {
      if (isActive()) setLoading(false)
    }
  }

  const handleDelete = (type) => {
    showConfirm({
      title: 'Delete Employment Type',
      message: `Are you sure you want to delete "${type.name}"? This cannot be undone.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiDelete(`/employment-types/${type.id}`)
          loadTypes()
        } catch (err) {
          showError(err.message, 'Error Deleting Employment Type')
        }
      }
    })
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="employment-type-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Employment Types</h2>
          <p>Manage the appointment statuses that plantilla positions can carry</p>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditingType(null); setShowModal(true) }}>
          + Add Employment Type
        </button>
      </div>

      <div className="card" style={{ marginBottom: 'var(--space-md)' }}>
        <div className="card-body" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          Employment Type is a property of the plantilla position. Assign a type to a position under
          <strong> System › Positions</strong>, and every employee occupying that position inherits it automatically.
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
                <th style={{ textAlign: 'center' }}>Positions</th>
                <th style={{ textAlign: 'center' }}>Employees</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th style={{ textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {types.map(type => (
                <tr key={type.id}>
                  <td><code style={{ fontSize: 11 }}>{type.code}</code></td>
                  <td style={{ fontWeight: 500 }}>{type.name}</td>
                  <td style={{ color: 'var(--text-muted)', fontSize: 13, maxWidth: 360 }}>
                    {type.description || '—'}
                  </td>
                  <td style={{ textAlign: 'center' }}>{type.position_count || 0}</td>
                  <td style={{ textAlign: 'center' }}>{type.employee_count || 0}</td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={`badge badge-${type.is_active ? 'success' : 'default'}`}>
                      {type.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => { setEditingType(type); setShowModal(true) }}
                      >
                        Edit
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDelete(type)}
                        disabled={Number(type.position_count) > 0}
                        title={Number(type.position_count) > 0
                          ? 'In use by one or more positions — reassign them first'
                          : 'Delete this employment type'}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {types.length === 0 && (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                    No employment types found. Add your first one to get started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <EmploymentTypeModal
          employmentType={editingType}
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            loadTypes()
            setShowModal(false)
          }}
        />
      )}
    </>
  )
}

function EmploymentTypeModal({ employmentType, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    name: employmentType?.name || '',
    description: employmentType?.description || '',
    sort_order: employmentType?.sort_order ?? 0,
    is_active: employmentType?.is_active ?? true
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)

    try {
      const payload = { ...formData, sort_order: Number(formData.sort_order) || 0 }
      if (employmentType) {
        await apiPut(`/employment-types/${employmentType.id}`, payload)
      } else {
        await apiPost('/employment-types', payload)
      }
      onSuccess()
    } catch (err) {
      showError(err.message, `Error ${employmentType ? 'Updating' : 'Creating'} Employment Type`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{employmentType ? 'Edit Employment Type' : 'Add New Employment Type'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {employmentType && (
              <div className="form-group">
                <label>Code</label>
                <input value={employmentType.code} disabled />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Generated from the name and fixed after creation
                </small>
              </div>
            )}

            <div className="form-group">
              <label>Name *</label>
              <input
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., Co-terminus"
                required
              />
            </div>

            <div className="form-group">
              <label>Description</label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows="3"
                placeholder="When this appointment status applies"
              />
            </div>

            <div className="form-group">
              <label>Sort Order</label>
              <input
                type="number"
                value={formData.sort_order}
                onChange={(e) => setFormData({ ...formData, sort_order: e.target.value })}
              />
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Controls the order options appear in dropdowns (lowest first)
              </small>
            </div>

            <div className="form-group">
              <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={formData.is_active}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                  style={{ marginRight: 8 }}
                />
                <span>Active</span>
              </label>
              <small style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 24 }}>
                Inactive types won't appear when assigning a type to a position
              </small>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : employmentType ? 'Update Employment Type' : 'Create Employment Type'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
