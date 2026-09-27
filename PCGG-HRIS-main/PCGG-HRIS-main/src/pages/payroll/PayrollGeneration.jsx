import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { generateBatchPayroll } from '../../utils/payrollEngine'
import { apiPost, apiGet } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal, ConfirmModal } from '../../components/AppModals'

// Payroll Details Modal Component
function PayrollDetailsModal({ payroll, empName, onClose, formatDeductionName, getEmployeeDeductions }) {
  const details = payroll.computation_details
  const empDeductions = getEmployeeDeductions(payroll.deductions)
  const hasTaxDist = payroll.deductions.tax_distribution && payroll.deductions.tax_distribution > 0

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 600 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Payroll Computation Details</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          {/* Employee Info */}
          <div style={{ background: 'var(--surface2)', padding: 16, borderRadius: 8, marginBottom: 16 }}>
            <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 8 }}>{empName}</div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{payroll.emp_id}</div>
            {details.salary_grade && (
              <div style={{ fontSize: 13, color: 'var(--primary)', marginTop: 4 }}>
                Salary Grade: SG {details.salary_grade} - Step {details.salary_step}
              </div>
            )}
            {details.employment_type && (
              <div style={{ marginTop: 6 }}>
                <span style={{
                  fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 4,
                  background: details.employment_type === 'Casual' ? '#fef3c7' : '#dbeafe',
                  color:      details.employment_type === 'Casual' ? '#92400e' : '#1d4ed8'
                }}>
                  {details.employment_type}
                </span>
                {details.employment_type === 'Casual' && details.daily_rate && (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 8 }}>
                    Daily Rate: ₱{details.daily_rate.toLocaleString()} × {details.days_present} days present
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Attendance Summary */}
          <div style={{ marginBottom: 20 }}>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Attendance Summary</h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12 }}>
              <div style={{ padding: 12, background: 'var(--success-bg)', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: 'var(--success)', fontWeight: 600 }}>Working Days Present</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--success)' }}>{details.working_days_present}</div>
              </div>
              <div style={{ padding: 12, background: 'var(--danger-bg)', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 600 }}>Absent Days</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--danger)' }}>{details.absent_days}</div>
              </div>
              <div style={{ padding: 12, background: 'var(--warning-bg)', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: 'var(--warning)', fontWeight: 600 }}>Total Late</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--warning)' }}>{details.total_late_minutes} min</div>
              </div>
              <div style={{ padding: 12, background: 'var(--warning-bg)', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: 'var(--warning)', fontWeight: 600 }}>Total Undertime</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--warning)' }}>{details.total_undertime_minutes} min</div>
              </div>
              <div style={{ padding: 12, background: 'var(--danger-bg)', borderRadius: 6, gridColumn: 'span 2' }}>
                <div style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 600 }}>LWOP Days</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--danger)' }}>{details.lwop_days}</div>
              </div>
            </div>
          </div>

          {/* Shift Information */}
          <div style={{ marginBottom: 20 }}>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Shift Schedule</h4>
            <div style={{ padding: 12, background: 'var(--primary-bg)', borderRadius: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 600, color: 'var(--primary)' }}>
                  {details.shift_name || 'Standard Shift'}
                </span>
                {details.shift_type === 'FLEXI' && (
                  <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 6px', borderRadius: 4, background: '#dbeafe', color: '#1d4ed8' }}>
                    FLEXI
                  </span>
                )}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
                {details.shift_type === 'FLEXI'
                  ? `Window: ${details.flexi_window_start || '07:00'} – ${details.shift_time_in} (cutoff) · ${details.required_hours}h required`
                  : `${details.shift_time_in} – ${details.shift_time_out}`
                }
              </div>
            </div>
          </div>

          {/* Holiday Info — no pay per PCGG policy */}
          {details.holiday_days_worked && details.holiday_days_worked.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Holidays (No Pay)</h4>
              <div style={{ padding: 12, background: '#fef3c7', borderRadius: 6, border: '1px solid #fde68a' }}>
                {details.holiday_days_worked.map((h, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0', borderBottom: i < details.holiday_days_worked.length - 1 ? '1px solid #fde68a' : 'none', fontSize: 13 }}>
                    <div>
                      <span style={{ fontWeight: 500 }}>{h.date}</span>
                      <span style={{ marginLeft: 8, color: '#92400e' }}>{h.holiday_name}</span>
                      <span style={{ marginLeft: 8, fontSize: 11, background: '#fde68a', color: '#92400e', borderRadius: 4, padding: '1px 6px' }}>{h.holiday_type}</span>
                    </div>
                    <span style={{ fontWeight: 600, color: '#92400e', fontSize: 11 }}>No Pay</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Overtime Pay */}
          {(details.overtime_hours > 0) && (
            <div style={{ marginBottom: 20 }}>
              <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Overtime Pay</h4>
              <div style={{ padding: 12, background: '#f5f3ff', borderRadius: 6, border: '1px solid #ede9fe', display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span>{details.overtime_hours} hour(s) × hourly rate</span>
                <span style={{ fontWeight: 700, color: '#7c3aed' }}>+₱{(details.overtime_pay || 0).toLocaleString()}</span>
              </div>
            </div>
          )}

          {/* Deductions Breakdown */}
          <div style={{ marginBottom: 20 }}>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Standard Deductions</h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>SSS:</span>
                <span style={{ fontWeight: 600 }}>₱{payroll.deductions.sss.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>PhilHealth:</span>
                <span style={{ fontWeight: 600 }}>₱{payroll.deductions.philhealth.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>Pag-IBIG:</span>
                <span style={{ fontWeight: 600 }}>₱{payroll.deductions.pagibig.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>Tax:</span>
                <span style={{ fontWeight: 600 }}>₱{payroll.deductions.tax.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>Late:</span>
                <span style={{ fontWeight: 600, color: 'var(--danger)' }}>₱{payroll.deductions.late.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>Undertime:</span>
                <span style={{ fontWeight: 600, color: 'var(--danger)' }}>₱{payroll.deductions.undertime.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)', gridColumn: 'span 2' }}>
                <span>LWOP:</span>
                <span style={{ fontWeight: 600, color: 'var(--danger)' }}>₱{payroll.deductions.lwop.toLocaleString()}</span>
              </div>
            </div>
          </div>

          {/* Employee Deductions */}
          {(Object.keys(empDeductions).length > 0 || hasTaxDist) && (
            <div style={{ marginBottom: 20 }}>
              <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Employee Deductions</h4>
              <div style={{ fontSize: 13 }}>
                {Object.keys(empDeductions).map(key => (
                  <div key={key} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                    <span>{formatDeductionName(key)}:</span>
                    <span style={{ fontWeight: 600, color: 'var(--danger)' }}>₱{empDeductions[key].toLocaleString()}</span>
                  </div>
                ))}
                {hasTaxDist && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                    <span>Tax Distribution:</span>
                    <span style={{ fontWeight: 600, color: 'var(--danger)' }}>₱{payroll.deductions.tax_distribution.toLocaleString()}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Summary */}
          <div style={{ background: 'var(--primary-bg)', padding: 16, borderRadius: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontWeight: 600 }}>Basic Pay:</span>
              <span style={{ fontWeight: 700, fontSize: 15 }}>₱{payroll.basic_pay.toLocaleString()}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontWeight: 600 }}>Allowances:</span>
              <span style={{ fontWeight: 600, color: 'var(--success)' }}>+₱{Object.values(payroll.allowances).reduce((a, b) => a + b, 0).toLocaleString()}</span>
            </div>
            {(payroll.overtime_pay || 0) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontWeight: 600 }}>Overtime Pay:</span>
                <span style={{ fontWeight: 600, color: '#7c3aed' }}>+₱{payroll.overtime_pay.toLocaleString()}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontWeight: 600 }}>Gross Pay:</span>
              <span style={{ fontWeight: 700, fontSize: 16 }}>₱{payroll.gross_pay.toLocaleString()}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontWeight: 600 }}>Total Deductions:</span>
              <span style={{ fontWeight: 700, fontSize: 16, color: 'var(--danger)' }}>-₱{Object.values(payroll.deductions).reduce((a, b) => a + b, 0).toLocaleString()}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, borderTop: '2px solid var(--primary)' }}>
              <span style={{ fontWeight: 700, fontSize: 15 }}>Net Pay:</span>
              <span style={{ fontWeight: 700, fontSize: 20, color: 'var(--primary)' }}>₱{payroll.net_pay.toLocaleString()}</span>
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}

export default function PayrollGeneration() {
  const { getEmployees, getAttendance, getPayrollRecords, addAuditLog } = useData()
  const { user, isPayroll } = useAuth()
  const navigate = useNavigate()
  
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [preview, setPreview] = useState(null)
  const [generating, setGenerating] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')
  const [employees, setEmployees] = useState([])
  const [employmentTypes, setEmploymentTypes] = useState([])
  const [filters, setFilters] = useState({ plantilla_office: '', employee_type: '' })
  const [detailsModal, setDetailsModal] = useState(null)
  const [replaceConfirm, setReplaceConfirm] = useState(null) // { count, onConfirm }
  const plantillaOffices = [...new Map(
    employees.filter(e => e.plantilla_id && e.official_department_id)
      .map(e => [String(e.official_department_id), e.official_department_name || `Department ${e.official_department_id}`])
  ).entries()].sort((a, b) => a[1].localeCompare(b[1]))

  useEffect(() => {
    const load = async () => {
      try {
        const [emps, types] = await Promise.all([
          getEmployees(),
          apiGet('/employment-types?is_active=true').catch(() => [])
        ])
        setEmployees(emps)
        setEmploymentTypes(types)
      } catch {}
    }
    load()
  }, [])

  if (!isPayroll()) {
    return (
      <div className="page-content">
        <div className="alert alert-danger">Access Denied: Only Payroll Officers can generate payroll.</div>
      </div>
    )
  }

  const handlePreview = async () => {
    if (!periodStart || !periodEnd) {
      setError('Please select both start and end dates.')
      return
    }

    setError('')
    setGenerating(true)

    try {
      const [emps, allAttendance, allLeaves, empDeductions, empEarnings, earningTypes, taxDist, allAssignments, allHolidays, allOvertime] = await Promise.all([
        getEmployees(),
        getAttendance(),
        // Leave filing/approval now happens in HRDD's separate system; this
        // reads the mirror HRIS keeps in sync via /api/integrations/hrdd so
        // LWOP is still calculated correctly. Falls back to no LWOP records
        // (i.e. absences always deducted in full) if the sync has no data yet.
        apiGet('/integrations/hrdd/leave-records').catch(() => []),
        apiGet('/deductions/employee/all').catch(() => []),
        apiGet('/earnings/employee/all').catch(() => []),
        apiGet('/earnings/types?is_active=true').catch(() => []),
        apiGet('/tax-distributions').catch(() => []),
        apiGet('/shifts/assignments').catch(() => []),
        apiGet(`/holidays?year=${periodStart.substring(0, 4)}`).catch(() => []),
        apiGet('/overtime').catch(() => []),
      ])

      // Build holiday map: date string → { holiday_type, holiday_name }
      // Only include holidays that fall within the payroll period
      const holidayMap = {}
      ;(allHolidays || []).forEach(h => {
        const d = h.holiday_date?.split('T')[0] || h.holiday_date
        if (d && d >= periodStart && d <= periodEnd) {
          holidayMap[d] = { holiday_type: h.holiday_type, holiday_name: h.holiday_name }
        }
      })

      // Build a map of emp_id → current shift template for fast lookup
      // Use the period start date to find the active shift for each employee
      const shiftsByEmpId = {}
      allAssignments.forEach(asgn => {
        const effectiveDate = asgn.effective_date?.split('T')[0] || asgn.effective_date
        const endDate = asgn.end_date?.split('T')[0] || asgn.end_date
        // Assignment is active if effective_date <= periodStart AND (end_date is null OR end_date >= periodStart)
        if (effectiveDate <= periodStart && (!endDate || endDate >= periodStart)) {
          // If multiple assignments match (shouldn't happen due to overlap check), prefer the most recent
          const existing = shiftsByEmpId[asgn.emp_id]
          if (!existing || effectiveDate > (existing._effectiveDate || '')) {
            shiftsByEmpId[asgn.emp_id] = {
              shift_name:         asgn.shift_name,
              shift_type:         asgn.shift_type         || 'FIXED',
              time_in:            asgn.time_in,
              time_out:           asgn.time_out,
              break_duration:     asgn.break_duration,
              flexi_window_start: asgn.flexi_window_start || null,
              required_hours:     asgn.required_hours     || 8,
              _effectiveDate:     effectiveDate
            }
          }
        }
      })

      // Apply filters
      let filteredEmps = emps
      if (filters.plantilla_office === 'none') {
        filteredEmps = filteredEmps.filter(e => !e.plantilla_id)
      } else if (filters.plantilla_office) {
        filteredEmps = filteredEmps.filter(e => e.plantilla_id && String(e.official_department_id) === filters.plantilla_office)
      }
      if (filters.employee_type) {
        filteredEmps = filteredEmps.filter(e => e.employee_type === filters.employee_type)
      }

      const payrollRecords = generateBatchPayroll(filteredEmps, allAttendance, allLeaves, periodStart, periodEnd, empDeductions, taxDist, shiftsByEmpId, holidayMap, allOvertime, empEarnings, earningTypes)
      setPreview(payrollRecords)
      setGenerating(false)
    } catch (err) {
      setError('Error generating payroll: ' + err.message)
      setGenerating(false)
    }
  }

  const handleGenerate = async () => {
    if (!preview || preview.length === 0) {
      setError('No payroll records to generate.')
      return
    }

    try {
      const existingRecords = await getPayrollRecords()
      const duplicates = existingRecords.filter(existing => {
        const existStart = existing.period_start?.substring?.(0, 10) || existing.period_start
        const existEnd = existing.period_end?.substring?.(0, 10) || existing.period_end
        return existStart === periodStart && existEnd === periodEnd
      })

      if (duplicates.length > 0) {
        // Show modal confirm instead of window.confirm
        setReplaceConfirm({
          count: duplicates.length,
          onConfirm: () => { setReplaceConfirm(null); doGenerate() }
        })
        return
      }

      doGenerate()
    } catch (err) {
      setError('Error saving payroll: ' + err.message)
    }
  }

  const doGenerate = async () => {
    try {
      let savedCount = 0
      for (const record of preview) {
        await apiPost('/payroll', record)
        savedCount++
      }
      await addAuditLog({
        emp_id: user.emp_id,
        action: 'Payroll Generated',
        target: `${savedCount} records for ${periodStart} to ${periodEnd}`,
        ip: '192.168.1.100'
      })
      setSuccess(`Successfully generated ${savedCount} payroll records!`)
      setPreview(null)
      setPeriodStart('')
      setPeriodEnd('')
      setTimeout(() => { navigate('/payroll') }, 2000)
    } catch (err) {
      setError('Error saving payroll: ' + err.message)
    }
  }

  const getEmpName = (empId) => {
    const emp = employees.find(e => e.emp_id === empId)
    return emp ? `${emp.first_name} ${emp.last_name}` : empId
  }

  const formatDeductionName = (code) => {
    // Convert deduction_code to readable format
    return code
      .split('_')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ')
  }

  const getEmployeeDeductions = (deductions) => {
    // Extract employee-specific deductions (excluding standard ones)
    const standardKeys = ['tax', 'sss', 'philhealth', 'pagibig', 'late', 'undertime', 'lwop', 'tax_distribution']
    const empDeductions = {}
    
    Object.keys(deductions).forEach(key => {
      if (!standardKeys.includes(key) && deductions[key] > 0) {
        empDeductions[key] = deductions[key]
      }
    })
    
    return empDeductions
  }

  const setQuickPeriod = (type) => {
    const today = new Date()
    const year = today.getFullYear()
    const month = String(today.getMonth() + 1).padStart(2, '0')
    
    if (type === 'current-a') {
      setPeriodStart(`${year}-${month}-01`)
      setPeriodEnd(`${year}-${month}-15`)
    } else if (type === 'current-b') {
      setPeriodStart(`${year}-${month}-16`)
      const lastDay = new Date(year, today.getMonth() + 1, 0).getDate()
      setPeriodEnd(`${year}-${month}-${lastDay}`)
    } else if (type === 'next-a') {
      const nextMonth = String(today.getMonth() + 2).padStart(2, '0')
      const nextYear = today.getMonth() === 11 ? year + 1 : year
      setPeriodStart(`${nextYear}-${nextMonth}-01`)
      setPeriodEnd(`${nextYear}-${nextMonth}-15`)
    }
  }

  return (
    <>
      <PageGuide pageId="payroll-generation" />

      {/* Duplicate payroll replace confirmation */}
      {replaceConfirm && (
        <ConfirmModal
          title="Replace Existing Payroll?"
          message={`Found ${replaceConfirm.count} existing payroll record(s) for the period ${periodStart} to ${periodEnd}.\n\nDo you want to replace them with the newly computed payroll?`}
          confirmLabel="Yes, Replace"
          confirmClass="btn-warning"
          onConfirm={replaceConfirm.onConfirm}
          onCancel={() => setReplaceConfirm(null)}
        />
      )}
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Automated Payroll Generation</h2>
          <p>Integrated computation: Timekeeping + Leaves + Deductions</p>
        </div>
      </div>

      {success && <div className="alert alert-success">{success}</div>}
      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header"><h3>Step 1: Select Payroll Period</h3></div>
        <div className="card-body">
          <div className="alert alert-info" style={{ marginBottom: 16 }}>
            The system will automatically compute:
            <ul style={{ marginTop: 8, marginBottom: 0, paddingLeft: 20 }}>
              <li>Late and undertime deductions from biometric attendance</li>
              <li>Leave Without Pay (LWOP) from approved leave requests</li>
              <li>Government contributions (SSS, PhilHealth, Pag-IBIG)</li>
              <li>Withholding tax based on 2024 TRAIN Law</li>
              <li>Employee-specific deductions (loans, advances, etc.)</li>
              <li>Tax distributions (13th/14th month pay tax spreading)</li>
            </ul>
          </div>

          <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
            <button className="btn btn-secondary btn-sm" onClick={() => setQuickPeriod('current-a')}>Current Month (1-15)</button>
            <button className="btn btn-secondary btn-sm" onClick={() => setQuickPeriod('current-b')}>Current Month (16-End)</button>
            <button className="btn btn-secondary btn-sm" onClick={() => setQuickPeriod('next-a')}>Next Month (1-15)</button>
          </div>

          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
            <div className="form-group">
              <label>Period Start Date</label>
              <input type="date" value={periodStart} onChange={e => setPeriodStart(e.target.value)} required />
            </div>
            <div className="form-group">
              <label>Period End Date</label>
              <input type="date" value={periodEnd} onChange={e => setPeriodEnd(e.target.value)} min={periodStart} required />
            </div>
            <div className="form-group">
              <label>Plantilla Office (Optional)</label>
              <select value={filters.plantilla_office} onChange={e => setFilters({ ...filters, plantilla_office: e.target.value })}>
                <option value="">All Plantilla Offices</option>
                {plantillaOffices.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
                <option value="none">No Plantilla Item</option>
              </select>
            </div>
            <div className="form-group">
              <label>Employee Type (Optional)</label>
              <select value={filters.employee_type} onChange={e => setFilters({ ...filters, employee_type: e.target.value })}>
                <option value="">All Types</option>
                {employmentTypes.map(t => (
                  <option key={t.id} value={t.name}>{t.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div style={{ marginTop: 12 }}>
            <button className="btn btn-primary" onClick={handlePreview} disabled={!periodStart || !periodEnd || generating} style={{ width: '100%' }}>
              {generating ? 'Computing...' : 'Preview Payroll'}
            </button>
          </div>
        </div>
      </div>

      {preview && preview.length > 0 && (
        <>
          <div className="card" style={{ marginBottom: 20 }}>
            <div className="card-header">
              <h3>Step 2: Review Computed Payroll</h3>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btn btn-secondary" onClick={() => setPreview(null)}>Cancel</button>
                <button className="btn btn-success" onClick={handleGenerate}>Generate {preview.length} Payroll Records</button>
              </div>
            </div>
          </div>

          <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 20 }}>
            <div className="stat-card"><div className="stat-card-label">Total Employees</div><div className="stat-card-value">{preview.length}</div></div>
            <div className="stat-card"><div className="stat-card-label">Total Gross Pay</div><div className="stat-card-value">₱{preview.reduce((s, p) => s + p.gross_pay, 0).toLocaleString()}</div></div>
            <div className="stat-card"><div className="stat-card-label">Total Deductions</div><div className="stat-card-value" style={{ color: 'var(--danger)' }}>₱{preview.reduce((s, p) => s + Object.values(p.deductions).reduce((a, b) => a + b, 0), 0).toLocaleString()}</div></div>
            <div className="stat-card"><div className="stat-card-label">Total Net Pay</div><div className="stat-card-value" style={{ color: 'var(--success)' }}>₱{preview.reduce((s, p) => s + p.net_pay, 0).toLocaleString()}</div></div>
          </div>

          <div className="card">
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th style={{ width: '120px', fontSize: '12px' }}>Employee</th>
                    <th style={{ width: '75px', fontSize: '12px' }}>Basic Pay</th>
                    <th style={{ width: '75px', fontSize: '12px' }}>Allow.</th>
                    <th style={{ width: '75px', fontSize: '12px', color: '#7c3aed' }}>OT Pay</th>
                    <th style={{ width: '60px', fontSize: '12px' }}>Late</th>
                    <th style={{ width: '70px', fontSize: '12px' }}>U.Time</th>
                    <th style={{ width: '60px', fontSize: '12px' }}>LWOP</th>
                    <th style={{ width: '70px', fontSize: '12px' }}>Gov't</th>
                    <th style={{ width: '60px', fontSize: '12px' }}>Tax</th>
                    <th style={{ width: '75px', fontSize: '12px' }}>Emp. Ded.</th>
                    <th style={{ width: '85px', fontSize: '12px' }}>Net Pay</th>
                    <th style={{ width: '70px', fontSize: '12px' }}>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map(p => {
                    const totalAllow = Object.values(p.allowances).reduce((s, v) => s + v, 0)
                    const govtDed = (p.deductions.sss || 0) + (p.deductions.philhealth || 0) + (p.deductions.pagibig || 0)
                    const empDeductions = getEmployeeDeductions(p.deductions)
                    const totalEmpDed = Object.values(empDeductions).reduce((s, v) => s + v, 0)
                    const hasTaxDist = p.deductions.tax_distribution && p.deductions.tax_distribution > 0
                    
                    return (
                      <tr key={p.payroll_id} style={{ fontSize: '11px' }}>
                        <td>
                          <div style={{ fontWeight: 500, lineHeight: 1.3, fontSize: '12px' }}>{getEmpName(p.emp_id)}</div>
                          <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.3 }}>{p.emp_id}</div>
                          {p.computation_details?.salary_grade && (
                            <div style={{ fontSize: 9, color: 'var(--primary)', lineHeight: 1.3 }}>
                              SG {p.computation_details.salary_grade}-{p.computation_details.salary_step}
                            </div>
                          )}
                        </td>
                        <td style={{ fontSize: '11px' }}>₱{p.basic_pay.toLocaleString()}</td>
                        <td style={{ color: 'var(--success)', fontSize: '11px' }}>+₱{totalAllow.toLocaleString()}</td>
                        <td style={{ color: (p.overtime_pay || 0) > 0 ? '#7c3aed' : 'var(--text-muted)', fontWeight: (p.overtime_pay || 0) > 0 ? 600 : 400, fontSize: '11px' }}>
                          {(p.overtime_pay || 0) > 0 ? `+₱${p.overtime_pay.toLocaleString()}` : '—'}
                        </td>
                        <td style={{ color: p.deductions.late > 0 ? 'var(--danger)' : 'var(--text-muted)', fontSize: '11px' }}>{p.deductions.late > 0 ? `-₱${p.deductions.late.toLocaleString()}` : '—'}</td>
                        <td style={{ color: p.deductions.undertime > 0 ? 'var(--danger)' : 'var(--text-muted)', fontSize: '11px' }}>{p.deductions.undertime > 0 ? `-₱${p.deductions.undertime.toLocaleString()}` : '—'}</td>
                        <td style={{ color: p.deductions.lwop > 0 ? 'var(--danger)' : 'var(--text-muted)', fontSize: '11px' }}>{p.deductions.lwop > 0 ? `-₱${p.deductions.lwop.toLocaleString()}` : '—'}</td>
                        <td style={{ color: 'var(--warning)', fontSize: '11px' }}>-₱{govtDed.toLocaleString()}</td>
                        <td style={{ color: 'var(--warning)', fontSize: '11px' }}>-₱{p.deductions.tax.toLocaleString()}</td>
                        <td style={{ color: totalEmpDed > 0 || hasTaxDist ? 'var(--danger)' : 'var(--text-muted)', fontSize: '11px' }}>
                          {totalEmpDed > 0 || hasTaxDist ? (
                            <div style={{ position: 'relative', display: 'inline-block' }}>
                              <span title={
                                Object.keys(empDeductions).map(key => 
                                  `${formatDeductionName(key)}: ₱${empDeductions[key].toLocaleString()}`
                                ).concat(hasTaxDist ? [`Tax Distribution: ₱${p.deductions.tax_distribution.toLocaleString()}`] : []).join('\n')
                              }>
                                -₱{(totalEmpDed + (hasTaxDist ? p.deductions.tax_distribution : 0)).toLocaleString()}
                                {(Object.keys(empDeductions).length > 0 || hasTaxDist) && <span style={{ fontSize: 9, marginLeft: 2 }}>ⓘ</span>}
                              </span>
                            </div>
                          ) : '—'}
                        </td>
                        <td style={{ fontWeight: 700, color: 'var(--primary)', fontSize: '12px' }}>₱{p.net_pay.toLocaleString()}</td>
                        <td>
                          <button className="btn btn-secondary btn-sm" onClick={() => {
                            setDetailsModal({ payroll: p, empName: getEmpName(p.emp_id) })
                          }} style={{ fontSize: '10px', padding: '3px 6px' }}>View</button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr style={{ background: 'var(--surface2)', fontWeight: 700, fontSize: '11px' }}>
                    <td style={{ fontSize: '12px' }}>TOTAL</td>
                    <td>₱{preview.reduce((s, p) => s + p.basic_pay, 0).toLocaleString()}</td>
                    <td style={{ color: 'var(--success)' }}>+₱{preview.reduce((s, p) => s + Object.values(p.allowances).reduce((a, b) => a + b, 0), 0).toLocaleString()}</td>
                    <td style={{ color: '#7c3aed' }}>+₱{preview.reduce((s, p) => s + (p.holiday_pay || 0), 0).toLocaleString()}</td>
                    <td style={{ color: 'var(--danger)' }}>-₱{preview.reduce((s, p) => s + (p.deductions.late || 0), 0).toLocaleString()}</td>
                    <td style={{ color: 'var(--danger)' }}>-₱{preview.reduce((s, p) => s + (p.deductions.undertime || 0), 0).toLocaleString()}</td>
                    <td style={{ color: 'var(--danger)' }}>-₱{preview.reduce((s, p) => s + (p.deductions.lwop || 0), 0).toLocaleString()}</td>
                    <td style={{ color: 'var(--warning)' }}>-₱{preview.reduce((s, p) => s + (p.deductions.sss || 0) + (p.deductions.philhealth || 0) + (p.deductions.pagibig || 0), 0).toLocaleString()}</td>
                    <td style={{ color: 'var(--warning)' }}>-₱{preview.reduce((s, p) => s + (p.deductions.tax || 0), 0).toLocaleString()}</td>
                    <td style={{ color: 'var(--danger)' }}>-₱{preview.reduce((s, p) => {
                      const empDed = getEmployeeDeductions(p.deductions)
                      const totalEmpDed = Object.values(empDed).reduce((a, b) => a + b, 0)
                      const taxDist = p.deductions.tax_distribution || 0
                      return s + totalEmpDed + taxDist
                    }, 0).toLocaleString()}</td>
                    <td style={{ fontWeight: 700, color: 'var(--primary)', fontSize: '13px' }}>₱{preview.reduce((s, p) => s + p.net_pay, 0).toLocaleString()}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}

      {preview && preview.length === 0 && (
        <div className="card">
          <div className="card-body">
            <p style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
              No active employees found for the selected period.
            </p>
          </div>
        </div>
      )}

      {detailsModal && (
        <PayrollDetailsModal
          payroll={detailsModal.payroll}
          empName={detailsModal.empName}
          onClose={() => setDetailsModal(null)}
          formatDeductionName={formatDeductionName}
          getEmployeeDeductions={getEmployeeDeductions}
        />
      )}
    </>
  )
}
