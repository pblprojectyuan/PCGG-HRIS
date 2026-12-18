import { useState, useEffect, useRef } from 'react'
import { apiGet, apiPost, apiPut, apiBlob } from '../../utils/api'
import { saveBlob } from '../../utils/download'
import { fileExtension, MAX_FILE_SIZE_BYTES } from '../../modules/compliance-records/document-rules'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import EmployeeTable, { RecordWarning } from '../../components/EmployeeTable'
import TimePicker from '../../components/TimePicker'
import UploadProgress, { afterUploadSettles, useUploadProgress } from '../../components/UploadProgress'
import { formatTime12Hour } from '../../utils/dates'
import useVisibleRefresh from '../../hooks/useVisibleRefresh'
import RequestEmployeeSelect from '../../components/RequestEmployeeSelect'
import ProcessedRequestDetails from '../../components/ProcessedRequestDetails'

const FIELD_OPTIONS = [
  { value: 'time_in', label: 'Time In' },
  { value: 'time_out', label: 'Time Out' },
  { value: 'status', label: 'Status' },
]

const CORRECTED_STATUS_OPTIONS = ['Late', 'Present', 'Absent']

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

function isTimeField(field) {
  return field === 'time_in' || field === 'time_out'
}

function isValidTime(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)
}

function displayValue(field, value) {
  if (!value) return '—'
  if (!isTimeField(field)) return value
  return isValidTime(value) ? formatTime12Hour(value, { showSeconds: true }) : `Invalid time: ${value}`
}

