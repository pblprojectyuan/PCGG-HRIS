import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'

export default function DepartmentManager() {
  const [departments, setDepartments] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingDept, setEditingDept] = useState(null)
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    loadDepartments()
  }, [])

  const loadDepartments = async () => {
    try {
      const data = await apiGet('/departments')
      setDepartments(data)
    } catch (err) {
      console.error('Error loading departments:', err)
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = (id) => {
    showConfirm({
      title: 'Delete Department',
      message: 'Are you sure you want to delete this department?',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiDelete(`/departments/${id}`)
          loadDepartments()
        } catch (err) {
          showError(err.message, 'Error Deleting Department')
        }
      }
    })
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="department-manager" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Department Management</h2>
          <p>Manage organizational departments</p>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditingDept(null); setShowModal(true) }}>
          + Add Department
        </button>
      </div>

      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Description</th>
                <th style={{ textAlign: 'center' }}>Employee Count</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th style={{ textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {departments.map(dept => (
                <tr key={dept.id}>
                  <td><code>{dept.code}</code></td>
                  <td style={{ fontWeight: 500 }}>{dept.name}</td>
                  <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{dept.description || '—'}</td>
                  <td style={{ textAlign: 'center' }}>{dept.employee_count || 0}</td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={`badge badge-${dept.is_active ? 'success' : 'default'}`}>
                      {dept.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                      <button 
                        className="btn btn-secondary btn-sm" 
                        onClick={() => { setEditingDept(dept); setShowModal(true) }}
                      >
                        Edit
                      </button>
                      <button 
                        className="btn btn-danger btn-sm" 
                        onClick={() => handleDelete(dept.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {departments.length === 0 && (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                    No departments found. Add your first department to get started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <DepartmentModal
          department={editingDept}
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            loadDepartments()
            setShowModal(false)
          }}
        />
      )}
    </>
  )
}

function DepartmentModal({ department, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    code: department?.code || '',
    name: department?.name || '',
    description: department?.description || '',
    is_active: department?.is_active ?? true
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)

    try {
      if (department) {
        await apiPut(`/departments/${department.id}`, formData)
      } else {
        await apiPost('/departments', formData)
      }
      onSuccess()
    } catch (err) {
      showError(err.message, `Error ${department ? 'Updating' : 'Creating'} Department`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{department ? 'Edit Department' : 'Add New Department'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Department Code *</label>
              <input
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                placeholder="e.g., HR, IT, FIN"
                required
                disabled={!!department}
                maxLength={10}
              />
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Short code for the department (cannot be changed after creation)
              </small>
            </div>

            <div className="form-group">
              <label>Department Name *</label>
              <input
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., Human Resources"
                required
              />
            </div>

            <div className="form-group">
              <label>Description</label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows="3"
                placeholder="Optional description of the department's role and responsibilities"
              />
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
                Inactive departments won't appear in dropdowns
              </small>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : department ? 'Update Department' : 'Create Department'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
