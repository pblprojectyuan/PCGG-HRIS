import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, apiBlob } from '../../utils/api'
import { saveBlob } from '../../utils/download'
import { useModal } from '../../components/AppModals'
import Pagination from '../../components/Pagination'
import useReconnectVersion from '../../hooks/useReconnectVersion'
import { FolderIcon } from '../../components/Icons'
import {
  folderLabel,
  formatDocumentDate,
  formatFileSize,
} from '../../modules/compliance-records/document-rules'
import {
  AccessLogModal,
  ArchiveDocumentModal,
  DocumentUploadModal,
  RenameDocumentModal,
} from './DocumentModals'

const FILES_PER_PAGE = 10

/**
 * Documents tab of the employee profile: the employee's subfolders and, once
 * one is opened, its files.
 *
 * summary    — { folders: [{ slot, name, document_count, last_updated }], total_documents } or null
 * canManage  — mirrors the server's HR check (upload / rename / view log / archive); the
 *              server enforces it regardless
 * onChanged  — reloads the summary after a change so the tab count stays correct
 */
export default function EmployeeDocumentFolders({ employeeId, employeeName, summary, pdsRecords = [], canManage, canUpload = canManage, onChanged, onRetry, requestedFolder, onFolderChange }) {
  const reconnectVersion = useReconnectVersion()
  const { modal, showError, showSuccess } = useModal()
  const [openSlot, setOpenSlot] = useState(null)
  const [page, setPage] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)
  const [files, setFiles] = useState({ status: 'idle', data: [], total: 0 })
  const [uploadOpen, setUploadOpen] = useState(false)
  const [renaming, setRenaming] = useState(null)
  const [archiving, setArchiving] = useState(null)
  const [viewingLog, setViewingLog] = useState(null)
  const folderButtons = useRef({})
  const lastOpened = useRef(null)

  const folders = summary?.folders || []
  const openFolderName = openSlot ? folderLabel(folders, openSlot) : ''
  const openFolder = openSlot ? folders.find(folder => folder.slot === openSlot) : null
  const requestedMatch = requestedFolder == null ? null : folders.find(folder => String(folder.slot) === requestedFolder)
  const hasSummary = Boolean(summary)

  useEffect(() => {
    if (requestedFolder === undefined || !hasSummary) return
    setPage(1)
    setOpenSlot(requestedMatch?.slot ?? null)
  }, [requestedFolder, requestedMatch?.slot, hasSummary, employeeId])

  useEffect(() => {
    if (!openSlot) return undefined
    let cancelled = false
    setFiles(current => ({ ...current, status: 'loading' }))
    apiGet(`/documents/employees/${encodeURIComponent(employeeId)}/folders/${openSlot}/documents?page=${page}&per_page=${FILES_PER_PAGE}`)
      .then(result => {
        if (cancelled) return
        if (result.data.length === 0 && page > 1) {
          setPage(page - 1)
          return
        }
        setFiles({ status: 'ready', data: result.data, total: result.total })
      })
      .catch(err => {
        if (!cancelled) setFiles({ status: 'error', data: [], total: 0, message: err.message })
      })
    return () => { cancelled = true }
  }, [employeeId, openSlot, page, reloadKey, reconnectVersion])

  // Return keyboard focus to the folder that was just closed.
  useEffect(() => {
    if (openSlot === null && lastOpened.current !== null) {
      folderButtons.current[lastOpened.current]?.focus()
    }
  }, [openSlot])

  const selectFolder = (slot) => {
    lastOpened.current = slot
    setPage(1)
    setFiles({ status: 'loading', data: [], total: 0 })
    setOpenSlot(slot)
    onFolderChange?.(slot)
  }

  const closeFolder = () => {
    setOpenSlot(null)
    onFolderChange?.(null)
  }

  const refreshAfterChange = () => {
    setReloadKey(key => key + 1)
    return onChanged()
  }

  const handleDownload = async (doc) => {
    try {
      const blob = await apiBlob(doc.download_path || `/documents/${doc.id}/download`)
      saveBlob(blob, doc.filename)
    } catch (err) {
      showError(err.message, 'Download Failed')
    }
  }

  const handleDownloadPds = async (record) => {
    try {
      const workbook = await apiBlob(`/pds-records/${encodeURIComponent(record.id)}/source.xlsx`)
      saveBlob(workbook, record.source_name || `PDS-${record.id}.xlsx`)
      showSuccess('The filed PDS workbook was downloaded.', 'Download complete')
    } catch (error) {
      showError(error.message || 'The filed PDS workbook could not be downloaded.', 'Download Failed')
    }
  }

  if (!summary) {
    return (
      <div className="card">
        <div className="card-header"><h3>Employee Documents</h3></div>
        <div className="empty-state" role="alert">
          <p>The documents could not be loaded. You may not have access to this employee's documents.</p>
          {onRetry && (
            <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }} onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <>
      {modal}
      <div className="card">
        <div className="card-header">
          <h3>Employee Documents</h3>
          {canUpload && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setUploadOpen(true)}>
              Quick Upload
            </button>
          )}
        </div>

        <div className="doc-location">
          <nav aria-label="Document location" className="doc-breadcrumb">
            {openSlot ? (
              <>
                <button type="button" className="doc-link" onClick={closeFolder}>Documents</button>
                <span className="doc-crumb-sep" aria-hidden="true">/</span>
                <span aria-current="page">{openFolderName}</span>
              </>
            ) : (
              <span aria-current="page">Documents</span>
            )}
          </nav>
          {openSlot && (
            <button type="button" className="doc-link" onClick={closeFolder}>← Back to folders</button>
          )}
        </div>

        <div className="doc-sr-only" role="status" aria-live="polite">
          {openSlot ? `${openFolderName} opened` : 'Showing all subfolders'}
        </div>

        {requestedFolder != null && !requestedMatch && (
          <p role="alert" className="doc-muted" style={{ padding: '10px 12px' }}>The requested subfolder is unavailable. Select another folder below.</p>
        )}

        {!openSlot && pdsRecords.length > 0 && (
          <section aria-labelledby="employee-imported-pds-heading" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
            <h4 id="employee-imported-pds-heading" style={{ margin: '0 0 8px', fontSize: 14 }}>Imported Personal Data Sheet</h4>
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {pdsRecords.map(record => (
                <li key={record.id} style={{ marginBottom: 4 }}>
                  <button type="button" className="doc-link" onClick={() => handleDownloadPds(record)}>
                    Download filed PDS XLSX {record.id}
                  </button>
                  <Link style={{ marginLeft: 10 }} className="doc-link" to={`/employees/${encodeURIComponent(employeeId)}?tab=pds`}>
                    View PDS profile
                  </Link>
                  <span style={{ marginLeft: 8, color: 'var(--text-muted)', fontSize: 12 }}>
                    Imported {formatDocumentDate(record.imported_at)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!openSlot && (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th scope="col">Folder</th>
                  <th scope="col">Files</th>
                  <th scope="col">Proof status</th>
                  <th scope="col">Last Updated</th>
                </tr>
              </thead>
              <tbody>
                {folders.map(folder => (
                  <tr key={folder.slot}>
                    <td>
                      <button
                        type="button"
                        className="doc-link doc-folder-name"
                        ref={el => { folderButtons.current[folder.slot] = el }}
                        onClick={() => selectFolder(folder.slot)}
                      >
                        <FolderIcon className="doc-folder-icon" />
                        {folder.name}
                      </button>
                    </td>
                    <td>{folder.document_count}</td>
                    <td>
                      {folder.proof?.applicable === false ? (
                        <span className="doc-muted" aria-label="Not applicable">—</span>
                      ) : (
                        <>
                          <span className={`badge ${folder.proof?.complete ? 'badge-success' : 'badge-warning'}`}>
                            {folder.proof ? (folder.proof.complete ? 'Complete' : 'Incomplete') : 'Status unavailable'}
                          </span>
                          {folder.proof && <small style={{ display: 'block' }}>{folder.proof.supported_count} of {folder.proof.required_count} supported</small>}
                        </>
                      )}
                    </td>
                    <td>{formatDocumentDate(folder.last_updated)}</td>
                  </tr>
                ))}
                {folders.length === 0 && (
                  <tr>
                    <td colSpan="4" className="doc-empty-cell">No subfolders are set up yet. Contact ICT.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {openSlot && (
          <>
            {openFolder?.read_only && (
              <p className="doc-muted" role="note" style={{ padding: '10px 16px', margin: 0 }}>
                This folder is filled automatically from the {openSlot === 7 ? 'Leave' : 'Overtime'} module. Files are read-only here; upload other documents to "Other Supporting Documents (Archive)".
              </p>
            )}
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Document Type</th>
                    <th scope="col">File Name</th>
                    <th scope="col">File Size</th>
                    <th scope="col">Upload Date</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {files.status === 'loading' && (
                    <tr><td colSpan="5" className="doc-empty-cell" role="status">Loading documents...</td></tr>
                  )}
                  {files.status === 'error' && (
                    <tr>
                      <td colSpan="5" className="doc-empty-cell" role="alert">
                        <p>The documents in this subfolder could not be loaded.</p>
                        <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => setReloadKey(key => key + 1)}>
                          Try again
                        </button>
                      </td>
                    </tr>
                  )}
                  {files.status === 'ready' && files.data.map(doc => {
                    const name = doc.title || doc.filename
                    return (
                      <tr key={doc.id}>
                        <td><span className="badge badge-primary">{doc.document_type}</span></td>
                        <td>{name}{doc.source_label && <small style={{ display: 'block' }} className="doc-muted">From {doc.source_label}</small>}</td>
                        <td>{formatFileSize(doc.file_size)}</td>
                        <td>{formatDocumentDate(doc.upload_date)}</td>
                        <td>
                          <div className="doc-actions">
                            <button type="button" className="btn btn-secondary btn-sm" aria-label={`Download ${name}`} onClick={() => handleDownload(doc)}>
                              Download
                            </button>
                            {canManage && !doc.read_only && (
                              <>
                                <button type="button" className="btn btn-secondary btn-sm" aria-label={`Rename ${name}`} onClick={() => setRenaming(doc)}>
                                  Rename
                                </button>
                                <button type="button" className="btn btn-secondary btn-sm" aria-label={`View log for ${name}`} onClick={() => setViewingLog(doc)}>
                                  View Log
                                </button>
                                <button type="button" className="btn btn-danger btn-sm" aria-label={`Archive ${name}`} onClick={() => setArchiving(doc)}>
                                  Archive
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                  {files.status === 'ready' && files.data.length === 0 && (
                    <tr>
                      <td colSpan="5" className="doc-empty-cell">
                        No documents in {openFolderName} yet.{canUpload && !openFolder?.read_only ? ' Use Quick Upload to add one.' : ''}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={page}
              totalItems={files.total}
              itemsPerPage={FILES_PER_PAGE}
              onPageChange={setPage}
            />
          </>
        )}
      </div>

      {uploadOpen && (
        <DocumentUploadModal
          fixedEmployee={{ emp_id: employeeId, name: employeeName }}
          subfolders={folders.filter(folder => !folder.read_only)}
          defaultSlot={openSlot && !openFolder?.read_only ? openSlot : ''}
          defaultType="Other"
          proofRequired
          onClose={() => setUploadOpen(false)}
          onUploaded={async (uploaded) => {
            setUploadOpen(false)
            const refreshed = await refreshAfterChange()
            if (refreshed !== false) showSuccess(`The document was uploaded to ${folderLabel(folders, uploaded.subfolder_slot)}.`, 'Document Uploaded')
          }}
        />
      )}

      {renaming && (
        <RenameDocumentModal
          document={renaming}
          onClose={() => setRenaming(null)}
          onRenamed={async () => {
            setRenaming(null)
            const refreshed = await refreshAfterChange()
            if (refreshed !== false) showSuccess('The file was renamed.', 'File Renamed')
          }}
        />
      )}

      {archiving && (
        <ArchiveDocumentModal
          document={archiving}
          onClose={() => setArchiving(null)}
          onArchived={async (doc) => {
            setArchiving(null)
            const refreshed = await refreshAfterChange()
            if (refreshed !== false) showSuccess(`${doc.title || doc.filename} was archived.`, 'Document Archived')
          }}
        />
      )}

      {viewingLog && <AccessLogModal document={viewingLog} onClose={() => setViewingLog(null)} />}
    </>
  )
}
