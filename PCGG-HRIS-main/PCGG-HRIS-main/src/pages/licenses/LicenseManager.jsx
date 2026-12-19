import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import { useAuth } from '../../context/AuthContext'
import { LICENSE_STATUSES, minimumLicenseExpiry, validateLicenseDates } from '../../modules/compliance-records/license-validation'
import EmployeeTable, { RecordWarning } from '../../components/EmployeeTable'
import ComplianceReviewRequests from '../../components/ComplianceReviewRequests'
import useVisibleRefresh from '../../hooks/useVisibleRefresh'
import { publishLiveRefresh } from '../../utils/live-refresh-events'

// Pure function: classify expiry status based on expiration date
export function classifyExpiry(expirationDate, today = new Date()) {
  if (!expirationDate) return 'Active'
  const exp = new Date(expirationDate)
  const todayMidnight = new Date(today)
  todayMidnight.setHours(0, 0, 0, 0)
  exp.setHours(0, 0, 0, 0)
  const diffMs = exp - todayMidnight
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24))
  if (diffDays < 0) return 'Expired'
  if (diffDays <= 30) return 'Expiring Soon'
  if (diffDays <= 90) return 'Due Soon'
  return 'Active'
}

function getExpiryBadgeClass(expiryStatus) {
  switch (expiryStatus) {
    case 'Expired':       return 'badge badge-danger'
    case 'Expiring Soon': return 'badge badge-warning'
    case 'Due Soon':      return 'badge badge-info'
    case 'Active':        return 'badge badge-success'
    default:              return 'badge badge-default'
  }
}

function getStatusBadgeClass(status) {
  switch (status) {
    case 'Active':    return 'badge badge-success'
    case 'Expired':   return 'badge badge-danger'
    case 'Suspended': return 'badge badge-warning'
    case 'Revoked':   return 'badge badge-default'
    default:          return 'badge badge-default'
  }
}

