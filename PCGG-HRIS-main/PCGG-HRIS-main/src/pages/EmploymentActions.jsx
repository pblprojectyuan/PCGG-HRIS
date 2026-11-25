import { useEffect, useMemo, useState } from 'react'
import { useData } from '../context/DataContext'
import { apiGet, apiPost, apiPut } from '../utils/api'
import EmployeeSelect from '../components/EmployeeSelect'
import useReconnectVersion from '../hooks/useReconnectVersion'

const OFFBOARDING_CHECKLIST = [
  ['assets_returned', 'Assets returned'],
  ['access_revoked', 'System access revoked'],
  ['records_cleared', 'Records and clearances reviewed'],
  ['leave_reviewed', 'Leave balance reviewed'],
  ['final_payroll_referred', 'Final payroll handoff completed'],
]

function localDate() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function promotionCutoffDate(value) {
  if (!value) return false
  const [, month, day] = value.split('-').map(Number)
  return day === 15 || day === (month === 2 ? 28 : 30)
}

export default function EmploymentActions() {
  const reconnectVersion = useReconnectVersion()
  const { getEmployees } = useData()
  const [employees, setEmployees] = useState([])
  const [plantilla, setPlantilla] = useState([])
  const [actions, setActions] = useState([])
  const [actionType, setActionType] = useState('OFFBOARDING')
  const [employeeId, setEmployeeId] = useState('')
  const [effectiveDate, setEffectiveDate] = useState(localDate)
  const [reason, setReason] = useState('')
  const [targetPlantillaId, setTargetPlantillaId] = useState('')
  const [targetStep, setTargetStep] = useState('1')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [formError, setFormError] = useState('')
  const [formMessage, setFormMessage] = useState('')

  const availablePositions = useMemo(() => plantilla.filter(item =>
    item.occupancy_status === 'VACANT'
  ), [plantilla])
  const selectedPosition = availablePositions.find(item => String(item.id) === targetPlantillaId)
  const maxStep = Number(selectedPosition?.salary_grade) === 33 ? 2 : 8
  const activeEmployees = useMemo(() => employees
    .filter(employee => String(employee.status).toLowerCase() === 'active')
    .sort((a, b) => a.last_name.localeCompare(b.last_name, undefined, { sensitivity: 'base' }) ||
      a.first_name.localeCompare(b.first_name, undefined, { sensitivity: 'base' }) ||
      a.emp_id.localeCompare(b.emp_id, undefined, { numeric: true })), [employees])

  const loadData = async () => {
    setError('')
    const [employeeRows, positions, actionRows] = await Promise.all([
      getEmployees(),
      apiGet('/plantilla'),
      apiGet('/employment-actions'),
    ])
    setEmployees(employeeRows)
    setPlantilla(positions)
    setActions(actionRows)
    setError('')
  }

  useEffect(() => {
    let active = true
    Promise.all([getEmployees(), apiGet('/plantilla'), apiGet('/employment-actions')])
      .then(([employeeRows, positions, actionRows]) => {
        if (!active) return
        setEmployees(employeeRows)
        setPlantilla(positions)
        setActions(actionRows)
      })
      .catch(loadError => {
        if (active) setError(loadError.message || 'Unable to load employment actions.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [reconnectVersion])

  const handleCreate = async event => {
    event.preventDefault()
    setFormError('')
    setFormMessage('')
    if (!activeEmployees.some(employee => employee.emp_id === employeeId)) {
      setFormError('Select an active employee from the matching results.')
      return
    }
    const dateInput = event.currentTarget.querySelector('#employment-action-date')
    if (!dateInput.validity.valid) {
      setFormError(dateInput.validity.rangeUnderflow
        ? 'Effective date cannot be in the past.'
        : 'Enter a valid effective date.')
      dateInput.focus()
      return
    }
    if (actionType === 'PROMOTION' && !promotionCutoffDate(effectiveDate)) {
      setFormError('Promotion dates must be the 15th or 30th; February uses the 28th.')
      dateInput.focus()
      return
    }
    if (actionType === 'PROMOTION' && !selectedPosition) {
      setFormError('Select an available promotion position.')
      return
    }
    if (!reason.trim()) {
      setFormError('Enter a reason for the employment action.')
      return
    }

    setSaving(true)
    try {
      const body = {
        action_type: actionType,
        emp_id: employeeId,
        effective_date: effectiveDate,
        reason,
        ...(actionType === 'PROMOTION'
          ? { target_plantilla_id: Number(targetPlantillaId), target_step: Number(targetStep) }
          : {}),
      }
      const created = await apiPost('/employment-actions', body)
      setFormMessage(created.status === 'COMPLETED'
        ? 'Employment action completed.'
        : `Employment action scheduled${created.apply_on ? `; changes apply on ${String(created.apply_on).slice(0, 10)}` : ''}.`)
      setReason('')
      setTargetPlantillaId('')
      setTargetStep('1')
      try {
        await loadData()
      } catch (loadError) {
        setFormError(`The action was saved, but the history could not be refreshed: ${loadError.message}. Do not submit it again.`)
      }
    } catch (createError) {
      setFormError(createError.message || 'Unable to create employment action.')
    } finally {
      setSaving(false)
    }
  }

  const updateChecklist = async (action, key, checked) => {
    setError('')
    try {
      const updated = await apiPut(`/employment-actions/${action.id}/checklist`, {
        checklist: { [key]: checked },
      })
      setActions(current => current.map(item => item.id === updated.id ? updated : item))
    } catch (updateError) {
      setError(updateError.message || 'Unable to update the offboarding checklist.')
    }
  }

  const cancelAction = async action => {
    if (!window.confirm(`Cancel the scheduled ${action.action_type.toLowerCase()} for ${action.first_name} ${action.last_name}?`)) return
    setError('')
    try {
      const updated = await apiPost(`/employment-actions/${action.id}/cancel`, {})
      setActions(current => current.map(item => item.id === updated.id ? updated : item))
      setMessage('Scheduled action cancelled.')
    } catch (cancelError) {
      setError(cancelError.message || 'Unable to cancel the scheduled action.')
    }
  }

  const handleEmployeeChange = empId => {
    setEmployeeId(empId)
    setTargetPlantillaId('')
    setTargetStep('1')
  }

  const handleActionTypeChange = event => {
    setActionType(event.target.value)
    setEffectiveDate(localDate())
    setTargetPlantillaId('')
  }

  return (
    <>
      <div className="page-header">
        <div className="page-header-left">
          <h2>Offboarding & Internal Promotion</h2>
          <p>Manage employee departures and position changes. Actions are processed by HR without a separate approval step.</p>
        </div>
      </div>

      {message && <div className="alert alert-success" role="status">{message}</div>}
      {error && <div className="alert alert-danger" role="alert">{error}</div>}

      <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-header"><h3>Record an employment action</h3></div>
        <form className="card-body" onSubmit={handleCreate} noValidate>
          <div className="form-grid">
            <div className="form-group">
              <label htmlFor="employment-action-type">Action</label>
              <select id="employment-action-type" value={actionType} onChange={handleActionTypeChange}>
                <option value="OFFBOARDING">Offboarding</option>
                <option value="PROMOTION">Internal promotion</option>
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="employment-action-employee">Employee</label>
              <EmployeeSelect
                id="employment-action-employee"
                employees={activeEmployees}
                value={employeeId}
                onChange={handleEmployeeChange}
                placeholder="Search active employees by name or ID..."
                showAll={false}
                filterActive={false}
                lastNameFirst
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="employment-action-date">
                {actionType === 'PROMOTION' ? 'Promotion cutoff date' : 'Offboarding effective date'}
              </label>
              <input
                id="employment-action-date"
                type="date"
                min={localDate()}
                value={effectiveDate}
                onChange={event => setEffectiveDate(event.target.value)}
                required
              />
              {actionType === 'PROMOTION' && (
                <small>Choose the 15th or 30th; February uses the 28th. New terms begin in the next payroll period.</small>
              )}
            </div>
            {actionType === 'PROMOTION' && (
              <>
                <div className="form-group">
                  <label htmlFor="promotion-position">New plantilla position</label>
                  <select
                    id="promotion-position"
                    value={targetPlantillaId}
                    onChange={event => { setTargetPlantillaId(event.target.value); setTargetStep('1') }}
                    required
                    disabled={!employeeId}
                  >
                    <option value="">{availablePositions.length ? 'Select an available position' : 'No available positions'}</option>
                    {availablePositions.map(position => (
                      <option key={position.id} value={position.id}>
                        {position.item_number} — {position.position_title} (SG {position.salary_grade}, {position.department_name})
                      </option>
                    ))}
                  </select>
                  {!employeeId && <small>Select an employee to choose a position.</small>}
                  {employeeId && !loading && !availablePositions.length &&
                    <small>No vacant plantilla positions are available for promotion.</small>}
                </div>
                <div className="form-group">
                  <label htmlFor="promotion-step">New salary step</label>
                  <select id="promotion-step" value={targetStep} onChange={event => setTargetStep(event.target.value)} disabled={!selectedPosition}>
                    {Array.from({ length: maxStep }, (_, index) => index + 1).map(step => (
                      <option key={step} value={step}>Step {step}</option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="employment-action-reason">Reason</label>
              <textarea
                id="employment-action-reason"
                rows={3}
                maxLength={2000}
                value={reason}
                onChange={event => setReason(event.target.value)}
                required
              />
            </div>
          </div>
          {actionType === 'OFFBOARDING' && (
            <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>
              At the effective date the employee becomes inactive and their account is disabled. Final payroll is handed off for processing, not generated automatically.
            </p>
          )}
          {formError && <div className="alert alert-danger" role="alert">{formError}</div>}
          {formMessage && <div className="alert alert-success" role="status">{formMessage}</div>}
          <button type="submit" className="btn btn-primary" disabled={saving || loading}>
            {saving ? 'Saving...' : actionType === 'PROMOTION' ? 'Schedule promotion' : 'Schedule offboarding'}
          </button>
        </form>
      </div>

      <div className="card">
        <div className="card-header"><h3>Employment action history</h3></div>
        {loading ? (
          <div className="card-body">Loading actions...</div>
        ) : actions.length === 0 ? (
          <div className="card-body" style={{ color: 'var(--text-muted)' }}>No offboarding or promotion actions have been recorded.</div>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr><th>Employee</th><th>Action</th><th>Effective</th><th>Changes apply</th><th>Details</th><th>Status</th><th>Checklist / Action</th></tr>
              </thead>
              <tbody>
                {actions.map(action => (
                  <tr key={action.id}>
                    <td>{action.first_name} {action.last_name}<br /><small>{action.emp_id}</small></td>
                    <td>{action.action_type === 'OFFBOARDING' ? 'Offboarding' : 'Promotion'}</td>
                    <td>{String(action.effective_date).slice(0, 10)}</td>
                    <td>{String(action.apply_on).slice(0, 10)}</td>
                    <td>
                      {action.action_type === 'OFFBOARDING'
                        ? action.reason
                        : `${action.target_position_title || 'Position'} · SG ${action.target_salary_grade}, Step ${action.target_step}`}
                      {action.processing_error && <div style={{ color: 'var(--danger)', marginTop: 4 }}>{action.processing_error}</div>}
                    </td>
                    <td><span className={`badge badge-${action.status === 'COMPLETED' ? 'success' : action.status === 'FAILED' ? 'danger' : 'default'}`}>{action.status}</span></td>
                    <td>
                      {action.action_type === 'OFFBOARDING' && (
                        <div style={{ display: 'grid', gap: 4 }}>
                          {OFFBOARDING_CHECKLIST.map(([key, label]) => (
                            <label key={key} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12 }}>
                              <input
                                type="checkbox"
                                checked={Boolean(action.checklist?.[key])}
                                onChange={event => updateChecklist(action, key, event.target.checked)}
                              />
                              {label}
                            </label>
                          ))}
                        </div>
                      )}
                      {action.status === 'SCHEDULED' && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => cancelAction(action)}>Cancel</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
