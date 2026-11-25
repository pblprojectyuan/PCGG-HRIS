import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import {
  HOLIDAY_TYPES, SUSPENSION_TYPES, validateHolidayForm, validateSuspensionForm,
} from '../../modules/attendance/holiday-validation'

// Current year, the two years before it (history) and the two after (generated ahead).
const getYearOptions = () => {
  const current = new Date().getFullYear()
  return Array.from({ length: 5 }, (_, i) => current - 2 + i)
}

function YearSelect({ value, onChange }) {
  return (
    <select
      className="filter-select-compact"
      value={value}
      onChange={e => onChange(Number(e.target.value))}
      style={{ width: '100px' }}
      aria-label="Year"
    >
      {getYearOptions().map(y => <option key={y} value={y}>{y}</option>)}
    </select>
  )
}

export default function HolidayManager() {
  const [activeTab, setActiveTab] = useState('holidays')

  // Holidays state
  const [holidays, setHolidays] = useState([])
  const [filterYear, setFilterYear] = useState(new Date().getFullYear())
  const [filterType, setFilterType] = useState('')
  const [showHolidayModal, setShowHolidayModal] = useState(false)
  const [editingHoliday, setEditingHoliday] = useState(null)

  // Suspensions state
  const [suspensions, setSuspensions] = useState([])
  const [filterSuspYear, setFilterSuspYear] = useState(new Date().getFullYear())
  const [showSuspensionModal, setShowSuspensionModal] = useState(false)

  const [loading, setLoading] = useState(true)
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    if (activeTab === 'holidays') {
      loadHolidays()
    } else {
      loadSuspensions()
    }
  }, [activeTab, filterYear, filterType, filterSuspYear])

  const loadHolidays = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterYear) params.append('year', filterYear)
      if (filterType) params.append('type', filterType)
      const query = params.toString() ? `?${params.toString()}` : ''
      const data = await apiGet(`/holidays${query}`)
      setHolidays(Array.isArray(data) ? data : [])
    } catch (err) {
      showError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const loadSuspensions = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterSuspYear) params.append('year', filterSuspYear)
      const query = params.toString() ? `?${params.toString()}` : ''
      const data = await apiGet(`/holidays/suspensions${query}`)
      setSuspensions(Array.isArray(data) ? data : [])
    } catch (err) {
      showError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteHoliday = (id) => {
    showConfirm({
      title: 'Delete Holiday',
      message: 'Are you sure you want to delete this holiday?',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiPut(`/holidays/${id}/archive`)
          loadHolidays()
        } catch (err) {
          showError(err.message)
        }
      }
    })
  }

  const handleDeleteSuspension = (id) => {
    showConfirm({
      title: 'Delete Work Suspension',
      message: 'Are you sure you want to delete this work suspension?',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiPut(`/holidays/suspensions/${id}/archive`)
          loadSuspensions()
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
      <PageGuide pageId="holiday-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Holidays &amp; Work Suspensions</h2>
          <p>Manage official holidays and work suspension announcements</p>
        </div>
        {activeTab === 'holidays' ? (
          <button
            className="btn btn-primary"
            onClick={() => { setEditingHoliday(null); setShowHolidayModal(true) }}
          >
            + Add Holiday
          </button>
        ) : (
          <button
            className="btn btn-primary"
            onClick={() => setShowSuspensionModal(true)}
          >
            + Add Suspension
          </button>
        )}
      </div>

      {/* Tab Switcher */}
      <div className="tab-nav">
        <button
          className={`tab-nav-button${activeTab === 'holidays' ? ' active' : ''}`}
          onClick={() => setActiveTab('holidays')}
        >
          Holidays
        </button>
        <button
          className={`tab-nav-button${activeTab === 'suspensions' ? ' active' : ''}`}
          onClick={() => setActiveTab('suspensions')}
        >
          Work Suspensions
        </button>
      </div>

      {/* Holidays Tab */}
      {activeTab === 'holidays' && (
        <>
          <div className="alert alert-info" style={{ marginBottom: 16 }}>
            Philippine holidays for the current year and the next two years are generated automatically and
            only appear in their own year. Holidays that depend on a lunar calendar or a yearly proclamation
            (Eid'l Fitr, Eid'l Adha, Chinese New Year, special declarations) are not generated — add them
            here once they are proclaimed.
          </div>
          {/* Filter Bar */}
          <div className="card" style={{ marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottom: 'none' }}>
            <div className="card-body" style={{ paddingBottom: 'var(--space-xs)' }}>
              <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center' }}>
                <YearSelect value={filterYear} onChange={setFilterYear} />
                <select
                  className="filter-select-compact"
                  value={filterType}
                  onChange={e => setFilterType(e.target.value)}
                  style={{ width: '240px' }}
                >
                  <option value="">All Types</option>
                  <option value="Regular Holiday">Regular Holiday</option>
                  <option value="Special Non-Working Holiday">Special Non-Working Holiday</option>
                  <option value="Special Working Holiday">Special Working Holiday</option>
                  <option value="Local Holiday">Local Holiday</option>
                </select>
                {(filterType) && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => setFilterType('')}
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
                    <th style={{ width: '100px' }}>Date</th>
                    <th style={{ minWidth: '180px' }}>Holiday Name</th>
                    <th style={{ minWidth: '180px' }}>Type</th>
                    <th style={{ textAlign: 'center', width: '100px' }}>Scope</th>
                    <th style={{ textAlign: 'center', width: '130px' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {holidays.map(holiday => (
                    <tr key={holiday.id}>
                      <td style={{ fontSize: '12px' }}>{holiday.holiday_date ? holiday.holiday_date.split('T')[0] : '—'}</td>
                      <td style={{ fontWeight: 500, fontSize: '13px' }}>
                        {holiday.holiday_name}
                        {holiday.is_auto_generated && (
                          <span className="badge badge-default" style={{ fontSize: 10, padding: '1px 5px', marginLeft: 8 }} title="Generated automatically from the Philippine holiday calendar">Auto</span>
                        )}
                      </td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>{holiday.holiday_type}</td>
                      <td style={{ textAlign: 'center' }}>
                        <span className={`badge ${holiday.is_nationwide ? 'badge-success' : 'badge-default'}`} style={{ fontSize: 11, padding: '2px 6px' }}>
                          {holiday.is_nationwide ? 'Nationwide' : 'Local'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => { setEditingHoliday(holiday); setShowHolidayModal(true) }}
                          >
                            Edit
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDeleteHoliday(holiday.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {holidays.length === 0 && (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', padding: 'var(--space-xxl)', color: 'var(--text-muted)' }}>
                        No holidays found for {filterYear}{filterType ? ` (${filterType})` : ''}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Work Suspensions Tab */}
      {activeTab === 'suspensions' && (
        <>
          {/* Filter Bar */}
          <div className="card" style={{ marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottom: 'none' }}>
            <div className="card-body" style={{ paddingBottom: 'var(--space-xs)' }}>
              <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center' }}>
                <YearSelect value={filterSuspYear} onChange={setFilterSuspYear} />
              </div>
            </div>
          </div>

          <div className="card" style={{ borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th style={{ width: '100px' }}>Date</th>
                    <th style={{ minWidth: '140px' }}>Suspension Type</th>
                    <th style={{ minWidth: '200px' }}>Reason</th>
                    <th style={{ minWidth: '140px' }}>Affected Areas</th>
                    <th style={{ textAlign: 'center', width: '100px' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {suspensions.map(susp => (
                    <tr key={susp.id}>
                      <td style={{ fontSize: '12px' }}>{susp.suspension_date ? susp.suspension_date.split('T')[0] : '—'}</td>
                      <td style={{ fontWeight: 500, fontSize: '13px' }}>{susp.suspension_type}</td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>{susp.reason || '—'}</td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>{susp.affected_areas || '—'}</td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDeleteSuspension(susp.id)}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                  {suspensions.length === 0 && (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', padding: 'var(--space-xxl)', color: 'var(--text-muted)' }}>
                        No work suspensions found for the selected year. Add the first suspension to get started.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Holiday Modal */}
      {showHolidayModal && (
        <HolidayModal
          holiday={editingHoliday}
          year={filterYear}
          onClose={() => setShowHolidayModal(false)}
          onSuccess={() => {
            loadHolidays()
            setShowHolidayModal(false)
          }}
        />
      )}

      {/* Suspension Modal */}
      {showSuspensionModal && (
        <SuspensionModal
          year={filterSuspYear}
          onClose={() => setShowSuspensionModal(false)}
          onSuccess={() => {
            loadSuspensions()
            setShowSuspensionModal(false)
          }}
        />
      )}
    </>
  )
}

function HolidayModal({ holiday, year, onClose, onSuccess }) {
  // A holiday belongs to a single year: the date picker is limited to the year being viewed.
  const holidayYear = holiday?.holiday_date ? Number(holiday.holiday_date.slice(0, 4)) : year
  const [formData, setFormData] = useState({
    holiday_date:  holiday?.holiday_date  ? holiday.holiday_date.split('T')[0] : '',
    holiday_name:  holiday?.holiday_name  || '',
    holiday_type:  holiday?.holiday_type  || '',
    is_nationwide: holiday?.is_nationwide ?? true,
    description:   holiday?.description   || ''
  })
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState({})
  const { modal, showError } = useModal()

  const updateField = (field, value) => {
    setFormData(current => ({ ...current, [field]: value }))
    setErrors(current => ({ ...current, [field]: undefined }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const validation = validateHolidayForm(formData, holidayYear)
    setErrors(validation)
    if (Object.keys(validation).length) return
    setLoading(true)
    try {
      const payload = {
        ...formData,
        holiday_name: formData.holiday_name.trim(),
        description: formData.description.trim() || null,
      }
      if (holiday) {
        await apiPut(`/holidays/${holiday.id}`, payload)
      } else {
        await apiPost('/holidays', payload)
      }
      onSuccess()
    } catch (err) {
      const isDuplicate = err.message && (
        err.message.toLowerCase().includes('already exists') ||
        err.message.toLowerCase().includes('duplicate') ||
        err.message.toLowerCase().includes('unique')
      )
      if (isDuplicate) {
        showError(
          `A holiday already exists on ${formData.holiday_date}. Each date can only have one holiday. Please choose a different date or edit the existing holiday.`,
          'Duplicate Holiday Date'
        )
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
      <div className="modal calendar-modal holiday-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{holiday ? 'Edit Holiday' : 'Add New Holiday'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit} noValidate>
          <div className="modal-body">
            <div className="form-group">
              <label htmlFor="holiday-date">Holiday Date *</label>
              <input
                id="holiday-date"
                type="date"
                value={formData.holiday_date}
                min={`${holidayYear}-01-01`}
                max={`${holidayYear}-12-31`}
                onChange={e => updateField('holiday_date', e.target.value)}
                aria-invalid={!!errors.holiday_date}
                aria-describedby={errors.holiday_date ? 'holiday-date-error' : undefined}
                required
              />
              {errors.holiday_date && <p id="holiday-date-error" className="calendar-field-error" role="alert">{errors.holiday_date}</p>}
            </div>

            <div className="form-group">
              <label htmlFor="holiday-name">Holiday Name *</label>
              <input
                id="holiday-name"
                type="text"
                value={formData.holiday_name}
                onChange={e => updateField('holiday_name', e.target.value)}
                maxLength={200}
                aria-invalid={!!errors.holiday_name}
                aria-describedby={errors.holiday_name ? 'holiday-name-error' : undefined}
                placeholder="e.g., New Year's Day"
                required
              />
              {errors.holiday_name && <p id="holiday-name-error" className="calendar-field-error" role="alert">{errors.holiday_name}</p>}
            </div>

            <div className="form-group">
              <label htmlFor="holiday-type">Holiday Type *</label>
              <select
                id="holiday-type"
                value={formData.holiday_type}
                onChange={e => updateField('holiday_type', e.target.value)}
                aria-invalid={!!errors.holiday_type}
                aria-describedby={errors.holiday_type ? 'holiday-type-error' : undefined}
                required
              >
                <option value="">— Select Holiday Type —</option>
                {HOLIDAY_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
              </select>
              {errors.holiday_type && <p id="holiday-type-error" className="calendar-field-error" role="alert">{errors.holiday_type}</p>}
            </div>

            <div className="form-group">
              <label className="holiday-nationwide-label">
                <input
                  type="checkbox"
                  checked={formData.is_nationwide}
                  onChange={e => setFormData({ ...formData, is_nationwide: e.target.checked })}
                  aria-describedby="holiday-nationwide-help"
                />
                <span>Nationwide</span>
              </label>
              <small id="holiday-nationwide-help" className="holiday-nationwide-help">
                Uncheck if this holiday applies only to specific localities
              </small>
            </div>

            <div className="form-group">
              <label htmlFor="holiday-description">Description (optional)</label>
              <textarea
                id="holiday-description"
                value={formData.description}
                onChange={e => setFormData({ ...formData, description: e.target.value })}
                rows="3"
                placeholder="Optional description or notes about this holiday"
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : holiday ? 'Update Holiday' : 'Create Holiday'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function SuspensionModal({ year, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    suspension_date: '',
    suspension_type: '',
    reason:          '',
    affected_areas:  ''
  })
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState({})
  const { modal, showError } = useModal()

  const updateField = (field, value) => {
    setFormData(current => ({ ...current, [field]: value }))
    setErrors(current => ({ ...current, [field]: undefined }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const validation = validateSuspensionForm(formData, year)
    setErrors(validation)
    if (Object.keys(validation).length) return
    setLoading(true)
    try {
      await apiPost('/holidays/suspensions', {
        ...formData,
        reason: formData.reason.trim(),
        affected_areas: formData.affected_areas.trim(),
      })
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
      <div className="modal calendar-modal suspension-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Add Work Suspension</h3>
          <button className="close-btn" onClick={onClose} aria-label="Close work suspension form">×</button>
        </div>
        <form onSubmit={handleSubmit} noValidate>
          <div className="modal-body">
            <div className="form-group">
              <label htmlFor="suspension-date">Suspension Date *</label>
              <input
                id="suspension-date"
                type="date"
                value={formData.suspension_date}
                min={`${year}-01-01`}
                max={`${year}-12-31`}
                onChange={e => updateField('suspension_date', e.target.value)}
                aria-invalid={!!errors.suspension_date}
                aria-describedby={errors.suspension_date ? 'suspension-date-error' : undefined}
                required
              />
              {errors.suspension_date && <p id="suspension-date-error" className="calendar-field-error" role="alert">{errors.suspension_date}</p>}
            </div>

            <div className="form-group">
              <label htmlFor="suspension-type">Suspension Type *</label>
              <select
                id="suspension-type"
                value={formData.suspension_type}
                onChange={e => updateField('suspension_type', e.target.value)}
                aria-invalid={!!errors.suspension_type}
                aria-describedby={errors.suspension_type ? 'suspension-type-error' : undefined}
                required
              >
                <option value="">— Select Suspension Type —</option>
                {SUSPENSION_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
              </select>
              {errors.suspension_type && <p id="suspension-type-error" className="calendar-field-error" role="alert">{errors.suspension_type}</p>}
            </div>

            <div className="form-group">
              <label htmlFor="suspension-reason">Reason *</label>
              <textarea
                id="suspension-reason"
                value={formData.reason}
                onChange={e => updateField('reason', e.target.value)}
                rows="3"
                placeholder="Describe the reason for the work suspension"
                aria-invalid={!!errors.reason}
                aria-describedby={errors.reason ? 'suspension-reason-error' : undefined}
                required
              />
              {errors.reason && <p id="suspension-reason-error" className="calendar-field-error" role="alert">{errors.reason}</p>}
            </div>

            <div className="form-group">
              <label htmlFor="suspension-areas">Affected Areas *</label>
              <input
                id="suspension-areas"
                type="text"
                value={formData.affected_areas}
                onChange={e => updateField('affected_areas', e.target.value)}
                placeholder="e.g., Metro Manila, NCR, All offices"
                aria-invalid={!!errors.affected_areas}
                aria-describedby={errors.affected_areas ? 'suspension-areas-error' : undefined}
                required
              />
              {errors.affected_areas && <p id="suspension-areas-error" className="calendar-field-error" role="alert">{errors.affected_areas}</p>}
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : 'Create Suspension'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
