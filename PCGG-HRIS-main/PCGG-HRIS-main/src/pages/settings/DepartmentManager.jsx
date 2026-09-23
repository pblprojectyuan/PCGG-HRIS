import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'

// ── Department roster modal: official plantilla vs actually deployed ──
function DepartmentRosterModal({ department, onClose }) {
  const [tab, setTab] = useState('deployed')
  const [roster, setRoster] = useState({ deployed: [], official: [] })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([
      apiGet(`/departments/${department.id}/employees?type=official`),
      apiGet(`/departments/${department.id}/employees?type=deployed`),
    ]).then(([off, dep]) => {
      setRoster({ official: off.employees, deployed: dep.employees })
    }).catch(() => {}).finally(() => setLoading(false))
  }, [department.id])

  const rows = roster[tab]
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth:900, width:'95%' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{department.name} — Employee Roster</h3>
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div style={{ display:'flex', gap:8, marginBottom:12 }}>
            <button className={`btn btn-sm ${tab === 'official' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('official')}>
              Official Plantilla Roster ({roster.official.length})
            </button>
            <button className={`btn btn-sm ${tab === 'deployed' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('deployed')}>
              Actually Deployed ({roster.deployed.length})
            </button>
          </div>
          {loading ? (
            <p style={{ color:'var(--text-muted)', fontSize:13 }}>Loading roster...</p>
          ) : rows.length === 0 ? (
            <p style={{ color:'var(--text-muted)', fontSize:13 }}>No employees in this list.</p>
          ) : (
            <div className="table-wrapper" style={{ maxHeight:360, overflowY:'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Division / Sub Unit</th>
                    <th>Position Title</th>
                    <th>Name</th>
                    <th>Status</th>
                    <th style={{ textAlign:'center' }}>SG</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(e => (
                    <tr key={e.emp_id} style={e.is_detached_deployment ? { background:'rgba(255,193,7,.08)' } : undefined}>
                      <td style={{ fontSize:13 }}>
                        {[e.division_name, e.sub_unit_desc || e.sub_unit_name]
                          .filter(Boolean).join(' › ') || '—'}
                        {e.is_detached_deployment && <strong style={{ color:'#b8860b', marginLeft:6 }}>DETACHED</strong>}
                      </td>
                      <td>{e.position_title || '—'}</td>
                      <td style={{ fontWeight:500 }}>{e.full_name}</td>
                      <td>{e.appointment_status || '—'}</td>
                      <td style={{ textAlign:'center' }}>{e.salary_grade || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Quick-add a division under a specific department ─────────────
function AddDivisionModal({ department, onClose, onSuccess }) {
  const [formData, setFormData] = useState({ name: '', code: '' })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      await apiPost('/divisions', { ...formData, department_id: department.id })
      onSuccess()
    } catch (err) {
      showError(err.message, 'Error Creating Division')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Add Division / Office</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Parent Department</label>
              <input value={department.name} disabled />
            </div>
            <div className="form-group">
              <label>Division / Office Name *</label>
              <input
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., Accounting Division"
                required
              />
            </div>
            <div className="form-group">
              <label>Code</label>
              <input
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                placeholder="e.g., FAD-ACCT"
                maxLength={40}
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading || !formData.name}>
              {loading ? 'Saving...' : 'Create Division'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function DepartmentManager() {
  const [departments, setDepartments] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingDept, setEditingDept] = useState(null)
  const [divisionFor, setDivisionFor] = useState(null)
  const [rosterFor, setRosterFor] = useState(null)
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
      {rosterFor && <DepartmentRosterModal department={rosterFor} onClose={() => setRosterFor(null)} />}
      {divisionFor && (
        <AddDivisionModal
          department={divisionFor}
          onClose={() => setDivisionFor(null)}
          onSuccess={() => { loadDepartments(); setDivisionFor(null) }}
        />
      )}
      <PageGuide pageId="department-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Department Management</h2>
          <p>Manage organizational departments and their divisions</p>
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
                <th>Department Name</th>
                <th>Code</th>
                <th style={{ textAlign: 'center' }}>Divisions</th>
                <th style={{ textAlign: 'center' }}>Sub Units</th>
                <th style={{ textAlign: 'center' }}>Deployed Employees</th>
                <th style={{ textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {departments.map(dept => (
                <tr key={dept.id}>
                  <td style={{ fontWeight: 500 }}>{dept.name}</td>
                  <td><code>{dept.code}</code></td>
                  <td style={{ textAlign: 'center' }}>{dept.division_count || 0}</td>
                  <td style={{ textAlign: 'center' }}>{dept.sub_unit_count || 0}</td>
                  <td style={{ textAlign: 'center' }}>{dept.deployed_count || 0}</td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => setDivisionFor(dept)}
                      >
                        Add Division
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => setRosterFor(dept)}
                      >
                        View
                      </button>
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
