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

function getChangeTypeBadgeClass(type) {
  switch (type) {
    case 'Temporary': return 'badge badge-info'
    case 'Permanent': return 'badge badge-default'
    default:          return 'badge badge-default'
  }
}

function formatDate(dateStr) {
  if (!dateStr) return '—'
  return dateStr.split('T')[0]
}

export default function ShiftChangeRequest() {
  const { user, isHR, isSupervisor } = useAuth()
  const [shiftChanges, setShiftChanges] = useState([])
  const [shiftTemplates, setShiftTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [approveModal, setApproveModal] = useState(null) // { request, action: 'Approved'|'Rejected' }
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
      const [templates, changes] = await Promise.all([
        apiGet('/shifts/templates'),
        apiGet('/shift-changes'),
      ])
      setShiftTemplates(templates)
      setShiftChanges(changes)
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
  const totalItems = shiftChanges.length
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedShiftChanges = shiftChanges.slice(startIndex, endIndex)

  const colCount = () => {
    let count = 7 // base: request_id, current shift, requested shift, change_type, effective_date, end_date, status, approver
    if (showEmployeeCol) count += 1
    if (canApprove) count += 1
    count += 1 // approver column always present
    return count
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="shift-change-request" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Shift Change Requests</h2>
          <p>Request and manage shift change applications</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => setShowModal(true)}
        >
          + Request Shift Change
        </button>
      </div>

      {/* Shift Change History Table */}
      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Request ID</th>
                {showEmployeeCol && <th>Employee</th>}
                <th>Current Shift</th>
                <th>Requested Shift</th>
                <th style={{ textAlign: 'center' }}>Change Type</th>
                <th>Effective Date</th>
                <th>End Date</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th>Approver</th>
                {canApprove && <th style={{ textAlign: 'center' }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {paginatedShiftChanges.map(req => (
                <tr key={req.id}>
                  <td>
                    <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{req.request_id}</span>
                  </td>
                  {showEmployeeCol && (
                    <td>
                      <div style={{ fontWeight: 500 }}>
                        {req.employee_name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{req.emp_id}</div>
                    </td>
                  )}
                  <td style={{ fontSize: 13 }}>{req.current_shift_name || '—'}</td>
                  <td style={{ fontSize: 13 }}>{req.requested_shift_name || '—'}</td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={getChangeTypeBadgeClass(req.change_type)}>
                      {req.change_type}
                    </span>
                  </td>
                  <td style={{ fontSize: 13 }}>{formatDate(req.effective_date)}</td>
                  <td style={{ fontSize: 13 }}>{formatDate(req.end_date)}</td>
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
              {paginatedShiftChanges.length === 0 && (
                <tr>
                  <td
                    colSpan={colCount()}
                    style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}
                  >
                    No shift change requests found.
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
        <ShiftChangeModal
          empId={user.emp_id}
          shiftTemplates={shiftTemplates}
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
    </>
  )
}

function ShiftChangeModal({ empId, shiftTemplates, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    current_shift_id: '',
    requested_shift_id: '',
    change_type: 'Temporary',
    effective_date: '',
    end_date: '',
    reason: '',
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const isTemporary = formData.change_type === 'Temporary'

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const payload = {
        emp_id: empId,
        current_shift_id: parseInt(formData.current_shift_id),
        requested_shift_id: parseInt(formData.requested_shift_id),
        change_type: formData.change_type,
        effective_date: formData.effective_date,
        end_date: isTemporary ? formData.end_date : null,
        reason: formData.reason,
      }
      await apiPost('/shift-changes', payload)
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
          <h3>Request Shift Change</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">

            <div className="form-group">
              <label>Current Shift *</label>
              <select
                value={formData.current_shift_id}
                onChange={e => setFormData({ ...formData, current_shift_id: e.target.value })}
                required
              >
                <option value="">— Select current shift —</option>
                {shiftTemplates.map(t => (
                  <option key={t.id} value={t.id}>{t.shift_name}</option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label>Requested Shift *</label>
              <select
                value={formData.requested_shift_id}
                onChange={e => setFormData({ ...formData, requested_shift_id: e.target.value })}
                required
              >
                <option value="">— Select requested shift —</option>
                {shiftTemplates.map(t => (
                  <option key={t.id} value={t.id}>{t.shift_name}</option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label>Change Type *</label>
              <select
                value={formData.change_type}
                onChange={e => setFormData({ ...formData, change_type: e.target.value, end_date: '' })}
                required
              >
                <option value="Temporary">Temporary</option>
                <option value="Permanent">Permanent</option>
              </select>
            </div>

            <div className="form-group">
              <label>Effective Date *</label>
              <input
                type="date"
                value={formData.effective_date}
                onChange={e => setFormData({ ...formData, effective_date: e.target.value })}
                required
              />
            </div>

            {isTemporary && (
              <div className="form-group">
                <label>End Date *</label>
                <input
                  type="date"
                  value={formData.end_date}
                  onChange={e => setFormData({ ...formData, end_date: e.target.value })}
                  min={formData.effective_date || undefined}
                  required
                />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Required for temporary shift changes
                </small>
              </div>
            )}

            <div className="form-group">
              <label>Reason *</label>
              <textarea
                value={formData.reason}
                onChange={e => setFormData({ ...formData, reason: e.target.value })}
                rows="3"
                placeholder="Why are you requesting a shift change?"
                required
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
      await apiPut(`/shift-changes/${request.id}/approve`, {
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
          <h3>{isApprove ? 'Approve' : 'Reject'} Shift Change Request</h3>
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
              <div><strong>Request ID:</strong> {request.request_id}</div>
              <div><strong>Current Shift:</strong> {request.current_shift_name || '—'}</div>
              <div><strong>Requested Shift:</strong> {request.requested_shift_name || '—'}</div>
              <div><strong>Change Type:</strong> {request.change_type}</div>
              <div><strong>Effective Date:</strong> {formatDate(request.effective_date)}</div>
              {request.end_date && (
                <div><strong>End Date:</strong> {formatDate(request.end_date)}</div>
              )}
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
