import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import Pagination from '../../components/Pagination'
import TimePicker from '../../components/TimePicker'

function getStatusBadgeClass(status) {
  switch (status) {
    case 'Pending':  return 'badge badge-warning'
    case 'Approved': return 'badge badge-success'
    case 'Rejected': return 'badge badge-danger'
    default:         return 'badge badge-warning'
  }
}

function formatDate(dateStr) {
  if (!dateStr) return '—'
  return dateStr.split('T')[0]
}

// Local (not UTC) "YYYY-MM-DD" so the comparison matches what the user sees.
function toDateInputValue(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function formatTime(timeStr) {
  if (!timeStr) return '—'
  // Handle both "HH:MM:SS" and "HH:MM" formats — display as 12-hour time
  const [h, m] = timeStr.substring(0, 5).split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return timeStr.substring(0, 5)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

export default function PassSlipManager() {
  const { user, isHR, isSupervisor } = useAuth()
  const [passSlips, setPassSlips] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [approveModal, setApproveModal] = useState(null) // { slip, action: 'Approved'|'Rejected' }
  const { modal, showError } = useModal()
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage] = useState(20)

  const canApprove = isHR() || isSupervisor()

  useEffect(() => {
    loadData()
  }, [])

  const loadData = async () => {
    setLoading(true)
    try {
      const slips = await apiGet('/pass-slips')
      setPassSlips(slips)
    } catch (err) {
      showError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleApproveReject = (slip, action) => {
    setApproveModal({ slip, action })
  }

  // Pagination
  const totalItems = passSlips.length
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedPassSlips = passSlips.slice(startIndex, endIndex)

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="pass-slip-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>O.B. Slips</h2>
          <p>File and track O.B. slips for official or personal business during work hours</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => setShowModal(true)}
        >
          + File O.B. Slip
        </button>
      </div>

      {/* O.B. Slip History Table */}
      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>O.B. Slip ID</th>
                {(isHR() || isSupervisor()) && <th>Employee</th>}
                <th>Date</th>
                <th>Time Out</th>
                <th>Time In</th>
                <th>Destination</th>
                <th>Purpose</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th>Approver</th>
                {canApprove && <th style={{ textAlign: 'center' }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {paginatedPassSlips.map(slip => (
                <tr key={slip.id}>
                  <td>
                    <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{slip.pass_slip_id}</span>
                  </td>
                  {(isHR() || isSupervisor()) && (
                    <td>
                      <div style={{ fontWeight: 500 }}>
                        {slip.employee_name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{slip.emp_id}</div>
                    </td>
                  )}
                  <td style={{ fontSize: 13 }}>{formatDate(slip.date)}</td>
                  <td style={{ fontSize: 13 }}>{formatTime(slip.time_out)}</td>
                  <td style={{ fontSize: 13 }}>{formatTime(slip.time_in)}</td>
                  <td style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {slip.destination || '—'}
                  </td>
                  <td style={{ maxWidth: 200, fontSize: 13, color: 'var(--text-muted)' }}>
                    {slip.purpose}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={getStatusBadgeClass(slip.status)}>
                      {slip.status}
                    </span>
                  </td>
                  <td style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {slip.approver_name || '—'}
                    {slip.approved_date && (
                      <div style={{ fontSize: 11 }}>{formatDate(slip.approved_date)}</div>
                    )}
                  </td>
                  {canApprove && (
                    <td style={{ textAlign: 'center' }}>
                      {slip.status === 'Pending' && (
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
                          <button
                            className="btn btn-success btn-sm"
                            onClick={() => handleApproveReject(slip, 'Approved')}
                          >
                            Approve
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => handleApproveReject(slip, 'Rejected')}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {paginatedPassSlips.length === 0 && (
                <tr>
                  <td
                    colSpan={canApprove ? ((isHR() || isSupervisor()) ? 10 : 9) : ((isHR() || isSupervisor()) ? 9 : 8)}
                    style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}
                  >
                    No O.B. slips found.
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
        <PassSlipModal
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
          slip={approveModal.slip}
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

function PassSlipModal({ empId, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    date: '',
    time_out: '',
    time_in: '',
    destination: '',
    purpose: '',
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const today = toDateInputValue(new Date())

  const validate = () => {
    // The time pickers are custom controls, so the browser's "required"
    // check does not cover them — an incomplete time reads as empty here.
    if (!formData.time_out) {
      return 'Time Out is required — pick the hour, minute and AM/PM.'
    }
    if (!formData.time_in) {
      return 'Time In is required — pick the hour, minute and AM/PM.'
    }
    if (formData.date < today) {
      return 'Date cannot be in the past — file O.B. slips for today or a future date.'
    }
    if (formData.time_in <= formData.time_out) {
      return 'Time In must be later than Time Out.'
    }
    return null
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const error = validate()
    if (error) {
      showError(error)
      return
    }
    setLoading(true)
    try {
      const payload = {
        emp_id: empId,
        date: formData.date,
        time_out: formData.time_out,
        time_in: formData.time_in,
        destination: formData.destination || null,
        purpose: formData.purpose,
      }
      await apiPost('/pass-slips', payload)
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
          <h3>File O.B. Slip</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">

            <div className="form-group">
              <label>Date *</label>
              <input
                type="date"
                value={formData.date}
                min={today}
                onChange={e => setFormData({ ...formData, date: e.target.value })}
                required
              />
            </div>

            <div className="form-group">
              <label>Time Out *</label>
              <TimePicker
                value={formData.time_out}
                onChange={v => setFormData({ ...formData, time_out: v })}
              />
            </div>

            <div className="form-group">
              <label>Time In *</label>
              <TimePicker
                value={formData.time_in}
                onChange={v => setFormData({ ...formData, time_in: v })}
              />
            </div>

            <div className="form-group">
              <label>Destination</label>
              <input
                type="text"
                value={formData.destination}
                onChange={e => setFormData({ ...formData, destination: e.target.value })}
                placeholder="Where are you going?"
              />
            </div>

            <div className="form-group">
              <label>Purpose *</label>
              <textarea
                value={formData.purpose}
                onChange={e => setFormData({ ...formData, purpose: e.target.value })}
                rows="3"
                placeholder="Describe the reason for leaving the office..."
                required
              />
            </div>

          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Submitting...' : 'Submit O.B. Slip'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function ApproveModal({ slip, action, onClose, onSuccess }) {
  const [remarks, setRemarks] = useState('')
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const isApprove = action === 'Approved'

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      await apiPut(`/pass-slips/${slip.id}/approve`, {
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
          <h3>{isApprove ? 'Approve' : 'Reject'} O.B. Slip</h3>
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
              <div><strong>O.B. Slip ID:</strong> {slip.pass_slip_id}</div>
              <div><strong>Date:</strong> {formatDate(slip.date)}</div>
              <div><strong>Time Out:</strong> {formatTime(slip.time_out)}</div>
              {slip.destination && <div><strong>Destination:</strong> {slip.destination}</div>}
              <div><strong>Purpose:</strong> {slip.purpose}</div>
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
