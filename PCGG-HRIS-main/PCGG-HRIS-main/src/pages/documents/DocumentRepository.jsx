import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { apiGet } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import EmployeeTable from '../../components/EmployeeTable'
import { ChevronRightIcon, FolderIcon } from '../../components/Icons'
import { DocumentUploadModal } from './DocumentModals'
import {
  employeeDisplayName,
  formatDocumentDate,
  positionAndOffice,
} from '../../modules/compliance-records/document-rules'
import './DocumentRepository.css'
import useReconnectVersion from '../../hooks/useReconnectVersion'

const panelId = empId => `doc-files-${encodeURIComponent(String(empId))}`

function EmployeeFolders({ emp, folders }) {
  if (!folders || folders.status === 'loading') {
    return <p className="doc-files-message" role="status">Loading subfolders...</p>
  }
  if (folders.status === 'error') {
    return <p className="doc-files-message" role="alert">The subfolders could not be loaded. Close and reopen the folder to try again.</p>
  }
  if (folders.data.length === 0) return <p className="doc-files-message">No subfolders are set up yet. Contact ICT.</p>
  return (
    <ul className="doc-subfolder-list" aria-label={`Subfolders for ${employeeDisplayName(emp)}`}>
      {folders.data.map(folder => (
        <li key={folder.slot}>
          <Link className="doc-subfolder-link"
            to={`/employees/${encodeURIComponent(emp.emp_id)}?tab=documents&folder=${encodeURIComponent(folder.slot)}`}>
            <FolderIcon className="doc-folder-icon" />
            <span className="doc-list-content">
              <span className="doc-list-name">{folder.name}</span>
              <span className="doc-list-meta">
                <span>{folder.document_count} {Number(folder.document_count) === 1 ? 'file' : 'files'}</span>
                <span>{folder.last_updated ? formatDocumentDate(folder.last_updated) : 'No files yet'}</span>
              </span>
            </span>
            <ChevronRightIcon className="doc-folder-chevron" />
          </Link>
        </li>
      ))}
    </ul>
  )
}

export default function DocumentRepository() {
  const reconnectVersion = useReconnectVersion()
  const { isHR } = useAuth()
  const { modal, showSuccess } = useModal()
  const [reloadKey, setReloadKey] = useState(0)
  const [state, setState] = useState({ status: 'loading', data: [], total: 0 })
  const [subfolders, setSubfolders] = useState([])
  const [uploadOpen, setUploadOpen] = useState(false)
  const [openRows, setOpenRows] = useState(() => new Set())
  const [foldersByEmployee, setFoldersByEmployee] = useState({})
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
        setFoldersByEmployee({})
        setState({ status: 'ready', data: result.data, total: result.total })
      })
      .catch(err => {
        console.error('Document employee list load error:', err)
        if (!cancelled) setState({ status: 'error', data: [], total: 0 })
      })
    return () => { cancelled = true }
  }, [reloadKey, reconnectVersion])

  useEffect(() => {
    if (state.status !== 'ready') return
    const index = state.data
    for (const emp of index) {
      if (!openRows.has(emp.emp_id) || foldersByEmployee[emp.emp_id]) continue
      setFoldersByEmployee(current => ({ ...current, [emp.emp_id]: { status: 'loading', data: [] } }))
      const sequence = fileSequence.current
      apiGet(`/documents/employees/${encodeURIComponent(emp.emp_id)}/folders`)
        .then(summary => {
          if (!Array.isArray(summary?.folders)) throw new Error('Invalid subfolder response')
          return { status: 'ready', data: summary.folders }
        })
        .catch(error => {
          console.error('Document subfolders load error:', error)
          return { status: 'error', data: [] }
        })
        .then(result => setFoldersByEmployee(current => (
          sequence === fileSequence.current && current[emp.emp_id]?.status === 'loading'
            ? { ...current, [emp.emp_id]: result } : current
        )))
    }
  }, [state, openRows, foldersByEmployee])

  const toggleRow = empId => {
    const closing = openRows.has(empId)
    setOpenRows(current => {
      const next = new Set(current)
      if (closing) next.delete(empId)
      else next.add(empId)
      return next
    })
    if (closing && foldersByEmployee[empId]?.status === 'error') {
      setFoldersByEmployee(current => {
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
            <div className="doc-employee-index">
              {status === 'loading' && data.length === 0 && (
                <p className="doc-empty-cell" role="status">Loading employees...</p>
              )}
              {status === 'error' && (
                <div className="doc-empty-cell" role="alert">
                  <p>The employee list could not be loaded.</p>
                  <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => setReloadKey(key => key + 1)}>
                    Try again
                  </button>
                </div>
              )}
              {status !== 'error' && rows.length > 0 && (
                <ul className="doc-employee-list" aria-label="Employee folders">
                  {rows.map(emp => {
                    const open = openRows.has(emp.emp_id)
                    const id = panelId(emp.emp_id)
                    const name = employeeDisplayName(emp)
                    const position = positionAndOffice(emp)
                    return (
                      <li key={emp.emp_id} className={`doc-folder-row${open ? ' is-open' : ''}`}>
                        <button
                          type="button"
                          className="doc-folder-toggle"
                          aria-label={name}
                          aria-describedby={`${id}-details`}
                          aria-expanded={open}
                          aria-controls={id}
                          onClick={() => toggleRow(emp.emp_id)}
                        >
                          <ChevronRightIcon className="doc-folder-chevron" />
                          <FolderIcon className="doc-folder-icon" />
                          <span className="doc-list-content">
                            <span className="doc-list-name" title={name}>{name}</span>
                            <span id={`${id}-details`} className="doc-list-meta">
                              <span title={emp.emp_id}>{emp.emp_id}</span>
                              <span title={position}>{position}</span>
                              <span>{emp.document_count} {Number(emp.document_count) === 1 ? 'file' : 'files'}</span>
                              <span>{emp.last_updated ? formatDocumentDate(emp.last_updated) : 'No files yet'}</span>
                              {emp.status && emp.status !== 'Active' && <span>{emp.status}</span>}
                            </span>
                          </span>
                        </button>
                        <div id={id} className="doc-files-panel" role="region" aria-label={`${name} subfolders`}>
                          <div className="doc-files-inner">
                            <div className="doc-files-content">
                              {(open || foldersByEmployee[emp.emp_id]) && (
                                <EmployeeFolders emp={emp} folders={foldersByEmployee[emp.emp_id]} />
                              )}
                            </div>
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
              {status === 'ready' && rows.length === 0 && (
                <p className="doc-empty-cell">
                  No employees found. Check the name or employee ID, or clear the search.
                </p>
              )}
            </div>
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
