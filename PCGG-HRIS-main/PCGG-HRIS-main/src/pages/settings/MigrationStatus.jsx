import { useState, useEffect } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { apiGet } from '../../utils/api'
import PageGuide from '../../components/PageGuide'

export default function MigrationStatus() {
  const { user } = useAuth()
  const [status, setStatus] = useState(null)
  const [log, setLog] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        const [st, entries] = await Promise.all([
          apiGet('/migration/status'),
          apiGet('/migration/log?limit=50'),
        ])
        setStatus(st)
        setLog(entries || [])
      } catch (err) {
        setError(err.message || 'Failed to load migration status')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  if (user && user.role !== 'Super Administrator') {
    return <Navigate to="/dashboard" replace />
  }

  return (
    <>
      <PageGuide pageId="migration-status" />
      <div className="page-header">
        <div className="page-header-left">
          <h2>Salary Grade Migration</h2>
          <p>System migration status and employee assignment log</p>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      {loading ? (
        <p style={{ color: 'var(--text-muted)' }}>Loading migration status…</p>
      ) : status && (
        <>
          <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 24 }}>
            <div className="stat-card">
              <div className="stat-card-label">Migration Status</div>
              <div className="stat-card-value" style={{ fontSize: 18 }}>
                {status.isMigrated ? 'Completed' : 'Not run'}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-card-label">Migration Date</div>
              <div className="stat-card-value" style={{ fontSize: 16 }}>
                {status.migrationDate
                  ? new Date(status.migrationDate).toLocaleDateString()
                  : '—'}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-card-label">Positions</div>
              <div className="stat-card-value">{status.positionCount ?? 0}</div>
            </div>
            <div className="stat-card">
              <div className="stat-card-label">Employees Mapped</div>
              <div className="stat-card-value">{status.employeeCount ?? 0}</div>
            </div>
          </div>

          <div className="card">
            <div className="card-header"><h3>Migration Log (latest 50)</h3></div>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Position</th>
                    <th>Grade</th>
                    <th>Step</th>
                    <th>Status</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {log.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>
                        No migration log entries.
                      </td>
                    </tr>
                  ) : log.map(row => (
                    <tr key={`${row.emp_id}-${row.migration_date}`}>
                      <td>
                        <div style={{ fontWeight: 500 }}>
                          {row.first_name} {row.last_name}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{row.emp_id}</div>
                      </td>
                      <td>{row.position_title || '—'}</td>
                      <td>{row.assigned_grade ?? '—'}</td>
                      <td>{row.assigned_step ?? '—'}</td>
                      <td>
                        <span className={`badge badge-${row.migration_status === 'Success' ? 'success' : row.migration_status === 'Warning' ? 'warning' : 'danger'}`}>
                          {row.migration_status}
                        </span>
                      </td>
                      <td>{row.migration_date ? new Date(row.migration_date).toLocaleString() : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  )
}
