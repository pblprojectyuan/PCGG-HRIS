import { useState, useEffect, useCallback } from 'react'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import { useModal } from '../../components/AppModals'
import EmployeeSelect from '../../components/EmployeeSelect'
import './Organization.css'

const STATUSES = ['PERMANENT', 'CO-TERMINUS', 'CONTRACTUAL', 'CASUAL']

function Field({ label, children }) {
  return (
    <div className="form-group" style={{ marginBottom:12 }}>
      <label style={{ fontSize:13, fontWeight:600, display:'block', marginBottom:4 }}>{label}</label>
      {children}
    </div>
  )
}

// ── Add / Edit plantilla item ─────────────────────────────────────
function PlantillaFormModal({ departments, divisions, subUnits, item, onClose, onSaved }) {
  const isEdit = !!item
  const [form, setForm] = useState({
    item_number: item?.item_number || '',
    item_code: item?.item_code || '',
    position_title: item?.position_title || '',
    salary_grade: item?.salary_grade || '',
    appointment_status: item?.appointment_status || 'PERMANENT',
    plantilla_department_id: item?.plantilla_department_id || '',
    plantilla_division_id: item?.plantilla_division_id || '',
    plantilla_sub_unit_id: item?.plantilla_sub_unit_id || '',
  })
  const [saving, setSaving] = useState(false)
  const { modal, showError } = useModal()
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const divOptions = divisions.filter(dv => String(dv.department_id) === String(form.plantilla_department_id))
  const subOptions = subUnits.filter(s =>
    form.plantilla_division_id
      ? String(s.division_id) === String(form.plantilla_division_id)
      : s.division_id === null && String(s.department_id) === String(form.plantilla_department_id))

  const submit = async () => {
    setSaving(true)
    try {
      const payload = {
        ...form,
        salary_grade: parseInt(form.salary_grade, 10),
        plantilla_division_id: form.plantilla_division_id || null,
        plantilla_sub_unit_id: form.plantilla_sub_unit_id || null,
      }
      if (isEdit) {
        await apiPut(`/plantilla/${item.id}`, payload)
      } else {
        await apiPost('/plantilla', payload)
      }
      onSaved()
      onClose()
    } catch (err) {
      showError(err.message, 'Save Failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" style={{ maxWidth:520 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{isEdit ? 'Edit Plantilla Item' : 'New Plantilla Item'}</h3>
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
        <div className="form-grid" style={{ gap:'0 12px' }}>
          <Field label="Item Number *">
            <input value={form.item_number} onChange={e => set('item_number', e.target.value)} placeholder="e.g., PL-2026-001" />
          </Field>
          <Field label="Item Code">
            <input value={form.item_code} onChange={e => set('item_code', e.target.value)} placeholder="e.g., ATTY4-001" />
          </Field>
        </div>
        <Field label="Position Title *">
          <input value={form.position_title} onChange={e => set('position_title', e.target.value)} placeholder="e.g., Attorney IV" />
        </Field>
        <div className="form-grid" style={{ gap:'0 12px' }}>
          <Field label="Salary Grade (1-33) *">
            <input type="number" min="1" max="33" value={form.salary_grade} onChange={e => set('salary_grade', e.target.value)} />
          </Field>
          <Field label="Appointment Status">
            <select value={form.appointment_status} onChange={e => set('appointment_status', e.target.value)}>
              {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Official Plantilla Department *">
          <select value={form.plantilla_department_id}
                  onChange={e => { set('plantilla_department_id', e.target.value); set('plantilla_division_id', '') }}>
            <option value="">— Select department —</option>
            {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Official Plantilla Division / Office">
          <select value={form.plantilla_division_id}
                  onChange={e => { set('plantilla_division_id', e.target.value); set('plantilla_sub_unit_id', '') }}>
            <option value="">— None / department level —</option>
            {divOptions.map(dv => <option key={dv.id} value={dv.id}>{dv.name}</option>)}
          </select>
        </Field>
        <Field label="Official Sub Unit (optional)">
          <select value={form.plantilla_sub_unit_id} onChange={e => set('plantilla_sub_unit_id', e.target.value)}
                  disabled={!subOptions.length}>
            <option value="">{subOptions.length ? '— None —' : '— No sub units under this office —'}</option>
            {subOptions.map(s => <option key={s.id} value={s.id}>{s.description || s.name}</option>)}
          </select>
        </Field>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={saving || !form.item_number || !form.position_title || !form.plantilla_department_id} onClick={submit}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Assign employee to a plantilla item + set actual deployment ───
function AssignModal({ item, departments, divisions, subUnits, employees, onClose, onSaved }) {
  const [empId, setEmpId] = useState('')
  const [deptId, setDeptId] = useState('')
  const [divId, setDivId] = useState('')
  const [secId, setSecId] = useState('')
  const [saving, setSaving] = useState(false)
  const { modal, showError, showAlert } = useModal()

  const divOptions = divisions.filter(dv => String(dv.department_id) === String(deptId))
  const secOptions = subUnits.filter(s =>
    divId ? String(s.division_id) === String(divId)
          : String(s.department_id) === String(deptId) && s.division_id === null)

  const submit = async () => {
    setSaving(true)
    try {
      // 1. Seat the employee on the plantilla item (sets official_*)
      if (empId && !item.occupant_emp_id) {
        await apiPost(`/plantilla/${item.id}/assign`, { emp_id: empId })
      }
      // 2. Apply actual deployment (separate from official plantilla office)
      const target = empId || item.occupant_emp_id
      if (target && divId) {
        await apiPost('/employees/deploy', {
          emp_id: target,
          deployed_department_id: deptId || undefined,
          deployed_division_id: divId,
          deployed_sub_unit_id: secId || undefined,
        })
      }
      showAlert('Assignment saved.', 'Success')
      onSaved()
      onClose()
    } catch (err) {
      showError(err.message, 'Assignment Failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" style={{ maxWidth:560 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Assign / Deploy — {item.item_number}</h3>
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
        <div style={{ background:'var(--bg-secondary, #f5f6fa)', padding:12, borderRadius:8, marginBottom:14, fontSize:13 }}>
          <strong>{item.position_title}</strong> · SG {item.salary_grade} · {item.appointment_status}<br/>
          <span style={{ color:'var(--text-muted)' }}>
            Official office (plantilla): {[item.department_name, item.division_name, item.sub_unit_desc].filter(Boolean).join(' › ')}
          </span>
          {item.occupant_name && (
            <div style={{ marginTop:6 }}>Current occupant: <strong>{item.occupant_name}</strong> ({item.occupant_emp_id})</div>
          )}
        </div>

        {!item.occupant_emp_id && (
          <Field label="Assign Employee to this Plantilla Item">
            <EmployeeSelect employees={employees} value={empId} onChange={setEmpId}
                            showAll={false} placeholder="Search employee to assign..." />
          </Field>
        )}

        <hr style={{ borderColor:'var(--border)', margin:'14px 0' }} />
        <p style={{ fontSize:13, fontWeight:600, margin:'0 0 10px' }}>
          Actual Deployment Location <span style={{ fontWeight:400, color:'var(--text-muted)' }}>(may differ from the official office)</span>
        </p>
        <Field label="Deployed Department">
          <select value={deptId} onChange={e => { setDeptId(e.target.value); setDivId(''); setSecId('') }}>
            <option value="">— Select department —</option>
            {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Deployed Division / Office">
          <select value={divId} onChange={e => { setDivId(e.target.value); setSecId('') }}>
            <option value="">— Select division —</option>
            {divOptions.map(dv => <option key={dv.id} value={dv.id}>{dv.name}</option>)}
          </select>
        </Field>
        <Field label="Deployed Sub Unit (optional)">
          <select value={secId} onChange={e => setSecId(e.target.value)} disabled={!secOptions.length}>
            <option value="">{secOptions.length ? '— None —' : '— No sub units under this office —'}</option>
            {secOptions.map(s => (
              <option key={s.id} value={s.id}>
                {s.description || s.name}
              </option>
            ))}
          </select>
        </Field>

        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={saving || (!empId && !item.occupant_emp_id && !divId)} onClick={submit}>
            {saving ? 'Saving...' : 'Save Assignment'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function PlantillaList() {
  const [items, setItems] = useState([])
  const [departments, setDepartments] = useState([])
  const [divisions, setDivisions] = useState([])
  const [sections, setSections] = useState([])
  const [employees, setEmployees] = useState([])
  const [statusFilter, setStatusFilter] = useState(['PERMANENT', 'CO-TERMINUS'])
  const [occupancy, setOccupancy] = useState('')
  const [loading, setLoading] = useState(true)
  const [formModal, setFormModal] = useState(null)   // null | {} | item
  const [assignFor, setAssignFor] = useState(null)
  const [detailsFor, setDetailsFor] = useState(null)
  const { modal, showError, showConfirm } = useModal()

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams()
      if (statusFilter.length) params.set('status', statusFilter.join(','))
      if (occupancy) params.set('occupancy', occupancy)
      const [p, d, dv, sc, em] = await Promise.all([
        apiGet(`/plantilla?${params}`),
        apiGet('/departments'),
        apiGet('/divisions'),
        apiGet('/sub-units'),
        apiGet('/employees'),
      ])
      setItems(p)
      setDepartments(d)
      setDivisions(dv)
      setSections(sc)
      setEmployees(em)
    } catch (err) {
      showError(err.message, 'Error Loading Plantilla')
    } finally {
      setLoading(false)
    }
  }, [statusFilter, occupancy]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load() }, [load])

  const toggleStatus = s =>
    setStatusFilter(f => f.includes(s) ? f.filter(x => x !== s) : [...f, s])

  const handleVacate = item =>
    showConfirm({
      title: 'Vacate Plantilla Item',
      message: `Remove ${item.occupant_name} from ${item.item_number}?`,
      confirmLabel: 'Vacate',
      onConfirm: async () => {
        try {
          await apiPost(`/plantilla/${item.id}/vacate`, {})
          load()
        } catch (err) {
          showError(err.message, 'Vacate Failed')
        }
      }
    })

  const handleDelete = item =>
    showConfirm({
      title: 'Delete Plantilla Item',
      message: `Delete ${item.item_number} — ${item.position_title}? This cannot be undone.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiPut(`/plantilla/${item.id}/archive`)
          load()
        } catch (err) {
          showError(err.message, 'Delete Failed')
        }
      }
    })

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      {formModal !== null && (
        <PlantillaFormModal departments={departments} divisions={divisions} subUnits={sections}
                            item={formModal.id ? formModal : null}
                            onClose={() => setFormModal(null)} onSaved={load} />
      )}
      {assignFor && (
        <AssignModal item={assignFor} departments={departments} divisions={divisions}
                     subUnits={sections} employees={employees}
                     onClose={() => setAssignFor(null)} onSaved={load} />
      )}
      {detailsFor && (
        <DetailsModal item={detailsFor}
                      onClose={() => setDetailsFor(null)}
                      onEdit={() => { setFormModal(detailsFor); setDetailsFor(null) }}
                      onVacate={() => { const it = detailsFor; setDetailsFor(null); handleVacate(it) }} />
      )}

      <div className="page-header">
        <div className="page-header-left">
          <h2>Plantilla of Positions</h2>
          <p>Position items, occupancy, assignment &amp; deployment</p>
        </div>
        <button className="btn btn-primary" onClick={() => setFormModal({})}>+ Add Plantilla Item</button>
      </div>

      <div className="card" style={{ marginBottom:16, padding:'12px 16px' }}>
        <div style={{ display:'flex', gap:20, alignItems:'center', flexWrap:'wrap' }} className="plantilla-filters">
          <span style={{ fontSize:13, fontWeight:600 }}>Appointment Status:</span>
          {STATUSES.map(s => (
            <label key={s} style={{ display:'flex', gap:6, alignItems:'center', fontSize:13, cursor:'pointer' }}>
              <input type="checkbox" checked={statusFilter.includes(s)} onChange={() => toggleStatus(s)} />
              {s}
            </label>
          ))}
          <span style={{ fontSize:13, fontWeight:600, marginLeft:12 }}>Occupancy:</span>
          <select value={occupancy} onChange={e => setOccupancy(e.target.value)} style={{ width:'auto' }}>
            <option value="">All</option>
            <option value="FILLED">Filled</option>
            <option value="VACANT">Vacant</option>
          </select>
        </div>
      </div>

      <div className="card">
        <div className="table-wrapper">
          <table className="plantilla-table">
            <colgroup>
              <col style={{ width:'8%' }} />
              <col style={{ width:'12%' }} />
              <col style={{ width:'7%' }} />
              <col style={{ width:'4%' }} />
              <col style={{ width:'11%' }} />
              <col style={{ width:'13%' }} />
              <col style={{ width:'10%' }} />
              <col style={{ width:'10%' }} />
              <col style={{ width:'11%' }} />
              <col style={{ width:'14%' }} />
            </colgroup>
            <thead>
              <tr>
                <th>Item Number</th>
                <th>Position Title</th>
                <th>Item Code</th>
                <th style={{ textAlign:'center' }}>SG</th>
                <th>Appointment Status</th>
                <th>Official Dept &amp; Division</th>
                <th style={{ textAlign:'center' }}>Occupancy</th>
                <th>Assigned Employee</th>
                <th>Actual Deployment</th>
                <th style={{ textAlign:'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 && (
                <tr><td colSpan={10} style={{ textAlign:'center', color:'var(--text-muted)', padding:24 }}>
                  No plantilla items match the selected filters.
                </td></tr>
              )}
              {items.map(it => (
                <tr key={it.id} style={it.is_detached_deployment ? { background:'rgba(255,193,7,.08)' } : undefined}>
                  <td><code>{it.item_number}</code></td>
                  <td style={{ fontWeight:500 }}>{it.position_title}</td>
                  <td><code>{it.item_code || '—'}</code></td>
                  <td style={{ textAlign:'center' }}>{it.salary_grade}</td>
                  <td>{it.appointment_status}</td>
                  <td>
                    {[it.department_name, it.division_name, it.sub_unit_desc || it.sub_unit_name]
                      .filter(Boolean).join(' › ')}
                  </td>
                  <td style={{ textAlign:'center' }}>
                    <span className={`badge ${it.occupancy_status === 'FILLED' ? 'badge-success' : 'badge-warning'}`}>
                      {it.occupancy_status}
                    </span>
                  </td>
                  <td>{it.occupant_name || '—'}</td>
                  <td>
                    {it.occupant_emp_id ? (
                      <>
                        {[it.deployed_division_name || it.deployed_department_name,
                          it.deployed_sub_unit_desc || it.deployed_sub_unit
                         ].filter(Boolean).join(' › ') || '—'}
                        {it.is_detached_deployment && (
                          <strong style={{ color:'#b8860b', marginLeft:6 }}>DETACHED</strong>
                        )}
                      </>
                    ) : '—'}
                  </td>
                  <td style={{ textAlign:'center' }}>
                    <div className="plantilla-actions">
                      <button className="btn btn-secondary btn-sm" onClick={() => setDetailsFor(it)}>View Details</button>
                      <button className="btn btn-primary btn-sm" onClick={() => setAssignFor(it)}>Edit Deployment</button>
                      {it.occupancy_status !== 'FILLED' && (
                        <button className="btn btn-danger btn-sm" onClick={() => handleDelete(it)}>Delete</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

// ── Read-only details view for a plantilla item ───────────────────
function DetailsModal({ item, onClose, onEdit, onVacate }) {
  const rows = [
    ['Item Number', item.item_number],
    ['Item Code', item.item_code || '—'],
    ['Position Title', item.position_title],
    ['Salary Grade', `SG ${item.salary_grade}`],
    ['Appointment Status', item.appointment_status],
    ['Official Department', item.department_name],
    ['Official Division / Office', item.division_name || '—'],
    ['Official Sub Unit', item.sub_unit_desc || item.sub_unit_name || '—'],
    ['Occupancy', item.occupancy_status],
    ['Assigned Employee', item.occupant_name ? `${item.occupant_name} (${item.occupant_emp_id})` : '—'],
    ['Actual Deployment',
      item.occupant_emp_id
        ? [item.deployed_division_name || item.deployed_department_name,
           item.deployed_sub_unit_desc || item.deployed_sub_unit
          ].filter(Boolean).join(' › ') || '—'
        : '—'],
  ]
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth:560 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Plantilla Item — {item.item_number}</h3>
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
        <table style={{ fontSize:13 }}>
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td style={{ fontWeight:600, width:'45%', padding:'8px 12px', color:'var(--text-muted)' }}>{k}</td>
                <td style={{ padding:'8px 12px' }}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {item.is_detached_deployment && (
          <p style={{ fontSize:12, color:'#b8860b', margin:'8px 0 0' }}>
            This employee is deployed to a different office than the plantilla item's official division (detached deployment).
          </p>
        )}
        </div>
        <div className="modal-footer">
          {item.occupancy_status === 'FILLED' && (
            <button className="btn btn-danger" onClick={onVacate}>Vacate Item</button>
          )}
          <button className="btn btn-secondary" onClick={onEdit}>Edit Item</button>
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}
