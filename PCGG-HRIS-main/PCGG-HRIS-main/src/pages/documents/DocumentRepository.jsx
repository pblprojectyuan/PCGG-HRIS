import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { apiGet } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import Pagination from '../../components/Pagination'
import { FolderIcon } from '../../components/Icons'
import { DocumentUploadModal } from './DocumentModals'
import {
  employeeDisplayName,
  formatDocumentDate,
  positionAndOffice,
} from '../../modules/compliance-records/document-rules'

const EMPLOYEES_PER_PAGE = 12
const SEARCH_DELAY_MS = 300

// Employee index: one row per employee, like a folder list. Opening an
// employee goes to their profile on the Documents tab, where the subfolders
// and files live.
export default function DocumentRepository() {
  const { isHR } = useAuth()
  const { modal, showSuccess } = useModal()
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)
  const [state, setState] = useState({ status: 'loading', data: [], total: 0 })
  const [subfolders, setSubfolders] = useState([])
  const [uploadOpen, setUploadOpen] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(1)
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    let cancelled = false
    setState(current => ({ ...current, status: 'loading' }))
    const params = new URLSearchParams({ page: String(page), per_page: String(EMPLOYEES_PER_PAGE) })
    if (search) params.set('search', search)
    apiGet(`/documents/employees?${params.toString()}`)
      .then(result => {
        if (!cancelled) setState({ status: 'ready', data: result.data, total: result.total })
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error', data: [], total: 0 })
      })
    return () => { cancelled = true }
  }, [search, page, reloadKey])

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

  const clearFilters = () => {
    setSearchInput('')
    setSearch('')
    setPage(1)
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

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-body">
          <div className="form-grid" style={{ gridTemplateColumns: '2fr 1fr' }}>
            <div className="form-group">
              <label htmlFor="document-employee-search">Search by Employee Name or ID</label>
              <input
                id="document-employee-search"
                type="search"
                value={searchInput}
                maxLength={100}
                placeholder="e.g. Juan Dela Cruz or PCGG-2024-001"
                autoComplete="off"
                onChange={e => setSearchInput(e.target.value)}
              />
            </div>
            <div className="form-group" style={{ display: 'flex', alignItems: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={clearFilters} style={{ width: '100%' }}>
                Clear Filters
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3>Employees ({status === 'ready' ? total : '…'})</h3>
        </div>
        <div className="doc-sr-only" role="status" aria-live="polite">{resultsMessage}</div>
        <div className="table-wrapper">
          <table>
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
              {status !== 'error' && data.map(emp => (
                <tr key={emp.emp_id}>
                  <td>
                    <Link to={`/employees/${encodeURIComponent(emp.emp_id)}?tab=documents`} className="doc-link doc-folder-name">
                      <FolderIcon className="doc-folder-icon" />
                      {employeeDisplayName(emp)}
                    </Link>
                    {emp.status && emp.status !== 'Active' && (
                      <span className="badge badge-default" style={{ marginLeft: 8 }}>{emp.status}</span>
                    )}
                  </td>
                  <td>{emp.emp_id}</td>
                  <td>{positionAndOffice(emp)}</td>
                  <td>
                    {emp.last_updated
                      ? formatDocumentDate(emp.last_updated)
                      : <span className="doc-muted">No files yet</span>}
                  </td>
                </tr>
              ))}
              {status === 'ready' && data.length === 0 && (
                <tr>
                  <td colSpan="4" className="doc-empty-cell">
                    {search
                      ? 'No employees match your search. Check the spelling or try the employee ID, or clear the filters.'
                      : 'No employees found.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={page}
          totalItems={total}
          itemsPerPage={EMPLOYEES_PER_PAGE}
          onPageChange={setPage}
        />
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
