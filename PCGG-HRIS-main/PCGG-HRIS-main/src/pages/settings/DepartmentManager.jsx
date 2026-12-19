import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import DivisionRosterModal from '../organization/DivisionRosterModal'
import { DivisionTable, AddDivisionModal } from '../organization/OrgStructure'
import useReconnectVersion from '../../hooks/useReconnectVersion'
import ActionMenu from '../../components/ActionMenu'
import SubmitButton from '../../components/SubmitButton'
import '../organization/Organization.css'

// ── Department roster modal: official plantilla vs actually deployed ──
function DepartmentRosterModal({ department, onClose }) {
  const [tab, setTab] = useState('deployed')
  const [roster, setRoster] = useState({ deployed: [], official: [] })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setLoading(true)
    setLoadError('')
    Promise.all([
      apiGet(`/departments/${department.id}/employees?type=official`),
      apiGet(`/departments/${department.id}/employees?type=deployed`),
    ]).then(([off, dep]) => {
      setRoster({ official: off.employees, deployed: dep.employees })
    }).catch(err => {
      console.error('Department roster load failed:', err)
      setLoadError('The roster could not be loaded. Check your connection and try again.')
    }).finally(() => setLoading(false))
  }, [department.id, attempt])

  const rows = roster[tab]
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth:1000, width:'95%' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{department.name}</h3>
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <p style={{ color:'var(--text-muted)', fontSize:13, margin:'0 0 12px' }}>
            Employee Roster
          </p>
          <div style={{ display:'flex', gap:8, marginBottom:12 }}>
            <button className={`btn btn-sm ${tab === 'official' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('official')}>
              Official Plantilla Roster ({roster.official.length})
            </button>
            <button className={`btn btn-sm ${tab === 'deployed' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('deployed')}>
              Actually Deployed ({roster.deployed.length})
            </button>
          </div>
          {loading ? (
            <p role="status" style={{ color:'var(--text-muted)', fontSize:13 }}>Loading roster...</p>
          ) : loadError ? (
            <div className="alert alert-danger" role="alert">{loadError}{' '}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAttempt(value => value + 1)}>Retry</button></div>
          ) : rows.length === 0 ? (
            <p style={{ color:'var(--text-muted)', fontSize:13, margin:'8px 0' }}>No employees in this list.</p>
          ) : (
            <div className="table-wrapper" style={{ maxHeight:320, overflowY:'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Division / Sub Unit</th>
                    <th>Position Title</th>
                    <th>Name</th>
                    <th>Status</th>
                    <th style={{ textAlign:'center' }}>SG</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(e => (
                    <tr key={e.emp_id} style={e.is_detached_deployment ? { background:'rgba(255,193,7,.08)' } : undefined}>
                      <td style={{ fontSize:13 }}>
                        {[e.division_name, e.sub_unit_desc || e.sub_unit_name]
                          .filter(Boolean).join(' › ') || '—'}
                        {e.is_detached_deployment && <strong style={{ color:'#b8860b', marginLeft:6 }}>DETACHED</strong>}
                      </td>
                      <td>{e.position_title || '—'}</td>
                      <td style={{ fontWeight:500 }}>{e.full_name}</td>
                      <td>{e.appointment_status || '—'}</td>
                      <td style={{ textAlign:'center' }}>{e.salary_grade || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default function DepartmentManager() {
  const reconnectVersion = useReconnectVersion()
  const [departments, setDepartments] = useState([])
  const [divisions, setDivisions] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [showModal, setShowModal] = useState(false)
  const [editingDept, setEditingDept] = useState(null)
  const [rosterFor, setRosterFor] = useState(null)
  const [divisionRosterFor, setDivisionRosterFor] = useState(null)
  const [divisionFor, setDivisionFor] = useState(null)
  const [expanded, setExpanded] = useState(() => new Set())
  const [showInactive, setShowInactive] = useState(false)
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    let active = true
    loadDepartments(() => active)
    return () => { active = false }
  }, [reconnectVersion])

  const loadDepartments = async (isActive = () => true) => {
    try {
      const [depts, divs] = await Promise.all([apiGet('/departments'), apiGet('/divisions')])
      if (isActive()) {
        setDepartments(depts)
        setDivisions(divs)
        setLoadError('')
        // First visit: open everything when the list is short enough to scan.
        setExpanded(current => (current.size || depts.length > 4 ? current : new Set(depts.map(d => d.id))))
      }
    } catch (err) {
      if (isActive()) {
        console.error('Error loading departments:', err)
        setLoadError('Departments could not be loaded. Check your connection and try again.')
      }
    } finally {
      if (isActive()) setLoading(false)
    }
  }

  const handleArchive = (dept) => {
    showConfirm({
      title: 'Archive department',
      message: `Archive ${dept.name}${dept.code ? ` (${dept.code})` : ''}? It will no longer appear in lists or dropdowns. Its records are kept.`,
      confirmLabel: 'Archive',
      onConfirm: async () => {
        try {
          await apiPut(`/departments/${dept.id}/archive`)
          loadDepartments()
        } catch (err) {
          showError(err.message, 'Department not archived')
        }
      }
    })
  }

  const toggle = id => setExpanded(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })

  if (loading) return <div className="page-content"><p role="status">Loading departments...</p></div>

  const shown = departments.filter(dept => showInactive || dept.is_active)
  const inactiveCount = departments.filter(dept => !dept.is_active).length
  const totals = departments.filter(dept => dept.is_active).reduce((sum, dept) => ({
    divisions: sum.divisions + Number(dept.division_count || 0),
    subUnits: sum.subUnits + Number(dept.sub_unit_count || 0),
    deployed: sum.deployed + Number(dept.deployed_count || 0),
  }), { divisions: 0, subUnits: 0, deployed: 0 })
  const allOpen = shown.length > 0 && shown.every(dept => expanded.has(dept.id))

  return (
    <div className="org-page">
      {modal}
      {rosterFor && <DepartmentRosterModal department={rosterFor} onClose={() => setRosterFor(null)} />}
      {divisionRosterFor && (
        <DivisionRosterModal
          division={divisionRosterFor}
          onClose={() => setDivisionRosterFor(null)}
          onDeleted={loadDepartments}
        />
      )}
      {divisionFor && (
        <AddDivisionModal
          department={divisionFor}
          onClose={() => setDivisionFor(null)}
          onSuccess={() => { loadDepartments(); setExpanded(current => new Set(current).add(divisionFor.id)); setDivisionFor(null) }}
        />
      )}
      <PageGuide pageId="department-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Department Management</h2>
          <p>Departments and the divisions / offices under each one</p>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditingDept(null); setShowModal(true) }}>
          + Add Department
        </button>
      </div>

      {loadError && (
        <div className="alert alert-danger" role="alert">
          {loadError}{' '}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadDepartments()}>Retry</button>
        </div>
      )}

      <ul className="org-summary" aria-label="Organization at a glance">
        <li><span className="org-summary__value">{departments.length - inactiveCount}</span><span className="org-summary__label">Active departments</span></li>
        <li><span className="org-summary__value">{totals.divisions}</span><span className="org-summary__label">Divisions / offices</span></li>
        <li><span className="org-summary__value">{totals.subUnits}</span><span className="org-summary__label">Sub units</span></li>
        <li><span className="org-summary__value">{totals.deployed}</span><span className="org-summary__label">Deployed employees</span></li>
      </ul>

      <div className="org-toolbar">
        <button type="button" className="btn btn-secondary btn-sm" disabled={!shown.length}
          onClick={() => setExpanded(allOpen ? new Set() : new Set(shown.map(dept => dept.id)))}>
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
        {inactiveCount > 0 && (
          <label className="org-toggle">
            <input type="checkbox" checked={showInactive} onChange={event => setShowInactive(event.target.checked)} />
            Show inactive ({inactiveCount})
          </label>
        )}
      </div>

      <ul className="org-dept-list">
        {shown.map(dept => {
          const open = expanded.has(dept.id)
          const panelId = `dept-${dept.id}-divisions`
          return (
            <li key={dept.id} className={`org-dept${open ? ' is-open' : ''}${dept.is_active ? '' : ' is-inactive'}`}>
              <div className="org-dept__row">
                <button type="button" className="org-dept__toggle" aria-expanded={open} aria-controls={panelId} onClick={() => toggle(dept.id)}>
                  <svg className="org-dept__chevron" viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 6 15 12 9 18" /></svg>
                  <span className="org-dept__name">{dept.name}</span>
                  {dept.code && <span className="org-code org-code--inline">{dept.code}</span>}
                  {!dept.is_active && <span className="badge badge-default">Inactive</span>}
                </button>
                <dl className="org-dept__stats">
                  <div><dt>Divisions</dt><dd>{dept.division_count || 0}</dd></div>
                  <div><dt>Sub units</dt><dd>{dept.sub_unit_count || 0}</dd></div>
                  <div><dt>Deployed</dt><dd>{dept.deployed_count || 0}</dd></div>
                </dl>
                <div className="org-dept__actions">
                  <button className="btn btn-secondary btn-sm" onClick={() => setRosterFor(dept)} aria-label={`View roster for ${dept.name}`}>Roster</button>
                  <ActionMenu label={`More actions for ${dept.name}`} items={[
                    { label: 'Add division', onSelect: () => setDivisionFor(dept) },
                    { label: 'Edit department', onSelect: () => { setEditingDept(dept); setShowModal(true) } },
                    { label: 'Archive department', danger: true, onSelect: () => handleArchive(dept) },
                  ]} />
                </div>
              </div>
              {open && (
                <div className="org-dept__panel" id={panelId}>
                  <DivisionTable
                    divisions={divisions.filter(dv => dv.department_id === dept.id)}
                    onViewRoster={setDivisionRosterFor}
                    departmentName={dept.name}
                  />
                  <button type="button" className="btn btn-secondary btn-sm org-dept__add" onClick={() => setDivisionFor(dept)}>
                    + Add division to {dept.code || dept.name}
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {shown.length === 0 && !loadError && (
        <div className="card org-empty">
          <p>No departments yet. Add your first department to get started.</p>
        </div>
      )}

      {showModal && (
        <DepartmentModal
          department={editingDept}
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            loadDepartments()
            setShowModal(false)
          }}
        />
      )}
    </div>
  )
}


function DepartmentModal({ department, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    code: department?.code || '',
    name: department?.name || '',
    description: department?.description || '',
    is_active: department?.is_active ?? true
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)

    try {
      if (department) {
        await apiPut(`/departments/${department.id}`, formData)
      } else {
        await apiPost('/departments', formData)
      }
      onSuccess()
    } catch (err) {
      showError(err.message, `Error ${department ? 'Updating' : 'Creating'} Department`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{department ? 'Edit Department' : 'Add New Department'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Department Code *</label>
              <input
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                placeholder="e.g., HR, IT, FIN"
                required
                disabled={!!department}
                maxLength={10}
              />
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Short code for the department (cannot be changed after creation)
              </small>
            </div>

            <div className="form-group">
              <label>Department Name *</label>
              <input
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., Human Resources"
                required
              />
            </div>

            <div className="form-group">
              <label>Description</label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows="3"
                placeholder="Optional description of the department's role and responsibilities"
              />
            </div>

            <div className="form-group">
              <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={formData.is_active}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                  style={{ marginRight: 8 }}
                />
                <span>Active</span>
              </label>
              <small style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 24 }}>
                Inactive departments won't appear in dropdowns
              </small>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <SubmitButton loading={loading} loadingLabel="Saving department">
              {department ? 'Update Department' : 'Create Department'}
            </SubmitButton>
          </div>
        </form>
      </div>
    </div>
  )
}
