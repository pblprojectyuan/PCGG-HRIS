import { useState, useEffect } from 'react'
import { apiGet, apiPut } from '../../utils/api'
import { useModal } from '../../components/AppModals'
import './Organization.css'
import EmployeeTable from '../../components/EmployeeTable'

export function RosterTable({ employees }) {
  if (!employees.length) {
    return <p style={{ color:'var(--text-muted)', fontSize:13, margin:'8px 0' }}>No employees in this list.</p>
  }
  return (
    <EmployeeTable rows={employees} label="division roster" className="table-gray" dateKey="date_hired" dateLabel="hire date when recorded">
      {rows => (
      <table>
        <thead>
          <tr>
            <th>Employee</th>
            <th>Position Title</th>
            <th>Item No.</th>
            <th>Item Code</th>
            <th>Status</th>
            <th style={{ textAlign:'center' }}>SG</th>
            <th>Official / Deployed</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(e => (
            <tr key={e.emp_id} style={e.is_detached_deployment ? { background:'rgba(255,193,7,.08)' } : undefined}>
              <td style={{ fontWeight:500 }}>{e.full_name}</td>
              <td>{e.position_title || '—'}</td>
              <td><code>{e.item_number || '—'}</code></td>
              <td><code>{e.item_code || '—'}</code></td>
              <td>{e.appointment_status || '—'}</td>
              <td style={{ textAlign:'center' }}>{e.salary_grade || '—'}</td>
              <td style={{ fontSize:12 }}>
                <div>Official: {e.official_division || e.official_department || '—'}</div>
                <div style={{ color: e.is_detached_deployment ? '#b8860b' : 'var(--text-muted)' }}>
                  Deployed: {[e.deployed_division || e.deployed_department,
                              e.deployed_sub_unit_desc || e.deployed_sub_unit
                             ].filter(Boolean).join(' › ') || '—'}
                  {e.is_detached_deployment && <strong style={{ marginLeft:6 }}>DETACHED</strong>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      )}
    </EmployeeTable>
  )
}

// Division roster drill-down: official plantilla vs actually deployed.
// Shared by Organizational Structure and Department Management.
export default function DivisionRosterModal({ division, onClose, onDeleted }) {
  const [tab, setTab] = useState('deployed')
  const [roster, setRoster] = useState({ deployed: [], official: [] })
  const [loading, setLoading] = useState(true)
  const [deleting, setDeleting] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    setLoading(true)
    setLoadError('')
    Promise.all([
      apiGet(`/divisions/${division.id}/employees?type=official`),
      apiGet(`/divisions/${division.id}/employees?type=deployed`),
    ]).then(([off, dep]) => {
      setRoster({ official: off.employees, deployed: dep.employees })
    }).catch(err => {
      console.error('Division roster load failed:', err)
      setLoadError('The roster could not be loaded. Check your connection and try again.')
    }).finally(() => setLoading(false))
  }, [division.id, attempt])

  const handleDelete = () => showConfirm({
    title: 'Archive division',
    message: `Archive "${division.name}"? It will no longer be listed or assignable. Its records are kept.`,
    confirmLabel: 'Archive',
    confirmClass: 'btn-danger',
    onConfirm: async () => {
      setDeleting(true)
      try {
        await apiPut(`/divisions/${division.id}/archive`)
        onDeleted?.()
        onClose()
      } catch (err) {
        showError(err.message, 'Division not archived')
      } finally {
        setDeleting(false)
      }
    }
  })

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" style={{ maxWidth:1000, width:'95%' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{division.name}</h3>
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <p style={{ color:'var(--text-muted)', fontSize:13, margin:'0 0 12px' }}>
            {division.department_name}
          </p>
          <div style={{ display:'flex', gap:8, marginBottom:12, justifyContent:'space-between' }}>
            <div style={{ display:'flex', gap:8 }}>
              <button className={`btn btn-sm ${tab === 'official' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('official')}>
                Official Plantilla Roster ({roster.official.length})
              </button>
              <button className={`btn btn-sm ${tab === 'deployed' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('deployed')}>
                Actually Deployed ({roster.deployed.length})
              </button>
            </div>
            {onDeleted && (
              <button className="btn btn-danger btn-sm" onClick={handleDelete} disabled={deleting}>
                {deleting ? 'Archiving...' : 'Archive division'}
              </button>
            )}
          </div>
          {loading
            ? <p role="status" style={{ color:'var(--text-muted)', fontSize:13 }}>Loading roster...</p>
            : loadError
              ? <div className="alert alert-danger" role="alert">{loadError}{' '}
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAttempt(value => value + 1)}>Retry</button></div>
              : <RosterTable employees={roster[tab]} />
          }
        </div>
      </div>
    </div>
  )
}
