import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'

export default function CostCenterManager() {
  const [costCenters, setCostCenters] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingCenter, setEditingCenter] = useState(null)
  const [selectedCenter, setSelectedCenter] = useState(null)
  const [centerEmployees, setCenterEmployees] = useState([])
  const [centerStats, setCenterStats] = useState(null)
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    loadCostCenters()
  }, [])

  useEffect(() => {
    if (selectedCenter) {
      loadCenterDetails(selectedCenter.id)
    }
  }, [selectedCenter])

  const loadCostCenters = async () => {
    try {
      const data = await apiGet('/cost-centers')
      setCostCenters(data)
    } catch (err) {
      console.error('Error loading cost centers:', err)
    } finally {
      setLoading(false)
    }
  }

  const loadCenterDetails = async (centerId) => {
    try {
      const [employees, stats] = await Promise.all([
        apiGet(`/cost-centers/${centerId}/employees`),
        apiGet(`/cost-centers/${centerId}/stats`)
      ])
      setCenterEmployees(employees)
      setCenterStats(stats)
    } catch (err) {
      console.error('Error loading center details:', err)
    }
  }

  const handleEdit = (center) => {
    setEditingCenter(center)
    setShowModal(true)
  }

  const handleDelete = (id) => {
    showConfirm({
      title: 'Deactivate Cost Center',
      message: 'Are you sure you want to deactivate this cost center?',
      confirmLabel: 'Deactivate',
      onConfirm: async () => {
        try {
          await apiDelete(`/cost-centers/${id}`)
          loadCostCenters()
          if (selectedCenter?.id === id) setSelectedCenter(null)
        } catch (err) {
          showError(err.message, 'Error Deactivating Cost Center')
        }
      }
    })
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="cost-center-manager" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Cost Center Manager</h2>
          <p>Manage cost centers for payroll grouping and budget tracking</p>
        </div>
        <button
          onClick={() => {
            setEditingCenter(null)
            setShowModal(true)
          }}
          className="btn btn-primary"
        >
          Add Cost Center
        </button>
      </div>

      <div className="grid-2" style={{ gridTemplateColumns: '350px 1fr', gap: 20 }}>
        {/* Cost Centers List */}
        <div className="card">
          <div className="card-header">
            <h3>Cost Centers</h3>
          </div>
          <div style={{ maxHeight: 600, overflowY: 'auto' }}>
            {costCenters.map(center => (
              <div
                key={center.id}
                onClick={() => setSelectedCenter(center)}
                style={{
                  padding: 12,
                  borderBottom: '1px solid var(--border)',
                  cursor: 'pointer',
                  background: selectedCenter?.id === center.id ? 'var(--primary-light)' : 'transparent',
                  borderLeft: selectedCenter?.id === center.id ? '4px solid var(--primary)' : '4px solid transparent'
                }}
                className="hover-bg"
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: 4 }}>
                  <div style={{ fontWeight: 500 }}>{center.name}</div>
                  <span className={`badge badge-${center.is_active ? 'success' : 'default'}`}>
                    {center.is_active ? 'Active' : 'Inactive'}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{center.code}</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{center.department}</div>
              </div>
            ))}
            {costCenters.length === 0 && (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
                No cost centers found
              </div>
            )}
          </div>
        </div>

        {/* Cost Center Details */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {selectedCenter ? (
            <>
              {/* Info Card */}
              <div className="card">
                <div className="card-header">
                  <div>
                    <h3>{selectedCenter.name}</h3>
                    <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>{selectedCenter.code}</p>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={() => handleEdit(selectedCenter)} className="btn btn-secondary btn-sm">
                      Edit
                    </button>
                    <button onClick={() => handleDelete(selectedCenter.id)} className="btn btn-danger btn-sm">
                      Deactivate
                    </button>
                  </div>
                </div>
                <div className="card-body">
                  <div className="info-grid">
                    <div className="info-item">
                      <label>Department</label>
                      <p>{selectedCenter.department || '—'}</p>
                    </div>
                    <div className="info-item">
                      <label>Budget Allocation</label>
                      <p>
                        {selectedCenter.budget_allocation 
                          ? `₱${parseFloat(selectedCenter.budget_allocation).toLocaleString()}`
                          : '—'}
                      </p>
                    </div>
                  </div>
                  {selectedCenter.description && (
                    <div style={{ marginTop: 12, fontSize: 13 }}>
                      <label style={{ fontWeight: 600, display: 'block', marginBottom: 4 }}>Description</label>
                      <p style={{ color: 'var(--text-muted)' }}>{selectedCenter.description}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Statistics */}
              {centerStats && (
                <div className="card">
                  <div className="card-header">
                    <h3>Statistics</h3>
                  </div>
                  <div className="card-body">
                    <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                      <div className="stat-card">
                        <div className="stat-card-value" style={{ color: 'var(--primary)' }}>
                          {centerStats.total_employees || 0}
                        </div>
                        <div className="stat-card-label">Total Employees</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-card-value" style={{ color: 'var(--success)' }}>
                          ₱{parseFloat(centerStats.total_salary_budget || 0).toLocaleString()}
                        </div>
                        <div className="stat-card-label">Total Salary Budget</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-card-value">{centerStats.permanent_count || 0}</div>
                        <div className="stat-card-label">Permanent</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-card-value">{centerStats.job_order_count || 0}</div>
                        <div className="stat-card-label">Job Order</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-card-value">{centerStats.contractual_count || 0}</div>
                        <div className="stat-card-label">Contractual</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-card-value">{centerStats.casual_count || 0}</div>
                        <div className="stat-card-label">Casual</div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Employees */}
              <div className="card">
                <div className="card-header">
                  <h3>Employees ({centerEmployees.length})</h3>
                </div>
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Position</th>
                        <th style={{ textAlign: 'center' }}>Type</th>
                        <th style={{ textAlign: 'right' }}>Salary</th>
                      </tr>
                    </thead>
                    <tbody>
                      {centerEmployees.map(emp => (
                        <tr key={emp.emp_id}>
                          <td>
                            <div style={{ fontWeight: 500 }}>{emp.first_name} {emp.last_name}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{emp.emp_id}</div>
                          </td>
                          <td style={{ fontSize: 13 }}>{emp.position}</td>
                          <td style={{ textAlign: 'center' }}>
                            <span className="badge badge-primary">{emp.employee_type}</span>
                          </td>
                          <td style={{ textAlign: 'right' }}>₱{parseFloat(emp.salary).toLocaleString()}</td>
                        </tr>
                      ))}
                      {centerEmployees.length === 0 && (
                        <tr>
                          <td colSpan="4" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                            No employees assigned to this cost center
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="card" style={{ padding: 80, textAlign: 'center', color: 'var(--text-muted)' }}>
              <p>Select a cost center to view details</p>
            </div>
          )}
        </div>
      </div>

      {showModal && (
        <CostCenterModal
          costCenter={editingCenter}
          onClose={() => {
            setShowModal(false)
            setEditingCenter(null)
          }}
          onSave={() => {
            loadCostCenters()
            setShowModal(false)
            setEditingCenter(null)
          }}
        />
      )}
    </>
  )
}

function CostCenterModal({ costCenter, onClose, onSave }) {
  const [formData, setFormData] = useState({
    code: costCenter?.code || '',
    name: costCenter?.name || '',
    description: costCenter?.description || '',
    department: costCenter?.department || '',
    budget_allocation: costCenter?.budget_allocation || '',
    is_active: costCenter?.is_active !== undefined ? costCenter.is_active : true
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      if (costCenter) {
        await apiPut(`/cost-centers/${costCenter.id}`, formData)
      } else {
        await apiPost('/cost-centers', formData)
      }
      onSave()
    } catch (err) {
      showError(err.message, 'Error Saving Cost Center')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{costCenter ? 'Edit Cost Center' : 'Add Cost Center'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-grid">
              <div className="form-group">
                <label>Code *</label>
                <input
                  type="text"
                  value={formData.code}
                  onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                  placeholder="CC-EXEC"
                  required
                  disabled={!!costCenter}
                />
              </div>

              <div className="form-group">
                <label>Name *</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Executive Office"
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label>Department</label>
              <input
                type="text"
                value={formData.department}
                onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                placeholder="Executive"
              />
            </div>

            <div className="form-group">
              <label>Description</label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows="2"
                placeholder="Description of this cost center"
              />
            </div>

            <div className="form-group">
              <label>Budget Allocation</label>
              <input
                type="number"
                step="0.01"
                value={formData.budget_allocation}
                onChange={(e) => setFormData({ ...formData, budget_allocation: e.target.value })}
                placeholder="5000000.00"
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
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
