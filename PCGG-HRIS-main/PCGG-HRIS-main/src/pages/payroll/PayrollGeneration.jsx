import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { generateBatchPayroll } from '../../utils/payrollEngine'
import { apiPost, apiGet } from '../../utils/api'
import {
  loadPayrollInputs,
  calculatePayrollPreview,
  findDuplicatePayrollRecords,
  savePayrollRecords,
} from '../../modules/compensation/payroll-generation-service'
import {
  getEmployeeName,
  formatDeductionName,
  getEmployeeDeductions,
  getPlantillaOffices,
  getQuickPayrollPeriod,
} from '../../modules/compensation/payroll-display-functions'
import PageGuide from '../../components/PageGuide'
import BackButton from '../../components/BackButton'
import { useModal, ConfirmModal } from '../../components/AppModals'
import PayrollDetailsModal from './PayrollDetailsModal'
import PayrollPeriodForm from './PayrollPeriodForm'
import PayrollPreviewSection from './PayrollPreviewSection'
import useReconnectVersion from '../../hooks/useReconnectVersion'

export default function PayrollGeneration() {
  const reconnectVersion = useReconnectVersion()
  const { getEmployees, getAttendance, getPayrollRecords, addAuditLog } = useData()
  const { user, isPayroll } = useAuth()
  const navigate = useNavigate()
  
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [preview, setPreview] = useState(null)
  const [generating, setGenerating] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [employees, setEmployees] = useState([])
  const [employmentTypes, setEmploymentTypes] = useState([])
  const [filters, setFilters] = useState({ plantilla_office: '', employee_type: '' })
  const [detailsModal, setDetailsModal] = useState(null)
  const [replaceConfirm, setReplaceConfirm] = useState(null) // { count, onConfirm }
  const [deductionLabels, setDeductionLabels] = useState({})
  const plantillaOffices = getPlantillaOffices(employees)

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const [emps, types] = await Promise.all([
          getEmployees(),
          apiGet('/employment-types?is_active=true').catch(() => [])
        ])
        if (active) {
          setEmployees(emps)
          setEmploymentTypes(types)
          setLoadError('')
        }
      } catch (err) {
        if (active) setLoadError('Error loading payroll inputs: ' + err.message)
      }
    }
    load()
    return () => { active = false }
  }, [reconnectVersion])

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
      const inputs = await loadPayrollInputs({ getEmployees, getAttendance, apiGet, periodStart, periodEnd })
      const payrollRecords = calculatePayrollPreview({ ...inputs, periodStart, periodEnd, filters }, generateBatchPayroll)
      setDeductionLabels(Object.fromEntries(
        (inputs.deductionTypes || []).filter(type => type.deduction_code).map(type => [type.deduction_code, type.name])
      ))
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
      const duplicates = findDuplicatePayrollRecords(existingRecords, periodStart, periodEnd)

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
      const savedCount = await savePayrollRecords({
        records: preview,
        apiPost,
        addAuditLog,
        user,
        periodStart,
        periodEnd,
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

  const setQuickPeriod = (type) => {
    const period = getQuickPayrollPeriod(type)
    if (!period) return
    setPeriodStart(period.start)
    setPeriodEnd(period.end)
  }

  return (
    <>
      <PageGuide pageId="payroll-generation" />
      <BackButton fallback="/payroll" />
      {loadError && <div className="alert alert-danger" role="alert">{loadError}</div>}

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

      <PayrollPeriodForm
        periodStart={periodStart}
        periodEnd={periodEnd}
        filters={filters}
        plantillaOffices={plantillaOffices}
        employmentTypes={employmentTypes}
        generating={generating}
        onPeriodStartChange={setPeriodStart}
        onPeriodEndChange={setPeriodEnd}
        onFiltersChange={setFilters}
        onQuickPeriod={setQuickPeriod}
        onPreview={handlePreview}
      />

      {preview && preview.length > 0 && (
        <PayrollPreviewSection
          preview={preview}
          employees={employees}
          onCancel={() => setPreview(null)}
          onGenerate={handleGenerate}
          onViewDetails={(payroll, empName) => setDetailsModal({ payroll, empName })}
        />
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
          deductionLabels={deductionLabels}
        />
      )}
    </>
  )
}