export default function DTRCorrection() {
  const { user, isHR, isSupervisor } = useAuth()
  const [corrections, setCorrections] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [approveModal, setApproveModal] = useState(null) // { correction, action }
  const [refreshError, setRefreshError] = useState('')
  const requestSequence = useRef(0)
  const { modal, showError } = useModal()

  const canApprove = isHR() || user.role === 'Payroll Officer'
  const showEmployeeCol = canApprove || isSupervisor()

  useEffect(() => {
    loadData()
  }, [])

  const loadData = async (background = false) => {
    const sequence = ++requestSequence.current
    if (!background) setLoading(true)
    try {
      const data = await apiGet('/dtr-corrections')
      if (sequence === requestSequence.current) {
        setCorrections(data)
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

  useVisibleRefresh(() => loadData(true), 10000, ['dtr'], Boolean(refreshError))

  const handleApproveReject = (correction, action) => {
    setApproveModal({ correction, action })
  }

  const colCount = () => {
    let count = 8 // correction_id, date, field, current, corrected, reason, doc, status
    if (showEmployeeCol) count += 2
    if (canApprove) count += 1
    count += 1 // approver column
    return count
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      {refreshError && <p role="alert">{refreshError}</p>}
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
        <EmployeeTable rows={corrections} label="DTR correction requests" dateLabel="request filed" defaultSort="newest">
          {rows => (
          <table>
            <thead>
              <tr>
                <th>Correction ID</th>
                {showEmployeeCol && <th>Employee</th>}
                {showEmployeeCol && <th>Filed By</th>}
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
              {rows.map(corr => (
                <tr key={corr.id}>
                  <td>
                    <span style={{ fontSize: 13 }}>{corr.correction_id}</span>
                  </td>
                  {showEmployeeCol && (
                    <td>
                      <div style={{ fontWeight: 500 }}>{corr.employee_name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{corr.emp_id}</div>
                    </td>
                  )}
                  {showEmployeeCol && (
                    <td style={{ fontSize: 13 }}>
                      {corr.filed_by || 'Unknown (legacy request)'}
                      {corr.filed_by_role && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{corr.filed_by_role}</div>}
                    </td>
                  )}
                  <td style={{ fontSize: 13 }}>{formatDate(corr.correction_date)}</td>
                  <td style={{ fontSize: 13 }}>{getFieldLabel(corr.field_to_correct)}</td>
                  <td style={{ fontSize: 13, color: 'var(--text-muted)' }}>{displayValue(corr.field_to_correct, corr.current_value)}</td>
                  <td style={{ fontSize: 13, fontWeight: 500 }}>
                    {displayValue(corr.field_to_correct, corr.corrected_value)}
                    {corr.status === 'Approved' && corr.approved_value && corr.approved_value !== corr.corrected_value && (
                      <div>Approved: {displayValue(corr.field_to_correct, corr.approved_value)}</div>
                    )}
                  </td>
                  <td style={{ fontSize: 13, maxWidth: 200 }}>
                    <span title={corr.reason}>
                      {corr.reason && corr.reason.length > 60
                        ? corr.reason.substring(0, 60) + '…'
                        : corr.reason}
                    </span>
                    {corr.remarks && (
                      <div style={{ color: 'var(--text-muted)' }}>Remarks: {corr.remarks}</div>
                    )}
                    {corr.review_remarks && (
                      <div style={{ color: 'var(--text-muted)' }}>Review: {corr.review_remarks}</div>
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    {corr.supporting_document ? (
                      <button
                        className="btn btn-sm"
                        style={{ fontSize: 18, padding: '2px 6px', background: 'none', border: 'none', cursor: 'pointer' }}
                        title={`Download: ${corr.supporting_document}`}
                        aria-label={`Download supporting document for ${corr.correction_id}`}
                        onClick={() => {
                          apiBlob(`/dtr-corrections/${corr.id}/document`)
                            .then(blob => {
                              saveBlob(blob, corr.supporting_document)
                            })
                            .catch(err => showError(err.message, 'Download Failed'))
                        }}
                      >
                        📎
                      </button>
                    ) : (
                      <RecordWarning label="Missing supporting document" />
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={getStatusBadgeClass(corr.status)}>
                      {corr.status}
                    </span>
                    <div><ProcessedRequestDetails user={user} request={corr} title="DTR correction"
                      reference={corr.correction_id} remarks={corr.review_remarks} remarksLabel="Decision remarks" fields={[
                        ['Correction date', formatDate(corr.correction_date)],
                        ['Field', getFieldLabel(corr.field_to_correct)],
                        ['Original value', displayValue(corr.field_to_correct, corr.current_value)],
                        ['Requested value', displayValue(corr.field_to_correct, corr.corrected_value)],
                        ['Approved value', corr.approved_value ? displayValue(corr.field_to_correct, corr.approved_value) : null],
                        ['Reason', corr.reason],
                        ['Request remarks', corr.remarks],
                        ['Filed by', corr.filed_by],
                      ]}>
                      {corr.supporting_document && <SupportingDocument correction={corr} />}
                    </ProcessedRequestDetails></div>
                  </td>
                  <td style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {corr.approver_name || '—'}
                    {corr.approved_date && (
                      <div style={{ fontSize: 11 }}>{formatDate(corr.approved_date)}</div>
                    )}
                  </td>
                  {canApprove && (
                    <td style={{ textAlign: 'center' }}>
                      {corr.can_review && (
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
              {rows.length === 0 && (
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
          )}
        </EmployeeTable>
      </div>

      {showModal && (
        <DTRCorrectionModal
          empId={user.emp_id}
          isSuper={user.role === 'Super Administrator'}
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            loadData()
            setShowModal(false)
          }}
          onUploadError={message => showError(message, 'Upload Failed')}
        />
      )}

      {approveModal && (
        <ApproveModal
          correction={approveModal.correction}
          action={approveModal.action}
          unavailable={!corrections.some(item => item.id === approveModal.correction.id && item.status === 'Pending' && item.can_review)}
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

function DTRCorrectionModal({ empId, isSuper, onClose, onSuccess, onUploadError }) {
  const [targetEmpId, setTargetEmpId] = useState(empId)
  const lookupSequence = useRef(0)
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
  const fileUpload = useUploadProgress()
  const [loading, setLoading] = useState(false)
  const [uploadLoading, setUploadLoading] = useState(false)
  const { modal, showError } = useModal()

  // When the date changes, look up the attendance record for that date
  const handleDateChange = async (date) => {
    const sequence = ++lookupSequence.current
    setSelectedDate(date)
    setAttendanceRecord(null)
    setFormData(f => ({ ...f, field_to_correct: '', corrected_value: '' }))
    if (!date) return
    setLookingUp(true)
    try {
      const records = await apiGet(`/attendance?emp_id=${encodeURIComponent(targetEmpId)}&date=${date}`)
      if (sequence !== lookupSequence.current) return
      if (records && records.length > 0) {
        setAttendanceRecord(records[0])
      } else {
        setAttendanceRecord(null)
      }
    } catch (err) {
      if (sequence === lookupSequence.current) showError(`Unable to load attendance: ${err.message}`)
    } finally {
      if (sequence === lookupSequence.current) setLookingUp(false)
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
    if (isTimeField(formData.field_to_correct) && !isValidTime(formData.corrected_value)) {
      showError('Select an hour, minute and AM/PM for the corrected time.')
      return
    }
    setLoading(true)
    try {
      const payload = {
        emp_id: targetEmpId,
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

      const data = await fileUpload.upload(`/dtr-corrections/${correctionDbId}/upload`, formDataUpload)
      setUploadedFilename(data.filename)
      await afterUploadSettles()
      onSuccess()
    } catch (err) {
      onSuccess()
      onUploadError(`Correction filed but file upload failed: ${err.message}`)
    } finally {
      setUploadLoading(false)
    }
  }

  const handleFileChange = (e) => {
    const file = e.target.files[0]
    setSelectedFile(null)
    fileUpload.reset()
    if (!file) return

    if (!['.pdf', '.jpg', '.jpeg', '.png'].includes(fileExtension(file.name))) {
      showError('Invalid file type. Only PDF, JPG, and PNG are allowed.')
      e.target.value = ''
      return
    }

    if (file.size === 0) {
      showError('The file is empty. Choose a file with content.')
      e.target.value = ''
      return
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      showError('File size must not exceed 10 MB.')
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
            {isSuper && <RequestEmployeeSelect value={targetEmpId} showError={showError} onChange={value => {
              lookupSequence.current += 1
              setTargetEmpId(value)
              setSelectedDate('')
              setAttendanceRecord(null)
              setLookingUp(false)
              setFormData(f => ({ ...f, field_to_correct: '', corrected_value: '' }))
            }} />}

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
                <div className="form-grid" style={{ gap: 4 }}>
                  <div><strong>Date:</strong> {attendanceRecord.date?.split('T')[0]}</div>
                  <div><strong>Status:</strong> {attendanceRecord.status || '—'}</div>
                  <div><strong>Time In:</strong> {displayValue('time_in', attendanceRecord.time_in)}</div>
                  <div><strong>Time Out:</strong> {displayValue('time_out', attendanceRecord.time_out)}</div>
                </div>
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
                  <div className="form-grid" style={{ gap: 12 }}>
                    <div className="form-group">
                      <label>Current Value</label>
                      <input
                        type="text"
                        value={displayValue(formData.field_to_correct, currentValue)}
                        readOnly
                        style={{ background: 'var(--bg-secondary)', color: 'var(--text-muted)', cursor: 'not-allowed' }}
                      />
                      <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>Auto-filled from record</small>
                    </div>

                    <div className={`form-group${isTimeField(formData.field_to_correct) ? ' full-width' : ''}`}>
                      <label htmlFor={isTimeField(formData.field_to_correct) ? undefined : 'dtr-corrected-status'}>Corrected Value *</label>
                      {isTimeField(formData.field_to_correct) ? (
                        <div role="group" aria-label="Corrected Value">
                          <TimePicker
                            key={formData.field_to_correct}
                            value={formData.corrected_value}
                            onChange={value => setFormData(f => ({ ...f, corrected_value: value }))}
                          />
                          <small>Select an hour, minute and AM/PM.</small>
                        </div>
                      ) : (
                        <select
                          id="dtr-corrected-status"
                          value={formData.corrected_value}
                          onChange={e => setFormData({ ...formData, corrected_value: e.target.value })}
                          required
                        >
                          <option value="">— Select status —</option>
                          {CORRECTED_STATUS_OPTIONS.map(status => (
                            <option key={status} value={status}>{status}</option>
                          ))}
                        </select>
                      )}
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
                  <UploadProgress file={selectedFile} status={fileUpload.status === 'idle' ? 'ready' : fileUpload.status}
                    loaded={fileUpload.loaded} total={fileUpload.total || undefined} />
                  {uploadedFilename && (
                    <small style={{ fontSize: 11, color: 'var(--text-success, green)' }}>
                      Uploaded: {uploadedFilename}
                    </small>
                  )}
                  <small style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block' }}>
                    Optional. Accepted formats: PDF, JPEG, PNG. Max size: 10 MB.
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
function ApproveModal({ correction, action, unavailable, onClose, onSuccess }) {
  const [remarks, setRemarks] = useState('')
  const [approvedValue, setApprovedValue] = useState(correction.corrected_value)
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const isApprove = action === 'Approved'

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (unavailable) return
    if (isApprove && isTimeField(correction.field_to_correct) && !isValidTime(approvedValue)) {
      showError('Select an hour, minute and AM/PM for the approved time.')
      return
    }
    setLoading(true)
    try {
      await apiPut(`/dtr-corrections/${correction.id}/approve`, {
        status: action,
        remarks: remarks || null,
        ...(isApprove ? { approved_value: approvedValue } : {}),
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
            {unavailable && <p role="alert">This request is no longer available for review. Close this window to see the latest status.</p>}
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
                <div><strong>Current Value:</strong> {displayValue(correction.field_to_correct, correction.current_value)}</div>
              )}
              <div><strong>Corrected Value:</strong> {displayValue(correction.field_to_correct, correction.corrected_value)}</div>
              <div><strong>Reason:</strong> {correction.reason}</div>
              {correction.remarks && <div><strong>Remarks:</strong> {correction.remarks}</div>}
            </div>

            {correction.supporting_document && (
              <SupportingDocument correction={correction} />
            )}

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
                <strong>{displayValue(correction.field_to_correct, approvedValue)}</strong>.
              </div>
            )}

            {isApprove && (
              <div className="form-group">
                <label htmlFor={isTimeField(correction.field_to_correct) ? undefined : 'dtr-approved-value'}>Approved Value</label>
                {isTimeField(correction.field_to_correct) ? (
                  <div role="group" aria-label="Approved Value">
                    <TimePicker
                      value={isValidTime(approvedValue) ? approvedValue : ''}
                      onChange={setApprovedValue}
                    />
                  </div>
                ) : (
                  <input
                    id="dtr-approved-value"
                    type="text"
                    value={approvedValue}
                    onChange={e => setApprovedValue(e.target.value)}
                    maxLength={100}
                    required
                  />
                )}
                {isTimeField(correction.field_to_correct) && isValidTime(approvedValue) && approvedValue.length === 8 && !approvedValue.endsWith(':00') && (
                  <small>Seconds are retained unless you change the selected time.</small>
                )}
                <small>Change this value to approve a revision; the original request is retained.</small>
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

function SupportingDocument({ correction }) {
  const [preview, setPreview] = useState('')
  const [previewError, setPreviewError] = useState('')
  const [downloadError, setDownloadError] = useState('')
  const extension = fileExtension(correction.supporting_document)
  const isImage = ['.jpg', '.jpeg', '.png'].includes(extension)
  const isPdf = extension === '.pdf'
  const endpoint = `/dtr-corrections/${correction.id}/document`

  useEffect(() => {
    if (!isImage && !isPdf) return
    let cancelled = false
    let url
    setPreview('')
    setPreviewError('')
    apiBlob(endpoint).then(blob => {
      if (cancelled) return
      url = URL.createObjectURL(blob)
      setPreview(url)
    }).catch(error => {
      if (!cancelled) setPreviewError(`Could not load supporting ${isImage ? 'image' : 'PDF'}: ${error.message}`)
    })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [endpoint, isImage, isPdf, correction.supporting_document])

  const download = async () => {
    setDownloadError('')
    try {
      saveBlob(await apiBlob(endpoint), correction.supporting_document)
    } catch (error) {
      setDownloadError(`Could not download supporting document: ${error.message}`)
    }
  }

  return (
    <div style={{ marginBottom: 16 }}>
      <strong>Supporting Document</strong>
      <div style={{ overflowWrap: 'anywhere', fontSize: 13 }}>{correction.supporting_document}</div>
      {(isImage || isPdf) && (
        previewError ? <p role="alert">{previewError}</p> : preview ? (
          isImage ? <img
            src={preview}
            alt={`Supporting document for ${correction.correction_id}`}
            onError={() => setPreviewError('Could not display the supporting image. Try downloading it.')}
            style={{ display: 'block', maxWidth: '100%', maxHeight: 400, objectFit: 'contain', marginTop: 8 }}
          /> : <object
            data={preview}
            type="application/pdf"
            title={`Supporting document for ${correction.correction_id}`}
            onError={() => setPreviewError('Could not display the supporting PDF. Try downloading it.')}
            style={{ display: 'block', width: '100%', height: 400, border: 0, marginTop: 8 }}
          >PDF preview is unavailable. Download the supporting document instead.</object>
        ) : <p role="status">Loading supporting {isImage ? 'image' : 'PDF'}...</p>
      )}
      <button type="button" className="btn btn-sm" onClick={download} style={{ marginTop: 8 }}>
        Download supporting document
      </button>
      {downloadError && <p role="alert">{downloadError}</p>}
    </div>
  )
}
