import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import useReconnectVersion from '../../hooks/useReconnectVersion'
import {
  appliesToEmployee,
  categoryLabel,
  exceedsMaximum,
  formatPeso,
  frequencyLabel,
  maximumText,
} from '../../modules/compensation/deduction-catalog'

export default function EmployeeDeductions() {
  const reconnectVersion = useReconnectVersion()
  const [employees, setEmployees] = useState([])
  const [deductionTypes, setDeductionTypes] = useState([])
  const [selectedEmployee, setSelectedEmployee] = useState(null)
  const [employeeDeductions, setEmployeeDeductions] = useState([])
  const [loading, setLoading] = useState(true)
  const [showAssignModal, setShowAssignModal] = useState(false)
  const [editingDeduction, setEditingDeduction] = useState(null)
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    let active = true
    loadData(() => active)
    return () => { active = false }
  }, [reconnectVersion])

  useEffect(() => {
    let active = true
    if (selectedEmployee) loadEmployeeDeductions(selectedEmployee.emp_id, () => active)
    return () => { active = false }
  }, [selectedEmployee?.emp_id, reconnectVersion])

  const loadData = async (isActive = () => true) => {
    try {
      const [empData, typesData] = await Promise.all([
        apiGet('/employees'),
        apiGet('/deductions/types?is_active=true')
      ])
      if (isActive()) {
        setEmployees(empData)
        setDeductionTypes(typesData)
      }
    } catch (err) {
      if (isActive()) console.error('Error loading data:', err)
    } finally {
      if (isActive()) setLoading(false)
    }
  }

  const loadEmployeeDeductions = async (empId, isActive = () => true) => {
    try {
      const data = await apiGet(`/deductions/employee/${empId}`)
      if (isActive()) setEmployeeDeductions(data)
    } catch (err) {
      if (isActive()) console.error('Error loading employee deductions:', err)
    }
  }

  const handleSelectEmployee = (emp) => {
    setSelectedEmployee(emp)
  }

  const handleRemoveDeduction = (id) => {
    showConfirm({
      title: 'Remove Deduction',
      message: 'Remove this deduction from the employee?',
      confirmLabel: 'Remove',
      onConfirm: async () => {
        try {
          await apiDelete(`/deductions/employee/${id}`)
          loadEmployeeDeductions(selectedEmployee.emp_id)
        } catch (err) {
          showError(err.message, 'Error Removing Deduction')
        }
      }
    })
  }

  const handlePauseResume = async (deduction) => {
    const newStatus = deduction.status === 'Active' ? 'Paused' : 'Active'
    try {
      await apiPut(`/deductions/employee/${deduction.id}`, { status: newStatus })
      loadEmployeeDeductions(selectedEmployee.emp_id)
    } catch (err) {
      showError(err.message, 'Error Updating Deduction')
    }
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="employee-deductions" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Employee Deductions</h2>
          <p>Assign and manage employee-specific deductions</p>
        </div>
        {selectedEmployee && (
          <button className="btn btn-primary" onClick={() => setShowAssignModal(true)}>
            Assign Deduction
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

        {/* Employee Deductions */}
        <div className="card">
          {selectedEmployee ? (
            <>
              <div className="card-header">
                <div>
                  <h3>Deductions for {selectedEmployee.first_name} {selectedEmployee.last_name}</h3>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
                    {selectedEmployee.emp_id} - {selectedEmployee.position}
                  </p>
                </div>
              </div>
              <div className="card-body">
                {employeeDeductions.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {employeeDeductions.map(deduction => (
                      <div key={deduction.id} className="card" style={{ border: '1px solid var(--border)' }}>
                        <div className="card-body">
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: 12 }}>
                            <div>
                              <h4 style={{ margin: 0, marginBottom: 4 }}>{deduction.name}</h4>
                              <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>{deduction.deduction_code}</p>
                            </div>
                            <span className={`badge badge-${deduction.status === 'Active' ? 'success' : 'warning'}`}>
                              {deduction.status}
                            </span>
                          </div>

                          <div className="info-grid" style={{ marginBottom: 12 }}>
                            <div className="info-item">
                              <label>Method</label>
                              <p>{deduction.calculation_method.replace('_', ' ')}</p>
                            </div>
                            <div className="info-item">
                              <label>Amount</label>
                              <p>
                                {deduction.custom_amount ? (
                                  <>{formatPeso(deduction.custom_amount)} <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>(custom)</span></>
                                ) : deduction.calculation_method === 'FIXED' ? (
                                  deduction.fixed_amount != null && parseFloat(deduction.fixed_amount) > 0
                                    ? formatPeso(deduction.fixed_amount)
                                    : '—'
                                ) : (
                                  `${parseFloat(deduction.rate)}%`
                                )}
                                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}> · {frequencyLabel(deduction.frequency).split(' (')[0]}</span>
                              </p>
                            </div>
                            {deduction.principal_amount != null && (
                              <div className="info-item">
                                <label>Loan Amount</label>
                                <p>{formatPeso(deduction.principal_amount)}</p>
                              </div>
                            )}
                            <div className="info-item">
                              <label>Start Date</label>
                              <p>{new Date(deduction.start_date).toLocaleDateString()}</p>
                            </div>
                            <div className="info-item">
                              <label>End Date</label>
                              <p>{deduction.end_date ? new Date(deduction.end_date).toLocaleDateString() : 'Ongoing'}</p>
                            </div>
                          </div>

                          {deduction.notes && (
                            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12, padding: 8, background: 'var(--surface2)', borderRadius: 4 }}>
                              <strong>Notes:</strong> {deduction.notes}
                            </div>
                          )}

                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              onClick={() => setEditingDeduction(deduction)}
                              className="btn btn-sm btn-secondary"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => handlePauseResume(deduction)}
                              className={`btn btn-sm ${deduction.status === 'Active' ? 'btn-warning' : 'btn-success'}`}
                            >
                              {deduction.status === 'Active' ? 'Pause' : 'Resume'}
                            </button>
                            <button
                              onClick={() => handleRemoveDeduction(deduction.id)}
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
                    <p style={{ marginBottom: 16 }}>No deductions assigned to this employee</p>
                    <button
                      onClick={() => setShowAssignModal(true)}
                      className="btn btn-primary"
                    >
                      Assign First Deduction
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div style={{ padding: 80, textAlign: 'center', color: 'var(--text-muted)' }}>
              <p>Select an employee to view and manage their deductions</p>
            </div>
          )}
        </div>
      </div>

      {(showAssignModal || editingDeduction) && selectedEmployee && (
        <AssignDeductionModal
          employee={selectedEmployee}
          deductionTypes={deductionTypes}
          deduction={editingDeduction}
          onClose={() => { setShowAssignModal(false); setEditingDeduction(null) }}
          onAssign={() => {
            loadEmployeeDeductions(selectedEmployee.emp_id)
            setShowAssignModal(false)
            setEditingDeduction(null)
          }}
        />
      )}
    </>
  )
}

