import { useState, useEffect, useRef } from 'react'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import MemoViewer from './MemoViewer'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import EmployeeTable from '../../components/EmployeeTable'
import useVisibleRefresh from '../../hooks/useVisibleRefresh'
import RequestEmployeeSelect from '../../components/RequestEmployeeSelect'
import TimePicker from '../../components/TimePicker'
import UploadProgress, { afterUploadSettles, useUploadProgress } from '../../components/UploadProgress'
import ProcessedRequestDetails from '../../components/ProcessedRequestDetails'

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
    // 'CTO' retained for badge coloring on historical records from before
    // CTO Filing was removed — new requests are always 'Pay'.
    case 'CTO': return 'badge badge-info'
    case 'Pay': return 'badge badge-default'
    default:    return 'badge badge-default'
  }
}

const MEMO_ACCEPT = '.pdf,.doc,.docx,.jpg,.jpeg,.png'
const MEMO_MAX_BYTES = 10 * 1024 * 1024
const MEMO_EXTENSIONS = ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png']

function memoProblem(file) {
  if (!file) return 'Attach the memo that supports this overtime request.'
  const extension = file.name.split('.').pop().toLowerCase()
  if (!MEMO_EXTENSIONS.includes(extension)) return 'The memo must be a PDF, DOC, DOCX, JPG or PNG file.'
  if (file.size > MEMO_MAX_BYTES) return 'The memo must be 10 MB or smaller.'
  return ''
}

