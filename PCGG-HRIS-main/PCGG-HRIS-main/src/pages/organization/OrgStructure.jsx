import { useState, useEffect } from 'react'
import { apiGet, apiPost } from '../../utils/api'
import { useModal } from '../../components/AppModals'
import DivisionRosterModal from './DivisionRosterModal'
import SubmitButton from '../../components/SubmitButton'
import useReconnectVersion from '../../hooks/useReconnectVersion'
import './Organization.css'

// ── Quick-add a division under a specific department ─────────────
export function AddDivisionModal({ department, onClose, onSuccess }) {
  const [formData, setFormData] = useState({ name: '', code: '' })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      await apiPost('/divisions', { ...formData, department_id: department.id })
      onSuccess()
    } catch (err) {
      showError(err.message, 'Error Creating Division')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Add Division / Office</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Parent Department</label>
              <input value={department.name} disabled />
            </div>
            <div className="form-group">
              <label>Division / Office Name *</label>
              <input
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., Accounting Division"
                required
              />
            </div>
            <div className="form-group">
              <label>Code</label>
              <input
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                placeholder="e.g., FAD-ACCT"
                maxLength={40}
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <SubmitButton loading={loading} disabled={!formData.name} loadingLabel="Creating division">Create Division</SubmitButton>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function OrgStructure() {
  const reconnectVersion = useReconnectVersion()
  const [departments, setDepartments] = useState([])
  const [divisions, setDivisions] = useState([])
  const [loading, setLoading] = useState(true)
  const [rosterFor, setRosterFor] = useState(null)
  const [divisionFor, setDivisionFor] = useState(null)
  const { modal, showError } = useModal()

  const load = (isActive = () => true) =>
    Promise.all([apiGet('/departments'), apiGet('/divisions')])
      .then(([depts, divs]) => { if (isActive()) { setDepartments(depts); setDivisions(divs) } })
      .catch(err => { if (isActive()) showError(err.message, 'Error Loading Organization') })
      .finally(() => { if (isActive()) setLoading(false) })

  useEffect(() => {
    let active = true
    load(() => active)
    return () => { active = false }
  }, [reconnectVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      {rosterFor && (
        <DivisionRosterModal
          division={rosterFor}
          onClose={() => setRosterFor(null)}
          onDeleted={load}
        />
      )}
      {divisionFor && (
        <AddDivisionModal
          department={divisionFor}
          onClose={() => setDivisionFor(null)}
          onSuccess={() => { load(); setDivisionFor(null) }}
        />
      )}

      <div className="page-header">
        <div className="page-header-left">
          <h2>Organizational Structure</h2>
          <p>Departments, divisions/offices, and deployment sub units</p>
        </div>
      </div>

      {departments.filter(d => d.is_active).map(dept => {
        const divs = divisions.filter(dv => dv.department_id === dept.id)
        return (
          <div className="card" key={dept.id} style={{ marginBottom:16 }}>
            <div className="card-header">
              <h3>{dept.name} {dept.code && <span className="org-code org-code--inline">{dept.code}</span>}</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => setDivisionFor(dept)}>
                + Add Division
              </button>
            </div>
            <DivisionTable divisions={divs} onViewRoster={setRosterFor} departmentName={dept.name} />
          </div>
        )
      })}
    </>
  )
}

// Divisions under one department; shared with Department Management.
// One row per division: name with its code underneath, sub units as a count that
// expands to the list, head counts, and a single Roster action.
export function DivisionTable({ divisions, onViewRoster, departmentName }) {
  if (!divisions.length) {
    return <p className="org-div-empty">No divisions under {departmentName || 'this department'} yet.</p>
  }
  return (
    <div className="table-wrapper table-gray org-div-table-wrap">
      <table className="org-div-table">
        <colgroup><col /><col className="org-col-sub" /><col className="org-col-num" /><col className="org-col-num" /><col className="org-col-act" /></colgroup>
        <thead>
          <tr>
            <th scope="col">Division / Office</th>
            <th scope="col">Sub units</th>
            <th scope="col" className="org-num">Official</th>
            <th scope="col" className="org-num">Deployed</th>
            <th scope="col" className="org-act"><span className="doc-sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {divisions.map(dv => {
            const subUnits = dv.sub_units || []
            return (
              <tr key={dv.id}>
                <td>
                  <span className="org-div-name">{dv.name}</span>
                  {dv.code && <span className="org-code">{dv.code}</span>}
                </td>
                <td>
                  {subUnits.length === 0 ? <span className="org-muted">None</span> : (
                    <details className="org-subunits">
                      <summary>{subUnits.length} sub unit{subUnits.length === 1 ? '' : 's'}</summary>
                      <ul>{subUnits.map(unit => <li key={unit.id}>{unit.description || unit.name}</li>)}</ul>
                    </details>
                  )}
                </td>
                <td className="org-num">{dv.official_count ?? 0}</td>
                <td className="org-num">{dv.deployed_count ?? 0}</td>
                <td className="org-act">
                  <button className="btn btn-secondary btn-sm" onClick={() => onViewRoster(dv)} aria-label={`View roster for ${dv.name}`}>
                    Roster
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
