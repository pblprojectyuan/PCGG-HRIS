import { useState, useEffect } from 'react'
import { useData } from '../context/DataContext'
import { useAuth } from '../context/AuthContext'
import PageGuide from '../components/PageGuide'
import Pagination from '../components/Pagination'

export default function AuditTrail() {
  const { getAuditLogs, getEmployees } = useData()
  const { user } = useAuth()
  const [logs, setLogs] = useState([])
  const [employees, setEmployees] = useState([])
  const [selectedLog, setSelectedLog] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage] = useState(20)

  useEffect(() => {
    const load = async () => {
      try {
        const [logsData, empData] = await Promise.all([getAuditLogs(), getEmployees()])
        setLogs(logsData)
        setEmployees(empData)
      } catch (err) { console.error('Load audit error:', err) }
    }
    load()
  }, [])

  const getEmpName = (id) => { const e = employees.find(e => e.emp_id === id); return e ? `${e.first_name} ${e.last_name}` : id }

  // Pagination
  const totalItems = logs.length
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedLogs = logs.slice(startIndex, endIndex)

  const actionColor = {
    'LEAVE_APPROVED': 'success', 'LEAVE_REJECTED': 'danger', 'LEAVE_SUBMITTED': 'info', 'LEAVE_UPDATED': 'info',
    'PAYROLL_CREATED': 'warning', 'PAYROLL_UPDATED': 'warning',
    'USER_LOGIN': 'default',
    'ATTENDANCE_LOGGED': 'info',
    'DEDUCTION_TYPE_CREATED': 'success', 'DEDUCTION_TYPE_UPDATED': 'info', 'DEDUCTION_TYPE_DEACTIVATED': 'danger',
    'EMPLOYEE_DEDUCTION_ASSIGNED': 'success', 'EMPLOYEE_DEDUCTION_UPDATED': 'info', 'EMPLOYEE_DEDUCTION_REMOVED': 'danger',
    'DEPARTMENT_CREATED': 'success', 'DEPARTMENT_UPDATED': 'info', 'DEPARTMENT_DELETED': 'danger',
    'COST_CENTER_CREATED': 'success', 'COST_CENTER_UPDATED': 'info', 'COST_CENTER_DEACTIVATED': 'danger',
    'TAX_DISTRIBUTION_CREATED': 'success', 'TAX_DISTRIBUTION_UPDATED': 'info', 'TAX_DISTRIBUTION_CANCELLED': 'danger',
    'DOCUMENT_UPLOADED': 'success', 'DOCUMENT_DELETED': 'danger',
    'TRAINING_CREATED': 'success', 'TRAINING_UPDATED': 'info',
    'ONBOARDING_CREATED': 'success', 'ONBOARDING_UPDATED': 'info',
  }

  const formatActionName = (action) => {
    return action.split('_').map(word => word.charAt(0) + word.slice(1).toLowerCase()).join(' ')
  }

  const formatDetails = (log) => {
    // Helper to format JSON objects into readable text
    const formatObject = (obj, prefix = '') => {
      if (!obj || typeof obj !== 'object') return String(obj)
      
      return Object.entries(obj)
        .filter(([key, value]) => value !== null && value !== undefined)
        .map(([key, value]) => {
          const label = key.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
          if (typeof value === 'object' && !Array.isArray(value)) {
            return `${label}: ${JSON.stringify(value)}`
          }
          return `${label}: ${value}`
        })
        .join(', ')
    }

    const parts = []

    // Format old/new values for updates
    if (log.old_value && log.new_value) {
      const oldObj = typeof log.old_value === 'string' ? JSON.parse(log.old_value) : log.old_value
      const newObj = typeof log.new_value === 'string' ? JSON.parse(log.new_value) : log.new_value
      
      // Find what changed
      const changes = []
      Object.keys(newObj).forEach(key => {
        if (JSON.stringify(oldObj[key]) !== JSON.stringify(newObj[key])) {
          const label = key.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
          changes.push(`${label}: ${oldObj[key]} → ${newObj[key]}`)
        }
      })
      
      if (changes.length > 0) {
        parts.push(changes.join('; '))
      }
    } else if (log.old_value) {
      parts.push(`Previous: ${formatObject(typeof log.old_value === 'string' ? JSON.parse(log.old_value) : log.old_value)}`)
    } else if (log.new_value) {
      parts.push(`New: ${formatObject(typeof log.new_value === 'string' ? JSON.parse(log.new_value) : log.new_value)}`)
    }

    // Format details
    if (log.details) {
      const detailsObj = typeof log.details === 'string' ? JSON.parse(log.details) : log.details
      const formatted = formatObject(detailsObj)
      if (formatted && !parts.some(p => p.includes(formatted))) {
        parts.push(formatted)
      }
    }

    return parts.length > 0 ? parts.join(' | ') : '—'
  }

  return (
    <>
      <PageGuide pageId="audit-trail" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Audit Trail</h2>
          <p>All system actions are timestamped and logged</p>
        </div>
      </div>

      <div className="alert alert-info" style={{ marginBottom: 20 }}>
        This log is read-only and immutable. All actions performed in the system are recorded here for compliance and DPA 2012 purposes.
      </div>

      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr><th>ID</th><th>Timestamp</th><th>Performed By</th><th>Action</th><th>Entity</th><th>Subject</th><th>Details</th></tr>
            </thead>
            <tbody>
              {paginatedLogs.map(log => (
                <tr key={log.id}>
                  <td><code style={{ fontSize: 12 }}>{log.id}</code></td>
                  <td style={{ fontSize: 12 }}>{new Date(log.created_at).toLocaleString()}</td>
                  <td>
                    <div style={{ fontWeight: 500 }}>{log.performer_name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{log.performed_by}</div>
                  </td>
                  <td><span className={`badge badge-${actionColor[log.action] || 'default'}`}>{formatActionName(log.action)}</span></td>
                  <td>
                    <div style={{ fontSize: 12 }}>{log.entity_type || 'N/A'}</div>
                    {log.entity_id && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>ID: {log.entity_id}</div>}
                  </td>
                  <td>
                    {log.emp_id ? (
                      <>
                        <div style={{ fontWeight: 500 }}>{log.subject_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{log.emp_id}</div>
                      </>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>—</span>
                    )}
                  </td>
                  <td style={{ fontSize: 12, maxWidth: 300 }}>
                    <div style={{ color: 'var(--text-primary)', lineHeight: 1.5 }}>
                      {formatDetails(log)}
                    </div>
                    {(log.details || log.old_value || log.new_value) && (
                      <button 
                        className="btn btn-secondary btn-sm" 
                        style={{ marginTop: 4, fontSize: 11, padding: '2px 8px' }}
                        onClick={() => setSelectedLog(log)}
                      >
                        View Full
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {paginatedLogs.length === 0 && <tr><td colSpan="7" style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>No audit logs.</td></tr>}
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

      {selectedLog && (
        <div className="modal-overlay" onClick={() => setSelectedLog(null)}>
          <div className="modal" style={{ maxWidth: 600 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Audit Log Details</h3>
              <button className="close-btn" onClick={() => setSelectedLog(null)}>×</button>
            </div>
            <div className="modal-body">
              <div className="info-grid">
                <div className="info-item">
                  <label>Log ID</label>
                  <p><code>{selectedLog.id}</code></p>
                </div>
                <div className="info-item">
                  <label>Timestamp</label>
                  <p>{new Date(selectedLog.created_at).toLocaleString()}</p>
                </div>
                <div className="info-item">
                  <label>Action</label>
                  <p><span className={`badge badge-${actionColor[selectedLog.action] || 'default'}`}>{formatActionName(selectedLog.action)}</span></p>
                </div>
                <div className="info-item">
                  <label>Performed By</label>
                  <p>{selectedLog.performer_name} ({selectedLog.performed_by})</p>
                </div>
                {selectedLog.emp_id && (
                  <div className="info-item">
                    <label>Subject</label>
                    <p>{selectedLog.subject_name} ({selectedLog.emp_id})</p>
                  </div>
                )}
                {selectedLog.entity_type && (
                  <div className="info-item">
                    <label>Entity</label>
                    <p>{selectedLog.entity_type} {selectedLog.entity_id && `(ID: ${selectedLog.entity_id})`}</p>
                  </div>
                )}
              </div>

              {selectedLog.old_value && (
                <div style={{ marginTop: 16 }}>
                  <label style={{ fontWeight: 600, marginBottom: 8, display: 'block' }}>Previous Value</label>
                  <pre style={{ 
                    background: 'var(--surface2)', 
                    padding: 12, 
                    borderRadius: 6, 
                    fontSize: 12, 
                    overflow: 'auto',
                    maxHeight: 200
                  }}>
                    {JSON.stringify(
                      typeof selectedLog.old_value === 'string' ? JSON.parse(selectedLog.old_value) : selectedLog.old_value, 
                      null, 
                      2
                    )}
                  </pre>
                </div>
              )}

              {selectedLog.new_value && (
                <div style={{ marginTop: 16 }}>
                  <label style={{ fontWeight: 600, marginBottom: 8, display: 'block' }}>New Value</label>
                  <pre style={{ 
                    background: 'var(--surface2)', 
                    padding: 12, 
                    borderRadius: 6, 
                    fontSize: 12, 
                    overflow: 'auto',
                    maxHeight: 200
                  }}>
                    {JSON.stringify(
                      typeof selectedLog.new_value === 'string' ? JSON.parse(selectedLog.new_value) : selectedLog.new_value, 
                      null, 
                      2
                    )}
                  </pre>
                </div>
              )}

              {selectedLog.details && (
                <div style={{ marginTop: 16 }}>
                  <label style={{ fontWeight: 600, marginBottom: 8, display: 'block' }}>Additional Details</label>
                  <pre style={{ 
                    background: 'var(--surface2)', 
                    padding: 12, 
                    borderRadius: 6, 
                    fontSize: 12, 
                    overflow: 'auto',
                    maxHeight: 200
                  }}>
                    {JSON.stringify(
                      typeof selectedLog.details === 'string' ? JSON.parse(selectedLog.details) : selectedLog.details, 
                      null, 
                      2
                    )}
                  </pre>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setSelectedLog(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
