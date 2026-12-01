import { Fragment, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { apiGet } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import EmployeeTable, { RecordWarning } from '../../components/EmployeeTable'
import { ChevronRightIcon, FileImageIcon, FileTextIcon, FolderIcon } from '../../components/Icons'
import { DocumentUploadModal } from './DocumentModals'
import {
  employeeDisplayName,
  fileExtension,
  formatDocumentDate,
  positionAndOffice,
} from '../../modules/compliance-records/document-rules'
import './DocumentRepository.css'
import useReconnectVersion from '../../hooks/useReconnectVersion'

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png'])

const panelId = empId => `doc-files-${String(empId).replace(/[^A-Za-z0-9_-]/g, '-')}`

function EmployeeFiles({ emp, files }) {
  if (!files || files.status === 'loading') {
    return <p className="doc-files-message" role="status">Loading files...</p>
  }
  if (files.status === 'error') {
    return <p className="doc-files-message" role="alert">The files could not be loaded. Close and reopen the folder to try again.</p>
  }
  return (
    <>
      {files.data.length === 0
        ? <p className="doc-files-message">No files yet</p>
        : (
          <ul className="doc-file-list" aria-label={`Files for ${employeeDisplayName(emp)}`}>
            {files.data.map(file => {
              const extension = fileExtension(file.filename)
              const Icon = IMAGE_EXTENSIONS.has(extension) ? FileImageIcon : FileTextIcon
              return (
                <li key={file.id} className="doc-file-item">
                  <span className="doc-file-name">
                    <span className="doc-file-icon" aria-hidden="true"><Icon /></span>
                    <span>{file.title || file.filename}</span>
                    {extension && <span className="doc-file-type">{extension.slice(1).toUpperCase()}</span>}
                  </span>
                  <span className="doc-file-date">{formatDocumentDate(file.updated_at || file.upload_date)}</span>
                </li>
              )
            })}
          </ul>
        )}
      <Link to={`/employees/${encodeURIComponent(emp.emp_id)}?tab=documents`} className="doc-link doc-files-open">
        Open full folder
      </Link>
    </>
  )
}

// Employee index: each employee row is a folder that expands in place to list
// that employee's files. The profile Documents tab keeps subfolder management.
export default function DocumentRepository() {
  const reconnectVersion = useReconnectVersion()
  const { isHR } = useAuth()
  const { modal, showSuccess } = useModal()
  const [reloadKey, setReloadKey] = useState(0)
  const [state, setState] = useState({ status: 'loading', data: [], total: 0 })
  const [subfolders, setSubfolders] = useState([])
  const [uploadOpen, setUploadOpen] = useState(false)
  const [openRows, setOpenRows] = useState(() => new Set())
  const [filesByEmployee, setFilesByEmployee] = useState({})
  const fileSequence = useRef(0)

  useEffect(() => {
    let cancelled = false
    setState(current => ({ ...current, status: 'loading' }))
    const load = async () => {
      const first = await apiGet('/documents/employees?page=1&per_page=200')
      if (first.total > 1000) throw new Error('The employee directory exceeds 1000 records. Narrow the workforce before loading this view.')
      const pages = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.total / 200) - 1) },
        (_, index) => apiGet(`/documents/employees?page=${index + 2}&per_page=200`)))
      return { data: [first, ...pages].flatMap(result => result.data), total: first.total }
    }
    load()
      .then(result => {
        if (cancelled) return
        fileSequence.current += 1
        setFilesByEmployee({})
        setState({ status: 'ready', data: result.data, total: result.total })
      })
      .catch(err => {
        console.error('Document employee list load error:', err)
        if (!cancelled) setState({ status: 'error', data: [], total: 0 })
      })
    return () => { cancelled = true }
  }, [reloadKey, reconnectVersion])

  // Files load the first time a folder opens, and again after the index reloads
  // (for example after an upload) so counts and lists stay in step.
  useEffect(() => {
    if (state.status !== 'ready') return
    const index = state.data
    for (const emp of index) {
      if (!openRows.has(emp.emp_id) || filesByEmployee[emp.emp_id]) continue
      if (Number(emp.document_count) === 0) {
        setFilesByEmployee(current => ({ ...current, [emp.emp_id]: { status: 'ready', data: [] } }))
        continue
      }
      setFilesByEmployee(current => ({ ...current, [emp.emp_id]: { status: 'loading', data: [] } }))
      const sequence = fileSequence.current
      apiGet(`/documents/employee/${encodeURIComponent(emp.emp_id)}`)
        .then(data => ({ status: 'ready', data: Array.isArray(data) ? data : [] }))
        .catch(() => ({ status: 'error', data: [] }))
        .then(result => setFilesByEmployee(current => (
          sequence === fileSequence.current && current[emp.emp_id]?.status === 'loading'
            ? { ...current, [emp.emp_id]: result } : current
        )))
    }
  }, [state, openRows, filesByEmployee])

  const toggleRow = empId => {
    const closing = openRows.has(empId)
    setOpenRows(current => {
      const next = new Set(current)
      if (closing) next.delete(empId)
      else next.add(empId)
      return next
    })
    if (closing && filesByEmployee[empId]?.status === 'error') {
      setFilesByEmployee(current => {
        const next = { ...current }
        delete next[empId]
        return next
      })
    }
  }

  const openUpload = async () => {
    setUploadOpen(true)
    if (subfolders.length === 0) {
      try {
        setSubfolders(await apiGet('/documents/subfolders'))
      } catch {
        setSubfolders([])
      }
    }
  }

  const { status, data, total } = state
  const resultsMessage = status === 'ready'
    ? `${total} ${total === 1 ? 'employee' : 'employees'} found`
    : status === 'loading' ? 'Loading employees' : ''

  return (
    <>
      {modal}
      <PageGuide pageId="document-repository" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Document Repository</h2>
          <p>Manage employee 201 files and documents</p>
        </div>
        {isHR() && (
          <button type="button" className="btn btn-primary" onClick={openUpload}>
            Upload Document
          </button>
        )}
      </div>

      <div className="card doc-repository">
        <div className="card-header">
          <h3>Employees ({status === 'ready' ? total : '…'})</h3>
        </div>
        <div className="doc-sr-only" role="status" aria-live="polite">{resultsMessage}</div>
        <EmployeeTable rows={data} label="document employees" dateKey="last_updated" dateLabel="last document updated" loading={status === 'loading'}>
          {rows => (
          <table className="doc-employee-index">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Employee ID</th>
                <th scope="col">Position / Office</th>
                <th scope="col">Last Updated</th>
              </tr>
            </thead>
            <tbody>
              {status === 'loading' && data.length === 0 && (
                <tr><td colSpan="4" className="doc-empty-cell">Loading employees...</td></tr>
              )}
              {status === 'error' && (
                <tr>
                  <td colSpan="4" className="doc-empty-cell" role="alert">
                    <p>The employee list could not be loaded.</p>
                    <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => setReloadKey(key => key + 1)}>
                      Try again
                    </button>
                  </td>
                </tr>
              )}
              {status !== 'error' && rows.map(emp => {
                const open = openRows.has(emp.emp_id)
                const id = panelId(emp.emp_id)
                const name = employeeDisplayName(emp)
                const position = positionAndOffice(emp)
                return (
                  <Fragment key={emp.emp_id}>
                    <tr className={`doc-folder-row${open ? ' is-open' : ''}`} onClick={() => toggleRow(emp.emp_id)}>
                      <td>
                        <button
                          type="button"
                          className="doc-folder-toggle doc-folder-name"
                          aria-expanded={open}
                          aria-controls={id}
                        >
                          <ChevronRightIcon className="doc-folder-chevron" />
                          <FolderIcon className="doc-folder-icon" />
                          <span className="doc-cell-text" title={name}>{name}</span>
                        </button>
                        {emp.status && emp.status !== 'Active' && (
                          <span className="badge badge-default" style={{ marginLeft: 8 }}>{emp.status}</span>
                        )}
                      </td>
                      <td><span className="doc-cell-text" title={emp.emp_id}>{emp.emp_id}</span></td>
                      <td><span className="doc-cell-text" title={position}>{position}</span></td>
                      <td>
                        {emp.last_updated
                          ? formatDocumentDate(emp.last_updated)
                          : <span className="doc-muted"><RecordWarning label="No employee documents" />No files yet</span>}
                      </td>
                    </tr>
                    <tr className={`doc-files-row${open ? ' is-open' : ''}`}>
                      <td colSpan="4">
                        <div id={id} className="doc-files-panel" role="region" aria-label={`${employeeDisplayName(emp)} files`}>
                          <div className="doc-files-inner">
                            <div className="doc-files-content">
                              {(open || filesByEmployee[emp.emp_id]) && (
                                <EmployeeFiles emp={emp} files={filesByEmployee[emp.emp_id]} />
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  </Fragment>
                )
              })}
              {status === 'ready' && rows.length === 0 && (
                <tr>
                  <td colSpan="4" className="doc-empty-cell">
                    No employees found. Check the name or employee ID, or clear the search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          )}
        </EmployeeTable>
      </div>

      {uploadOpen && (
        <DocumentUploadModal
          subfolders={subfolders}
          onClose={() => setUploadOpen(false)}
          onUploaded={() => {
            setUploadOpen(false)
            setReloadKey(key => key + 1)
            showSuccess('The document was uploaded.', 'Document Uploaded')
          }}
        />
      )}
    </>
  )
}
