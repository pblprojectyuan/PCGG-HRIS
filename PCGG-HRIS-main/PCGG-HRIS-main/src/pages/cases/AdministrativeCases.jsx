import { useState, useEffect, useRef } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import EmployeeSelect from '../../components/EmployeeSelect'
import { todayManila } from '../../utils/dates'
import EmployeeTable from '../../components/EmployeeTable'
import CaseTypeSelect from '../../components/CaseTypeSelect'
import ComplianceReviewRequests from '../../components/ComplianceReviewRequests'
import InternalReportReview from '../../components/InternalReportReview'
import useVisibleRefresh from '../../hooks/useVisibleRefresh'
import { publishLiveRefresh } from '../../utils/live-refresh-events'

function getSeverityBadgeClass(severity) {
  switch (severity) {
    case 'Minor':    return 'badge badge-default'
    case 'Moderate': return 'badge badge-warning'
    case 'Serious':  return 'badge badge-orange'
    case 'Grave':    return 'badge badge-danger'
    default:         return 'badge badge-default'
  }
}

function getStatusBadgeClass(status) {
  switch (status) {
    case 'Under Investigation': return 'badge badge-info'
    case 'Hearing Scheduled':   return 'badge badge-warning'
    case 'Hearing Completed':   return 'badge badge-orange'
    case 'Resolved':            return 'badge badge-success'
    case 'Dismissed':           return 'badge badge-success'
    case 'Closed':              return 'badge badge-danger'
    default:                    return 'badge badge-default'
  }
}

