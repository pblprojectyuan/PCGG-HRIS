import { useState, useEffect } from 'react'
import { apiGet } from '../../utils/api'
import { useModal } from '../../components/AppModals'

function RosterTable({ employees }) {
  if (!employees.length) {
    return <p style={{ color:'var(--text-muted)', fontSize:13, margin:'8px 0' }}>No employees in this list.</p>
  }
  return (
    <div className="table-wrapper" style={{ maxHeight:320, overflowY:'auto' }}>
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
          {employees.map(e => (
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
    </div>
  )
}

function RosterModal({ division, onClose }) {
  const [tab, setTab] = useState('deployed')
  const [roster, setRoster] = useState({ deployed: [], official: [] })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([
      apiGet(`/divisions/${division.id}/employees?type=official`),
      apiGet(`/divisions/${division.id}/employees?type=deployed`),
    ]).then(([off, dep]) => {
      setRoster({ official: off.employees, deployed: dep.employees })
    }).catch(() => {}).finally(() => setLoading(false))
  }, [division.id])

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth:1000, width:'95%' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{division.name}</h3>
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <p style={{ color:'var(--text-muted)', fontSize:13, margin:'0 0 12px' }}>
            {division.department_name}
          </p>
          <div style={{ display:'flex', gap:8, marginBottom:12 }}>
            <button className={`btn btn-sm ${tab === 'official' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('official')}>
              Official Plantilla Roster ({roster.official.length})
            </button>
            <button className={`btn btn-sm ${tab === 'deployed' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('deployed')}>
              Actually Deployed ({roster.deployed.length})
            </button>
          </div>
          {loading
            ? <p style={{ color:'var(--text-muted)', fontSize:13 }}>Loading roster...</p>
            : <RosterTable employees={roster[tab]} />
          }
        </div>
      </div>
    </div>
  )
}

export default function OrgStructure() {
  const [divisions, setDivisions] = useState([])
  const [loading, setLoading] = useState(true)
  const [rosterFor, setRosterFor] = useState(null)
  const { modal, showError } = useModal()

  useEffect(() => {
    apiGet('/divisions')
      .then(setDivisions)
      .catch(err => showError(err.message, 'Error Loading Organization'))
      .finally(() => setLoading(false))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Group divisions by department, preserving order
  const byDept = divisions.reduce((acc, dv) => {
    (acc[dv.department_name] ||= []).push(dv)
    return acc
  }, {})

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      {rosterFor && <RosterModal division={rosterFor} onClose={() => setRosterFor(null)} />}

      <div className="page-header">
        <div className="page-header-left">
          <h2>Organizational Structure</h2>
          <p>Departments, divisions/offices, and deployment sub units</p>
        </div>
      </div>

      {Object.entries(byDept).map(([deptName, divs]) => (
        <div className="card" key={deptName} style={{ marginBottom:16 }}>
          <div className="card-header">
            <h3>{deptName}</h3>
          </div>
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Division / Office</th>
                  <th>Code</th>
                  <th>Sub Units</th>
                  <th style={{ textAlign:'center' }}>Official</th>
                  <th style={{ textAlign:'center' }}>Deployed</th>
                  <th style={{ textAlign:'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {divs.map(dv => (
                  <tr key={dv.id}>
                    <td style={{ fontWeight:500 }}>{dv.name}</td>
                    <td><code>{dv.code || '—'}</code></td>
                    <td style={{ fontSize:13 }}>
                      {dv.sub_units?.length
                        ? dv.sub_units.map(s => (
                            <div key={s.id} style={{ marginBottom:4 }}>
                              {s.description || s.name}
                            </div>
                          ))
                        : '—'}
                    </td>
                    <td style={{ textAlign:'center' }}>{dv.official_count}</td>
                    <td style={{ textAlign:'center' }}>{dv.deployed_count}</td>
                    <td style={{ textAlign:'center' }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => setRosterFor(dv)}>
                        View Division Roster
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </>
  )
}
