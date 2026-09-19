import { useState, useEffect } from 'react'
import { useAuth } from '../../context/AuthContext'
import { apiGet, apiDelete, API_BASE, getToken } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import Pagination from '../../components/Pagination'

export default function DocumentRepository() {
  const { isHR } = useAuth()
  const [documents, setDocuments] = useState([])
  const [employees, setEmployees] = useState([])
  const [loading, setLoading] = useState(true)
  const [filters, setFilters] = useState({ emp_id: '', document_type: '' })
  const [uploading, setUploading] = useState(false)
  const [showUploadModal, setShowUploadModal] = useState(false)
  const [selectedDoc, setSelectedDoc] = useState(null)
  const { modal, showError, showAlert, showConfirm } = useModal()
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage] = useState(12)

  useEffect(() => {
    loadData()
  }, [])

  const loadData = async () => {
    try {
      const empsData = await apiGet('/employees')
      console.log('Loaded employees:', empsData)
      setEmployees(empsData || [])
    } catch (err) {
      console.error('Error loading employees:', err)
      setEmployees([])
    }

    try {
      const docsData = await apiGet('/documents')
      console.log('Loaded documents:', docsData)
      setDocuments(docsData || [])
    } catch (err) {
      console.error('Error loading documents:', err)
      setDocuments([])
    }

    setLoading(false)
  }

  const handleUpload = async (e) => {
    e.preventDefault()
    const form = e.target
    const formData = new FormData()
    const fileInput = form.querySelector('input[type="file"]')
    if (!fileInput || !fileInput.files || !fileInput.files[0]) {
      showAlert('Please select a file to upload.', 'No File Selected')
      return
    }
    formData.append('file', fileInput.files[0])
    formData.append('emp_id', form.emp_id.value)
    formData.append('document_type', form.document_type.value)
    formData.append('title', fileInput.files[0].name)
    formData.append('description', form.notes?.value || '')
    formData.append('is_confidential', 'false')
    setUploading(true)
    try {
      const response = await fetch(`${API_BASE}/documents/upload`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${getToken()}` },
        body: formData
      })
      if (!response.ok) {
        const err = await response.json()
        throw new Error(err.error || 'Upload failed')
      }
      setShowUploadModal(false)
      loadData()
    } catch (err) {
      showError(err.message, 'Upload Failed')
    } finally {
      setUploading(false)
    }
  }

  const handleDelete = (id) => {
    showConfirm({
      title: 'Delete Document',
      message: 'Are you sure you want to delete this document? This cannot be undone.',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiDelete(`/documents/${id}`)
          loadData()
        } catch (err) {
          showError(err.message, 'Error Deleting Document')
        }
      }
    })
  }

  const handleDownload = async (doc) => {
    try {
      const response = await fetch(`${API_BASE}/documents/${doc.id}/download`, {
        headers: { 'Authorization': `Bearer ${getToken()}` }
      })
      if (!response.ok) throw new Error('Download failed')
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = doc.filename
      a.click()
      window.URL.revokeObjectURL(url)
    } catch (err) {
      showError(err.message, 'Download Failed')
    }
  }

  const filteredDocs = documents.filter(doc => {
    if (filters.emp_id && doc.emp_id !== filters.emp_id) return false
    if (filters.document_type && doc.document_type !== filters.document_type) return false
    return true
  })

  // Pagination
  const totalItems = filteredDocs.length
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedDocs = filteredDocs.slice(startIndex, endIndex)

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1)
  }, [filters.emp_id, filters.document_type])

  const documentTypes = [
    'Birth Certificate', 'Marriage Certificate', 'Diploma', 'Transcript of Records',
    'PDS', 'NBI Clearance', 'Medical Certificate', 'TIN ID', 'SSS ID',
    'PhilHealth ID', 'Pag-IBIG ID', 'Contract', 'Appointment Letter', 
    'NOSA', 'Promotion Document', 'Performance Evaluation', 'Training Certificate',
    'Disciplinary Action', 'Employment Contract', 'Clearance Document', 'Other'
  ]

  if (loading) return <div className="page-content"><p>Loading...</p></div>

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
          <button className="btn btn-primary" onClick={() => setShowUploadModal(true)}>
            Upload Document
          </button>
        )}
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-body">
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <div className="form-group">
              <label>Filter by Employee</label>
              <select value={filters.emp_id} onChange={e => setFilters({ ...filters, emp_id: e.target.value })}>
                <option value="">All Employees</option>
                {employees.map(emp => (
                  <option key={emp.emp_id} value={emp.emp_id}>
                    {emp.first_name} {emp.last_name} ({emp.emp_id})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Filter by Document Type</label>
              <select value={filters.document_type} onChange={e => setFilters({ ...filters, document_type: e.target.value })}>
                <option value="">All Types</option>
                {documentTypes.map(type => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </div>
            <div className="form-group" style={{ display: 'flex', alignItems: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setFilters({ emp_id: '', document_type: '' })} style={{ width: '100%' }}>
                Clear Filters
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3>Documents ({filteredDocs.length})</h3>
        </div>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Document Type</th>
                <th>Title</th>
                <th>File Size</th>
                <th>Uploaded By</th>
                <th>Upload Date</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedDocs.map(doc => {
                const emp = employees.find(e => e.emp_id === doc.emp_id)
                return (
                  <tr key={doc.id}>
                    <td>
                      <div style={{ fontWeight: 500 }}>
                        {emp ? `${emp.first_name} ${emp.last_name}` : doc.emp_id}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{doc.emp_id}</div>
                    </td>
                    <td>
                      <span className="badge badge-primary">{doc.document_type}</span>
                    </td>
                    <td>{doc.title || doc.filename}</td>
                    <td>{doc.file_size ? (doc.file_size / 1024).toFixed(2) + ' KB' : '—'}</td>
                    <td>{doc.uploaded_by}</td>
                    <td>{new Date(doc.upload_date).toLocaleDateString()}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => handleDownload(doc)}>
                          Download
                        </button>
                        {isHR() && (
                          <>
                            <button className="btn btn-secondary btn-sm" onClick={() => setSelectedDoc(doc)}>
                              View Log
                            </button>
                            <button className="btn btn-danger btn-sm" onClick={() => handleDelete(doc.id)}>
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
              {paginatedDocs.length === 0 && (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                    No documents found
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

      {showUploadModal && (
        <UploadModal
          employees={employees}
          documentTypes={documentTypes}
          onClose={() => setShowUploadModal(false)}
          onUpload={handleUpload}
          uploading={uploading}
        />
      )}

      {selectedDoc && (
        <AccessLogModal
          document={selectedDoc}
          onClose={() => setSelectedDoc(null)}
        />
      )}
    </>
  )
}

function UploadModal({ employees, documentTypes, onClose, onUpload, uploading }) {
  const [dragActive, setDragActive] = useState(false)
  const [selectedFile, setSelectedFile] = useState(null)
  const { modal, showAlert } = useModal()

  const handleDrag = (e) => {
    e.preventDefault(); e.stopPropagation()
    if (e.type === 'dragenter' || e.type === 'dragover') setDragActive(true)
    else if (e.type === 'dragleave') setDragActive(false)
  }

  const handleDrop = (e) => {
    e.preventDefault(); e.stopPropagation()
    setDragActive(false)
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0]
      if (file.size > 10 * 1024 * 1024) {
        showAlert('File size must be less than 10MB.', 'File Too Large')
        return
      }
      setSelectedFile(file)
      const fileInput = document.getElementById('file-input')
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(file)
      fileInput.files = dataTransfer.files
    }
  }

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0]
      if (file.size > 10 * 1024 * 1024) {
        showAlert('File size must be less than 10MB.', 'File Too Large')
        e.target.value = ''
        return
      }
      setSelectedFile(file)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Upload Document</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={onUpload}>
          <div className="modal-body">
            <div className="form-group">
              <label>Employee *</label>
              <select name="emp_id" required>
                <option value="">Select Employee</option>
                {employees.length === 0 ? (
                  <option disabled>No employees found</option>
                ) : (
                  employees.map(emp => (
                    <option key={emp.emp_id} value={emp.emp_id}>
                      {emp.first_name} {emp.last_name} ({emp.emp_id})
                    </option>
                  ))
                )}
              </select>
              {employees.length === 0 && (
                <small style={{ color: 'var(--danger)', marginTop: 4, display: 'block' }}>
                  No employees available. Please add employees first.
                </small>
              )}
            </div>

            <div className="form-group">
              <label>Document Type *</label>
              <select name="document_type" required>
                <option value="">Select Type</option>
                {documentTypes.map(type => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label>Document Title *</label>
              <input
                type="text"
                name="title"
                placeholder="e.g. NBI Clearance 2025"
                required
              />
              <small style={{ color: 'var(--text-muted)', fontSize: 11, marginTop: 4, display: 'block' }}>
                Enter a descriptive title for this document
              </small>
            </div>

            <div className="form-group">
              <label>File * (Max 10MB, PDF/DOC/DOCX/JPG/PNG)</label>
              <div
                className={`file-drop-zone ${dragActive ? 'active' : ''}`}
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                style={{
                  border: '2px dashed var(--border)',
                  borderRadius: 8,
                  padding: 40,
                  textAlign: 'center',
                  background: dragActive ? 'var(--surface2)' : 'var(--surface1)',
                  cursor: 'pointer'
                }}
              >
                <input
                  type="file"
                  name="file"
                  onChange={handleFileChange}
                  accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                  required
                  style={{ display: 'none' }}
                  id="file-input"
                />
                <label htmlFor="file-input" style={{ cursor: 'pointer', display: 'block' }}>
                  {selectedFile ? (
                    <div>
                      <p style={{ fontWeight: 600, marginBottom: 4 }}>{selectedFile.name}</p>
                      <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p style={{ fontSize: 32, marginBottom: 8 }}>📁</p>
                      <p style={{ fontWeight: 600, marginBottom: 4 }}>Drop file here or click to browse</p>
                      <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Supported: PDF, DOC, DOCX, JPG, PNG (Max 10MB)
                      </p>
                    </div>
                  )}
                </label>
              </div>
            </div>

            <div className="form-group">
              <label>Notes</label>
              <textarea name="notes" rows="2" placeholder="Optional notes about this document" />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={uploading}>
              {uploading ? 'Uploading...' : 'Upload'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function AccessLogModal({ document, onClose }) {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const loadLogs = async () => {
      try {
        const data = await apiGet(`/documents/${document.id}/access-log`)
        setLogs(data)
      } catch (err) {
        console.error('Error loading access log:', err)
      } finally {
        setLoading(false)
      }
    }
    loadLogs()
  }, [document.id])

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Access Log: {document.filename}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          {loading ? (
            <p style={{ textAlign: 'center', padding: 20 }}>Loading...</p>
          ) : logs.length === 0 ? (
            <p style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>No access logs</p>
          ) : (
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Action</th>
                    <th>User</th>
                    <th>Timestamp</th>
                    <th>IP Address</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log, idx) => {
                    const action = log.action?.toUpperCase() || 'UNKNOWN'
                    const badgeColor = action === 'DOWNLOAD' ? 'primary' : action === 'VIEW' ? 'success' : action === 'DELETE' ? 'danger' : action === 'UPLOAD' ? 'warning' : 'default'
                    return (
                      <tr key={idx}>
                        <td>
                          <span className={`badge badge-${badgeColor}`}>
                            {action}
                          </span>
                        </td>
                        <td>{log.accessed_by}</td>
                        <td>{log.timestamp ? new Date(log.timestamp).toLocaleString() : '—'}</td>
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
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}
