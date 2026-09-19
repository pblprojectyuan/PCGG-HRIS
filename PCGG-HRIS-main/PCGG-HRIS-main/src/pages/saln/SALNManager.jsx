import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import Pagination from '../../components/Pagination'

function getSALNStatusBadgeClass(status) {
  switch (status) {
    case 'Pending':      return 'badge badge-default'
    case 'Submitted':    return 'badge badge-info'
    case 'Under Review': return 'badge badge-warning'
    case 'Approved':     return 'badge badge-success'
    case 'Rejected':     return 'badge badge-danger'
    default:             return 'badge badge-default'
  }
}

function formatCurrency(value) {
  if (value == null || value === '') return '—'
  const num = parseFloat(value)
  if (isNaN(num)) return '—'
  return '₱' + num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const currentYear = new Date().getFullYear()
const yearOptions = Array.from({ length: 11 }, (_, i) => currentYear - 5 + i)

export default function SALNManager() {
  const { user, isHR } = useAuth()
  const [activeTab, setActiveTab] = useState('records')
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingRecord, setEditingRecord] = useState(null)
  const [filterYear, setFilterYear] = useState(currentYear)
  const [filterStatus, setFilterStatus] = useState('')

  // Compliance report state
  const [complianceYear, setComplianceYear] = useState(currentYear)
  const [complianceData, setComplianceData] = useState([])
  const [complianceLoading, setComplianceLoading] = useState(false)

  const hrUser = isHR()
  const { modal, showError, showConfirm } = useModal()

  // Pagination for Records table
  const [currentPageRecords, setCurrentPageRecords] = useState(1)
  const [itemsPerPageRecords] = useState(15)

  // Pagination for Compliance table
  const [currentPageCompliance, setCurrentPageCompliance] = useState(1)
  const [itemsPerPageCompliance] = useState(15)

  useEffect(() => {
    if (activeTab === 'records') {
      loadRecords()
    }
  }, [activeTab, filterYear, filterStatus])

  useEffect(() => {
    if (activeTab === 'compliance') {
      loadCompliance()
    }
  }, [activeTab, complianceYear])

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPageRecords(1)
  }, [filterYear, filterStatus])

  useEffect(() => {
    setCurrentPageCompliance(1)
  }, [complianceYear])

  const loadRecords = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterYear)   params.append('year', filterYear)
      if (filterStatus) params.append('status', filterStatus)
      const query = params.toString() ? `?${params.toString()}` : ''
      const data = await apiGet(`/saln${query}`)
      setRecords(data)
    } catch (err) {
      showError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const loadCompliance = async () => {
    setComplianceLoading(true)
    try {
      const data = await apiGet(`/saln/compliance/${complianceYear}`)
      setComplianceData(data)
    } catch (err) {
      showError(err.message)
    } finally {
      setComplianceLoading(false)
    }
  }

  const handleDelete = (id) => {
    showConfirm({
      title: 'Delete SALN Record',
      message: 'Are you sure you want to delete this SALN record?',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiDelete(`/saln/${id}`)
          loadRecords()
        } catch (err) {
          showError(err.message)
        }
      }
    })
  }

  // Determine if a non-HR employee can edit a record based on its status
  const canEmployeeEdit = (rec) => {
    if (hrUser) return true
    // Employees can only edit their own records in Draft/Pending or Returned status
    return rec.status === 'Pending' || rec.status === 'Returned for Revision'
  }

  // Pagination for Records table
  const totalItemsRecords = records.length
  const startIndexRecords = (currentPageRecords - 1) * itemsPerPageRecords
  const endIndexRecords = startIndexRecords + itemsPerPageRecords
  const paginatedRecords = records.slice(startIndexRecords, endIndexRecords)

  // Pagination for Compliance table
  const totalItemsCompliance = complianceData.length
  const startIndexCompliance = (currentPageCompliance - 1) * itemsPerPageCompliance
  const endIndexCompliance = startIndexCompliance + itemsPerPageCompliance
  const paginatedCompliance = complianceData.slice(startIndexCompliance, endIndexCompliance)

  if (loading && activeTab === 'records') return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="saln-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>SALN Management</h2>
          <p>Statement of Assets, Liabilities, and Net Worth records</p>
        </div>
        {hrUser && (
          <button
            className="btn btn-primary"
            onClick={() => { setEditingRecord(null); setShowModal(true) }}
          >
            + Add SALN Record
          </button>
        )}
      </div>

      {/* Tab Switcher */}
      <div className="tab-nav">
        <button
          className={`tab-nav-button${activeTab === 'records' ? ' active' : ''}`}
          onClick={() => setActiveTab('records')}
        >
          SALN Records
        </button>
        {hrUser && (
          <button
            className={`tab-nav-button${activeTab === 'compliance' ? ' active' : ''}`}
            onClick={() => setActiveTab('compliance')}
          >
            Compliance Report
          </button>
        )}
      </div>

      {/* ── SALN Records Tab ── */}
      {activeTab === 'records' && (
        <>
          {/* Filter Bar */}
          <div className="card" style={{ marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottom: 'none' }}>
            <div className="card-body" style={{ paddingBottom: 'var(--space-xs)' }}>
              <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center' }}>
                <select
                  className="filter-select-compact"
                  value={filterYear}
                  onChange={e => setFilterYear(e.target.value)}
                  style={{ width: '120px' }}
                >
                  <option value="">All Years</option>
                  {yearOptions.map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
                <select
                  className="filter-select-compact"
                  value={filterStatus}
                  onChange={e => setFilterStatus(e.target.value)}
                  style={{ width: '150px' }}
                >
                  <option value="">All Statuses</option>
                  <option value="Pending">Pending</option>
                  <option value="Submitted">Submitted</option>
                  <option value="Under Review">Under Review</option>
                  <option value="Approved">Approved</option>
                  <option value="Rejected">Rejected</option>
                </select>
                {(filterYear !== currentYear || filterStatus) && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => { setFilterYear(currentYear); setFilterStatus('') }}
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="card" style={{ borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th style={{ minWidth: '140px' }}>Employee</th>
                    <th style={{ textAlign: 'center', width: '70px' }}>Year</th>
                    <th style={{ width: '100px' }}>Submitted</th>
                    <th style={{ textAlign: 'right', width: '120px' }}>Net Worth</th>
                    <th style={{ textAlign: 'center', width: '100px' }}>Status</th>
                    <th style={{ minWidth: '120px' }}>Reviewed By</th>
                    <th style={{ textAlign: 'center', width: '130px' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedRecords.map(rec => (
                    <tr key={rec.id}>
                      <td>
                        <div style={{ fontWeight: 500, lineHeight: 1.4, fontSize: '13px' }}>
                          {rec.first_name} {rec.last_name}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                          {rec.emp_id}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center', fontSize: '13px', fontWeight: 500 }}>{rec.year}</td>
                      <td style={{ fontSize: '12px' }}>
                        {rec.submission_date
                          ? rec.submission_date.split('T')[0]
                          : '—'}
                      </td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontSize: '12px' }}>
                        {formatCurrency(rec.net_worth)}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span className={getSALNStatusBadgeClass(rec.status)} style={{ fontSize: 11, padding: '2px 6px' }}>
                          {rec.status === 'Under Review' ? 'Reviewing' : rec.status}
                        </span>
                      </td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                        {rec.reviewer_first_name
                          ? `${rec.reviewer_first_name} ${rec.reviewer_last_name}`
                          : '—'}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                          {canEmployeeEdit(rec) ? (
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => { setEditingRecord(rec); setShowModal(true) }}
                            >
                              Edit
                            </button>
                          ) : (
                            <span
                              title={`Cannot edit: record is ${rec.status}`}
                              style={{ fontSize: 11, color: 'var(--text-muted)', padding: '4px 8px' }}
                            >
                              🔒 Locked
                            </span>
                          )}
                          {hrUser && (
                            <button
                              className="btn btn-danger btn-sm"
                              onClick={() => handleDelete(rec.id)}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {paginatedRecords.length === 0 && (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: 'var(--space-xxl)', color: 'var(--text-muted)' }}>
                        No SALN records found for the selected filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={currentPageRecords}
              totalItems={totalItemsRecords}
              itemsPerPage={itemsPerPageRecords}
              onPageChange={setCurrentPageRecords}
            />
          </div>
        </>
      )}

      {/* ── Compliance Report Tab ── */}
      {activeTab === 'compliance' && hrUser && (
        <>
          <div className="card" style={{ marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottom: 'none' }}>
            <div className="card-body" style={{ paddingBottom: 'var(--space-xs)' }}>
              <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center' }}>
                <select
                  className="filter-select-compact"
                  value={complianceYear}
                  onChange={e => setComplianceYear(e.target.value)}
                  style={{ width: '120px' }}
                >
                  {yearOptions.map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="card" style={{ borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
            {complianceLoading ? (
              <p style={{ padding: 24, color: 'var(--text-muted)' }}>Loading compliance data...</p>
            ) : (
              <>
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Department</th>
                        <th style={{ textAlign: 'center' }}>SALN Status</th>
                        <th>Submission Date</th>
                        <th>Reviewed By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedCompliance.map(row => (
                        <tr key={row.emp_id}>
                          <td>
                            <div style={{ fontWeight: 500 }}>
                              {row.first_name} {row.last_name}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              {row.emp_id}
                            </div>
                          </td>
                          <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                            {row.department || '—'}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {row.saln_status ? (
                              <span className={getSALNStatusBadgeClass(row.saln_status)}>
                                {row.saln_status}
                              </span>
                            ) : (
                              <span className="badge badge-danger">Not Submitted</span>
                            )}
                          </td>
                          <td>
                            {row.submission_date
                              ? row.submission_date.split('T')[0]
                              : '—'}
                          </td>
                          <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                            {row.reviewer_first_name
                              ? `${row.reviewer_first_name} ${row.reviewer_last_name}`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                      {paginatedCompliance.length === 0 && (
                        <tr>
                          <td colSpan="5" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                            No compliance data found for {complianceYear}.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  currentPage={currentPageCompliance}
                  totalItems={totalItemsCompliance}
                  itemsPerPage={itemsPerPageCompliance}
                  onPageChange={setCurrentPageCompliance}
                />
              </>
            )}
          </div>
        </>
      )}

      {showModal && (
        <SALNModal
          record={editingRecord}
          hrUser={hrUser}
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            loadRecords()
            setShowModal(false)
          }}
        />
      )}
    </>
  )
}

function SALNModal({ record, hrUser, onClose, onSuccess }) {
  const [employees, setEmployees] = useState([])
  const [formData, setFormData] = useState({
    emp_id:                  record?.emp_id          || '',
    year:                    record?.year            || currentYear,
    submission_date:         record?.submission_date ? record.submission_date.split('T')[0] : '',
    status:                  record?.status          || 'Pending',
    notes:                   record?.notes           || '',
    total_assets:            record?.assets?.total   != null ? record.assets.total : '',
    total_liabilities:       record?.liabilities?.total != null ? record.liabilities.total : '',
    business_interests:      record?.business_interests
                               ? (typeof record.business_interests === 'string'
                                   ? record.business_interests
                                   : JSON.stringify(record.business_interests, null, 2))
                               : '',
    relatives_in_government: record?.relatives_in_government
                               ? (typeof record.relatives_in_government === 'string'
                                   ? record.relatives_in_government
                                   : JSON.stringify(record.relatives_in_government, null, 2))
                               : ''
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const isLocked = !hrUser && record && record.status !== 'Pending' && record.status !== 'Returned for Revision'
  const allowedStatusOptions = hrUser
    ? ['Pending', 'Submitted', 'Under Review', 'Approved', 'Rejected', 'Returned for Revision']
    : ['Pending', 'Submitted']

  useEffect(() => {
    apiGet('/employees')
      .then(data => setEmployees(data || []))
      .catch(err => console.error('Error loading employees:', err))
  }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      // Build assets and liabilities as JSONB objects
      const assets = formData.total_assets !== ''
        ? { total: parseFloat(formData.total_assets) || 0 }
        : {}
      const liabilities = formData.total_liabilities !== ''
        ? { total: parseFloat(formData.total_liabilities) || 0 }
        : {}

      // Compute net worth
      const totalAssets = parseFloat(formData.total_assets) || 0
      const totalLiabilities = parseFloat(formData.total_liabilities) || 0
      const net_worth = totalAssets - totalLiabilities

      // Parse business_interests and relatives_in_government — try JSON, fall back to string
      let business_interests = formData.business_interests
      try {
        if (formData.business_interests.trim()) {
          business_interests = JSON.parse(formData.business_interests)
        } else {
          business_interests = []
        }
      } catch {
        // Keep as plain text string if not valid JSON
        business_interests = formData.business_interests || []
      }

      let relatives_in_government = formData.relatives_in_government
      try {
        if (formData.relatives_in_government.trim()) {
          relatives_in_government = JSON.parse(formData.relatives_in_government)
        } else {
          relatives_in_government = []
        }
      } catch {
        relatives_in_government = formData.relatives_in_government || []
      }

      const payload = {
        emp_id:                  formData.emp_id,
        year:                    parseInt(formData.year),
        submission_date:         formData.submission_date || null,
        status:                  formData.status,
        notes:                   formData.notes || null,
        assets,
        liabilities,
        net_worth,
        business_interests,
        relatives_in_government
      }

      if (record) {
        await apiPut(`/saln/${record.id}`, payload)
      } else {
        await apiPost('/saln', payload)
      }
      onSuccess()
    } catch (err) {
      if (err.message && err.message.toLowerCase().includes('already exists')) {
        showError(`A SALN record for this employee and year (${formData.year}) already exists. Use Edit to update it instead.`, 'Duplicate Record')
      } else {
        showError(err.message)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" style={{ maxWidth: 640 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{record ? 'Edit SALN Record' : 'Add New SALN Record'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">

            {/* Locked notice for non-HR employees */}
            {isLocked && (
              <div style={{ background: 'var(--warning-bg, #fffbeb)', border: '1px solid var(--warning, #f59e0b)', borderRadius: 6, padding: '10px 14px', marginBottom: 16, fontSize: 13 }}>
                🔒 This record is <strong>{record.status}</strong> and cannot be edited. Only HR can make changes at this stage.
              </div>
            )}

            {/* ── Section: Basic Info ── */}
            <p style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
              Basic Information
            </p>

            <div className="form-group">
              <label>Employee *</label>
              <select
                value={formData.emp_id}
                onChange={e => setFormData({ ...formData, emp_id: e.target.value })}
                required
                disabled={!!record || isLocked}
              >
                <option value="">— Select Employee —</option>
                {employees.map(emp => (
                  <option key={emp.emp_id} value={emp.emp_id}>
                    {emp.first_name} {emp.last_name} ({emp.emp_id})
                  </option>
                ))}
              </select>
              {record && (
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Employee cannot be changed after creation
                </small>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="form-group">
                <label>Year *</label>
                <input
                  type="number"
                  value={formData.year}
                  onChange={e => setFormData({ ...formData, year: e.target.value })}
                  min="1990"
                  max="2100"
                  required
                  disabled={isLocked}
                />
              </div>
              <div className="form-group">
                <label>Submission Date</label>
                <input
                  type="date"
                  value={formData.submission_date}
                  onChange={e => setFormData({ ...formData, submission_date: e.target.value })}
                  disabled={isLocked}
                />
              </div>
            </div>

            <div className="form-group">
              <label>Status *</label>
              <select
                value={formData.status}
                onChange={e => setFormData({ ...formData, status: e.target.value })}
                required
                disabled={isLocked}
              >
                {allowedStatusOptions.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              {!hrUser && !isLocked && (
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Set to <strong>Submitted</strong> when you are ready to submit your SALN for HR review.
                </small>
              )}
              {record && hrUser && (
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Setting status to Approved or Rejected will automatically record your name and today's date as the reviewer.
                </small>
              )}
            </div>

            <div className="form-group">
              <label>Notes</label>
              <textarea
                value={formData.notes}
                onChange={e => setFormData({ ...formData, notes: e.target.value })}
                rows="2"
                placeholder="Optional notes or remarks"
                disabled={isLocked}
              />
            </div>

            {/* ── Section: Assets ── */}
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16, marginTop: 8 }}>
              <p style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
                Assets
              </p>
              <div className="form-group">
                <label>Total Assets (₱)</label>
                <input
                  type="number"
                  value={formData.total_assets}
                  onChange={e => setFormData({ ...formData, total_assets: e.target.value })}
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  disabled={isLocked}
                />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Total value of all assets (real property, personal property, investments, etc.)
                </small>
              </div>
            </div>

            {/* ── Section: Liabilities ── */}
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16, marginTop: 8 }}>
              <p style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
                Liabilities
              </p>
              <div className="form-group">
                <label>Total Liabilities (₱)</label>
                <input
                  type="number"
                  value={formData.total_liabilities}
                  onChange={e => setFormData({ ...formData, total_liabilities: e.target.value })}
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  disabled={isLocked}
                />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Total value of all liabilities (loans, mortgages, other obligations)
                </small>
              </div>
              {(formData.total_assets !== '' || formData.total_liabilities !== '') && (
                <div style={{ background: 'var(--bg-secondary, #f8f9fa)', borderRadius: 6, padding: '8px 12px', fontSize: 13 }}>
                  <strong>Computed Net Worth: </strong>
                  {formatCurrency((parseFloat(formData.total_assets) || 0) - (parseFloat(formData.total_liabilities) || 0))}
                </div>
              )}
            </div>

            {/* ── Section: Business Interests ── */}
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16, marginTop: 8 }}>
              <p style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
                Business Interests &amp; Financial Connections
              </p>
              <div className="form-group">
                <label>Business Interests</label>
                <textarea
                  value={formData.business_interests}
                  onChange={e => setFormData({ ...formData, business_interests: e.target.value })}
                  rows="3"
                  placeholder='Describe business interests or enter JSON, e.g. [{"name":"ABC Corp","nature":"Trading","position":"Owner"}]'
                  disabled={isLocked}
                />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Enter a description or valid JSON array of business interests
                </small>
              </div>
            </div>

            {/* ── Section: Relatives in Government ── */}
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16, marginTop: 8 }}>
              <p style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
                Relatives in Government
              </p>
              <div className="form-group">
                <label>Relatives in Government Service</label>
                <textarea
                  value={formData.relatives_in_government}
                  onChange={e => setFormData({ ...formData, relatives_in_government: e.target.value })}
                  rows="3"
                  placeholder='Describe relatives in government or enter JSON, e.g. [{"name":"Juan Dela Cruz","relationship":"Brother","agency":"PCGG","position":"Director"}]'
                  disabled={isLocked}
                />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Enter a description or valid JSON array of relatives in government service
                </small>
              </div>
            </div>

          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            {!isLocked && (
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? 'Saving...' : record ? 'Update SALN Record' : 'Create SALN Record'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
