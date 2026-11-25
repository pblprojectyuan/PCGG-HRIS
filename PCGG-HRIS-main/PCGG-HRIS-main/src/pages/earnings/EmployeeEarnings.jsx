import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import useReconnectVersion from '../../hooks/useReconnectVersion'

export default function EmployeeEarnings() {
  const reconnectVersion = useReconnectVersion()
  const [employees, setEmployees] = useState([])
  const [earningTypes, setEarningTypes] = useState([])
  const [selectedEmployee, setSelectedEmployee] = useState(null)
  const [employeeEarnings, setEmployeeEarnings] = useState([])
  const [loading, setLoading] = useState(true)
  const [showAssignModal, setShowAssignModal] = useState(false)
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    let active = true
    loadData(() => active)
    return () => { active = false }
  }, [reconnectVersion])

  useEffect(() => {
    let active = true
    if (selectedEmployee) loadEmployeeEarnings(selectedEmployee.emp_id, () => active)
    return () => { active = false }
  }, [selectedEmployee?.emp_id, reconnectVersion])

  const loadData = async (isActive = () => true) => {
    try {
      const [empData, typesData] = await Promise.all([
        apiGet('/employees'),
        apiGet('/earnings/types?is_active=true')
      ])
      if (isActive()) {
        setEmployees(empData)
        setEarningTypes(typesData)
      }
    } catch (err) {
      if (isActive()) console.error('Error loading data:', err)
    } finally {
      if (isActive()) setLoading(false)
    }
  }

  const loadEmployeeEarnings = async (empId, isActive = () => true) => {
    try {
      const data = await apiGet(`/earnings/employee/${empId}`)
      if (isActive()) setEmployeeEarnings(data)
    } catch (err) {
      if (isActive()) console.error('Error loading employee earnings:', err)
    }
  }

  const handleSelectEmployee = (emp) => {
    setSelectedEmployee(emp)
  }

  const handleRemoveEarning = (id) => {
    showConfirm({
      title: 'Remove Earning',
      message: 'Remove this earning from the employee?',
      confirmLabel: 'Remove',
      onConfirm: async () => {
        try {
          await apiDelete(`/earnings/employee/${id}`)
          loadEmployeeEarnings(selectedEmployee.emp_id)
        } catch (err) {
          showError(err.message, 'Error Removing Earning')
        }
      }
    })
  }

  const handlePauseResume = async (earning) => {
    const newStatus = earning.status === 'Active' ? 'Paused' : 'Active'
    try {
      await apiPut(`/earnings/employee/${earning.id}`, { status: newStatus })
      loadEmployeeEarnings(selectedEmployee.emp_id)
    } catch (err) {
      showError(err.message, 'Error Updating Earning')
    }
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="employee-earnings" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Employee Earnings</h2>
          <p>Assign and manage employee-specific recurring earnings</p>
        </div>
        {selectedEmployee && (
          <button className="btn btn-primary" onClick={() => setShowAssignModal(true)}>
            Assign Earning
          </button>
        )}
      </div>

      <div className="grid-2" style={{ gridTemplateColumns: '300px 1fr', gap: 20 }}>
        {/* Employee List */}
        <div className="card">
          <div className="card-header">
            <h3>Employees</h3>
          </div>
          <div style={{ maxHeight: 600, overflowY: 'auto' }}>
            {employees.map(emp => (
              <div
                key={emp.emp_id}
                onClick={() => handleSelectEmployee(emp)}
                style={{
                  padding: 12,
                  borderBottom: '1px solid var(--border)',
                  cursor: 'pointer',
                  background: selectedEmployee?.emp_id === emp.emp_id ? 'var(--primary-light)' : 'transparent',
                  borderLeft: selectedEmployee?.emp_id === emp.emp_id ? '4px solid var(--primary)' : '4px solid transparent'
                }}
                className="hover-bg"
              >
                <div style={{ fontWeight: 500 }}>{emp.first_name} {emp.last_name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{emp.emp_id}</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{emp.position}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Employee Earnings */}
        <div className="card">
          {selectedEmployee ? (
            <>
              <div className="card-header">
                <div>
                  <h3>Earnings for {selectedEmployee.first_name} {selectedEmployee.last_name}</h3>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
                    {selectedEmployee.emp_id} - {selectedEmployee.position}
                  </p>
                </div>
              </div>
              <div className="card-body">
                {employeeEarnings.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {employeeEarnings.map(earning => (
                      <div key={earning.id} className="card" style={{ border: '1px solid var(--border)' }}>
                        <div className="card-body">
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: 12 }}>
                            <div>
                              <h4 style={{ margin: 0, marginBottom: 4 }}>{earning.name}</h4>
                              <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>{earning.earning_code}</p>
                            </div>
                            <span className={`badge badge-${earning.status === 'Active' ? 'success' : 'warning'}`}>
                              {earning.status}
                            </span>
                          </div>

                          <div className="info-grid" style={{ marginBottom: 12 }}>
                            <div className="info-item">
                              <label>Method</label>
                              <p>{(earning.calculation_method || '').replace('_', ' ')}</p>
                            </div>
                            <div className="info-item">
                              <label>Tax</label>
                              <p>
                                <span className={`badge badge-${earning.is_taxable ? 'warning' : 'success'}`}>
                                  {earning.is_taxable ? 'Taxable' : 'Non-taxable'}
                                </span>
                              </p>
                            </div>
                            <div className="info-item">
                              <label>Amount</label>
                              <p>
                                {earning.custom_amount ? (
                                  <>₱{parseFloat(earning.custom_amount).toLocaleString()} <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>(custom)</span></>
                                ) : earning.calculation_method === 'FIXED' ? (
                                  `₱${parseFloat(earning.fixed_amount || 0).toLocaleString()}`
                                ) : (
                                  `${parseFloat(earning.rate || 0)}%`
                                )}
                              </p>
                            </div>
                            <div className="info-item">
                              <label>Start Date</label>
                              <p>{new Date(earning.start_date).toLocaleDateString()}</p>
                            </div>
                            <div className="info-item">
                              <label>End Date</label>
                              <p>{earning.end_date ? new Date(earning.end_date).toLocaleDateString() : 'Ongoing'}</p>
                            </div>
                          </div>

                          {earning.notes && (
                            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12, padding: 8, background: 'var(--surface2)', borderRadius: 4 }}>
                              <strong>Notes:</strong> {earning.notes}
                            </div>
                          )}

                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              onClick={() => handlePauseResume(earning)}
                              className={`btn btn-sm ${earning.status === 'Active' ? 'btn-warning' : 'btn-success'}`}
                            >
                              {earning.status === 'Active' ? 'Pause' : 'Resume'}
                            </button>
                            <button
                              onClick={() => handleRemoveEarning(earning.id)}
                              className="btn btn-sm btn-danger"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: 60, color: 'var(--text-muted)' }}>
                    <p style={{ marginBottom: 16 }}>No earnings assigned to this employee</p>
                    <button onClick={() => setShowAssignModal(true)} className="btn btn-primary">
                      Assign First Earning
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div style={{ padding: 80, textAlign: 'center', color: 'var(--text-muted)' }}>
              <p>Select an employee to view and manage their earnings</p>
            </div>
          )}
        </div>
      </div>

      {showAssignModal && selectedEmployee && (
        <AssignEarningModal
          employee={selectedEmployee}
          earningTypes={earningTypes}
          onClose={() => setShowAssignModal(false)}
          onAssign={() => {
            loadEmployeeEarnings(selectedEmployee.emp_id)
            setShowAssignModal(false)
          }}
        />
      )}
    </>
  )
}

