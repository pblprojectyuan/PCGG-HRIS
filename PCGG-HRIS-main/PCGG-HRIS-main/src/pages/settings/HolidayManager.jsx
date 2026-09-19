import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'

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
          await apiDelete(`/holidays/${id}`)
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
          await apiDelete(`/holidays/suspensions/${id}`)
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
          {/* Filter Bar */}
          <div className="card" style={{ marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottom: 'none' }}>
            <div className="card-body" style={{ paddingBottom: 'var(--space-xs)' }}>
              <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center' }}>
                <input
                  type="number"
                  className="filter-select-compact"
                  value={filterYear}
                  onChange={e => setFilterYear(e.target.value)}
                  min="2000"
                  max="2100"
                  style={{ width: '100px' }}
                  placeholder="Year"
                />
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
                      <td style={{ fontWeight: 500, fontSize: '13px' }}>{holiday.holiday_name}</td>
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
                        No holidays found for the selected filters. Add the first holiday to get started.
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
                <input
                  type="number"
                  className="filter-select-compact"
                  value={filterSuspYear}
                  onChange={e => setFilterSuspYear(e.target.value)}
                  min="2000"
                  max="2100"
                  style={{ width: '100px' }}
                  placeholder="Year"
                />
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

function HolidayModal({ holiday, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    holiday_date:  holiday?.holiday_date  ? holiday.holiday_date.split('T')[0] : '',
    holiday_name:  holiday?.holiday_name  || '',
    holiday_type:  holiday?.holiday_type  || 'Regular Holiday',
    is_nationwide: holiday?.is_nationwide ?? true,
    description:   holiday?.description   || ''
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      if (holiday) {
        await apiPut(`/holidays/${holiday.id}`, formData)
      } else {
        await apiPost('/holidays', formData)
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
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{holiday ? 'Edit Holiday' : 'Add New Holiday'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Holiday Date *</label>
              <input
                type="date"
                value={formData.holiday_date}
                onChange={e => setFormData({ ...formData, holiday_date: e.target.value })}
                required
              />
            </div>

            <div className="form-group">
              <label>Holiday Name *</label>
              <input
                type="text"
                value={formData.holiday_name}
                onChange={e => setFormData({ ...formData, holiday_name: e.target.value })}
                placeholder="e.g., New Year's Day"
                required
              />
            </div>

            <div className="form-group">
              <label>Holiday Type *</label>
              <select
                value={formData.holiday_type}
                onChange={e => setFormData({ ...formData, holiday_type: e.target.value })}
                required
              >
                <option value="Regular Holiday">Regular Holiday</option>
                <option value="Special Non-Working Holiday">Special Non-Working Holiday</option>
                <option value="Special Working Holiday">Special Working Holiday</option>
                <option value="Local Holiday">Local Holiday</option>
              </select>
            </div>

            <div className="form-group">
              <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={formData.is_nationwide}
                  onChange={e => setFormData({ ...formData, is_nationwide: e.target.checked })}
                  style={{ marginRight: 8 }}
                />
                <span>Nationwide</span>
              </label>
              <small style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 24 }}>
                Uncheck if this holiday applies only to specific localities
              </small>
            </div>

            <div className="form-group">
              <label>Description</label>
              <textarea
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

function SuspensionModal({ onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    suspension_date: '',
    suspension_type: 'Weather',
    reason:          '',
    affected_areas:  ''
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      await apiPost('/holidays/suspensions', formData)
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
          <h3>Add Work Suspension</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Suspension Date *</label>
              <input
                type="date"
                value={formData.suspension_date}
                onChange={e => setFormData({ ...formData, suspension_date: e.target.value })}
                required
              />
            </div>

            <div className="form-group">
              <label>Suspension Type *</label>
              <select
                value={formData.suspension_type}
                onChange={e => setFormData({ ...formData, suspension_type: e.target.value })}
                required
              >
                <option value="Weather">Weather</option>
                <option value="Emergency">Emergency</option>
                <option value="Government Order">Government Order</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div className="form-group">
              <label>Reason</label>
              <textarea
                value={formData.reason}
                onChange={e => setFormData({ ...formData, reason: e.target.value })}
                rows="3"
                placeholder="Describe the reason for the work suspension"
              />
            </div>

            <div className="form-group">
              <label>Affected Areas</label>
              <input
                type="text"
                value={formData.affected_areas}
                onChange={e => setFormData({ ...formData, affected_areas: e.target.value })}
                placeholder="e.g., Metro Manila, NCR, All offices"
              />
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
