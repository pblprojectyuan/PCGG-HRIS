import { useEffect, useId, useRef, useState } from 'react'
import { apiGet, apiPut } from '../../utils/api'
import UploadProgress, { afterUploadSettles, useUploadProgress } from '../../components/UploadProgress'
import {
  ACCEPT_ATTRIBUTE,
  DOCUMENT_TYPE_OPTIONS,
  employeeDisplayName,
  fileExtension,
  formatDocumentDateTime,
  formatFileSize,
  validateRename,
  validateUploadFile,
} from '../../modules/compliance-records/document-rules'

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Shared dialog shell: labelled dialog, Escape to close, focus moves in, is
// kept inside while open and returns to the control that opened it.
function ModalFrame({ title, onClose, maxWidth, children }) {
  const titleId = useId()
  const dialogRef = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const opener = document.activeElement
    const dialog = dialogRef.current
    const items = () => (dialog ? Array.from(dialog.querySelectorAll(FOCUSABLE)) : [])
    const start = dialog?.querySelector('[data-autofocus]') || items().find(el => !el.classList.contains('close-btn')) || items()[0]
    start?.focus()

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = items()
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (opener && typeof opener.focus === 'function') opener.focus()
    }
  }, [])

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={maxWidth ? { maxWidth } : undefined}
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3 id={titleId}>{title}</h3>
          <button type="button" className="close-btn" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </div>
  )
}

function FieldError({ id, message }) {
  if (!message) return null
  return <small id={id} role="alert" style={{ color: 'var(--danger)', marginTop: 4, display: 'block' }}>{message}</small>
}

/**
 * Upload into a subfolder.
 * - fixedEmployee: { emp_id, name } when opened from an employee profile.
 * - otherwise the employee is chosen from the list (Document Repository).
 * - defaultSlot: pre-selects the open subfolder; empty means "ask which one".
 */