export default function AdministrativeCases() {
  const [cases, setCases] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingCase, setEditingCase] = useState(null)
  const [filterStatus, setFilterStatus] = useState('')
  const [filterSeverity, setFilterSeverity] = useState('')
  const [filterDateFrom, setFilterDateFrom] = useState('')
  const [filterDateTo, setFilterDateTo] = useState('')
  const { modal, showError, showConfirm, showSuccess } = useModal()
  const loadSequence = useRef(0)

  useEffect(() => {
    loadCases()
  }, [filterStatus, filterSeverity, filterDateFrom, filterDateTo])

  const loadCases = async (background = false) => {
    const sequence = ++loadSequence.current
    if (!background) setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterStatus)   params.append('status', filterStatus)
      if (filterSeverity) params.append('severity', filterSeverity)
      if (filterDateFrom) params.append('date_from', filterDateFrom)
      if (filterDateTo)   params.append('date_to', filterDateTo)
      const query = params.toString() ? `?${params.toString()}` : ''
      const data = await apiGet(`/administrative-cases${query}`)
      if (sequence === loadSequence.current) setCases(data)
    } catch (err) {
      if (sequence === loadSequence.current) showError(err.message)
    } finally {
      if (sequence === loadSequence.current) setLoading(false)
    }
  }
  useVisibleRefresh(() => loadCases(true), 10000, ['compliance-review', 'internal-reports'])

  const handleDelete = (id) => {
    showConfirm({
      title: 'Archive case record',
      message: 'Archive this case record? It will no longer be listed. The record is kept for retention.',
      confirmLabel: 'Archive',
      onConfirm: async () => {
        try {
          await apiDelete(`/administrative-cases/${id}`)
          loadCases()
        } catch (err) {
          showError(err.message)
        }
      }
    })
  }

  const hasFilters = filterStatus || filterSeverity || filterDateFrom || filterDateTo

  return (
    <>
      {modal}
      <PageGuide pageId="administrative-cases" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Administrative Cases</h2>
          <p>Track disciplinary actions, investigations, and employee conduct matters</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => { setEditingCase(null); setShowModal(true) }}
        >
          + Add Case
        </button>
      </div>

      <InternalReportReview tableView onChanged={() => loadCases(true)} />
      <ComplianceReviewRequests tableView endpoint="/administrative-cases" onChanged={() => loadCases(true)} />

      <div className="card">
        <div className="card-body" style={{ paddingBottom: 'var(--space-xs)' }}>
          <h3>Case records</h3>
          <div className="filter-bar-aligned">
            <div className="filter-field">
              <label htmlFor="case-status-filter">Status</label>
              <select
                id="case-status-filter"
                className="filter-select"
                value={filterStatus}
                onChange={e => setFilterStatus(e.target.value)}
              >
                <option value="">All Statuses</option>
                <option value="Under Investigation">Under Investigation</option>
                <option value="Hearing Scheduled">Hearing Scheduled</option>
                <option value="Hearing Completed">Hearing Completed</option>
                <option value="Resolved">Resolved</option>
                <option value="Closed">Closed</option>
                <option value="Dismissed">Dismissed</option>
              </select>
            </div>
            <div className="filter-field">
              <label htmlFor="case-severity-filter">Severity</label>
              <select
                id="case-severity-filter"
                className="filter-select"
                value={filterSeverity}
                onChange={e => setFilterSeverity(e.target.value)}
              >
                <option value="">All Severities</option>
                <option value="Minor">Minor</option>
                <option value="Moderate">Moderate</option>
                <option value="Serious">Serious</option>
                <option value="Grave">Grave</option>
              </select>
            </div>
            <div className="filter-field">
              <label htmlFor="case-from-filter">From Date</label>
              <input
                id="case-from-filter"
                type="date"
                className="filter-select"
                value={filterDateFrom}
                onChange={e => setFilterDateFrom(e.target.value)}
              />
            </div>
            <div className="filter-field">
              <label htmlFor="case-to-filter">To Date</label>
              <input
                id="case-to-filter"
                type="date"
                className="filter-select"
                value={filterDateTo}
                onChange={e => setFilterDateTo(e.target.value)}
              />
            </div>
            {hasFilters && (
              <button
                className="btn btn-secondary btn-sm filter-bar-clear"
                onClick={() => {
                  setFilterStatus('')
                  setFilterSeverity('')
                  setFilterDateFrom('')
                  setFilterDateTo('')
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>
        <EmployeeTable rows={cases} label="administrative cases" dateKey="filed_date" dateLabel="date filed" loading={loading}>
          {rows => (
          <table>
            <thead>
              <tr>
                <th style={{ width: '110px' }}>Case #</th>
                <th style={{ minWidth: '140px' }}>Employee</th>
                <th style={{ minWidth: '120px' }}>Case Type</th>
                <th style={{ textAlign: 'center', width: '90px' }}>Severity</th>
                <th style={{ width: '100px' }}>Filed Date</th>
                <th style={{ textAlign: 'center', width: '130px' }}>Status</th>
                <th style={{ textAlign: 'center', width: '130px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(c => (
                <tr key={c.id}>
                  <td><code style={{ fontSize: 12 }}>{c.case_number}</code></td>
                  <td>
                    <div style={{ fontWeight: 500, lineHeight: 1.4, fontSize: '13px' }}>
                      {c.first_name} {c.last_name}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                      {c.emp_id}
                    </div>
                  </td>
                  <td style={{ fontSize: '13px' }}>{c.case_type}</td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={getSeverityBadgeClass(c.severity)} style={{ fontSize: 11, padding: '2px 6px' }}>
                      {c.severity}
                    </span>
                  </td>
                  <td style={{ fontSize: '12px' }}>{c.filed_date ? c.filed_date.split('T')[0] : '—'}</td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={getStatusBadgeClass(c.status)} style={{ fontSize: 11, padding: '2px 6px' }}>
                      {c.status === 'Under Investigation' ? 'Investigating' : c.status === 'Hearing Scheduled' ? 'Hearing' : c.status}
                    </span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => { setEditingCase(c); setShowModal(true) }}
                      >
                        Edit
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDelete(c.id)}
                        aria-label={`Archive case ${c.case_number || c.id}`}
                      >
                        Archive
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: 'var(--space-xxl)', color: 'var(--text-muted)' }}>
                    {loading ? 'Loading administrative cases...' : 'No administrative cases found.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          )}
        </EmployeeTable>
      </div>

      {showModal && (
        <CaseModal
          adminCase={editingCase}
          onClose={() => setShowModal(false)}
          onSuccess={pending => {
            loadCases()
            setShowModal(false)
            if (pending) {
              publishLiveRefresh('compliance-review')
              showSuccess('Submitted for HR review. The case will not take effect until approved.')
            }
          }}
        />
      )}
    </>
  )
}

const CASE_SEVERITIES = ['Minor', 'Moderate', 'Serious', 'Grave']
const CASE_STATUSES = [
  'Under Investigation', 'Hearing Scheduled', 'Hearing Completed',
  'Resolved', 'Closed', 'Dismissed',
]

function CaseModal({ adminCase, onClose, onSuccess }) {
  const [employees, setEmployees] = useState([])
  const [formData, setFormData] = useState({
    emp_id:          adminCase?.emp_id          || '',
    case_type:       adminCase?.case_type       || '',
    severity:        adminCase?.severity        || '',
    filed_date:      adminCase?.filed_date      ? adminCase.filed_date.split('T')[0] : '',
    description:     adminCase?.description     || '',
    status:          adminCase?.status          || '',
    resolution:      adminCase?.resolution      || '',
    resolution_date: adminCase?.resolution_date ? adminCase.resolution_date.split('T')[0] : '',
    penalty:         adminCase?.penalty         || ''
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const showResolution = formData.status === 'Resolved' || formData.status === 'Closed'
  const today = todayManila()

  useEffect(() => {
    apiGet('/employees')
      .then(data => setEmployees(data || []))
      .catch(err => showError(`Unable to load employees: ${err.message}`))
  }, [])

  const validateForm = () => {
    if (!formData.emp_id) return 'Please select an employee.'
    if (!formData.case_type.trim()) return 'Please select a case type.'
    if (!CASE_SEVERITIES.includes(formData.severity)) return 'Please select a severity.'
    if (!formData.description.trim()) return 'Please enter a description.'
    if (!CASE_STATUSES.includes(formData.status)) return 'Please select a status.'
    if (!formData.filed_date) return 'Please enter the filed date.'
    if (!adminCase && formData.filed_date < today) return 'Filed date cannot be in the past.'
    return null
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const validationError = validateForm()
    if (validationError) {
      showError(validationError)
      return
    }
    setLoading(true)
    try {
      const payload = {
        ...formData,
        case_type: formData.case_type.trim().replace(/\s+/g, ' '),
        description: formData.description.trim(),
      }
      let pending = false
      if (adminCase) {
        await apiPut(`/administrative-cases/${adminCase.id}`, payload)
      } else {
        const result = await apiPost('/administrative-cases', payload)
        pending = result.status === 'Pending'
      }
      onSuccess(pending)
    } catch (err) {
      showError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{adminCase ? 'Edit Case' : 'Add New Case'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label htmlFor="case-employee">Employee *</label>
              {adminCase ? <input id="case-employee" disabled
                value={`${[adminCase.first_name, adminCase.last_name].filter(Boolean).join(' ')} (${adminCase.emp_id})`} />
                : <EmployeeSelect id="case-employee" employees={employees} value={formData.emp_id}
                  onChange={value => setFormData(current => ({ ...current, emp_id: value }))}
                  placeholder="Search employee by name or ID..." showAll={false} filterActive={false} required />}
              {adminCase && (
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Employee cannot be changed after creation
                </small>
              )}
            </div>

            <div className="form-group">
              <label htmlFor="case-type">Case Type *</label>
              <CaseTypeSelect id="case-type" value={formData.case_type} existingValue={adminCase?.case_type}
                onChange={value => setFormData(current => ({ ...current, case_type: value }))} />
            </div>

            <div className="form-grid" style={{ gap: 12 }}>
              <div className="form-group">
                <label>Severity *</label>
                <select
                  value={formData.severity}
                  onChange={e => setFormData({ ...formData, severity: e.target.value })}
                  required
                >
                  <option value="" disabled>Select severity...</option>
                  {CASE_SEVERITIES.map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>Filed Date *</label>
                <input
                  type="date"
                  value={formData.filed_date}
                  min={adminCase ? undefined : today}
                  onChange={e => setFormData({ ...formData, filed_date: e.target.value })}
                  required
                />
                {!adminCase && (
                  <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Today or a future date only.
                  </small>
                )}
              </div>
            </div>

            <div className="form-group">
              <label>Description *</label>
              <textarea
                value={formData.description}
                onChange={e => setFormData({ ...formData, description: e.target.value })}
                rows="3"
                placeholder="Describe the nature of the case and relevant details"
                required
              />
            </div>

            <div className="form-group">
              <label>Status *</label>
              <select
                value={formData.status}
                onChange={e => setFormData({ ...formData, status: e.target.value })}
                required
              >
                <option value="" disabled>Select status...</option>
                {CASE_STATUSES.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            {showResolution && (
              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16, marginTop: 8 }}>
                <p style={{ fontWeight: 600, marginBottom: 12, fontSize: 14 }}>Resolution Details</p>

                <div className="form-group">
                  <label>Resolution *</label>
                  <textarea
                    value={formData.resolution}
                    onChange={e => setFormData({ ...formData, resolution: e.target.value })}
                    rows="3"
                    placeholder="Describe the resolution or outcome of the case"
                    required={showResolution}
                  />
                </div>

                <div className="form-grid" style={{ gap: 12 }}>
                  <div className="form-group">
                    <label>Resolution Date *</label>
                    <input
                      type="date"
                      value={formData.resolution_date}
                      onChange={e => setFormData({ ...formData, resolution_date: e.target.value })}
                      required={showResolution}
                    />
                  </div>
                  <div className="form-group">
                    <label>Penalty</label>
                    <input
                      value={formData.penalty}
                      onChange={e => setFormData({ ...formData, penalty: e.target.value })}
                      placeholder="e.g., Written Warning, Suspension, Dismissal"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : adminCase ? 'Update Case' : 'Create Case'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
