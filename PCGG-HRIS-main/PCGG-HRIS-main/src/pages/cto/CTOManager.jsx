import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import Pagination from '../../components/Pagination'

function getCTOStatusBadgeClass(status) {
  switch (status) {
    case 'Pending':  return 'badge badge-warning'
    case 'Approved': return 'badge badge-success'
    case 'Rejected': return 'badge badge-danger'
    default:         return 'badge badge-warning'
  }
}

function getCTOTypeBadgeClass(type) {
  switch (type) {
    case 'Earn': return 'badge badge-info'
    case 'Use':  return 'badge badge-default'
    default:     return 'badge badge-default'
  }
}

function formatDate(dateStr) {
  if (!dateStr) return '—'
  return dateStr.split('T')[0]
}

export default function CTOManager() {
  const { user, isHR, isSupervisor } = useAuth()
  const [balance, setBalance] = useState(null)
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [approveModal, setApproveModal] = useState(null) // { request, action: 'Approved'|'Rejected' }
  const { modal, showError, showConfirm } = useModal()
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage] = useState(15)

  const canApprove = isHR() || isSupervisor()

  useEffect(() => {
    loadData()
  }, [])

  const loadData = async () => {
    setLoading(true)
    try {
      const [bal, reqs] = await Promise.all([
        apiGet(`/cto/balance/${user.emp_id}`),
        apiGet('/cto/requests'),
      ])
      setBalance(bal)
      setRequests(reqs)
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
  const totalItems = requests.length
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedRequests = requests.slice(startIndex, endIndex)

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="cto-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>CTO Filing</h2>
          <p>Compensatory Time-Off balance and request management</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => setShowModal(true)}
        >
          + File CTO Request
        </button>
      </div>

      {/* Balance Card */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <div style={{ padding: 16, background: 'var(--info-bg)', borderRadius: 8 }}>
              <div style={{ fontSize: 12, color: 'var(--info)', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>
                CTO Balance
              </div>
              <div style={{ fontSize: 32, fontWeight: 700, color: 'var(--info)' }}>
                {balance ? parseFloat(balance.balance_hours).toFixed(2) : '0.00'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>hours available</div>
            </div>
            <div style={{ padding: 16, background: 'var(--bg-secondary)', borderRadius: 8 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>
                Last Updated
              </div>
              <div style={{ fontSize: 16, fontWeight: 600, marginTop: 8 }}>
                {balance ? formatDate(balance.updated_at) : '—'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {balance?.updated_at
                  ? new Date(balance.updated_at).toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' })
                  : ''}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Request History Table */}
      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>CTO ID</th>
                {isHR() && <th>Employee</th>}
                <th style={{ textAlign: 'center' }}>Type</th>
                <th style={{ textAlign: 'right' }}>Hours</th>
                <th>Date</th>
                <th>Reason</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th>Approver</th>
                {canApprove && <th style={{ textAlign: 'center' }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {paginatedRequests.map(req => (
                <tr key={req.id}>
                  <td>
                    <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{req.cto_id}</span>
                  </td>
                  {isHR() && (
                    <td>
                      <div style={{ fontWeight: 500 }}>
                        {req.employee_name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{req.emp_id}</div>
                    </td>
                  )}
                  <td style={{ textAlign: 'center' }}>
                    <span className={getCTOTypeBadgeClass(req.request_type)}>
                      {req.request_type}
                    </span>
                  </td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {req.request_type === 'Earn'
                      ? `+${parseFloat(req.hours_earned || 0).toFixed(2)}`
                      : `-${parseFloat(req.hours_to_use || 0).toFixed(2)}`}
                  </td>
                  <td style={{ fontSize: 13 }}>
                    {req.request_type === 'Earn'
                      ? formatDate(req.created_at)
                      : formatDate(req.request_date)}
                  </td>
                  <td style={{ maxWidth: 200, fontSize: 13, color: 'var(--text-muted)' }}>
                    {req.reason || '—'}
                    {req.overtime_reference && (
                      <div style={{ fontSize: 11, color: 'var(--info)' }}>
                        Ref: {req.overtime_reference}
                      </div>
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={getCTOStatusBadgeClass(req.status)}>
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
              {paginatedRequests.length === 0 && (
                <tr>
                  <td
                    colSpan={canApprove ? (isHR() ? 9 : 8) : (isHR() ? 8 : 7)}
                    style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}
                  >
                    No CTO requests found.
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
        <CTORequestModal
          empId={user.emp_id}
          balance={balance}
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

function CTORequestModal({ empId, balance, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    request_type: 'Earn',
    overtime_reference: '',
    hours_earned: '',
    hours_to_use: '',
    request_date: '',
    reason: '',
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const currentBalance = balance ? parseFloat(balance.balance_hours) : 0
  const isEarn = formData.request_type === 'Earn'
  const isUse = formData.request_type === 'Use'

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const payload = {
        emp_id: empId,
        request_type: formData.request_type,
        reason: formData.reason || null,
      }

      if (isEarn) {
        payload.overtime_reference = formData.overtime_reference || null
        payload.hours_earned = parseFloat(formData.hours_earned)
      } else {
        payload.hours_to_use = parseFloat(formData.hours_to_use)
        payload.request_date = formData.request_date
      }

      await apiPost('/cto/requests', payload)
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
          <h3>File CTO Request</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">

            {/* Current Balance Info */}
            <div style={{
              background: 'var(--info-bg)',
              border: '1px solid var(--info)',
              borderRadius: 6,
              padding: '10px 14px',
              marginBottom: 16,
              fontSize: 13
            }}>
              Current CTO Balance: <strong>{currentBalance.toFixed(2)} hours</strong>
            </div>

            <div className="form-group">
              <label>Request Type *</label>
              <select
                value={formData.request_type}
                onChange={e => setFormData({ ...formData, request_type: e.target.value })}
                required
              >
                <option value="Earn">Earn — Add hours from overtime</option>
                <option value="Use">Use — Use accumulated hours as time-off</option>
              </select>
            </div>

            {/* Earn-only fields */}
            {isEarn && (
              <>
                <div className="form-group">
                  <label>Overtime Reference</label>
                  <input
                    type="text"
                    value={formData.overtime_reference}
                    onChange={e => setFormData({ ...formData, overtime_reference: e.target.value })}
                    placeholder="e.g. OT00112345678"
                  />
                  <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Reference ID of the overtime request this CTO is earned from
                  </small>
                </div>
                <div className="form-group">
                  <label>Hours Earned *</label>
                  <input
                    type="number"
                    value={formData.hours_earned}
                    onChange={e => setFormData({ ...formData, hours_earned: e.target.value })}
                    min="0.01"
                    step="0.01"
                    placeholder="0.00"
                    required
                  />
                </div>
              </>
            )}

            {/* Use-only fields */}
            {isUse && (
              <>
                <div className="form-group">
                  <label>Hours to Use *</label>
                  <input
                    type="number"
                    value={formData.hours_to_use}
                    onChange={e => setFormData({ ...formData, hours_to_use: e.target.value })}
                    min="0.01"
                    step="0.01"
                    max={currentBalance}
                    placeholder="0.00"
                    required
                  />
                  <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Maximum: {currentBalance.toFixed(2)} hours
                  </small>
                </div>
                <div className="form-group">
                  <label>Request Date *</label>
                  <input
                    type="date"
                    value={formData.request_date}
                    onChange={e => setFormData({ ...formData, request_date: e.target.value })}
                    required
                  />
                </div>
              </>
            )}

            <div className="form-group">
              <label>Reason</label>
              <textarea
                value={formData.reason}
                onChange={e => setFormData({ ...formData, reason: e.target.value })}
                rows="3"
                placeholder="Optional reason or remarks"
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
      await apiPut(`/cto/requests/${request.id}/approve`, {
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

  const hoursLabel = request.request_type === 'Earn'
    ? `${parseFloat(request.hours_earned || 0).toFixed(2)} hours earned`
    : `${parseFloat(request.hours_to_use || 0).toFixed(2)} hours to use`

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{isApprove ? 'Approve' : 'Reject'} CTO Request</h3>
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
              <div><strong>CTO ID:</strong> {request.cto_id}</div>
              <div><strong>Type:</strong> {request.request_type}</div>
              <div><strong>Hours:</strong> {hoursLabel}</div>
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