export function DocumentUploadModal({ fixedEmployee, subfolders, defaultSlot, defaultType = '', defaultEntryKey = '', proofRequired = false, onClose, onUploaded }) {
  const ids = useId()
  const fileInputRef = useRef(null)
  const [employees, setEmployees] = useState([])
  const [employeesState, setEmployeesState] = useState(fixedEmployee ? 'ready' : 'loading')
  const [form, setForm] = useState({
    emp_id: fixedEmployee?.emp_id || '',
    subfolder: defaultSlot ? String(defaultSlot) : '',
    document_type: defaultType,
    title: '',
    notes: '',
    pds_entry_key: defaultEntryKey,
  })
  const [employeeFolders, setEmployeeFolders] = useState(null)
  const [proofError, setProofError] = useState('')
  const [titleEdited, setTitleEdited] = useState(false)
  const [file, setFile] = useState(null)
  const [dragActive, setDragActive] = useState(false)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [uploading, setUploading] = useState(false)
  const progress = useUploadProgress()
  const folders = fixedEmployee ? subfolders : employeeFolders || subfolders
  const proofEntries = folders.find(folder => Number(folder.slot) === Number(form.subfolder))?.proof?.entries || []
  // A folder with no saved PDS entries (for example the archive folder) needs no proof link.
  const entryRequired = proofRequired && (proofEntries.length > 0 || Boolean(defaultEntryKey))

  useEffect(() => {
    if (fixedEmployee || !form.emp_id) return undefined
    let cancelled = false
    setEmployeeFolders(null)
    setProofError('')
    apiGet(`/documents/employees/${encodeURIComponent(form.emp_id)}/folders`)
      .then(summary => { if (!cancelled) setEmployeeFolders(summary.folders) })
      .catch(err => { if (!cancelled) setProofError(err.message) })
    return () => { cancelled = true }
  }, [fixedEmployee, form.emp_id])

  useEffect(() => {
    if (fixedEmployee) return undefined
    let cancelled = false
    apiGet('/employees')
      .then(list => {
        if (cancelled) return
        setEmployees(Array.isArray(list) ? list : [])
        setEmployeesState('ready')
      })
      .catch(() => { if (!cancelled) setEmployeesState('error') })
    return () => { cancelled = true }
  }, [fixedEmployee])

  const setField = (key, value) => {
    setForm(current => ({ ...current, [key]: value, ...(['emp_id', 'subfolder'].includes(key) ? { pds_entry_key: '' } : {}) }))
    setErrors(current => ({ ...current, [key]: '' }))
  }

  const chooseFile = (chosen) => {
    const problem = validateUploadFile(chosen)
    if (problem) {
      setFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      setErrors(current => ({ ...current, file: problem }))
      return
    }
    setFile(chosen)
    progress.attach(chosen)
    setErrors(current => ({ ...current, file: '' }))
    if (!titleEdited) setForm(current => ({ ...current, title: chosen.name }))
  }

  const handleDrop = (event) => {
    event.preventDefault()
    setDragActive(false)
    const dropped = event.dataTransfer.files && event.dataTransfer.files[0]
    if (!dropped) return
    const transfer = new DataTransfer()
    transfer.items.add(dropped)
    if (fileInputRef.current) fileInputRef.current.files = transfer.files
    chooseFile(dropped)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const found = {}
    if (!form.emp_id) found.emp_id = 'Select the employee this document belongs to.'
    if (!form.subfolder) found.subfolder = 'Select the subfolder to upload into.'
    if (!form.document_type) found.document_type = 'Select a document type.'
    if (!form.title.trim()) found.title = 'Enter a title for the document.'
    if (entryRequired && !form.pds_entry_key) found.pds_entry_key = 'Select the saved PDS entry this document supports.'
    if (proofError) found.pds_entry_key = proofError
    const fileProblem = validateUploadFile(file)
    if (fileProblem) found.file = fileProblem
    setErrors(found)
    setFormError('')
    if (Object.keys(found).length > 0) return

    const body = new FormData()
    body.append('file', file)
    body.append('emp_id', form.emp_id)
    body.append('subfolder', form.subfolder)
    body.append('document_type', form.document_type)
    body.append('title', form.title.trim())
    body.append('description', form.notes)
    if (form.pds_entry_key) body.append('pds_entry_key', form.pds_entry_key)

    setUploading(true)
    try {
      const uploaded = await progress.upload('/documents/upload', body)
      await afterUploadSettles()
      onUploaded(uploaded)
    } catch (err) {
      setFormError(err.message || 'The upload did not finish. Check your connection and try again.')
    } finally {
      setUploading(false)
    }
  }

  const fieldId = (name) => `${ids}-${name}`

  return (
    <ModalFrame title={fixedEmployee ? 'Quick Upload' : 'Upload Document'} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="modal-body">
          {formError && <div className="alert alert-warning" role="alert">{formError}</div>}

          {fixedEmployee ? (
            <div className="form-group">
              <label>Employee</label>
              <p>{fixedEmployee.name} ({fixedEmployee.emp_id})</p>
            </div>
          ) : (
            <div className="form-group">
              <label htmlFor={fieldId('emp')}>Employee *</label>
              <select
                id={fieldId('emp')}
                value={form.emp_id}
                onChange={e => setField('emp_id', e.target.value)}
                aria-invalid={Boolean(errors.emp_id)}
                aria-describedby={errors.emp_id ? fieldId('emp-error') : undefined}
                disabled={employeesState !== 'ready'}
              >
                <option value="">{employeesState === 'loading' ? 'Loading employees…' : 'Select Employee'}</option>
                {employees.map(emp => (
                  <option key={emp.emp_id} value={emp.emp_id}>
                    {employeeDisplayName(emp)} ({emp.emp_id})
                  </option>
                ))}
              </select>
              {employeesState === 'error' && (
                <small role="alert" style={{ color: 'var(--danger)', marginTop: 4, display: 'block' }}>
                  The employee list could not be loaded. Close this window and try again.
                </small>
              )}
              <FieldError id={fieldId('emp-error')} message={errors.emp_id} />
            </div>
          )}

          <div className="form-group">
            <label htmlFor={fieldId('folder')}>Subfolder *</label>
            <select
              id={fieldId('folder')}
              value={form.subfolder}
              onChange={e => setField('subfolder', e.target.value)}
              aria-invalid={Boolean(errors.subfolder)}
              aria-describedby={errors.subfolder ? fieldId('folder-error') : undefined}
            >
              <option value="">Select Subfolder</option>
              {folders.map(folder => (
                <option key={folder.slot} value={folder.slot}>{folder.name}</option>
              ))}
            </select>
            <FieldError id={fieldId('folder-error')} message={errors.subfolder} />
          </div>

          <div className="form-group">
            <label htmlFor={fieldId('proof')}>Supporting PDS entry{entryRequired ? ' *' : ''}</label>
            <select id={fieldId('proof')} value={form.pds_entry_key}
              onChange={e => setField('pds_entry_key', e.target.value)}
              aria-invalid={Boolean(errors.pds_entry_key)}
              aria-describedby={errors.pds_entry_key ? fieldId('proof-error') : undefined}>
              <option value="">{entryRequired ? 'Select saved PDS entry' : 'Unlinked document (does not complete PDS)'}</option>
              {proofEntries.map(entry => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
            </select>
            <FieldError id={fieldId('proof-error')} message={errors.pds_entry_key || proofError} />
          </div>

          <div className="form-group">
            <label htmlFor={fieldId('type')}>Document Type *</label>
            <select
              id={fieldId('type')}
              value={form.document_type}
              onChange={e => setField('document_type', e.target.value)}
              aria-invalid={Boolean(errors.document_type)}
              aria-describedby={errors.document_type ? fieldId('type-error') : undefined}
            >
              <option value="">Select Type</option>
              {DOCUMENT_TYPE_OPTIONS.map(type => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
            <FieldError id={fieldId('type-error')} message={errors.document_type} />
          </div>

          <div className="form-group">
            <label htmlFor={fieldId('title')}>Document Title *</label>
            <input
              id={fieldId('title')}
              type="text"
              value={form.title}
              maxLength={255}
              placeholder="e.g. NBI Clearance 2025"
              onChange={e => { setTitleEdited(true); setField('title', e.target.value) }}
              aria-invalid={Boolean(errors.title)}
              aria-describedby={errors.title ? fieldId('title-error') : undefined}
            />
            <FieldError id={fieldId('title-error')} message={errors.title} />
          </div>

          <div className="form-group">
            <label htmlFor={fieldId('file')}>File * (Max 10MB, PDF/DOC/DOCX/JPG/PNG)</label>
            <div
              className={`doc-dropzone${dragActive ? ' active' : ''}`}
              onDragEnter={e => { e.preventDefault(); setDragActive(true) }}
              onDragOver={e => { e.preventDefault(); setDragActive(true) }}
              onDragLeave={e => { e.preventDefault(); setDragActive(false) }}
              onDrop={handleDrop}
            >
              <input
                ref={fileInputRef}
                id={fieldId('file')}
                className="doc-sr-only"
                type="file"
                accept={ACCEPT_ATTRIBUTE}
                onChange={e => e.target.files && e.target.files[0] && chooseFile(e.target.files[0])}
                aria-invalid={Boolean(errors.file)}
                aria-describedby={errors.file ? fieldId('file-error') : undefined}
              />
              <label htmlFor={fieldId('file')} className="doc-dropzone-label">
                {file ? (
                  <>
                    <strong>{file.name}</strong>
                    <span className="doc-muted">{formatFileSize(file.size)} — select to choose a different file</span>
                  </>
                ) : (
                  <>
                    <strong>Drop file here or click to browse</strong>
                    <span className="doc-muted">Supported: PDF, DOC, DOCX, JPG, PNG (Max 10MB)</span>
                  </>
                )}
              </label>
            </div>
            <UploadProgress file={file} status={progress.status} loaded={progress.loaded} total={progress.total} />
            <FieldError id={fieldId('file-error')} message={errors.file} />
          </div>

          <div className="form-group">
            <label htmlFor={fieldId('notes')}>Notes</label>
            <textarea
              id={fieldId('notes')}
              rows="2"
              maxLength={1000}
              value={form.notes}
              onChange={e => setField('notes', e.target.value)}
              placeholder="Optional notes about this document"
            />
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={uploading || employeesState === 'error'} aria-busy={uploading}>
            {uploading ? 'Uploading...' : 'Upload'}
          </button>
        </div>
      </form>
    </ModalFrame>
  )
}

export function RenameDocumentModal({ document: doc, onClose, onRenamed }) {
  const inputId = useId()
  const [name, setName] = useState(doc.title || doc.filename || '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()
    const problem = validateRename(name)
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    setError('')
    try {
      const updated = await apiPut(`/documents/${doc.id}`, { title: name })
      onRenamed(updated)
    } catch (err) {
      setError(err.message || 'The file could not be renamed. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalFrame title="Rename File" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="modal-body">
          <div className="form-group">
            <label htmlFor={inputId}>File name *</label>
            <input
              id={inputId}
              data-autofocus
              type="text"
              value={name}
              maxLength={255}
              onChange={e => { setName(e.target.value); setError('') }}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${inputId}-error` : undefined}
            />
            <FieldError id={`${inputId}-error`} message={error} />
            {fileExtension(doc.filename) && (
              <small className="doc-muted" style={{ display: 'block', marginTop: 4 }}>
                The file type ({fileExtension(doc.filename)}) stays the same.
              </small>
            )}
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving} aria-busy={saving}>
            {saving ? 'Saving...' : 'Rename'}
          </button>
        </div>
      </form>
    </ModalFrame>
  )
}

export function ArchiveDocumentModal({ document: doc, onClose, onArchived }) {
  const reasonId = useId()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await apiPut(`/documents/${doc.id}/archive`, { reason })
      onArchived(doc)
    } catch (err) {
      setError(err.message || 'The document could not be archived. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalFrame title="Archive Document" onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="modal-body">
          {error && <div className="alert alert-warning" role="alert">{error}</div>}
          <p style={{ margin: '0 0 12px', fontSize: 14 }}>
            Archive <strong>{doc.title || doc.filename}</strong>? It will no longer appear in the employee's
            folders. The file is kept in storage and this action is recorded in the log.
          </p>
          <div className="form-group">
            <label htmlFor={reasonId}>Reason (optional)</label>
            <input
              id={reasonId}
              data-autofocus
              type="text"
              value={reason}
              maxLength={255}
              onChange={e => setReason(e.target.value)}
              placeholder="e.g. Uploaded to the wrong subfolder"
            />
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-danger" disabled={saving} aria-busy={saving}>
            {saving ? 'Archiving...' : 'Archive'}
          </button>
        </div>
      </form>
    </ModalFrame>
  )
}

const ACTION_BADGES = {
  DOWNLOAD: 'primary',
  VIEW: 'success',
  UPLOAD: 'warning',
  RENAME: 'info',
  ARCHIVE: 'danger',
  DELETE: 'danger',
}

export function AccessLogModal({ document: doc, onClose }) {
  const [logs, setLogs] = useState([])
  const [state, setState] = useState('loading')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setState('loading')
    apiGet(`/documents/${doc.id}/access-log`)
      .then(data => {
        if (cancelled) return
        setLogs(Array.isArray(data) ? data : [])
        setState('ready')
      })
      .catch(() => { if (!cancelled) setState('error') })
    return () => { cancelled = true }
  }, [doc.id, attempt])

  return (
    <ModalFrame title={`Access Log: ${doc.filename}`} onClose={onClose}>
      <div className="modal-body">
        {state === 'loading' && <p role="status" style={{ textAlign: 'center', padding: 20 }}>Loading...</p>}
        {state === 'error' && (
          <div role="alert" style={{ textAlign: 'center', padding: 20 }}>
            <p style={{ marginBottom: 12 }}>The access log could not be loaded.</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAttempt(n => n + 1)}>Try again</button>
          </div>
        )}
        {state === 'ready' && logs.length === 0 && (
          <p style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>No access logs</p>
        )}
        {state === 'ready' && logs.length > 0 && (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">User</th>
                  <th scope="col">Timestamp</th>
                  <th scope="col">IP Address</th>
                </tr>
              </thead>
              <tbody>
                {logs.map(log => {
                  const action = log.action?.toUpperCase() || 'UNKNOWN'
                  return (
                    <tr key={log.id}>
                      <td><span className={`badge badge-${ACTION_BADGES[action] || 'default'}`}>{action}</span></td>
                      <td>
                        {log.first_name && <div style={{ fontWeight: 500 }}>{log.first_name} {log.last_name}</div>}
                        <div style={{ fontSize: log.first_name ? 11 : 13, color: log.first_name ? 'var(--text-muted)' : undefined }}>{log.accessed_by}</div>
                      </td>
                      <td>{formatDocumentDateTime(log.timestamp)}</td>
                      <td>{log.ip_address || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="modal-footer">
        <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
      </div>
    </ModalFrame>
  )
}
