import { Fragment, useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { apiGet, apiPost } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import EmployeeTable from '../../components/EmployeeTable'
import { useModal } from '../../components/AppModals'
import { NAME_EXTENSIONS, NAME_EXTENSION_LABELS } from '../../utils/pdsValidation'
import PDSForm from './PDSForm'

const normType = s => (s || '').replace(/[\s-]/g, '').toUpperCase()

function Modal({ onClose, onSave, departments, positions, existingEmails }) {
  const [form, setForm] = useState({
    emp_id: '', first_name: '', last_name: '', middle_name: '', name_extension: '', name_extension_other: '',
    email: '', password: 'pcgg1234', role: 'Regular Employee',
    deployed_department_id: '', deployed_division_id: '', deployed_sub_unit_id: '', plantilla_id: '',
    position: '', employee_type: '', grade: '', step: 1, status: 'Active', date_hired: '',
    leave_balances: { vacation_leave: 15, sick_leave: 15 }, biometric_id: '',
    pds: null,
  })
  const [divisions, setDivisions] = useState([])
  const [subUnits, setSubUnits] = useState([])
  const [plantillaItems, setPlantillaItems] = useState([])
  const [employmentTypes, setEmploymentTypes] = useState([])
  const [salaryGrades, setSalaryGrades] = useState([])
  const [saving, setSaving] = useState(false)
  const [emailError, setEmailError] = useState('')
  const { modal, showAlert } = useModal()

  useEffect(() => {
    apiGet('/employees/next-id')
      .then(({ emp_id, biometric_id }) => setForm(f => ({ ...f, emp_id, biometric_id })))
      .catch(() => {})
    Promise.all([
      apiGet('/divisions').catch(() => []),
      apiGet('/sub-units').catch(() => []),
      apiGet('/plantilla').catch(() => []),
      apiGet('/employment-types?is_active=true').catch(() => []),
      apiGet('/salary-grades').catch(() => []),
    ]).then(([dv, su, pl, et, grades]) => { setDivisions(dv); setSubUnits(su); setPlantillaItems(pl); setEmploymentTypes(et); setSalaryGrades(grades) })
  }, [])

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const seat = plantillaItems.find(p => String(p.id) === String(form.plantilla_id))
  const maxStep = seat?.salary_grade === 33 ? 2 : 8
  const deptDivisions = divisions.filter(dv => String(dv.department_id) === String(form.deployed_department_id))
  const availableSubUnits = subUnits.filter(s => form.deployed_division_id
    ? String(s.division_id) === String(form.deployed_division_id)
    : (s.division_id == null && String(s.department_id) === String(form.deployed_department_id)))
  const availableItems = plantillaItems
    .filter(p => p.occupancy_status === 'VACANT' && p.is_active !== false)
    .filter(p => form.deployed_division_id
      ? String(p.plantilla_division_id) === String(form.deployed_division_id)
      : String(p.plantilla_department_id) === String(form.deployed_department_id))

  const handleDeptChange = (deptId) => setForm(f => ({
    ...f, deployed_department_id: deptId, deployed_division_id: '', deployed_sub_unit_id: '',
    plantilla_id: '', ...(f.plantilla_id ? { position: '', employee_type: '' } : {}),
  }))
  const handleDivChange = (divId) => setForm(f => {
    const keep = seat && String(seat.plantilla_division_id) === String(divId)
    return {
      ...f, deployed_division_id: divId, deployed_sub_unit_id: '',
      ...(keep || !f.plantilla_id ? {} : { plantilla_id: '', position: '', employee_type: '' }),
    }
  })
  const handlePlantillaChange = (id) => {
    const item = plantillaItems.find(p => String(p.id) === String(id))
    if (!item) { setForm(f => ({ ...f, plantilla_id: '', position: '', employee_type: '', grade: '', step: 1 })); return }
    const type = employmentTypes.find(t => normType(t.name) === normType(item.appointment_status))
    setForm(f => ({
      ...f, plantilla_id: item.id, position: item.position_title,
      grade: item.salary_grade,
      employee_type: type?.name || f.employee_type,
      step: f.step > (item.salary_grade === 33 ? 2 : 8) ? 1 : f.step,
      deployed_sub_unit_id: f.deployed_sub_unit_id || item.plantilla_sub_unit_id || '',
    }))
  }

  const handleEmailChange = (email) => {
    set('email', email)
    // Check for duplicate email
    if (email && existingEmails.includes(email.toLowerCase())) {
      setEmailError('This email is already in use')
    } else {
      setEmailError('')
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    
    // Validate email
    if (emailError) {
      showAlert('Please use a different email address. This email is already registered.', 'Duplicate Email')
      return
    }
    if (!form.position.trim()) {
      showAlert('Pick a plantilla item or enter a position title.', 'Position Required')
      return
    }
    if (!form.plantilla_id && !form.employee_type) {
      showAlert('Select the employment type for an employee without a plantilla item.', 'Employment Type Required')
      return
    }
    if (!form.plantilla_id && !form.grade) {
      showAlert('Select a salary grade and step after reviewing the employee record.', 'Salary Grade Required')
      return
    }
    
    // The employees table has no top-level middle_name/name_extension
    // columns — they belong in the PDS (CS Form No. 212) JSON blob.
    const { middle_name, name_extension, name_extension_other, ...rest } = form
    const toId = v => (v === '' || v == null ? null : parseInt(v, 10))
    setSaving(true)
    try {
      await onSave({
        ...rest,
        deployed_department_id: toId(form.deployed_department_id),
        deployed_division_id: toId(form.deployed_division_id),
        deployed_sub_unit_id: toId(form.deployed_sub_unit_id),
        plantilla_id: toId(form.plantilla_id),
        grade: form.plantilla_id ? undefined : toId(form.grade),
        biometric_id: form.biometric_id === '' ? null : toId(form.biometric_id),
        pds: { ...(form.pds || {}), middle_name, name_extension, name_extension_other },
      })
    } catch (err) {
      showAlert(err.message || 'Failed to save employee.', 'Error')
    }
    setSaving(false)
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Add New Employee</h3>
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-grid">
              <div className="form-group">
                <label>Employee ID</label>
                <input value={form.emp_id} readOnly disabled required style={{ backgroundColor: 'var(--surface-muted, #f3f4f6)', cursor: 'not-allowed' }} />
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>Auto-generated</div>
              </div>
              <div className="form-group">
                <label>Date Hired</label>
                <input type="date" value={form.date_hired} onChange={e => set('date_hired', e.target.value)} required />
              </div>
              <div className="form-group">
                <label>First Name</label>
                <input value={form.first_name} onChange={e => set('first_name', e.target.value)} required />
              </div>
              <div className="form-group">
                <label>Last Name</label>
                <input value={form.last_name} onChange={e => set('last_name', e.target.value)} required />
              </div>
              <div className="form-group">
                <label>Biometric ID</label>
                <input type="number" min="0" step="1" value={form.biometric_id ?? ''}
                  onChange={e => set('biometric_id', e.target.value)} required />
                <small>Review against the PDS and biometric system before saving.</small>
              </div>
              <div className="form-group">
                <label>Middle Name</label>
                <input value={form.middle_name} onChange={e => set('middle_name', e.target.value)} />
              </div>
              <div className="form-group">
                <label>Name Extension</label>
                <select value={form.name_extension} onChange={e => set('name_extension', e.target.value)}>
                  {NAME_EXTENSIONS.map(x => <option key={x} value={x}>{NAME_EXTENSION_LABELS[x] || x}</option>)}
                </select>
              </div>
              {form.name_extension === 'Other' && (
                <div className="form-group">
                  <label>Please Specify Extension</label>
                  <input value={form.name_extension_other} onChange={e => set('name_extension_other', e.target.value)} />
                </div>
              )}
              <div className="form-group full-width">
                <label>Email</label>
                <input 
                  type="email" 
                  value={form.email} 
                  onChange={e => handleEmailChange(e.target.value)} 
                  required 
                  style={emailError ? { borderColor: 'var(--danger)' } : {}}
                />
                {emailError && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 4 }}>{emailError}</div>}
              </div>
              <div className="form-group">
                <label>Department</label>
                <select value={form.deployed_department_id} onChange={e => handleDeptChange(e.target.value)} required>
                  <option value="">Select Department...</option>
                  {departments.filter(d => d.is_active).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label>Division / Office</label>
                <select value={form.deployed_division_id} onChange={e => handleDivChange(e.target.value)} disabled={!form.deployed_department_id}>
                  <option value="">{form.deployed_department_id ? '— None / department level —' : 'Select a department first'}</option>
                  {deptDivisions.map(dv => <option key={dv.id} value={dv.id}>{dv.name}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label>Sub Unit (Optional)</label>
                <select value={form.deployed_sub_unit_id} onChange={e => set('deployed_sub_unit_id', e.target.value)}
                        disabled={!form.deployed_department_id || availableSubUnits.length === 0}>
                  <option value="">{availableSubUnits.length ? '— None —' : 'No sub units here'}</option>
                  {availableSubUnits.map(s => <option key={s.id} value={s.id}>{s.description || s.name}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label>Plantilla Item (Optional)</label>
                <select value={form.plantilla_id} onChange={e => handlePlantillaChange(e.target.value)} disabled={!form.deployed_department_id}>
                  <option value="">
                    {!form.deployed_department_id ? '— Select a department first —'
                      : availableItems.length ? '— Not seated on a plantilla item —' : '— No vacant items here —'}
                  </option>
                  {availableItems.map(p => (
                    <option key={p.id} value={p.id}>{p.position_title} — {p.item_number} (SG {p.salary_grade})</option>
                  ))}
                </select>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                  {seat ? `${seat.appointment_status} · Official office: ${[seat.department_name, seat.division_name].filter(Boolean).join(' › ')}`
                    : 'Leave blank for COS / JO / non-plantilla staff'}
                </div>
              </div>
              <div className="form-group">
                <label>Position Title</label>
                <input
                  list="add-emp-position-titles"
                  value={form.position}
                  onChange={e => set('position', e.target.value)}
                  placeholder="e.g., Administrative Assistant I"
                  disabled={!!seat}
                  required
                  style={seat ? { background: 'var(--surface-muted, #f3f4f6)', color: 'var(--text-muted)' } : undefined}
                />
                {seat
                  ? <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>Locked — set by the plantilla item</div>
                  : <datalist id="add-emp-position-titles">
                      {[...new Set([...plantillaItems.map(p => p.position_title), ...positions.map(p => p.title)].filter(Boolean))]
                        .sort().map(t => <option key={t} value={t} />)}
                    </datalist>}
              </div>
              <div className="form-group">
                <label>Employment Type</label>
                <select value={form.employee_type} onChange={e => set('employee_type', e.target.value)} disabled={!!seat} required={!seat}>
                  <option value="">Select Type...</option>
                  {employmentTypes.map(t => <option key={t.id} value={t.name}>{t.name}</option>)}
                </select>
                {seat && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>From the item's appointment status</div>}
              </div>
              {!seat && <div className="form-group">
                <label>Salary Grade</label>
                <select value={form.grade} onChange={e => setForm(f => ({
                  ...f, grade: e.target.value,
                  step: Number(f.step) > (Number(e.target.value) === 33 ? 2 : 8) ? 1 : Number(f.step) || 1,
                }))} required>
                  <option value="">Select salary grade...</option>
                  {[...new Set(salaryGrades.map(row => Number(row.grade)))].sort((a, b) => a - b)
                    .map(grade => <option key={grade} value={grade}>SG {grade}</option>)}
                </select>
              </div>}
              <div className="form-group">
                <label>Step {seat ? `(SG ${seat.salary_grade})` : form.grade ? `(SG ${form.grade})` : ''}</label>
                <select value={form.step} onChange={e => set('step', Number(e.target.value))} disabled={!seat && !form.grade} required>
                  {Array.from({ length: seat ? maxStep : Number(form.grade) === 33 ? 2 : 8 }, (_, i) => i + 1)
                    .map(step => <option key={step} value={step}>Step {step}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label>Monthly Salary</label>
                <input value={(() => {
                  const grade = Number(seat?.salary_grade ?? form.grade)
                  const row = salaryGrades.find(entry => Number(entry.grade) === grade && Number(entry.step) === Number(form.step))
                  return row ? `₱${Number(row.monthly_salary).toLocaleString()}` : 'Select salary grade and step'
                })()} readOnly />
                <small>Computed from the configured salary schedule.</small>
              </div>
              <div className="form-group">
                <label>Role</label>
                <select value={form.role} onChange={e => set('role', e.target.value)}>
                  {['Super Administrator','HR Administrator','Payroll Officer','Department Supervisor','Regular Employee','Finance / Auditor'].map(r => <option key={r}>{r}</option>)}
                </select>
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={!!emailError || !form.emp_id || saving}>{saving ? 'Saving...' : 'Save Employee'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function PDSImportModal({ onClose, onComplete, departments, existingEmails }) {
  const [files, setFiles] = useState([])
  const [imports, setImports] = useState([])
  const [employmentTypes, setEmploymentTypes] = useState([])
  const [divisions, setDivisions] = useState([])
  const [subUnits, setSubUnits] = useState([])
  const [plantillaItems, setPlantillaItems] = useState([])
  const [positions, setPositions] = useState([])
  const [salaryGrades, setSalaryGrades] = useState([])
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const [results, setResults] = useState([])
  const [created, setCreated] = useState({})
  const { modal } = useModal()

  useEffect(() => {
    Promise.all([
      apiGet('/divisions').catch(() => []),
      apiGet('/sub-units').catch(() => []),
      apiGet('/plantilla').catch(() => []),
      apiGet('/employment-types?is_active=true').catch(() => []),
      apiGet('/positions').catch(() => []),
      apiGet('/salary-grades').catch(() => []),
    ]).then(([divisionList, subUnitList, plantillaList, employmentTypeList, positionList, gradeList]) => {
      setDivisions(divisionList)
      setSubUnits(subUnitList)
      setPlantillaItems(plantillaList)
      setEmploymentTypes(employmentTypeList)
      setPositions(positionList)
      setSalaryGrades(gradeList)
    })
  }, [])

  const updateImport = (index, key, value) => {
    setImports(current => current.map((item, i) => i === index ? { ...item, [key]: value } : item))
  }

  const updateImportForm = (index, update) => {
    setImports(current => current.map((item, i) => {
      if (i !== index) return item
      return typeof update === 'function' ? update(item) : update
    }))
  }

  const selectImportGrade = (index, value) => {
    const grade = value ? Number(value) : ''
    const maxStep = Number(grade) === 33 ? 2 : 8
    setImports(current => current.map((item, i) => i === index ? {
      ...item,
      grade,
      step: Number(item.step) > maxStep ? 1 : Number(item.step) || 1,
    } : item))
  }

  const updateDepartment = (index, departmentId) => {
    setImports(current => current.map((item, i) => i === index ? {
      ...item,
      deployed_department_id: departmentId,
      deployed_division_id: '',
      deployed_sub_unit_id: '',
      plantilla_id: '',
      grade: '',
      position: item.plantilla_id ? '' : item.position,
      employee_type: item.plantilla_id ? '' : item.employee_type,
      step: 1,
    } : item))
  }

  const updateDivision = (index, divisionId) => {
    setImports(current => current.map((item, i) => {
      if (i !== index) return item
      const currentSeat = plantillaItems.find(entry => String(entry.id) === String(item.plantilla_id))
      const keepSeat = currentSeat && String(currentSeat.plantilla_division_id || '') === String(divisionId)
      return {
        ...item,
        deployed_division_id: divisionId,
        deployed_sub_unit_id: '',
        ...(keepSeat ? {} : {
          plantilla_id: '',
          grade: '',
          position: item.plantilla_id ? '' : item.position,
          employee_type: item.plantilla_id ? '' : item.employee_type,
          step: 1,
        }),
      }
    }))
  }

  const selectPlantilla = (index, plantillaId) => {
    const seat = plantillaItems.find(entry => String(entry.id) === String(plantillaId))
    const employmentType = seat && employmentTypes.find(type => normType(type.name) === normType(seat.appointment_status))
    setImports(current => current.map((item, i) => i !== index ? item : seat ? {
      ...item,
      plantilla_id: String(seat.id),
      grade: seat.salary_grade,
      position: seat.position_title,
      employee_type: employmentType?.name || item.employee_type,
      step: Number(item.step) > (seat.salary_grade === 33 ? 2 : 8) ? 1 : Number(item.step) || 1,
      deployed_sub_unit_id: item.deployed_sub_unit_id || String(seat.plantilla_sub_unit_id || ''),
    } : {
      ...item, plantilla_id: '', position: '', employee_type: '', grade: '', step: 1,
    }))
  }

  const handlePreview = async () => {
    if (!files.length) {
      setError('Select at least one .xlsx workbook.')
      return
    }
    setLoading(true)
    setError('')
    setResults([])
    setCreated({})
    try {
      const body = new FormData()
      files.forEach(file => body.append('files', file))
      const response = await apiPost('/employees/pds-import/preview', body)
      const identifiers = await apiGet('/employees/next-id')
      setImports((response.files || []).map((file, index) => ({
        ...file,
        import_id: String(index),
        first_name: file.employee.first_name || '',
        last_name: file.employee.last_name || '',
        email: file.employee.email || '',
        biometric_id: Number(identifiers.biometric_id) + index,
        date_hired: '',
        deployed_department_id: '',
        deployed_division_id: '',
        deployed_sub_unit_id: '',
        plantilla_id: '',
        grade: '',
        position: '',
        employee_type: '',
        step: 1,
        password: '',
      })))
    } catch (err) {
      setError(err.message || 'Unable to read the selected PDS workbook.')
    } finally {
      setLoading(false)
    }
  }

  const handleCreate = async () => {
    const incomplete = imports.findIndex(item => !created[item.import_id] && (
      !item.first_name?.trim() || !item.last_name?.trim() || !item.email?.trim()
      || !item.date_hired || !item.deployed_department_id || !item.position?.trim()
      || (!item.plantilla_id && !item.employee_type)
      || item.biometric_id === '' || item.biometric_id == null
      || !Number.isInteger(Number(item.biometric_id)) || Number(item.biometric_id) < 0
      || (!item.plantilla_id && (!item.grade || !item.step))
      || !item.password || item.password.length < 8 || item.password.length > 128
    ))
    if (incomplete !== -1) {
      setError(`Complete required fields for ${imports[incomplete].file_name}; passwords must contain 8–128 characters.`)
      return
    }
    const duplicate = imports.find((item, index) => existingEmails.includes(item.email.trim().toLowerCase())
      || imports.some((other, otherIndex) => otherIndex < index && other.email.trim().toLowerCase() === item.email.trim().toLowerCase()))
    if (duplicate) {
      setError(`The email address for ${duplicate.file_name} is already in use.`)
      return
    }

    setCreating(true)
    setError('')
    const nextResults = [...results]
    for (const item of imports) {
      if (created[item.import_id]) continue
      try {
        const sourceFile = files[Number(item.import_id)]
        if (!sourceFile) throw new Error('The original workbook is unavailable. Re-select the PDS file and preview it again.')
        const workbook = new FormData()
        workbook.append('file', sourceFile)
        const pdsImport = await apiPost('/pds-records/import', workbook)
        if (!pdsImport.record?.id) throw new Error('The PDS record was saved without an employee link. Retry the import.')
        const identifiers = await apiGet('/employees/next-id')
        const response = await apiPost('/employees', {
          emp_id: identifiers.emp_id,
          first_name: item.first_name.trim(),
          last_name: item.last_name.trim(),
          email: item.email.trim(),
          position: item.position.trim(),
          employee_type: item.employee_type,
          date_hired: item.date_hired,
          deployed_department_id: Number(item.deployed_department_id),
          deployed_division_id: item.deployed_division_id ? Number(item.deployed_division_id) : null,
          deployed_sub_unit_id: item.deployed_sub_unit_id ? Number(item.deployed_sub_unit_id) : null,
          plantilla_id: item.plantilla_id ? Number(item.plantilla_id) : null,
          biometric_id: Number(item.biometric_id),
          grade: item.plantilla_id ? undefined : Number(item.grade),
          step: Number(item.step) || 1,
          status: 'Active',
          role: 'Regular Employee',
          password: item.password,
          leave_balances: { vacation_leave: 15, sick_leave: 15 },
          creation_source: 'pds_xlsx_import',
          pds_record_id: pdsImport.record?.id,
          pds: item.pds,
        })
        const entry = {
          import_id: item.import_id,
          file_name: item.file_name,
          emp_id: response.emp_id || identifiers.emp_id,
          pds_record_id: pdsImport.record?.id,
          success: true,
        }
        const resultIndex = nextResults.findIndex(result => result.import_id === item.import_id)
        if (resultIndex === -1) nextResults.push(entry)
        else nextResults[resultIndex] = entry
        setCreated(current => ({ ...current, [item.import_id]: true }))
      } catch (err) {
        const entry = { import_id: item.import_id, file_name: item.file_name, error: err.message || 'Employee creation failed.' }
        const resultIndex = nextResults.findIndex(result => result.import_id === item.import_id)
        if (resultIndex === -1) nextResults.push(entry)
        else nextResults[resultIndex] = entry
      }
      setResults([...nextResults])
    }
    await onComplete()
    setCreating(false)
  }

  const successfulCount = results.filter(result => result.success).length
  const pendingCount = imports.filter(item => !created[item.import_id]).length

  const assignmentOptions = item => {
    const seat = plantillaItems.find(entry => String(entry.id) === String(item.plantilla_id))
    const deptDivisions = divisions.filter(division => String(division.department_id) === String(item.deployed_department_id))
    const availableSubUnits = subUnits.filter(subUnit => item.deployed_division_id
      ? String(subUnit.division_id) === String(item.deployed_division_id)
      : (subUnit.division_id == null && String(subUnit.department_id) === String(item.deployed_department_id)))
    const availablePlantillaItems = plantillaItems
      .filter(entry => entry.occupancy_status === 'VACANT' && entry.is_active !== false)
      .filter(entry => item.deployed_division_id
        ? String(entry.plantilla_division_id) === String(item.deployed_division_id)
        : String(entry.plantilla_department_id) === String(item.deployed_department_id))
    return { seat, deptDivisions, availableSubUnits, availablePlantillaItems }
  }

  return (
    <div className="modal-overlay" onClick={creating ? undefined : onClose}>
      {modal}
      <div className="modal" style={{ maxWidth: 980, width: '96%', maxHeight: '94vh' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Import Employees from PDS</h3>
          <button className="close-btn" onClick={onClose} disabled={creating}>✕</button>
        </div>
        <div className="modal-body" style={{ maxHeight: 'calc(94vh - 130px)', overflowY: 'auto' }}>
          {error && <div className="alert alert-danger" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
          {creating && <div className="alert alert-info" role="status" style={{ marginBottom: 12 }}>Saving PDS data and creating employee accounts...</div>}
          {results.some(result => result.error) && (
            <div className="alert alert-danger" role="alert" style={{ marginBottom: 12 }}>
              {results.filter(result => result.error).map(result => <div key={result.import_id}>{result.file_name}: {result.error}</div>)}
            </div>
          )}
          {results.some(result => result.success) && (
            <div className="alert alert-success" role="status" style={{ marginBottom: 12 }}>
              {results.filter(result => result.success).map(result => <div key={result.import_id}>{result.file_name}: employee {result.emp_id}, PDS record {result.pds_record_id}</div>)}
            </div>
          )}
          {!imports.length ? (
            <>
              <div className="form-group">
                <label htmlFor="pds-xlsx-files">PDS workbooks</label>
                <input id="pds-xlsx-files" type="file" accept=".xlsx" multiple
                  onChange={event => setFiles(Array.from(event.target.files || []))} />
                <small>{files.length} selected · up to 10 workbooks, 2 MiB each</small>
              </div>
              <button className="btn btn-primary" onClick={handlePreview} disabled={loading || !files.length}>
                {loading ? 'Reading workbooks...' : 'Review PDS files'}
              </button>
            </>
          ) : (
            <>
              {results.length > 0 && (
                <div className="alert alert-info" role="status">
                  {successfulCount} employee{successfulCount === 1 ? '' : 's'} created. {pendingCount} remaining.
                </div>
              )}
              {imports.map((item, index) => {
                const { seat, deptDivisions, availableSubUnits, availablePlantillaItems } = assignmentOptions(item)
                const currentGrade = seat?.salary_grade ?? item.grade
                const maxStep = Number(currentGrade) === 33 ? 2 : 8
                const monthlySalary = salaryGrades.find(row => Number(row.grade) === Number(currentGrade)
                  && Number(row.step) === Number(item.step))?.monthly_salary
                return (
                <Fragment key={`${item.file_name}-${index}`}>
                <section className="card" style={{ marginBottom: 14 }}>
                  <div className="card-header">
                    <h4 style={{ margin: 0 }}>{item.file_name}</h4>
                    {created[item.import_id] && <span className="badge badge-success">Created</span>}
                  </div>
                  <div className="card-body">
                    {item.warnings.length > 0 && (
                      <div className="alert alert-warning" style={{ marginBottom: 12 }}>
                        {item.warnings.map((warning, i) => <div key={i}>{warning}</div>)}
                      </div>
                    )}
                    <div className="form-grid">
                      <div className="form-group"><label htmlFor={`pds-first-name-${index}`}>First name</label><input id={`pds-first-name-${index}`} value={item.first_name} disabled={created[item.import_id]} onChange={e => updateImport(index, 'first_name', e.target.value)} /></div>
                      <div className="form-group"><label htmlFor={`pds-last-name-${index}`}>Surname</label><input id={`pds-last-name-${index}`} value={item.last_name} disabled={created[item.import_id]} onChange={e => updateImport(index, 'last_name', e.target.value)} /></div>
                      <div className="form-group"><label htmlFor={`pds-email-${index}`}>Account email</label><input id={`pds-email-${index}`} type="email" value={item.email} disabled={created[item.import_id]} onChange={e => updateImport(index, 'email', e.target.value)} /></div>
                      <div className="form-group"><label htmlFor={`pds-biometric-id-${index}`}>Biometric ID</label><input id={`pds-biometric-id-${index}`} type="number" min="0" step="1" value={item.biometric_id ?? ''} required disabled={created[item.import_id]} onChange={e => updateImport(index, 'biometric_id', e.target.value === '' ? '' : Number(e.target.value))} /><small>Review against the PDS and biometric system before creating the employee.</small></div>
                      <div className="form-group"><label htmlFor={`pds-hire-date-${index}`}>Hire date</label><input id={`pds-hire-date-${index}`} type="date" value={item.date_hired} disabled={created[item.import_id]} onChange={e => updateImport(index, 'date_hired', e.target.value)} /></div>
                      <div className="form-group">
                        <label htmlFor={`pds-department-${index}`}>Department</label>
                        <select id={`pds-department-${index}`} value={item.deployed_department_id} disabled={created[item.import_id]} onChange={e => updateDepartment(index, e.target.value)}>
                          <option value="">Select department...</option>
                          {departments.filter(department => department.is_active).map(department => <option key={department.id} value={department.id}>{department.name}</option>)}
                        </select>
                      </div>
                      <div className="form-group">
                        <label htmlFor={`pds-division-${index}`}>Division / Office</label>
                        <select id={`pds-division-${index}`} value={item.deployed_division_id} disabled={created[item.import_id] || !item.deployed_department_id} onChange={e => updateDivision(index, e.target.value)}>
                          <option value="">{item.deployed_department_id ? '— None / department level —' : 'Select a department first'}</option>
                          {deptDivisions.map(division => <option key={division.id} value={division.id}>{division.name}</option>)}
                        </select>
                      </div>
                      <div className="form-group">
                        <label htmlFor={`pds-sub-unit-${index}`}>Sub Unit (Optional)</label>
                        <select id={`pds-sub-unit-${index}`} value={item.deployed_sub_unit_id} disabled={created[item.import_id] || !item.deployed_department_id || availableSubUnits.length === 0} onChange={e => updateImport(index, 'deployed_sub_unit_id', e.target.value)}>
                          <option value="">{availableSubUnits.length ? '— None —' : 'No sub units here'}</option>
                          {availableSubUnits.map(subUnit => <option key={subUnit.id} value={subUnit.id}>{subUnit.description || subUnit.name}</option>)}
                        </select>
                      </div>
                      <div className="form-group">
                        <label htmlFor={`pds-plantilla-${index}`}>Plantilla Item (Optional)</label>
                        <select id={`pds-plantilla-${index}`} value={item.plantilla_id} disabled={created[item.import_id] || !item.deployed_department_id} onChange={e => selectPlantilla(index, e.target.value)}>
                          <option value="">{!item.deployed_department_id ? '— Select a department first —' : availablePlantillaItems.length ? '— Not seated on a plantilla item —' : '— No vacant items here —'}</option>
                          {availablePlantillaItems.map(plantilla => <option key={plantilla.id} value={plantilla.id}>{plantilla.position_title} — {plantilla.item_number} (SG {plantilla.salary_grade})</option>)}
                        </select>
                        <small>{seat ? `${seat.appointment_status} · Official office: ${[seat.department_name, seat.division_name].filter(Boolean).join(' › ')}` : 'Leave blank for COS / JO / non-plantilla staff'}</small>
                      </div>
                      <div className="form-group">
                        <label htmlFor={`pds-position-${index}`}>Position title</label>
                        <input id={`pds-position-${index}`} list={`pds-position-titles-${index}`} value={item.position} disabled={created[item.import_id] || !!seat} onChange={e => updateImport(index, 'position', e.target.value)} />
                        {seat ? <small>Locked — set by the plantilla item</small> : <datalist id={`pds-position-titles-${index}`}>
                          {[...new Set([...plantillaItems.map(entry => entry.position_title), ...positions.map(position => position.title)].filter(Boolean))].sort().map(title => <option key={title} value={title} />)}
                        </datalist>}
                      </div>
                      <div className="form-group">
                        <label htmlFor={`pds-employment-type-${index}`}>Employment type</label>
                        <select id={`pds-employment-type-${index}`} value={item.employee_type} disabled={created[item.import_id] || !!seat} onChange={e => updateImport(index, 'employee_type', e.target.value)}>
                          <option value="">Select type...</option>
                          {employmentTypes.map(type => <option key={type.id} value={type.name}>{type.name}</option>)}
                        </select>
                        {seat && <small>From the item's appointment status</small>}
                      </div>
                      {!seat && <div className="form-group">
                        <label htmlFor={`pds-grade-${index}`}>Salary grade</label>
                        <select id={`pds-grade-${index}`} value={item.grade} disabled={created[item.import_id]} onChange={e => selectImportGrade(index, e.target.value)}>
                          <option value="">Select salary grade...</option>
                          {[...new Set(salaryGrades.map(row => Number(row.grade)))].sort((a, b) => a - b)
                            .map(grade => <option key={grade} value={grade}>SG {grade}</option>)}
                        </select>
                      </div>}
                      <div className="form-group">
                        <label htmlFor={`pds-step-${index}`}>Step {currentGrade ? `(SG ${currentGrade})` : ''}</label>
                        <select id={`pds-step-${index}`} value={item.step} disabled={created[item.import_id] || !currentGrade} onChange={e => updateImport(index, 'step', Number(e.target.value))}>
                          {Array.from({ length: maxStep }, (_, step) => step + 1).map(step => <option key={step} value={step}>Step {step}</option>)}
                        </select>
                      </div>
                      <div className="form-group"><label htmlFor={`pds-salary-${index}`}>Monthly salary</label><input id={`pds-salary-${index}`} value={monthlySalary == null ? 'Select salary grade and step' : `₱${Number(monthlySalary).toLocaleString()}`} readOnly /><small>Computed from the configured salary schedule.</small></div>
                      <div className="form-group"><label htmlFor={`pds-password-${index}`}>Initial password</label><input id={`pds-password-${index}`} type="password" autoComplete="new-password" maxLength={128} value={item.password} disabled={created[item.import_id]} onChange={e => updateImport(index, 'password', e.target.value)} /></div>
                    </div>
                  </div>
                </section>
                <details open style={{ margin: '0 0 20px' }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 600, marginBottom: 12 }}>
                    Review all PDS fields (CS Form 212)
                  </summary>
                  <PDSForm
                    emp={item}
                    form={item}
                    setForm={update => updateImportForm(index, update)}
                    editing={!created[item.import_id]}
                    isHR
                    importMode
                  />
                </details>
                </Fragment>
              )})}
            </>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose} disabled={creating}>Close</button>
          {imports.length > 0 && pendingCount > 0 && (
            <button className="btn btn-primary" onClick={handleCreate} disabled={creating}>
              {creating ? 'Creating employees...' : `Create ${pendingCount} employee${pendingCount === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function BatchIncrementModal({ onClose, employees }) {
  const eligibleEmps = employees.filter(e => e.position_id && e.salary_grade_id && e.grade && (e.step || 1) < (e.grade === 33 ? 2 : 8))
  const maxStepEmps = employees.filter(e => e.position_id && e.salary_grade_id && e.grade && (e.step || 1) >= (e.grade === 33 ? 2 : 8))
  const [selected, setSelected] = useState(eligibleEmps.map(e => e.emp_id))
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const { modal, showAlert, showConfirm } = useModal()

  const toggleSelect = (empId) => {
    setSelected(s => s.includes(empId) ? s.filter(id => id !== empId) : [...s, empId])
  }

  const handleProcess = () => {
    if (selected.length === 0) { showAlert('No employees selected.', 'Nothing Selected'); return }
    showConfirm({
      title: 'Confirm Batch Step Increment',
      message: `Increment step for ${selected.length} employee(s)?`,
      confirmLabel: 'Increment',
      confirmClass: 'btn-primary',
      onConfirm: async () => {
        setLoading(true)
        try {
          const res = await apiPost('/employees/batch-increment-step', { empIds: selected })
          setResult(res)
        } catch (err) {
          showAlert('Error: ' + (err.message || 'Unknown error'), 'Error')
        }
        setLoading(false)
      }
    })
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" style={{maxWidth:700,width:'95%'}} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Batch Step Increment</h3>
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {result ? (
            <div>
              <div style={{padding:'var(--space-md)',backgroundColor:'#f0fdf4',border:'1px solid #86efac',borderRadius:'var(--radius)',marginBottom:'var(--space-md)'}}>
                <p style={{fontWeight:600,color:'#166534',marginBottom:'var(--space-xs)',lineHeight:1.4}}>✓ Batch increment complete</p>
                <p style={{lineHeight:1.4}}>Processed: <strong>{result.processed}</strong></p>
                <p style={{lineHeight:1.4}}>Skipped (max step): <strong>{result.skipped}</strong></p>
                {result.errors?.length > 0 && <p style={{color:'#dc2626',lineHeight:1.4}}>Errors: {result.errors.length}</p>}
              </div>
              {result.errors?.length > 0 && (
                <div>
                  <p style={{fontWeight:600,marginBottom:'var(--space-xs)',lineHeight:1.4}}>Errors:</p>
                  {result.errors.map((e,i) => <p key={i} style={{fontSize:13,color:'#dc2626',lineHeight:1.4}}>{e.empId}: {e.error}</p>)}
                </div>
              )}
            </div>
          ) : (
            <>
              <div style={{marginBottom:'var(--space-sm)',display:'flex',gap:'var(--space-xs)',alignItems:'center'}}>
                <span style={{fontSize:13,color:'var(--text-muted)'}}>
                  {eligibleEmps.length} eligible, {maxStepEmps.length} at max step
                </span>
                <button className="btn btn-secondary btn-sm" onClick={() => setSelected(eligibleEmps.map(e => e.emp_id))}>Select All</button>
                <button className="btn btn-secondary btn-sm" onClick={() => setSelected([])}>Deselect All</button>
              </div>
              <EmployeeTable rows={[...eligibleEmps, ...maxStepEmps]} label="step increment employees" dateKey="date_hired" dateLabel="hire date">
                {rows => (
                <table>
                  <thead><tr><th></th><th>Name</th><th>Position</th><th>SG</th><th>Step</th><th>Next</th></tr></thead>
                  <tbody>
                    {rows.filter(e => eligibleEmps.some(item => item.emp_id === e.emp_id)).map(e => (
                      <tr key={e.emp_id}>
                        <td><input type="checkbox" checked={selected.includes(e.emp_id)} onChange={() => toggleSelect(e.emp_id)}/></td>
                        <td>{e.first_name} {e.last_name}</td>
                        <td style={{fontSize:12}}>{e.position_title || e.position || '—'}</td>
                        <td>SG {e.grade}</td>
                        <td>Step {e.step || 1}</td>
                        <td style={{color:'var(--success)',fontWeight:500}}>Step {(e.step || 1) + 1}</td>
                      </tr>
                    ))}
                    {rows.filter(e => maxStepEmps.some(item => item.emp_id === e.emp_id)).map(e => (
                      <tr key={e.emp_id} style={{opacity:0.5}}>
                        <td><input type="checkbox" disabled/></td>
                        <td>{e.first_name} {e.last_name}</td>
                        <td style={{fontSize:12}}>{e.position_title || e.position || '—'}</td>
                        <td>SG {e.grade}</td>
                        <td>Step {e.step}</td>
                        <td><span className="badge badge-default">Max Step</span></td>
                      </tr>
                    ))}
                    {rows.length === 0 && (
                      <tr><td colSpan="6" style={{textAlign:'center',padding:'var(--space-lg)',color:'var(--text-muted)'}}>No employees with salary grades found.</td></tr>
                    )}
                  </tbody>
                </table>
                )}
              </EmployeeTable>
            </>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
          {!result && (
            <button className="btn btn-primary" onClick={handleProcess} disabled={loading || selected.length === 0}>
              {loading ? 'Processing...' : `Increment ${selected.length} Employee(s)`}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default function EmployeeList() {
  const { getEmployees, addEmployee, deleteEmployee } = useData()
  const { isHR } = useAuth()
  const navigate = useNavigate()
  const [deptFilter, setDeptFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [showModal, setShowModal] = useState(false)
  const [showPdsImport, setShowPdsImport] = useState(false)
  const [employees, setEmployees] = useState([])
  const [departments, setDepartments] = useState([])
  const [positions, setPositions] = useState([])
  const { modal, showConfirm } = useModal()

  const loadEmployees = async () => {
    try {
      const [empData, deptData, posData] = await Promise.all([
        getEmployees(),
        apiGet('/departments').catch(() => []),
        apiGet('/positions').catch(() => [])
      ])
      setEmployees(empData)
      setDepartments(deptData)
      setPositions(posData)
    } catch (err) { console.error('Load employees error:', err) }
  }

  useEffect(() => { loadEmployees() }, [])

  const [positionFilter, setPositionFilter] = useState('')
  const [salaryGradeFilter, setSalaryGradeFilter] = useState('')

  // Get unique positions and salary grades for filters
  const uniquePositions = [...new Set(employees.map(e => e.position_title).filter(Boolean))].sort()
  const uniqueSalaryGrades = [...new Set(employees.map(e => e.grade).filter(Boolean))].sort((a, b) => a - b)

  const filtered = employees.filter(e => {
    const matchDept = !deptFilter || (e.deployed_department_name || e.department) === deptFilter
    const matchStatus = !statusFilter || e.status === statusFilter
    const matchPosition = !positionFilter || e.position_title === positionFilter
    const matchSalaryGrade = !salaryGradeFilter || e.grade === parseInt(salaryGradeFilter)
    return matchDept && matchStatus && matchPosition && matchSalaryGrade
  })

  const handleAdd = async (data) => {
    await addEmployee(data)
    await loadEmployees()
    setShowModal(false)
  }
  const handleDelete = (id) => {
    const emp = employees.find(e => e.emp_id === id)
    const action = emp?.status === 'Active' ? 'deactivate' : 'reactivate'
    showConfirm({
      title: `${action.charAt(0).toUpperCase() + action.slice(1)} Employee`,
      message: `Are you sure you want to ${action} this employee?`,
      confirmLabel: action.charAt(0).toUpperCase() + action.slice(1),
      confirmClass: action === 'deactivate' ? 'btn-danger' : 'btn-success',
      onConfirm: async () => {
        await deleteEmployee(id)
        await loadEmployees()
      }
    })
  }

  const roleColor = { 'Super Administrator': '#7c3aed', 'HR Administrator': '#2554a3', 'Payroll Officer': '#0369a1', 'Department Supervisor': '#b45309', 'Regular Employee': '#374151', 'Finance / Auditor': '#065f46', 'Recruitment Officer': '#831843' }

  // Calculate counts
  const totalEmployees = employees.length
  const activeEmployees = employees.filter(e => e.status === 'Active').length
  const inactiveEmployees = employees.filter(e => e.status === 'Inactive').length
  const totalDepartments = [...new Set(employees.map(e => e.deployed_department_name || e.department).filter(Boolean))].length

  return (
    <>
      {modal}
      <PageGuide pageId="employee-list" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Employee Management</h2>
          <p>{filtered.length} of {employees.length} employees</p>
        </div>
        {isHR() && <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary" onClick={() => setShowPdsImport(true)}>Import PDS XLSX</button>
          <button className="btn btn-primary" onClick={() => setShowModal(true)}>+ Add Employee</button>
        </div>}
      </div>

      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: '#dbeafe' }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="#1d4ed8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                <circle cx="9" cy="7" r="4"></circle>
                <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
              </svg>
            </div>
            <div className="stat-card-label">Total Employees</div>
          </div>
          <div className="stat-card-value">{totalEmployees}</div>
        </div>
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: 'var(--success-bg)' }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="var(--success)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                <polyline points="22 4 12 14.01 9 11.01"></polyline>
              </svg>
            </div>
            <div className="stat-card-label">Active</div>
          </div>
          <div className="stat-card-value">{activeEmployees}</div>
        </div>
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: 'var(--danger-bg)' }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="var(--danger)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="15" y1="9" x2="9" y2="15"></line>
                <line x1="9" y1="9" x2="15" y2="15"></line>
              </svg>
            </div>
            <div className="stat-card-label">Inactive</div>
          </div>
          <div className="stat-card-value">{inactiveEmployees}</div>
        </div>
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: '#e0f2fe' }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="#0369a1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7"></rect>
                <rect x="14" y="3" width="7" height="7"></rect>
                <rect x="14" y="14" width="7" height="7"></rect>
                <rect x="3" y="14" width="7" height="7"></rect>
              </svg>
            </div>
            <div className="stat-card-label">Departments</div>
          </div>
          <div className="stat-card-value">{totalDepartments}</div>
        </div>
      </div>

      <div className="card">
        <div className="card-body" style={{ paddingBottom: 'var(--space-xs)' }}>
          <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center' }}>
            <select className="filter-select" value={deptFilter} onChange={e => setDeptFilter(e.target.value)}>
              <option value="">All Departments</option>
              {departments.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
            </select>
            <select className="filter-select" value={positionFilter} onChange={e => setPositionFilter(e.target.value)}>
              <option value="">All Positions</option>
              {uniquePositions.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            <select className="filter-select" value={salaryGradeFilter} onChange={e => setSalaryGradeFilter(e.target.value)}>
              <option value="">All Salary Grades</option>
              {uniqueSalaryGrades.map(sg => <option key={sg} value={sg}>SG {sg}</option>)}
            </select>
            <select className="filter-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">All Status</option>
              <option>Active</option>
              <option>Inactive</option>
            </select>
          </div>
        </div>
        <EmployeeTable rows={filtered} label="employees" dateKey="date_hired" dateLabel="hire date" extraFields={['email']}>
          {rows => (
          <table>
            <thead>
              <tr>
                <th>Employee ID</th><th>Name</th><th>Department</th><th>Position</th><th>Salary Grade</th><th>Role</th><th>Status</th>{isHR() && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(e => {
                // Format salary grade display
                const salaryGradeDisplay = e.grade && e.step 
                  ? `SG ${e.grade} - Step ${e.step}`
                  : (e.salary ? 'Legacy' : '—')
                
                return (
                <tr key={e.emp_id}>
                  <td><code style={{ fontSize: 12 }}>{e.emp_id}</code></td>
                  <td>
                    <div style={{ fontWeight: 500, lineHeight: 1.4 }}>{e.first_name} {e.last_name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4 }}>{e.email}</div>
                  </td>
                  <td>{e.deployed_department_name || e.department}</td>
                  <td>
                    <div style={{ fontWeight: 500, lineHeight: 1.4 }}>{e.position_title || e.position || '—'}</div>
                    {e.monthly_salary && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                        ₱{e.monthly_salary.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                    )}
                  </td>
                  <td>
                    <span style={{ 
                      fontSize: 12, 
                      fontWeight: 500,
                      color: e.grade ? 'var(--text-primary)' : 'var(--text-muted)'
                    }}>
                      {salaryGradeDisplay}
                    </span>
                  </td>
                  <td><span style={{ fontSize: 12, fontWeight: 500, color: roleColor[e.role] || '#374151' }}>{e.role}</span></td>
                  <td><span className={`badge badge-${e.status === 'Active' ? 'success' : 'default'}`}>{e.status}</span></td>
                  {isHR() && (
                    <td>
                      <div style={{ display: 'flex', gap: 'var(--space-xs)' }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => navigate(`/employees/${e.emp_id}`)}>View</button>
                        <button className="btn btn-danger btn-sm" onClick={() => handleDelete(e.emp_id)}>
                          {e.status === 'Active' ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </div>
                    </td>
                  )}
                  {!isHR() && (
                    <td><button className="btn btn-secondary btn-sm" onClick={() => navigate(`/employees/${e.emp_id}`)}>View</button></td>
                  )}
                </tr>
              )})}
              {rows.length === 0 && <tr><td colSpan="8" style={{ textAlign: 'center', padding: 'var(--space-xxl)', color: 'var(--text-muted)' }}>No employees found.</td></tr>}
            </tbody>
          </table>
          )}
        </EmployeeTable>
      </div>

      {showModal && <Modal onClose={() => setShowModal(false)} onSave={handleAdd} departments={departments} positions={positions} existingEmails={employees.map(e => e.email.toLowerCase())} />}
      {showPdsImport && <PDSImportModal onClose={() => setShowPdsImport(false)} onComplete={loadEmployees} departments={departments} existingEmails={employees.map(e => e.email.toLowerCase())} />}
    </>
  )
}