function AssignEarningModal({ employee, earningTypes, onClose, onAssign }) {
  const [formData, setFormData] = useState({
    earning_type_id: '',
    custom_amount: '',
    start_date: new Date().toISOString().split('T')[0],
    end_date: '',
    is_recurring: true,
    notes: ''
  })
  const [selectedType, setSelectedType] = useState(null)
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleTypeChange = (typeId) => {
    const type = earningTypes.find(t => t.id === parseInt(typeId))
    setSelectedType(type)
    setFormData({ ...formData, earning_type_id: typeId })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      await apiPost('/earnings/employee', {
        emp_id: employee.emp_id,
        earning_type_id: parseInt(formData.earning_type_id),
        custom_amount: formData.custom_amount || null,
        start_date: formData.start_date,
        end_date: formData.end_date,
        is_recurring: formData.is_recurring,
        notes: formData.notes
      })
      onAssign()
    } catch (err) {
      showError(err.message, 'Error Assigning Earning')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Assign Earning to {employee.first_name} {employee.last_name}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Earning Type *</label>
              <select value={formData.earning_type_id} onChange={e => handleTypeChange(e.target.value)} required>
                <option value="">— Select Earning Type —</option>
                {earningTypes.map(type => (
                  <option key={type.id} value={type.id}>
                    {type.name} ({type.earning_code})
                  </option>
                ))}
              </select>
            </div>

            {selectedType && (
              <div className="alert alert-info" style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <strong>Method:</strong> {(selectedType.calculation_method || '').replace('_', ' ')}
                  </div>
                  <div>
                    <strong>Tax:</strong> {selectedType.is_taxable ? 'Taxable' : 'Non-taxable'}
                  </div>
                  <div>
                    <strong>Default:</strong>{' '}
                    {selectedType.calculation_method === 'FIXED'
                      ? `₱${parseFloat(selectedType.fixed_amount || 0).toLocaleString()}`
                      : `${parseFloat(selectedType.rate || 0)}%`}
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
                  You can optionally override the default using Custom Amount.
                </div>
              </div>
            )}

            <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <div className="form-group">
                <label>Start Date *</label>
                <input type="date" value={formData.start_date} onChange={e => setFormData({ ...formData, start_date: e.target.value })} required />
              </div>
              <div className="form-group">
                <label>End Date</label>
                <input type="date" value={formData.end_date} onChange={e => setFormData({ ...formData, end_date: e.target.value })} />
              </div>
            </div>

            <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <div className="form-group">
                <label>Custom Amount (optional)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={formData.custom_amount}
                  onChange={e => setFormData({ ...formData, custom_amount: e.target.value })}
                  placeholder="Leave blank to use default"
                />
              </div>
              <div className="form-group">
                <label>Recurring</label>
                <select value={formData.is_recurring ? 'yes' : 'no'} onChange={e => setFormData({ ...formData, is_recurring: e.target.value === 'yes' })}>
                  <option value="yes">Yes</option>
                  <option value="no">No (one-time)</option>
                </select>
              </div>
            </div>

            <div className="form-group">
              <label>Notes</label>
              <textarea value={formData.notes} onChange={e => setFormData({ ...formData, notes: e.target.value })} rows={2} />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Assigning…' : 'Assign Earning'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