function MemoLink({ request }) {
  const [open, setOpen] = useState(false)
  if (!request.memo) return <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No memo</span>
  return (
    <>
      <button type="button" className="btn btn-sm" style={{ fontSize: 11 }}
        aria-label={`View memo for ${request.overtime_id}`}
        onClick={() => setOpen(true)}>
        View memo
      </button>
      {open && <MemoViewer request={request} onClose={() => setOpen(false)} />}
    </>
  )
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
  const [refreshError, setRefreshError] = useState('')
  const requestSequence = useRef(0)
  const { modal, showError } = useModal()

  const canApprove = isHR()
  const showEmployeeCol = isHR() || isSupervisor()

  useEffect(() => {
    loadData()
  }, [])

  const loadData = async (background = false) => {
    const sequence = ++requestSequence.current
    if (!background) setLoading(true)
    try {
      const data = await apiGet('/overtime')
      if (sequence === requestSequence.current) {
        setOvertimeList(data)
        setRefreshError('')
      }
    } catch (err) {
      if (sequence === requestSequence.current) {
        if (background) setRefreshError('Automatic refresh failed. Retrying shortly.')
        else showError(err.message)
      }
    } finally {
      if (sequence === requestSequence.current) setLoading(false)
    }
  }

  useVisibleRefresh(() => loadData(true), 10000, ['overtime'], Boolean(refreshError))

  const handleApproveReject = (request, action) => {
    setApproveModal({ request, action })
  }

  // Column count helper for empty-row colspan
  const colCount = () => {
    let count = 9 // base columns: id, date, planned, actual, comp type, memo, status, approver, (actions if canApprove)
    if (showEmployeeCol) count += 1
    if (canApprove) count += 1
    return count
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      {refreshError && <p role="alert">{refreshError}</p>}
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
        <EmployeeTable rows={overtimeList} label="overtime requests" dateLabel="request filed" defaultSort="newest">
          {rows => (
          <table>
            <thead>
              <tr>
                <th>Overtime ID</th>
                {showEmployeeCol && <th>Employee</th>}
                <th>Date</th>
                <th style={{ textAlign: 'right' }}>Planned Hrs</th>
                <th style={{ textAlign: 'right' }}>Actual Hrs</th>
                <th style={{ textAlign: 'center' }}>Compensation</th>
                <th style={{ textAlign: 'center' }}>Memo</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th>Approver</th>
                {canApprove && <th style={{ textAlign: 'center' }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(req => (
                <tr key={req.id}>
                  <td>
                    <span style={{ fontSize: 13 }}>{req.overtime_id}</span>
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
                      canApprove && req.status === 'Approved' && !req.is_paid ? (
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
                    <MemoLink request={req} />
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={getStatusBadgeClass(req.status)}>
                      {req.status}
                    </span>
                    <div><ProcessedRequestDetails user={user} request={req} title="Overtime request"
                      reference={req.overtime_id} remarks={req.remarks} remarksLabel="Recorded remarks (request or decision)" fields={[
                        ['Overtime date', formatDate(req.overtime_date)],
                        ['Planned hours', req.planned_hours],
                        ['Actual hours', req.actual_hours],
                        ['Compensation type', req.compensation_type],
                        ['Reason', req.reason],
                        ['Work description', req.work_description],
                        ['Filed by', req.filed_by],
                      ]} /></div>
                  </td>
                  <td style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {req.approver_name || '—'}
                    {req.approved_date && (
                      <div style={{ fontSize: 11 }}>{formatDate(req.approved_date)}</div>
                    )}
                  </td>
                  {canApprove && (
                    <td style={{ textAlign: 'center' }}>
                      {req.can_review && (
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
              {rows.length === 0 && (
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
          )}
        </EmployeeTable>
      </div>

      {showModal && (
        <OvertimeRequestModal
          empId={user.emp_id}
          isSuper={user.role === 'Super Administrator'}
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
          unavailable={!overtimeList.some(item => item.id === approveModal.request.id && item.can_review)}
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

function OvertimeRequestModal({ empId, isSuper, onClose, onSuccess }) {
  const [targetEmpId, setTargetEmpId] = useState(empId)
  const [formData, setFormData] = useState({
    overtime_date: '',
    planned_duration: '',
    reason: '',
    work_description: '',
  })
  const [memoFile, setMemoFile] = useState(null)
  const [memoError, setMemoError] = useState('')
  const memoUpload = useUploadProgress()
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!formData.planned_duration) {
      showError('Planned hours are required — select hours and minutes.')
      return
    }
    const [hours, minutes] = formData.planned_duration.split(':').map(Number)
    const plannedHours = Number((hours + minutes / 60).toFixed(2))
    if (plannedHours <= 0) {
      showError('Planned hours must be greater than zero.')
      return
    }
    if (hours * 60 + minutes > 180) {
      showError('Planned hours cannot exceed 3 hours.')
      return
    }
    const problem = memoProblem(memoFile)
    if (problem) {
      setMemoError(problem)
      return
    }
    setLoading(true)
    try {
      const payload = new FormData()
      payload.append('emp_id', targetEmpId)
      payload.append('overtime_date', formData.overtime_date)
      payload.append('planned_hours', String(plannedHours))
      payload.append('reason', formData.reason)
      if (formData.work_description) payload.append('work_description', formData.work_description)
      // CTO Filing has been removed — overtime is always paid out in cash.
      payload.append('compensation_type', 'Pay')
      payload.append('memo', memoFile)
      await memoUpload.upload('/overtime', payload)
      await afterUploadSettles()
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
            {isSuper && <RequestEmployeeSelect value={targetEmpId} onChange={setTargetEmpId} showError={showError} />}

            <div className="form-group">
              <label>Overtime Date *</label>
              <input
                type="date"
                value={formData.overtime_date}
                onChange={e => setFormData({ ...formData, overtime_date: e.target.value })}
                required
              />
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                The employee must have an attendance record (time-in) on this date.
              </div>
            </div>

            <div className="form-group">
              <label>Planned Hours *</label>
              <TimePicker
                duration
                maxDurationHours={3}
                value={formData.planned_duration}
                onChange={v => setFormData({ ...formData, planned_duration: v })}
              />
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                Select a duration in hours and minutes, up to 3 hours.
              </div>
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

            <div className="form-group">
              <label htmlFor="overtime-memo">Supporting Memo *</label>
              <input
                id="overtime-memo"
                type="file"
                accept={MEMO_ACCEPT}
                aria-describedby="overtime-memo-help overtime-memo-error"
                aria-invalid={memoError ? 'true' : undefined}
                onChange={e => {
                  const file = e.target.files?.[0] || null
                  setMemoFile(file)
                  memoUpload.attach(file)
                  setMemoError(file ? memoProblem(file) : '')
                }}
              />
              {!memoError && <UploadProgress file={memoFile} status={memoUpload.status === 'idle' ? 'ready' : memoUpload.status}
                loaded={memoUpload.loaded} total={memoUpload.total || undefined} />}
              <div id="overtime-memo-help" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                Attach the memo that authorizes this overtime. PDF, DOC, DOCX, JPG or PNG, up to 10 MB.
              </div>
              <div id="overtime-memo-error" role="alert" style={{ fontSize: 12, color: 'var(--danger, #b00020)', marginTop: 4 }}>
                {memoError}
              </div>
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

function ApproveModal({ request, action, unavailable, onClose, onSuccess }) {
  const [remarks, setRemarks] = useState('')
  const [actualHours, setActualHours] = useState('')
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const isApprove = action === 'Approved'

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (unavailable) return
    setLoading(true)
    try {
      await apiPut(`/overtime/${request.id}/approve`, {
        status: action,
        remarks: remarks || null,
        ...(isApprove ? { actual_hours: Number(actualHours) } : {}),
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
            {unavailable && <p role="alert">This request is no longer available for review. Close this window to see the latest status.</p>}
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
              <div style={{ marginTop: 6 }}><strong>Memo:</strong> <MemoLink request={request} /></div>
            </div>

            {isApprove && <div className="form-group">
              <label htmlFor="approval-actual-hours">Actual Hours *</label>
              <input id="approval-actual-hours" type="number" min="0.01" max="99.99" step="0.01" required
                value={actualHours} onChange={e => setActualHours(e.target.value)} />
            </div>}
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
              disabled={loading || unavailable}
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
                max="99.99"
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
