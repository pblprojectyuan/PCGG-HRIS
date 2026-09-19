import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, API_BASE } from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'

const FIELD_OPTIONS = [
  { value: 'time_in', label: 'Time In' },
  { value: 'time_out', label: 'Time Out' },
  { value: 'status', label: 'Status' },
]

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

function getFieldLabel(fieldValue) {
  const found = FIELD_OPTIONS.find(f => f.value === fieldValue)
  return found ? found.label : fieldValue
}

export default function DTRCorrection() {
  const { user, isHR, isSupervisor } = useAuth()
  const [corrections, setCorrections] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [approveModal, setApproveModal] = useState(null) // { correction, action }
  const { modal, showError } = useModal()

  const canApprove = isHR() || isSupervisor()
  const showEmployeeCol = isHR() || isSupervisor()

  useEffect(() => {
    loadData()
  }, [])

  const loadData = async () => {
    setLoading(true)
    try {
      const data = await apiGet('/dtr-corrections')
      setCorrections(data)
    } catch (err) {
      showError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleApproveReject = (correction, action) => {
    setApproveModal({ correction, action })
  }

  const colCount = () => {
    let count = 8 // correction_id, date, field, current, corrected, reason, doc, status
    if (showEmployeeCol) count += 1
    if (canApprove) count += 1
    count += 1 // approver column
    return count
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="dtr-correction" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>DTR Correction Requests</h2>
          <p>Request and manage Daily Time Record corrections</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => setShowModal(true)}
        >
          + File DTR Correction
        </button>
      </div>

      {/* Correction History Table */}
      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Correction ID</th>
                {showEmployeeCol && <th>Employee</th>}
                <th>Correction Date</th>
                <th>Field</th>
                <th>Current Value</th>
                <th>Corrected Value</th>
                <th>Reason</th>
                <th style={{ textAlign: 'center' }}>Doc</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th>Approver</th>
                {canApprove && <th style={{ textAlign: 'center' }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {corrections.map(corr => (
                <tr key={corr.id}>
                  <td>
                    <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{corr.correction_id}</span>
                  </td>
                  {showEmployeeCol && (
                    <td>
                      <div style={{ fontWeight: 500 }}>{corr.employee_name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{corr.emp_id}</div>
                    </td>
                  )}
                  <td style={{ fontSize: 13 }}>{formatDate(corr.correction_date)}</td>
                  <td style={{ fontSize: 13 }}>{getFieldLabel(corr.field_to_correct)}</td>
                  <td style={{ fontSize: 13, color: 'var(--text-muted)' }}>{corr.current_value || '—'}</td>
                  <td style={{ fontSize: 13, fontWeight: 500 }}>{corr.corrected_value}</td>
                  <td style={{ fontSize: 13, maxWidth: 200 }}>
                    <span title={corr.reason}>
                      {corr.reason && corr.reason.length > 60
                        ? corr.reason.substring(0, 60) + '…'
                        : corr.reason}
                    </span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    {corr.supporting_document ? (
                      <button
                        className="btn btn-sm"
                        style={{ fontSize: 18, padding: '2px 6px', background: 'none', border: 'none', cursor: 'pointer' }}
                        title={`View: ${corr.supporting_document}`}
                        onClick={() => {
                          const token = sessionStorage.getItem('hris_token')
                          fetch(`${API_BASE}/dtr-corrections/${corr.id}/document`, {
                            headers: { Authorization: `Bearer ${token}` }
                          })
                            .then(r => r.blob())
                            .then(blob => {
                              const url = URL.createObjectURL(blob)
                              window.open(url, '_blank')
                            })
                            .catch(() => alert('Could not load document.'))
                        }}
                      >
                        📎
                      </button>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>—</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={getStatusBadgeClass(corr.status)}>
                      {corr.status}
                    </span>
                  </td>
                  <td style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {corr.approver_name || '—'}
                    {corr.approved_date && (
                      <div style={{ fontSize: 11 }}>{formatDate(corr.approved_date)}</div>
                    )}
                  </td>
                  {canApprove && (
                    <td style={{ textAlign: 'center' }}>
                      {corr.status === 'Pending' && (
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
                          <button
                            className="btn btn-success btn-sm"
                            onClick={() => handleApproveReject(corr, 'Approved')}
                          >
                            Approve
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => handleApproveReject(corr, 'Rejected')}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {corrections.length === 0 && (
                <tr>
                  <td
                    colSpan={colCount()}
                    style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}
                  >
                    No DTR correction requests found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <DTRCorrectionModal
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
          correction={approveModal.correction}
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

function DTRCorrectionModal({ empId, onClose, onSuccess }) {
  const [selectedDate, setSelectedDate] = useState('')
  const [attendanceRecord, setAttendanceRecord] = useState(null) // { id, date, time_in, time_out, status }
  const [lookingUp, setLookingUp] = useState(false)
  const [formData, setFormData] = useState({
    field_to_correct: '',
    corrected_value: '',
    reason: '',
  })
  const [selectedFile, setSelectedFile] = useState(null)
  const [uploadedFilename, setUploadedFilename] = useState(null)
  const [loading, setLoading] = useState(false)
  const [uploadLoading, setUploadLoading] = useState(false)
  const { modal, showError } = useModal()

  // When the date changes, look up the attendance record for that date
  const handleDateChange = async (date) => {
    setSelectedDate(date)
    setAttendanceRecord(null)
    setFormData(f => ({ ...f, field_to_correct: '', corrected_value: '' }))
    if (!date) return
    setLookingUp(true)
    try {
      const records = await apiGet(`/attendance?emp_id=${empId}&date=${date}`)
      if (records && records.length > 0) {
        setAttendanceRecord(records[0])
      } else {
        setAttendanceRecord(null)
      }
    } catch (err) {
      // No record found is fine — user will see the "no record" message
    } finally {
      setLookingUp(false)
    }
  }

  // When field_to_correct changes, auto-fill current_value from the attendance record
  const currentValue = attendanceRecord && formData.field_to_correct
    ? (attendanceRecord[formData.field_to_correct] ?? '')
    : ''

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!attendanceRecord) {
      showError('No attendance record found for the selected date.')
      return
    }
    setLoading(true)
    try {
      const payload = {
        emp_id: empId,
        attendance_id: attendanceRecord.id,
        correction_date: selectedDate,
        field_to_correct: formData.field_to_correct,
        current_value: currentValue || null,
        corrected_value: formData.corrected_value,
        reason: formData.reason,
      }
      const result = await apiPost('/dtr-corrections', payload)

      // If a file was selected, upload it now
      if (selectedFile && result.id) {
        await handleFileUpload(result.id)
      } else {
        onSuccess()
      }
    } catch (err) {
      showError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleFileUpload = async (correctionDbId) => {
    if (!selectedFile) return
    setUploadLoading(true)
    try {
      const formDataUpload = new FormData()
      formDataUpload.append('file', selectedFile)

      const token = sessionStorage.getItem('hris_token')
      const response = await fetch(
        `${API_BASE}/dtr-corrections/${correctionDbId}/upload`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formDataUpload,
        }
      )

      if (!response.ok) {
        const errData = await response.json()
        throw new Error(errData.error || 'File upload failed.')
      }

      const data = await response.json()
      setUploadedFilename(data.filename)
      onSuccess()
    } catch (err) {
      showError(`Correction filed but file upload failed: ${err.message}`)
      onSuccess() // Still close and refresh even if upload fails
    } finally {
      setUploadLoading(false)
    }
  }

  const handleFileChange = (e) => {
    const file = e.target.files[0]
    if (!file) return

    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png']
    if (!allowedTypes.includes(file.type)) {
      showError('Invalid file type. Only PDF, JPG, and PNG are allowed.')
      e.target.value = ''
      return
    }

    const maxSize = 5 * 1024 * 1024 // 5 MB
    if (file.size > maxSize) {
      showError('File size must not exceed 5 MB.')
      e.target.value = ''
      return
    }

    setSelectedFile(file)
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" style={{ maxWidth: 540 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>File DTR Correction</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">

            {/* Step 1: Pick a date to look up the attendance record */}
            <div className="form-group">
              <label>Date to Correct *</label>
              <input
                type="date"
                value={selectedDate}
                onChange={e => handleDateChange(e.target.value)}
                required
              />
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Select the date of the attendance record you want to correct
              </small>
            </div>

            {/* Lookup result */}
            {lookingUp && (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>
                Looking up attendance record...
              </div>
            )}

            {selectedDate && !lookingUp && !attendanceRecord && (
              <div style={{
                background: 'var(--warning-bg, #fffbeb)',
                border: '1px solid var(--warning, #f59e0b)',
                borderRadius: 6,
                padding: '10px 14px',
                marginBottom: 16,
                fontSize: 13,
                color: 'var(--warning-text, #92400e)',
              }}>
                ⚠️ No attendance record found for {selectedDate}. You can only correct existing records.
              </div>
            )}

            {attendanceRecord && (
              <div style={{
                background: 'var(--success-bg, #f0fdf4)',
                border: '1px solid var(--success, #22c55e)',
                borderRadius: 6,
                padding: '10px 14px',
                marginBottom: 16,
                fontSize: 13,
              }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>✅ Attendance Record Found</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                  <div><strong>Date:</strong> {attendanceRecord.date?.split('T')[0]}</div>
                  <div><strong>Status:</strong> {attendanceRecord.status || '—'}</div>
                  <div><strong>Time In:</strong> {attendanceRecord.time_in ? String(attendanceRecord.time_in).substring(0, 5) : '—'}</div>
                  <div><strong>Time Out:</strong> {attendanceRecord.time_out ? String(attendanceRecord.time_out).substring(0, 5) : '—'}</div>                </div>
              </div>
            )}

            {/* Step 2: Select what to correct (only shown after record is found) */}
            {attendanceRecord && (
              <>
                <div className="form-group">
                  <label>Field to Correct *</label>
                  <select
                    value={formData.field_to_correct}
                    onChange={e => setFormData({ ...formData, field_to_correct: e.target.value, corrected_value: '' })}
                    required
                  >
                    <option value="">— Select field —</option>
                    {FIELD_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {formData.field_to_correct && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div className="form-group">
                      <label>Current Value</label>
                      <input
                        type="text"
                        value={currentValue ? String(currentValue).substring(0, 5) : '—'}
                        readOnly
                        style={{ background: 'var(--bg-secondary)', color: 'var(--text-muted)', cursor: 'not-allowed' }}
                      />
                      <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>Auto-filled from record</small>
                    </div>

                    <div className="form-group">
                      <label>Corrected Value *</label>
                      <input
                        type="text"
                        value={formData.corrected_value}
                        onChange={e => setFormData({ ...formData, corrected_value: e.target.value })}
                        placeholder={formData.field_to_correct === 'status' ? 'e.g. Present' : 'e.g. 08:00'}
                        required
                      />
                    </div>
                  </div>
                )}

                <div className="form-group">
                  <label>Reason *</label>
                  <textarea
                    value={formData.reason}
                    onChange={e => setFormData({ ...formData, reason: e.target.value })}
                    rows="3"
                    placeholder="Explain why this correction is needed..."
                    required
                  />
                </div>

                <div className="form-group">
                  <label>Supporting Document</label>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    onChange={handleFileChange}
                  />
                  {selectedFile && (
                    <small style={{ fontSize: 11, color: 'var(--text-success, green)' }}>
                      Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                    </small>
                  )}
                  {uploadedFilename && (
                    <small style={{ fontSize: 11, color: 'var(--text-success, green)' }}>
                      Uploaded: {uploadedFilename}
                    </small>
                  )}
                  <small style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block' }}>
                    Optional. Accepted formats: PDF, JPG, PNG. Max size: 5 MB.
                  </small>
                </div>
              </>
            )}

          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || uploadLoading || !attendanceRecord || !formData.field_to_correct}
            >
              {loading || uploadLoading ? 'Submitting...' : 'Submit Correction'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
function ApproveModal({ correction, action, onClose, onSuccess }) {
  const [remarks, setRemarks] = useState('')
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const isApprove = action === 'Approved'

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      await apiPut(`/dtr-corrections/${correction.id}/approve`, {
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
      <div className="modal" style={{ maxWidth: 480 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{isApprove ? 'Approve' : 'Reject'} DTR Correction</h3>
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
              <div><strong>Correction ID:</strong> {correction.correction_id}</div>
              <div><strong>Date:</strong> {formatDate(correction.correction_date)}</div>
              <div><strong>Field:</strong> {getFieldLabel(correction.field_to_correct)}</div>
              {correction.current_value && (
                <div><strong>Current Value:</strong> {correction.current_value}</div>
              )}
              <div><strong>Corrected Value:</strong> {correction.corrected_value}</div>
              <div><strong>Reason:</strong> {correction.reason}</div>
              {correction.supporting_document && (
                <div><strong>Supporting Document:</strong> {correction.supporting_document}</div>
              )}
            </div>

            {isApprove && (
              <div style={{
                background: 'var(--bg-warning, #fff3cd)',
                border: '1px solid var(--border-warning, #ffc107)',
                borderRadius: 6,
                padding: '8px 12px',
                marginBottom: 16,
                fontSize: 12,
                color: 'var(--text-warning, #856404)',
              }}>
                Approving this correction will update the attendance record's{' '}
                <strong>{getFieldLabel(correction.field_to_correct)}</strong> field to{' '}
                <strong>{correction.corrected_value}</strong>.
              </div>
            )}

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
