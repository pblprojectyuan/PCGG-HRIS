import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'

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
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    loadLicenses()
  }, [filterStatus, filterExpiring])

  const loadLicenses = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterStatus) params.append('status', filterStatus)
      if (filterExpiring) params.append('expiring_soon', filterExpiring)
      const query = params.toString() ? `?${params.toString()}` : ''
      const data = await apiGet(`/licenses${query}`)
      setLicenses(data)
    } catch (err) {
      showError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = (id) => {
    showConfirm({
      title: 'Delete License Record',
      message: 'Are you sure you want to delete this license record?',
      confirmLabel: 'Delete',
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

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="license-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>License Renewals</h2>
          <p>Track employee professional licenses and certifications</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => { setEditingLicense(null); setShowModal(true) }}
        >
          + Add License
        </button>
      </div>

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
        <div className="table-wrapper">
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
              {licenses.map(lic => {
                const expiryStatus = lic.expiry_status || classifyExpiry(lic.expiration_date)
                const daysUntil = lic.days_until_expiry != null
                  ? lic.days_until_expiry
                  : lic.expiration_date
                    ? Math.ceil((new Date(lic.expiration_date) - new Date()) / (1000 * 60 * 60 * 24))
                    : null
                return (
                  <tr key={lic.id}>
                    <td>
                      <div style={{ fontWeight: 500, lineHeight: 1.4, fontSize: '13px' }}>
                        {lic.first_name} {lic.last_name}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                        {lic.department || '—'}
                      </div>
                    </td>
                    <td style={{ fontSize: '13px' }}>{lic.license_type}</td>
                    <td><code style={{ fontSize: 11 }}>{lic.license_number || '—'}</code></td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                      {lic.issuing_authority || '—'}
                    </td>
                    <td style={{ fontSize: 12 }}>{lic.issue_date ? lic.issue_date.split('T')[0] : '—'}</td>
                    <td style={{ fontSize: 12 }}>{lic.expiration_date ? lic.expiration_date.split('T')[0] : '—'}</td>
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
                        {lic.status}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => { setEditingLicense(lic); setShowModal(true) }}
                        >
                          Edit
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete(lic.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {licenses.length === 0 && (
                <tr>
                  <td colSpan="10" style={{ textAlign: 'center', padding: 'var(--space-xxl)', color: 'var(--text-muted)' }}>
                    No license records found. Add the first license to get started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <LicenseModal
          license={editingLicense}
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            loadLicenses()
            setShowModal(false)
          }}
        />
      )}
    </>
  )
}

function LicenseModal({ license, onClose, onSuccess }) {
  const [employees, setEmployees] = useState([])
  const [licenseTypes, setLicenseTypes] = useState([])
  const [authorities, setAuthorities] = useState([])
  const [formData, setFormData] = useState({
    emp_id:            license?.emp_id            || '',
    license_type:      license?.license_type      || '',
    license_number:    license?.license_number    || '',
    issuing_authority: license?.issuing_authority || '',
    issue_date:        license?.issue_date        ? license.issue_date.split('T')[0] : '',
    expiration_date:   license?.expiration_date   ? license.expiration_date.split('T')[0] : '',
    status:            license?.status            || 'Active',
    notes:             license?.notes             || ''
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  useEffect(() => {
    Promise.all([
      apiGet('/employees').catch(() => []),
      apiGet('/license-types?is_active=true').catch(() => []),
      apiGet('/issuing-authorities?is_active=true').catch(() => [])
    ]).then(([emps, types, auths]) => {
      setEmployees(emps || [])
      setLicenseTypes(types || [])
      setAuthorities(auths || [])
    })
  }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      if (license) {
        await apiPut(`/licenses/${license.id}`, formData)
      } else {
        await apiPost('/licenses', formData)
      }
      onSuccess()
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
          <h3>{license ? 'Edit License' : 'Add New License'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Employee *</label>
              <select
                value={formData.emp_id}
                onChange={e => setFormData({ ...formData, emp_id: e.target.value })}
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
              <label>License Type *</label>
              <select
                value={formData.license_type}
                onChange={e => setFormData({ ...formData, license_type: e.target.value })}
                required
              >
                <option value="">— Select License Type —</option>
                {licenseTypes.map(t => (
                  <option key={t.id} value={t.name}>{t.name}</option>
                ))}
                {/* Keep the saved value selectable even if it was since deactivated */}
                {formData.license_type && !licenseTypes.some(t => t.name === formData.license_type) && (
                  <option value={formData.license_type}>{formData.license_type} (inactive)</option>
                )}
              </select>
            </div>

            <div className="form-group">
              <label>License Number</label>
              <input
                value={formData.license_number}
                onChange={e => setFormData({ ...formData, license_number: e.target.value })}
                placeholder="e.g., PRC-12345"
              />
            </div>

            <div className="form-group">
              <label>Issuing Authority</label>
              <select
                value={formData.issuing_authority}
                onChange={e => setFormData({ ...formData, issuing_authority: e.target.value })}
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

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="form-group">
                <label>Issue Date</label>
                <input
                  type="date"
                  value={formData.issue_date}
                  onChange={e => setFormData({ ...formData, issue_date: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label>Expiration Date</label>
                <input
                  type="date"
                  value={formData.expiration_date}
                  onChange={e => setFormData({ ...formData, expiration_date: e.target.value })}
                />
              </div>
            </div>

            <div className="form-group">
              <label>Status *</label>
              <select
                value={formData.status}
                onChange={e => setFormData({ ...formData, status: e.target.value })}
                required
              >
                <option value="Active">Active</option>
                <option value="Expired">Expired</option>
                <option value="Suspended">Suspended</option>
                <option value="Revoked">Revoked</option>
              </select>
            </div>

            <div className="form-group">
              <label>Notes</label>
              <textarea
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
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : license ? 'Update License' : 'Create License'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
