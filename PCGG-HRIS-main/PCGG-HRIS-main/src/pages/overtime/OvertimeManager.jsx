import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import Pagination from '../../components/Pagination'

function getStatusBadgeClass(status) {
  switch (status) {
    case 'Pending':  return 'badge badge-warning'
    case 'Approved': return 'badge badge-success'
    case 'Rejected': return 'badge badge-danger'
    default:         return 'badge badge-warning'
  }
}

function getCompensationBadgeClass(type) {
  switch (type) {
    case 'CTO': return 'badge badge-info'
    case 'Pay': return 'badge badge-default'
    default:    return 'badge badge-default'
  }
}

function formatDate(dateStr) {
  if (!dateStr) return '—'
  return dateStr.split('T')[0]
}

export default function OvertimeManager() {
  const { user, isHR, isSupervisor } = useAuth()
  const [overtimeList, setOvertimeList] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [approveModal, setApproveModal] = useState(null)   // { request, action: 'Approved'|'Rejected' }
  const [actualHoursModal, setActualHoursModal] = useState(null) // request
  const { modal, showError } = useModal()
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage] = useState(15)

  const canApprove = isHR() || isSupervisor()
  const showEmployeeCol = isHR() || isSupervisor()

  useEffect(() => {
    loadData()
  }, [])

  const loadData = async () => {
    setLoading(true)
    try {
      const data = await apiGet('/overtime')
      setOvertimeList(data)
    } catch (err) {
      showError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleApproveReject = (request, action) => {
    setApproveModal({ request, action })
  }

  // Pagination
  const totalItems = overtimeList.length
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedOvertimeList = overtimeList.slice(startIndex, endIndex)

  // Column count helper for empty-row colspan
  const colCount = () => {
    let count = 8 // base columns: id, date, planned, actual, comp type, status, approver, (actions if canApprove)
    if (showEmployeeCol) count += 1
    if (canApprove) count += 1
    return count
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="overtime-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Overtime Filing</h2>
          <p>File and track overtime requests</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => setShowModal(true)}
        >
          + File Overtime Request
        </button>
      </div>

      {/* Overtime History Table */}
      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Overtime ID</th>
                {showEmployeeCol && <th>Employee</th>}
                <th>Date</th>
                <th style={{ textAlign: 'right' }}>Planned Hrs</th>
                <th style={{ textAlign: 'right' }}>Actual Hrs</th>
                <th style={{ textAlign: 'center' }}>Compensation</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th>Approver</th>
                {canApprove && <th style={{ textAlign: 'center' }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {paginatedOvertimeList.map(req => (
                <tr key={req.id}>
                  <td>
                    <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{req.overtime_id}</span>
                  </td>
                  {showEmployeeCol && (
                    <td>
                      <div style={{ fontWeight: 500 }}>
                        {req.employee_name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{req.emp_id}</div>
                    </td>
                  )}
                  <td style={{ fontSize: 13 }}>{formatDate(req.overtime_date)}</td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontSize: 13 }}>
                    {req.planned_hours != null ? parseFloat(req.planned_hours).toFixed(2) : '—'}
                  </td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontSize: 13 }}>
                    {req.actual_hours != null ? (
                      parseFloat(req.actual_hours).toFixed(2)
                    ) : (
                      req.status === 'Approved' ? (
                        <button
                          className="btn btn-sm"
                          style={{ fontSize: 11 }}
                          onClick={() => setActualHoursModal(req)}
                        >
                          Record
                        </button>
                      ) : '—'
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={getCompensationBadgeClass(req.compensation_type)}>
                      {req.compensation_type || 'Pay'}
                    </span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={getStatusBadgeClass(req.status)}>
                      {req.status}
                    </span>
                  </td>
                  <td style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {req.approver_name || '—'}
                    {req.approved_date && (
                      <div style={{ fontSize: 11 }}>{formatDate(req.approved_date)}</div>
                    )}
                  </td>
                  {canApprove && (
                    <td style={{ textAlign: 'center' }}>
                      {req.status === 'Pending' && (
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
                          <button
                            className="btn btn-success btn-sm"
                            onClick={() => handleApproveReject(req, 'Approved')}
                          >
                            Approve
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => handleApproveReject(req, 'Rejected')}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {paginatedOvertimeList.length === 0 && (
                <tr>
                  <td
                    colSpan={colCount()}
                    style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}
                  >
                    No overtime requests found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={currentPage}
          totalItems={totalItems}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
        />
      </div>

      {showModal && (
        <OvertimeRequestModal
          empId={user.emp_id}
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            loadData()
            setShowModal(false)
          }}
        />
      )}

      {approveModal && (
        <ApproveModal
          request={approveModal.request}
          action={approveModal.action}
          onClose={() => setApproveModal(null)}
          onSuccess={() => {
            loadData()
            setApproveModal(null)
          }}
        />
      )}

      {actualHoursModal && (
        <ActualHoursModal
          request={actualHoursModal}
          onClose={() => setActualHoursModal(null)}
          onSuccess={() => {
            loadData()
            setActualHoursModal(null)
          }}
        />
      )}
    </>
  )
}

function OvertimeRequestModal({ empId, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    overtime_date: '',
    planned_hours: '',
    reason: '',
    work_description: '',
    compensation_type: 'Pay',
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const payload = {
        emp_id: empId,
        overtime_date: formData.overtime_date,
        planned_hours: parseFloat(formData.planned_hours),
        reason: formData.reason,
        work_description: formData.work_description || null,
        compensation_type: formData.compensation_type,
      }
      await apiPost('/overtime', payload)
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
      <div className="modal" style={{ maxWidth: 520 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>File Overtime Request</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">

            <div className="form-group">
              <label>Overtime Date *</label>
              <input
                type="date"
                value={formData.overtime_date}
                onChange={e => setFormData({ ...formData, overtime_date: e.target.value })}
                required
              />
            </div>

            <div className="form-group">
              <label>Planned Hours *</label>
              <input
                type="number"
                value={formData.planned_hours}
                onChange={e => setFormData({ ...formData, planned_hours: e.target.value })}
                min="0.01"
                step="0.01"
                placeholder="0.00"
                required
              />
            </div>

            <div className="form-group">
              <label>Compensation Type *</label>
              <select
                value={formData.compensation_type}
                onChange={e => setFormData({ ...formData, compensation_type: e.target.value })}
                required
              >
                <option value="Pay">Pay</option>
                <option value="CTO">CTO</option>
              </select>
            </div>

            <div className="form-group">
              <label>Reason *</label>
              <textarea
                value={formData.reason}
                onChange={e => setFormData({ ...formData, reason: e.target.value })}
                rows="3"
                placeholder="Why is overtime needed?"
                required
              />
            </div>

            <div className="form-group">
              <label>Work Description</label>
              <textarea
                value={formData.work_description}
                onChange={e => setFormData({ ...formData, work_description: e.target.value })}
                rows="3"
                placeholder="Describe the work to be done during overtime (optional)"
              />
            </div>

          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Submitting...' : 'Submit Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function ApproveModal({ request, action, onClose, onSuccess }) {
  const [remarks, setRemarks] = useState('')
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const isApprove = action === 'Approved'

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      await apiPut(`/overtime/${request.id}/approve`, {
        status: action,
        remarks: remarks || null,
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
      <div className="modal" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{isApprove ? 'Approve' : 'Reject'} Overtime Request</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div style={{
              background: 'var(--bg-secondary)',
              borderRadius: 6,
              padding: '10px 14px',
              marginBottom: 16,
              fontSize: 13
            }}>
              <div><strong>Overtime ID:</strong> {request.overtime_id}</div>
              <div><strong>Date:</strong> {formatDate(request.overtime_date)}</div>
              <div><strong>Planned Hours:</strong> {parseFloat(request.planned_hours).toFixed(2)}</div>
              <div><strong>Compensation:</strong> {request.compensation_type || 'Pay'}</div>
              {request.reason && <div><strong>Reason:</strong> {request.reason}</div>}
            </div>

            <div className="form-group">
              <label>Remarks {isApprove ? '(optional)' : ''}</label>
              <textarea
                value={remarks}
                onChange={e => setRemarks(e.target.value)}
                rows="3"
                placeholder={isApprove ? 'Optional remarks...' : 'Reason for rejection...'}
                required={!isApprove}
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className={`btn ${isApprove ? 'btn-success' : 'btn-danger'}`}
              disabled={loading}
            >
              {loading ? 'Processing...' : isApprove ? 'Approve' : 'Reject'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function ActualHoursModal({ request, onClose, onSuccess }) {
  const [actualHours, setActualHours] = useState('')
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      await apiPut(`/overtime/${request.id}/actual-hours`, {
        actual_hours: parseFloat(actualHours),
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
      <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Record Actual Hours</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div style={{
              background: 'var(--bg-secondary)',
              borderRadius: 6,
              padding: '10px 14px',
              marginBottom: 16,
              fontSize: 13
            }}>
              <div><strong>Overtime ID:</strong> {request.overtime_id}</div>
              <div><strong>Date:</strong> {formatDate(request.overtime_date)}</div>
              <div><strong>Planned Hours:</strong> {parseFloat(request.planned_hours).toFixed(2)}</div>
            </div>

            <div className="form-group">
              <label>Actual Hours *</label>
              <input
                type="number"
                value={actualHours}
                onChange={e => setActualHours(e.target.value)}
                min="0.01"
                step="0.01"
                placeholder="0.00"
                required
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : 'Save Actual Hours'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