const toDateInput = value => (value ? String(value).slice(0, 10) : '')

function AssignDeductionModal({ employee, deductionTypes, deduction, onClose, onAssign }) {
  const editing = Boolean(deduction)
  // GSIS, PhilHealth and Pag-IBIG are deducted automatically by payroll.
  const assignableTypes = deductionTypes.filter(type => type.category !== 'STATUTORY')
  const [formData, setFormData] = useState({
    deduction_type_id: deduction ? String(deduction.deduction_type_id) : '',
    custom_amount: deduction?.custom_amount ?? '',
    principal_amount: deduction?.principal_amount ?? '',
    start_date: toDateInput(deduction?.start_date) || new Date().toISOString().split('T')[0],
    end_date: toDateInput(deduction?.end_date),
    is_recurring: true,
    notes: deduction?.notes || ''
  })
  const [selectedType, setSelectedType] = useState(
    () => deductionTypes.find(t => t.id === deduction?.deduction_type_id) || deduction || null
  )
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const isLoan = selectedType?.category === 'LOAN'
  const oneTime = selectedType?.frequency === 'ONE_TIME'
  const overMaximum = exceedsMaximum(selectedType, formData.principal_amount)
  const outOfScope = selectedType && !appliesToEmployee(selectedType, employee)
  const endBeforeStart = formData.end_date && formData.start_date && formData.end_date < formData.start_date

  const handleTypeChange = (typeId) => {
    const type = deductionTypes.find(t => t.id === parseInt(typeId))
    setSelectedType(type)
    setFormData({ ...formData, deduction_type_id: typeId })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const payload = {
        custom_amount: formData.custom_amount !== '' ? parseFloat(formData.custom_amount) : null,
        principal_amount: formData.principal_amount !== '' ? parseFloat(formData.principal_amount) : null,
        start_date: formData.start_date,
        end_date: oneTime ? formData.start_date : formData.end_date,
        notes: formData.notes,
      }
      if (editing) {
        await apiPut(`/deductions/employee/${deduction.id}`, payload)
      } else {
        await apiPost('/deductions/employee', {
          emp_id: employee.emp_id,
          is_recurring: formData.is_recurring,
          deduction_type_id: parseInt(formData.deduction_type_id),
          ...payload,
        })
      }
      onAssign()
    } catch (err) {
      showError(err.message, editing ? 'Error Updating Deduction' : 'Error Assigning Deduction')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{editing ? 'Edit Deduction for' : 'Assign Deduction to'} {employee.first_name} {employee.last_name}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Deduction Type *</label>
              <select
                value={formData.deduction_type_id}
                onChange={(e) => handleTypeChange(e.target.value)}
                required
                disabled={editing}
              >
                <option value="">Select deduction type...</option>
                {assignableTypes.map(type => (
                  <option key={type.id} value={type.id}>
                    {type.name} ({type.deduction_code})
                  </option>
                ))}
              </select>
              {!editing && (
                <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                  GSIS, PhilHealth and Pag-IBIG are deducted automatically and are managed in Deduction Types.
                </p>
              )}
            </div>

            {selectedType && (
              <div style={{ background: 'var(--surface2)', padding: 12, borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                  {selectedType.name}
                  {selectedType.category && <span className="badge badge-default" style={{ marginLeft: 8 }}>{categoryLabel(selectedType.category)}</span>}
                </div>
                {selectedType.description && <div style={{ color: 'var(--text-muted)', marginBottom: 8 }}>{selectedType.description}</div>}
                <div style={{ marginTop: 8 }}>
                  <span style={{ fontWeight: 500 }}>Method:</span> {selectedType.calculation_method.replace('_', ' ')}
                </div>
                <div>
                  <span style={{ fontWeight: 500 }}>Default:</span>{' '}
                  {selectedType.calculation_method === 'FIXED'
                    ? (selectedType.fixed_amount != null && parseFloat(selectedType.fixed_amount) > 0 ? formatPeso(selectedType.fixed_amount) : 'Enter the amount below')
                    : `${parseFloat(selectedType.rate)}%`}
                </div>
                <div><span style={{ fontWeight: 500 }}>Taken:</span> {frequencyLabel(selectedType.frequency)}</div>
                {maximumText(selectedType) !== '—' && (
                  <div><span style={{ fontWeight: 500 }}>Maximum:</span> {maximumText(selectedType)}</div>
                )}
              </div>
            )}

            {outOfScope && (
              <div className="alert alert-warning" role="alert">
                {selectedType.name} is meant for {selectedType.applies_to} employees only, and {employee.first_name} is recorded as {employee.employee_type}.
              </div>
            )}

            {isLoan && (
              <div className="form-group">
                <label>Loan Amount (₱)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={formData.principal_amount}
                  onChange={(e) => setFormData({ ...formData, principal_amount: e.target.value })}
                  placeholder="Total amount borrowed"
                />
                {overMaximum && (
                  <p role="alert" style={{ fontSize: 12, color: 'var(--warning)', marginTop: 4 }}>
                    This is above the {maximumText(selectedType)} maximum for {selectedType.name}. You can still save it.
                  </p>
                )}
              </div>
            )}

            <div className="form-group">
              <label>
                {isLoan || selectedType?.frequency === 'MONTHLY'
                  ? 'Amount to Deduct Each Month (₱)'
                  : 'Custom Amount (Optional)'}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={formData.custom_amount}
                onChange={(e) => setFormData({ ...formData, custom_amount: e.target.value })}
                placeholder="Leave blank to use default calculation"
              />
              <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                {selectedType?.frequency === 'MONTHLY'
                  ? 'Monthly amounts are taken evenly across the two cut-offs of each month.'
                  : 'Override the default calculation with a fixed amount'}
              </p>
            </div>

            <div className="form-grid">
              <div className="form-group">
                <label>{oneTime ? 'Deduction Date *' : 'Start Date *'}</label>
                <input
                  type="date"
                  value={formData.start_date}
                  onChange={(e) => setFormData({ ...formData, start_date: e.target.value })}
                  required
                />
              </div>

              {!oneTime && (
                <div className="form-group">
                  <label>{isLoan ? 'End Date (last deduction)' : 'End Date (Optional)'}</label>
                  <input
                    type="date"
                    value={formData.end_date}
                    min={formData.start_date || undefined}
                    onChange={(e) => setFormData({ ...formData, end_date: e.target.value })}
                  />
                  {endBeforeStart && (
                    <p role="alert" style={{ fontSize: 12, color: 'var(--danger)', marginTop: 4 }}>
                      The end date can not be before the start date.
                    </p>
                  )}
                </div>
              )}
            </div>

            {!editing && !oneTime && (
              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={formData.is_recurring}
                    onChange={(e) => setFormData({ ...formData, is_recurring: e.target.checked })}
                    style={{ marginRight: 8 }}
                  />
                  <span>Recurring (deduct every payroll period)</span>
                </label>
              </div>
            )}

            <div className="form-group">
              <label>Notes</label>
              <textarea
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                rows="2"
                placeholder="Optional notes about this deduction"
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading || Boolean(endBeforeStart)}>
              {loading ? 'Saving...' : editing ? 'Save Changes' : 'Assign Deduction'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