export default function LicenseManager() {
  const [licenses, setLicenses] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingLicense, setEditingLicense] = useState(null)
  const [filterStatus, setFilterStatus] = useState('')
  const [filterExpiring, setFilterExpiring] = useState('')
  const { modal, showError, showConfirm, showSuccess } = useModal()
  const { isHR } = useAuth()
  const loadSequence = useRef(0)

  useEffect(() => {
    loadLicenses()
  }, [filterStatus, filterExpiring])

  const loadLicenses = async (background = false) => {
    const sequence = ++loadSequence.current
    if (!background) setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterStatus) params.append('status', filterStatus)
      if (filterExpiring) params.append('expiring_soon', filterExpiring)
      const query = params.toString() ? `?${params.toString()}` : ''
      const data = await apiGet(`/licenses${query}`)
      if (sequence === loadSequence.current) setLicenses(data)
    } catch (err) {
      if (sequence === loadSequence.current) showError(err.message)
    } finally {
      if (sequence === loadSequence.current) setLoading(false)
    }
  }
  useVisibleRefresh(() => loadLicenses(true), 10000, ['compliance-review'])

  const handleDelete = (id) => {
    showConfirm({
      title: 'Archive renewal details',
      message: 'Archive this renewal record? It will no longer be listed; the record is kept. Its PDS eligibility entry will remain visible on this page.',
      confirmLabel: 'Archive',
      onConfirm: async () => {
        try {
          await apiDelete(`/licenses/${id}`)
          loadLicenses()
        } catch (err) {
          showError(err.message)
        }
      }
    })
  }

  return (
    <>
      {modal}
      <PageGuide pageId="license-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>License Renewals</h2>
          <p>PDS Section IV entries appear automatically. Add renewal details when needed.</p>
        </div>
        {isHR() && <button
          className="btn btn-primary"
          onClick={() => { setEditingLicense(null); setShowModal(true) }}
        >
          + Add Renewal Details
        </button>}
      </div>

      <ComplianceReviewRequests endpoint="/licenses" onChanged={() => loadLicenses(true)} />

      {/* Filter Bar */}
      <div className="card" style={{ marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottom: 'none' }}>
        <div className="card-body" style={{ paddingBottom: 'var(--space-xs)' }}>
          <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center' }}>
            <select
              className="filter-select-compact"
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
              style={{ width: '130px' }}
            >
              <option value="">All Statuses</option>
              <option value="Untracked">Not tracked</option>
              <option value="Active">Active</option>
              <option value="Expired">Expired</option>
              <option value="Suspended">Suspended</option>
              <option value="Revoked">Revoked</option>
            </select>
            <select
              className="filter-select-compact"
              value={filterExpiring}
              onChange={e => setFilterExpiring(e.target.value)}
              style={{ width: '120px' }}
            >
              <option value="">Any Date</option>
              <option value="30">30 Days</option>
              <option value="60">60 Days</option>
              <option value="90">90 Days</option>
            </select>
            {(filterStatus || filterExpiring) && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => { setFilterStatus(''); setFilterExpiring('') }}
              >
                Clear Filters
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="card" style={{ borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
        <EmployeeTable rows={licenses} label="license renewals" dateKey="issue_date" dateLabel="issue date" loading={loading}>
          {rows => (
          <table>
            <thead>
              <tr>
                <th style={{ minWidth: '140px' }}>Employee</th>
                <th style={{ minWidth: '100px' }}>License Type</th>
                <th style={{ minWidth: '90px' }}>License #</th>
                <th style={{ minWidth: '100px' }}>Issuing Authority</th>
                <th style={{ width: '90px' }}>Issue Date</th>
                <th style={{ width: '90px' }}>Expiration</th>
                <th style={{ textAlign: 'center', width: '70px' }}>Days</th>
                <th style={{ textAlign: 'center', width: '100px' }}>Expiry</th>
                <th style={{ textAlign: 'center', width: '80px' }}>Status</th>
                <th style={{ textAlign: 'center', width: '130px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(lic => {
                const expiryStatus = lic.expiry_status || 'No validity date'
                const daysUntil = lic.days_until_expiry
                return (
                  <tr key={lic.id != null ? `renewal-${lic.id}` : `pds-${lic.emp_id}-${lic.pds_eligibility_id}`}>
                    <td>
                      <div style={{ fontWeight: 500, lineHeight: 1.4, fontSize: '13px' }}>
                        {lic.expiry_status === 'Expired' && <RecordWarning overdue label="Overdue license renewal" />}
                        {lic.first_name} {lic.last_name}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                        {lic.department || '—'}
                      </div>
                    </td>
                    <td style={{ fontSize: '13px' }}>
                      {lic.pds_license_type || lic.license_type}
                      {lic.pds_eligibility_id && !lic.pds_linked && (
                        <div className="badge badge-warning" style={{ marginTop: 4 }}><RecordWarning label="Missing PDS entry" />PDS entry missing</div>
                      )}
                      {lic.pds_linked && (
                        <div style={{ marginTop: 4 }}>
                          <Link to={`/employees/${lic.emp_id}?tab=pds`} style={{ fontSize: 11 }}>View in PDS</Link>
                        </div>
                      )}
                      {!lic.pds_eligibility_id && (
                        <div className="badge badge-default" style={{ marginTop: 4 }}>Unlinked record</div>
                      )}
                    </td>
                    <td><code style={{ fontSize: 11 }}>{lic.pds_linked ? (lic.pds_license_number || '—') : (lic.license_number || '—')}</code></td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                      {lic.issuing_authority || '—'}
                    </td>
                    <td style={{ fontSize: 12 }}>{lic.issue_date ? lic.issue_date.split('T')[0] : '—'}</td>
                    <td style={{ fontSize: 12 }}>
                      {(lic.pds_linked ? lic.pds_expiration_date : lic.expiration_date)
                        ? (lic.pds_linked ? lic.pds_expiration_date : lic.expiration_date).split('T')[0]
                        : '—'}
                    </td>
                    <td style={{ textAlign: 'center', fontSize: 13, fontWeight: 500 }}>
                      {daysUntil != null ? daysUntil : '—'}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={getExpiryBadgeClass(expiryStatus)} style={{ fontSize: 11, padding: '2px 6px' }}>
                        {expiryStatus === 'Expiring Soon' ? 'Expiring' : expiryStatus === 'Due Soon' ? 'Due' : expiryStatus}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={getStatusBadgeClass(lic.status)} style={{ fontSize: 11, padding: '2px 6px' }}>
                        {lic.status || 'Not tracked'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {isHR() && <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => { setEditingLicense(lic); setShowModal(true) }}
                        >
                          {lic.id != null ? 'Edit' : 'Add Renewal Details'}
                        </button>
                        {lic.id != null && <button
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete(lic.id)}
                        >
                          Archive
                        </button>}
                      </div>}
                    </td>
                  </tr>
                )
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan="10" style={{ textAlign: 'center', padding: 'var(--space-xxl)', color: 'var(--text-muted)' }}>
                    No license records found. Add an eligibility or license in the employee's PDS Section IV.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          )}
        </EmployeeTable>
      </div>

      {showModal && (
        <LicenseModal
          license={editingLicense}
          onClose={() => setShowModal(false)}
          onSuccess={pending => {
            loadLicenses()
            setShowModal(false)
            if (pending) {
              publishLiveRefresh('compliance-review')
              showSuccess('Submitted for HR review. Renewal details will not take effect until approved.')
            }
          }}
        />
      )}
    </>
  )
}

function LicenseModal({ license, onClose, onSuccess }) {
  const [employees, setEmployees] = useState([])
  const [pdsEligibility, setPdsEligibility] = useState([])
  const [licenseTypes, setLicenseTypes] = useState([])
  const [authorities, setAuthorities] = useState([])
  const [formData, setFormData] = useState({
    emp_id:            license?.emp_id            || '',
    pds_eligibility_id: license?.pds_eligibility_id || '',
    license_type:      license?.license_type      || '',
    license_number:    license?.license_number    || '',
    issuing_authority: license?.issuing_authority || '',
    issue_date:        license?.issue_date        ? license.issue_date.split('T')[0] : '',
    expiration_date:   license?.expiration_date   ? license.expiration_date.split('T')[0] : '',
    status:            license?.status            || '',
    notes:             license?.notes             || ''
  })
  const [loading, setLoading] = useState(false)
  const [choicesReady, setChoicesReady] = useState(false)
  const [loadingPds, setLoadingPds] = useState(false)
  const { modal, showError } = useModal()
  const [unlinkFromPds, setUnlinkFromPds] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      apiGet('/employees'),
      apiGet('/license-types?is_active=true'),
      apiGet('/issuing-authorities?is_active=true')
    ]).then(([emps, types, auths]) => {
      if (cancelled) return
      setEmployees(emps)
      setLicenseTypes(types)
      setAuthorities(auths)
      setChoicesReady(true)
    })
      .catch(err => { if (!cancelled) showError(err.message) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    setPdsEligibility([])
    setLoadingPds(!!formData.emp_id)
    if (!formData.emp_id) {
      return
    }
    apiGet(`/licenses/pds-eligibility/${encodeURIComponent(formData.emp_id)}`)
      .then(data => { if (!cancelled) setPdsEligibility(data) })
      .catch(err => { if (!cancelled) showError(err.message) })
      .finally(() => { if (!cancelled) setLoadingPds(false) })
    return () => { cancelled = true }
  }, [formData.emp_id])

  const selectedEligibility = pdsEligibility.find(
    row => row.eligibility_id === formData.pds_eligibility_id
  )
  const pdsLinked = !!formData.pds_eligibility_id && !unlinkFromPds
  const licenseType = pdsLinked
    ? (selectedEligibility ? selectedEligibility.eligibility_name : license?.pds_license_type || '')
    : formData.license_type
  const expirationDate = pdsLinked
    ? (selectedEligibility ? selectedEligibility.license_validity : license?.pds_expiration_date || '')
    : formData.expiration_date
  const sameSource = license?.id != null && (pdsLinked
    ? formData.pds_eligibility_id === license.pds_eligibility_id
    : !license.pds_eligibility_id)
  const existingDates = sameSource ? {
    issue_date: license.issue_date?.split('T')[0] || '',
    expiration_date: license.expiration_date?.split('T')[0] || '',
  } : null
  const unchangedDates = existingDates &&
    formData.issue_date === existingDates.issue_date &&
    expirationDate === existingDates.expiration_date

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!formData.emp_id) {
      showError('Employee must be selected.')
      return
    }
    if (license?.id == null && !formData.pds_eligibility_id) {
      showError('Select an eligibility entry from the employee PDS before adding a renewal record.')
      return
    }
    if (pdsLinked && !selectedEligibility) {
      showError('Select an available PDS eligibility entry for this employee.')
      return
    }
    if (!licenseType.trim()) {
      showError('License type must be selected.')
      return
    }
    if (!formData.issuing_authority) {
      showError('Issuing authority must be selected.')
      return
    }
    if (!LICENSE_STATUSES.includes(formData.status)) {
      showError('Select a valid license status.')
      return
    }
    const dateError = validateLicenseDates({ ...formData, expiration_date: expirationDate }, existingDates)
    if (dateError) {
      showError(dateError)
      return
    }
    setLoading(true)
    try {
      const payload = {
        ...formData,
        expiration_date: expirationDate || null,
        notes: formData.notes.trim() || null,
        pds_eligibility_id: unlinkFromPds ? null : formData.pds_eligibility_id || undefined,
      }
      let pending = false
      if (license?.id != null) {
        await apiPut(`/licenses/${license.id}`, payload)
      } else {
        const result = await apiPost('/licenses', payload)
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
          <h3>{license?.id != null ? 'Edit License' : 'Add Renewal Details'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label htmlFor="renewal-employee">Employee *</label>
              <select
                id="renewal-employee"
                value={formData.emp_id}
                onChange={e => setFormData({ ...formData, emp_id: e.target.value, pds_eligibility_id: '' })}
                required
                disabled={!!license}
              >
                <option value="">— Select Employee —</option>
                {employees.map(emp => (
                  <option key={emp.emp_id} value={emp.emp_id}>
                    {emp.first_name} {emp.last_name} ({emp.emp_id})
                  </option>
                ))}
              </select>
              {license && (
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Employee cannot be changed after creation
                </small>
              )}
            </div>

            <div className="form-group">
              <label htmlFor="renewal-eligibility">PDS Eligibility{!license || license.pds_eligibility_id ? ' *' : ''}</label>
              <select
                id="renewal-eligibility"
                value={unlinkFromPds ? '' : formData.pds_eligibility_id}
                onChange={e => {
                  setUnlinkFromPds(false)
                  setFormData({ ...formData, pds_eligibility_id: e.target.value })
                }}
                required={!license || (!!license.pds_eligibility_id && !unlinkFromPds)}
                disabled={unlinkFromPds}
              >
                <option value="">— Select from PDS Section IV —</option>
                {pdsEligibility.map(row => (
                  <option key={row.eligibility_id} value={row.eligibility_id}>
                    {row.eligibility_name}
                    {row.license_number ? ` · ${row.license_number}` : ''}
                    {row.license_validity ? ` · valid to ${row.license_validity}` : ''}
                  </option>
                ))}
              </select>
              {pdsEligibility.length === 0 && formData.emp_id && (
                <small style={{ display: 'block', marginTop: 6, color: 'var(--text-muted)' }}>
                  Add the license or eligibility in the employee's PDS, Section IV, first.
                  {' '}
                  <Link to={`/employees/${formData.emp_id}?tab=pds`} target="_blank" rel="noreferrer">
                    Open PDS
                  </Link>
                </small>
              )}
              {pdsLinked && (
                <small style={{ display: 'block', marginTop: 6, color: 'var(--text-muted)' }}>
                  License name, number and validity are read from PDS. Update those fields in the PDS.
                  {' '}
                  <Link to={`/employees/${formData.emp_id}?tab=pds`} target="_blank" rel="noreferrer">
                    Open PDS
                  </Link>
                </small>
              )}
              {license?.id != null && license.pds_eligibility_id && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 8 }}
                  onClick={() => setUnlinkFromPds(true)}
                  disabled={unlinkFromPds}
                >
                  Unlink from PDS
                </button>
              )}
            </div>

            <div className="form-group">
              <label htmlFor="renewal-type">License Type *</label>
              {pdsLinked ? (
                <input id="renewal-type" value={licenseType} readOnly />
              ) : (
                <select
                  id="renewal-type"
                  value={formData.license_type}
                  onChange={e => setFormData({ ...formData, license_type: e.target.value })}
                  required
                >
                  <option value="">— Select License Type —</option>
                  {licenseTypes.map(t => (
                    <option key={t.id} value={t.name}>{t.name}</option>
                  ))}
                  {formData.license_type && !licenseTypes.some(t => t.name === formData.license_type) && (
                    <option value={formData.license_type}>{formData.license_type} (inactive)</option>
                  )}
                </select>
              )}
            </div>

            <div className="form-group">
              <label>License Number</label>
              <input
                value={pdsLinked
                  ? (selectedEligibility ? selectedEligibility.license_number : license?.pds_license_number || '')
                  : formData.license_number}
                onChange={e => setFormData({ ...formData, license_number: e.target.value })}
                placeholder="e.g., PRC-12345"
                readOnly={pdsLinked}
              />
            </div>

            <div className="form-group">
              <label htmlFor="renewal-authority">Issuing Authority *</label>
              <select
                id="renewal-authority"
                value={formData.issuing_authority}
                onChange={e => setFormData({ ...formData, issuing_authority: e.target.value })}
                required
              >
                <option value="">— Select Issuing Authority —</option>
                {authorities.map(a => (
                  <option key={a.id} value={a.name}>
                    {a.abbreviation ? `${a.name} (${a.abbreviation})` : a.name}
                  </option>
                ))}
                {formData.issuing_authority && !authorities.some(a => a.name === formData.issuing_authority) && (
                  <option value={formData.issuing_authority}>{formData.issuing_authority} (inactive)</option>
                )}
              </select>
            </div>

            <div className="form-grid" style={{ gap: 12 }}>
              <div className="form-group">
                <label htmlFor="renewal-issue-date">Issue Date *</label>
                <input
                  id="renewal-issue-date"
                  type="date"
                  value={formData.issue_date}
                  onChange={e => setFormData({ ...formData, issue_date: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label htmlFor="renewal-expiry">Expiration Date</label>
                <input
                  id="renewal-expiry"
                  type="date"
                  value={expirationDate}
                  min={unchangedDates && expirationDate ? expirationDate : minimumLicenseExpiry(formData.issue_date)}
                  onChange={e => setFormData({ ...formData, expiration_date: e.target.value })}
                  readOnly={pdsLinked}
                />
                <small style={{ display: 'block', marginTop: 6, color: 'var(--text-muted)' }}>
                  Optional for non-expiring entries. New or changed expiry must be after today and the issue date.
                  {pdsLinked && ' Change validity in PDS.'}
                </small>
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="renewal-status">Status *</label>
              <select
                id="renewal-status"
                value={formData.status}
                onChange={e => setFormData({ ...formData, status: e.target.value })}
                required
              >
                <option value="">— Select Status —</option>
                {LICENSE_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="renewal-notes">Notes (optional)</label>
              <textarea
                id="renewal-notes"
                value={formData.notes}
                onChange={e => setFormData({ ...formData, notes: e.target.value })}
                rows="3"
                placeholder="Optional notes about this license"
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading || !choicesReady || loadingPds}>
              {loading ? 'Saving...' : license?.id != null ? 'Update License' : 'Save Renewal Details'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
