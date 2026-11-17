import { useState, useEffect } from 'react'
import { useParams, Link, useLocation, useSearchParams } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { apiGet, apiPost, apiBlob } from '../../utils/api'
import { saveBlob } from '../../utils/download'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import PDSForm, { EMPTY_PDS, AddressBlock } from './PDSForm'
import { sanitizePDSForm } from '../../utils/pdsValidation'
import EmployeeDocumentFolders from '../documents/EmployeeDocumentFolders'
import { documentsTabLabel } from '../../modules/compliance-records/document-rules'

const TAB_IDS = ['201', 'documents', 'personal', 'family', 'education', 'service-record', 'pds']

export default function EmployeeDetail() {
  const { id } = useParams()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { getEmployee, updateEmployee, getAttendance, getPayrollRecords } = useData()
  const { isHR, user } = useAuth()
  const [editing, setEditing] = useState(false)
  const [showPasswordModal, setShowPasswordModal] = useState(false)
  const [activeTab, setActiveTab] = useState(() => {
    const requested = searchParams.get('tab')
    return TAB_IDS.includes(requested) ? requested : '201'
  })
  useEffect(() => {
    const requested = searchParams.get('tab')
    if (TAB_IDS.includes(requested) && requested !== activeTab) setActiveTab(requested)
  }, [searchParams, activeTab])
  const [emp, setEmp] = useState(null)
  const [form, setForm] = useState({})
  const [attendance, setAttendance] = useState([])
  const [payrolls, setPayrolls] = useState([])
  const [documentSummary, setDocumentSummary] = useState(null)
  const [pdsRecords, setPdsRecords] = useState([])
  const [employmentHistory, setEmploymentHistory] = useState([])
  const [departments, setDepartments] = useState([])
  const [positions, setPositions] = useState([])
  const [divisions, setDivisions] = useState([])
  const [subUnits, setSubUnits] = useState([])
  const [plantillaItems, setPlantillaItems] = useState([])
  const [salaryGrades, setSalaryGrades] = useState([])
  const [selectedPosition, setSelectedPosition] = useState(null)
  const [selectedPlantilla, setSelectedPlantilla] = useState(null)
  const [stepWarning, setStepWarning] = useState('')
  const [loading, setLoading] = useState(true)
  const { modal, showAlert, showSuccess, showError, showConfirm } = useModal()
  const selectedSalaryGrade = selectedPlantilla?.salary_grade ?? form.grade ?? selectedPosition?.grade

  const handleTabChange = (tab) => {
    setActiveTab(tab)
    setSearchParams(current => {
      const next = new URLSearchParams(current)
      if (tab === '201') next.delete('tab')
      else next.set('tab', tab)
      return next
    }, { replace: true })
  }

  // Determine which employee ID to load
  const isMyProfile = location.pathname === '/my-profile'
  const employeeId = isMyProfile ? user?.emp_id : id

  useEffect(() => {
    if (!employeeId) return
    
    const load = async () => {
      try {
        const [empData, att, pay, docs, importedPds, history, depts, pos, grades, divs, subs, plantilla] = await Promise.all([
          getEmployee(employeeId),
          getAttendance({emp_id: employeeId}),
          getPayrollRecords({emp_id: employeeId}),
          apiGet(`/documents/employees/${encodeURIComponent(employeeId)}/folders`).catch(() => null),
          apiGet(`/pds-records/employee/${encodeURIComponent(employeeId)}`).catch(() => []),
          apiGet(`/employment-history/${employeeId}`).catch(() => []),
          apiGet('/departments').catch(() => []),
          apiGet('/positions').catch(() => []),
          apiGet('/salary-grades').catch(() => []),
          apiGet('/divisions').catch(() => []),
          apiGet('/sub-units').catch(() => []),
          apiGet('/plantilla').catch(() => [])
        ])
        setEmp(empData)
        setForm(empData || {})
        setAttendance(att)
        setPayrolls(pay)
        setDocumentSummary(docs)
        setPdsRecords(Array.isArray(importedPds) ? importedPds : [])
        setEmploymentHistory(history || [])
        setDepartments(depts)
        setPositions(pos)
        setDivisions(divs)
        setSubUnits(subs)
        setPlantillaItems(plantilla)
        setSalaryGrades(grades)

        // Set selected position if employee has one
        if (empData?.position_id) {
          const position = pos.find(p => p.id === empData.position_id)
          setSelectedPosition(position)
        }
        // Currently-held plantilla item, if any
        if (empData?.plantilla_id) {
          setSelectedPlantilla(plantilla.find(p => p.id === empData.plantilla_id) || null)
        }
      } catch (err) { console.error('Load employee error:', err) }
      setLoading(false)
    }
    load()
  }, [employeeId])

  const set = (k,v) => setForm(f=>({...f,[k]:v}))
  const setPDS = (k,v) => setForm(f=>({...f,pds:{...(f.pds||EMPTY_PDS),[k]:v}}))
  const setAddr = (type,k,v) => setForm(f=>({...f,pds:{...(f.pds||EMPTY_PDS),[type]:{...(f.pds?.[type]||{}),[k]:v}}}))
  const setSpouse = (k,v) => setForm(f=>({...f,pds:{...(f.pds||EMPTY_PDS),spouse:{...(f.pds?.spouse||{}),[k]:v}}}))
  const setParent = (parent,k,v) => setForm(f=>({...f,pds:{...(f.pds||EMPTY_PDS),[parent]:{...(f.pds?.[parent]||{}),[k]:v}}}))
  const setEdu = (idx,k,v) => setForm(f=>{const ed=[...(f.pds?.education||EMPTY_PDS.education)];ed[idx]={...ed[idx],[k]:v};return{...f,pds:{...(f.pds||EMPTY_PDS),education:ed}}})
  const addChild = () => setForm(f=>({...f,pds:{...(f.pds||EMPTY_PDS),children:[...(f.pds?.children||[]),{name:'',date_of_birth:''}]}}))
  const setChild = (i,k,v) => setForm(f=>{const ch=[...(f.pds?.children||[])];ch[i]={...ch[i],[k]:v};return{...f,pds:{...(f.pds||EMPTY_PDS),children:ch}}})
  const removeChild = (i) => setForm(f=>{const ch=[...(f.pds?.children||[])];ch.splice(i,1);return{...f,pds:{...(f.pds||EMPTY_PDS),children:ch}}})

  // Handle step change with validation
  const handleStepChange = (newStep) => {
    setStepWarning('')
    const stepNum = parseInt(newStep)
    if (!selectedSalaryGrade) {
      showAlert('Please select a salary grade first.', 'No Salary Grade Selected')
      return
    }
    const maxStep = Number(selectedSalaryGrade) === 33 ? 2 : 8
    if (stepNum < 1 || stepNum > maxStep) {
      showAlert(`Invalid step. For SG ${grade}, valid steps are 1–${maxStep}.`, 'Invalid Step')
      return
    }
    setForm(f => ({ ...f, step: stepNum }))
  }

  // ── Org-structure cascade handlers ─────────────────────────────
  // Department -> Division -> Sub Unit write to the deployed_* columns
  // (the employee's actual work location). Selecting a department
  // filters the division list; selecting a division filters sub units.
  const handleDeployedDeptChange = (deptId) => {
    const dept = departments.find(d => d.id === parseInt(deptId))
    setForm(f => {
      const seat = plantillaItems.find(p => p.id === f.plantilla_id)
      const seatOk = seat && String(seat.plantilla_department_id) === String(deptId)
      if (seat && !seatOk) setSelectedPlantilla(null)
      return {
        ...f,
        deployed_department_id: deptId ? parseInt(deptId) : null,
        deployed_division_id: null,
        deployed_sub_unit_id: null,
        plantilla_id: seat && !seatOk ? null : f.plantilla_id,
        // keep the legacy varchar in sync for old views
        department: dept ? dept.name : '',
      }
    })
  }
  const handleDeployedDivChange = (divId) => {
    const div = divisions.find(dv => dv.id === parseInt(divId))
    setForm(f => {
      const seat = plantillaItems.find(p => p.id === f.plantilla_id)
      const seatOk = seat && String(seat.plantilla_division_id) === String(divId)
      if (seat && !seatOk) setSelectedPlantilla(null)
      return {
        ...f,
        deployed_division_id: divId ? parseInt(divId) : null,
        deployed_sub_unit_id: null,
        plantilla_id: seat && !seatOk ? null : f.plantilla_id,
        deployed_department_id: div ? div.department_id : f.deployed_department_id,
        department: div ? (departments.find(d => d.id === div.department_id)?.name || f.department) : f.department,
      }
    })
  }

  // Position dropdown -> plantilla_positions. Seating the employee on an
  // item marks it FILLED and copies its official dept/division; the SG
  // drives the same step rules as the legacy position picker.
  const handlePlantillaChange = (plantillaId) => {
    const item = plantillaItems.find(p => p.id === parseInt(plantillaId))
    setSelectedPlantilla(item || null)
    setStepWarning('')
    if (item) {
      const maxStep = item.salary_grade === 33 ? 2 : 8
      const currentStep = form.step || 1
      let newStep = currentStep
      if (currentStep > maxStep) {
        newStep = 1
        setStepWarning(`Step was reset to 1 because SG ${item.salary_grade} only allows steps 1-${maxStep}.`)
      }
      setForm(f => ({ ...f, plantilla_id: item.id, grade: item.salary_grade, step: newStep, position: item.position_title }))
    } else {
      setForm(f => ({ ...f, plantilla_id: null, grade: null, step: 1 }))
    }
  }

  // Calculate current salary from grade + step
  const getCurrentSalary = () => {
    if (!selectedSalaryGrade || !form.step) return 0
    const salaryGrade = salaryGrades.find(sg =>
      Number(sg.grade) === Number(selectedSalaryGrade) && Number(sg.step) === Number(form.step)
    )

    return salaryGrade ? parseFloat(salaryGrade.monthly_salary) : 0
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>
  if (!emp) return <div className="page-content"><p>Employee not found.</p><Link to="/employees">← Back</Link></div>

  const pds = form.pds || EMPTY_PDS
  // Sections I-III are edited in the PDS (CS Form 212) tab — the classic
  // tabs below are read-only reference views of the same data.
  const canEditPds = false

  const handleSave = async () => {
    // Rule 1 — Automatic data cleaning: invalid PDS values (bad formats,
    // dates predating the employee's birthdate, out-of-range hours, etc.)
    // are cleared from the form rather than silently submitted or left
    // blocking the save indefinitely. If anything was cleared, apply the
    // cleaned values, tell the user what changed, and let them review
    // before clicking Save again — this avoids surprising a saved record.
    if (form.pds) {
      const { pds: cleaned, changes } = sanitizePDSForm(form.pds)
      if (changes.length > 0) {
        setForm(f => ({ ...f, pds: cleaned }))
        showError(changes.join('\n'), 'Some PDS values were invalid and have been cleared')
        return
      }
    }
    try {
      const updateForm = { ...form }
      if (updateForm.plantilla_id) delete updateForm.grade
      await updateEmployee(employeeId, updateForm)
      setEditing(false)
      const [updated, history] = await Promise.all([
        getEmployee(employeeId),
        apiGet(`/employment-history/${employeeId}`).catch(() => [])
      ])
      setEmp(updated)
      setForm(updated)
      setEmploymentHistory(history || [])
      const documentsRefreshed = await reloadDocumentSummary()
      if (documentsRefreshed) showSuccess('Employee record saved successfully.', 'Saved')
    } catch (err) {
      showError(err.message || 'Failed to save changes.', 'Save Failed')
    }
  }

  const handleDownloadPds = async () => {
    const sourceRecord = pdsRecords.find(record => record.has_source_workbook)
    if (!sourceRecord) {
      showError('No saved source PDS workbook is available to download. Re-import the PDS XLSX first.', 'PDS Workbook Unavailable')
      return
    }
    try {
      const workbook = await apiBlob(`/pds-records/${encodeURIComponent(sourceRecord.id)}/source.xlsx`)
      saveBlob(workbook, sourceRecord.source_name || `CS_Form_212_Revised_2026_${emp.last_name || 'Employee'}_${emp.first_name || ''}.xlsx`)
      showSuccess('The filed PDS workbook was downloaded.', 'Download complete')
    } catch (error) {
      showError(error.message || 'The filed PDS workbook could not be downloaded.', 'Download Failed')
    }
  }

  const handleIncrementStep = () => {
    if ((!emp.position_id && !emp.plantilla_id) || !emp.salary_grade_id) {
      showAlert('Employee does not have a position or salary grade assigned.', 'Cannot Increment')
      return
    }
    const maxStep = emp.grade === 33 ? 2 : 8
    const currentStep = emp.step || 1
    if (currentStep >= maxStep) {
      showAlert(`Employee is already at maximum step (Step ${currentStep}) for SG ${emp.grade}.`, 'Already at Max Step')
      return
    }
    showConfirm({
      title: 'Increment Step',
      message: `Increment step from Step ${currentStep} to Step ${currentStep + 1}?`,
      confirmLabel: 'Increment',
      confirmClass: 'btn-primary',
      onConfirm: async () => {
        try {
          const result = await apiPost(`/employees/${employeeId}/increment-step`, {})
          showSuccess(result.message || 'Step incremented successfully.', 'Step Incremented')
          const updated = await getEmployee(employeeId)
          setEmp(updated)
          setForm(updated)
          if (updated?.position_id) {
            const position = positions.find(p => p.id === updated.position_id)
            setSelectedPosition(position)
          }
        } catch (err) {
          showError('Error incrementing step: ' + (err.message || 'Unknown error'))
        }
      }
    })
  }

  const reloadDocumentSummary = async () => {
    try {
      setDocumentSummary(await apiGet(`/documents/employees/${encodeURIComponent(employeeId)}/folders`))
      return true
    } catch (err) {
      setDocumentSummary(null)
      showError(err.message || 'Supporting document status could not be loaded.', 'Documents Unavailable')
      return false
    }
  }

  const tabs = [
    {id:'201',label:'Basic Information'},
    {id:'documents',label:documentsTabLabel(documentSummary)},
    {id:'personal',label:'I. Personal Info'},
    {id:'family',label:'II. Family'},
    {id:'education',label:'III. Education'},
    {id:'service-record',label:'Service Record'},
    {id:'pds',label:'PDS (CS Form 212)'},
  ]

  return (
    <>
      {modal}
      <PageGuide pageId="employee-detail" />
      
      <div className="breadcrumb">
        {!isMyProfile && <><Link to="/employees">Employees</Link><span>›</span></>}
        {isMyProfile && <span>My Profile</span>}
        {!isMyProfile && <span>{emp.first_name} {emp.last_name}</span>}
      </div>
      <div className="page-header">
        <div className="page-header-left">
          <h2>{emp.last_name}, {emp.first_name} {emp.pds?.middle_name||''} {emp.pds?.name_extension||''}</h2>
          <p>{emp.position} · {emp.department}</p>
        </div>
        <div style={{display:'flex',gap:10}}>
          <button className="btn btn-secondary" onClick={handleDownloadPds}
            disabled={!pdsRecords.some(record => record.has_source_workbook)}
            title="Downloads the filed PDS workbook">Download PDS XLSX</button>
          {isHR() && !editing && !isMyProfile && (emp?.position_id || emp?.plantilla_id) && emp?.salary_grade_id && (
            <button 
              className="btn btn-secondary"
              onClick={handleIncrementStep}
              disabled={(emp.step || 1) >= (emp.grade === 33 ? 2 : 8)}
              title={(emp.step || 1) >= (emp.grade === 33 ? 2 : 8) 
                ? `Already at maximum step (Step ${emp.step}) for SG ${emp.grade}` 
                : `Increment from Step ${emp.step || 1} to Step ${(emp.step || 1) + 1}`}
            >
              ↑ Step {emp.step || 1} → {(emp.step || 1) + 1}
            </button>
          )}
          {isHR() && !editing && <button className="btn btn-primary" onClick={()=>{setForm(emp);setEditing(true)}}>Edit Profile</button>}
          {isHR() && !editing && (
            <button className="btn btn-secondary" onClick={() => setShowPasswordModal(true)} title="Reset this employee's password">
              Reset Password
            </button>
          )}
          {isMyProfile && !editing && (
            <Link to="/account/security" className="btn btn-secondary">Security (MFA)</Link>
          )}
          {!isHR() && isMyProfile && !editing && (
            <button className="btn btn-secondary" onClick={() => setShowPasswordModal(true)}>
              Change Password
            </button>
          )}
          {editing && <>
            <button className="btn btn-secondary" onClick={()=>{setForm(emp);setEditing(false)}}>Cancel</button>
            <button className="btn btn-success" onClick={handleSave}>Save Changes</button>
          </>}
        </div>
      </div>

      {/* Tab nav */}
      <div className="tab-nav" style={{gap:2,marginBottom:16,borderBottom:'2px solid var(--border)'}}>
        {tabs.map(t=>(
          <button key={t.id} onClick={()=>handleTabChange(t.id)} style={{
            padding:'10px 18px',border:'none',background:activeTab===t.id?'var(--primary)':'transparent',
            color:activeTab===t.id?'#fff':'var(--text-muted)',borderRadius:'6px 6px 0 0',cursor:'pointer',fontWeight:600,fontSize:13
          }}>{t.label}</button>
        ))}
      </div>

      {/* ===== TAB: 201 FILE ===== */}
      {activeTab==='201' && (
        <>
          <div className="card" style={{marginBottom:20}}>
            <div className="card-header">
              <h3>Basic Information</h3>
              <span className={`badge badge-${emp.status==='Active'?'success':'default'}`}>{emp.status}</span>
            </div>
            <div className="card-body">
              {editing ? (
                <div className="form-grid">
                  <div className="form-group"><label>First Name</label><input value={form.first_name} onChange={e=>set('first_name',e.target.value)}/></div>
                  <div className="form-group"><label>Last Name</label><input value={form.last_name} onChange={e=>set('last_name',e.target.value)}/></div>
                  <div className="form-group"><label>Email</label><input value={form.email} onChange={e=>set('email',e.target.value)}/></div>
                  <div className="form-group"><label>Biometric ID</label>
                    <input type="number" min="0" step="1" value={form.biometric_id ?? ''}
                      onChange={e=>set('biometric_id', e.target.value === '' ? null : Number(e.target.value))}
                      placeholder="Enter after reviewing the PDS" />
                  </div>
                  <div className="form-group"><label>Department</label>
                    <select value={form.deployed_department_id || ''} onChange={e=>handleDeployedDeptChange(e.target.value)}>
                      <option value="">Select Department</option>
                      {departments.filter(d=>d.is_active).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </div>
                  <div className="form-group"><label>Division / Office</label>
                    <select value={form.deployed_division_id || ''} onChange={e=>handleDeployedDivChange(e.target.value)}
                            disabled={!form.deployed_department_id}>
                      <option value="">{form.deployed_department_id ? '— None / department level —' : 'Select a department first'}</option>
                      {divisions.filter(dv => String(dv.department_id) === String(form.deployed_department_id))
                        .map(dv=><option key={dv.id} value={dv.id}>{dv.name}</option>)}
                    </select>
                  </div>
                  <div className="form-group"><label>Sub Unit (optional)</label>
                    <select value={form.deployed_sub_unit_id || ''} onChange={e=>set('deployed_sub_unit_id', e.target.value ? parseInt(e.target.value) : null)}
                            disabled={!form.deployed_department_id}>
                      <option value="">— None —</option>
                      {subUnits
                        .filter(s => form.deployed_division_id
                          ? String(s.division_id) === String(form.deployed_division_id)
                          : (s.division_id === null && String(s.department_id) === String(form.deployed_department_id)))
                        .map(s=><option key={s.id} value={s.id}>{s.description || s.name}</option>)}
                    </select>
                  </div>
                  <div className="form-group"><label>Position Title</label>
                    <input
                      list="position-title-suggestions"
                      value={form.position || ''}
                      onChange={e=>set('position', e.target.value)}
                      placeholder="e.g., Attorney IV, Administrative Assistant I"
                      disabled={!!form.plantilla_id}
                      style={form.plantilla_id ? { background:'var(--bg-secondary,#f5f6fa)', color:'var(--text-muted)' } : undefined}
                    />
                    {form.plantilla_id
                      ? <small style={{fontSize:11,color:'var(--text-muted)'}}>Locked — set by the selected plantilla item.</small>
                      : <datalist id="position-title-suggestions">
                          {[...new Set([
                            ...plantillaItems.map(p => p.position_title),
                            ...positions.map(p => p.title),
                          ].filter(Boolean))].sort().map(t => <option key={t} value={t}/>)}
                        </datalist>}
                  </div>
                  <div className="form-group"><label>Plantilla Item (optional)</label>
                    <select value={form.plantilla_id || ''} onChange={e=>handlePlantillaChange(e.target.value)}
                            disabled={!form.deployed_department_id}>
                      <option value="">
                        {!form.deployed_department_id
                          ? '— Select a department first —'
                          : '— Not seated on a plantilla item —'}
                      </option>
                      {plantillaItems
                        .filter(p => p.occupancy_status === 'VACANT' || p.id === form.plantilla_id)
                        .filter(p => form.deployed_division_id
                          ? String(p.plantilla_division_id) === String(form.deployed_division_id)
                          : String(p.plantilla_department_id) === String(form.deployed_department_id))
                        .map(p=><option key={p.id} value={p.id}>{p.position_title} — {p.item_number} (SG {p.salary_grade})</option>)}
                    </select>
                    {form.plantilla_id && selectedPlantilla && (
                      <small style={{fontSize:11,color:'var(--text-muted)'}}>
                        Official office: {[selectedPlantilla.department_name, selectedPlantilla.division_name].filter(Boolean).join(' › ')}
                      </small>
                    )}
                  </div>
                  <div className="form-group"><label>Salary Grade</label>
                    <select value={selectedSalaryGrade ?? ''} disabled={!!selectedPlantilla}
                      onChange={e=>{
                        const nextGrade = e.target.value ? Number(e.target.value) : null
                        const maxStep = nextGrade === 33 ? 2 : 8
                        setForm(f=>({...f,grade:nextGrade,step:Number(f.step||1)>maxStep?1:Number(f.step||1)}))
                      }}>
                      <option value="">Select salary grade</option>
                      {[...new Set(salaryGrades.map(sg=>Number(sg.grade)))].sort((a,b)=>a-b)
                        .map(grade=><option key={grade} value={grade}>SG {grade}</option>)}
                    </select>
                  </div>
                  <div className="form-group"><label>Step</label>
                    <select value={form.step || 1} onChange={e=>handleStepChange(e.target.value)} disabled={!selectedSalaryGrade}>
                      {Array.from({length:Number(selectedSalaryGrade)===33?2:8},(_,index)=>index+1)
                        .map(step=><option key={step} value={step}>Step {step}</option>)}
                    </select>
                  </div>
                  {stepWarning && (
                    <div className="form-group" style={{gridColumn:'span 2'}}>
                      <div style={{
                        padding:'8px 12px',
                        backgroundColor:'#fffbeb',
                        border:'1px solid #f59e0b',
                        borderRadius:6,
                        color:'#92400e',
                        fontSize:13
                      }}>
                        ⚠️ {stepWarning}
                      </div>
                    </div>
                  )}
                  <div className="form-group"><label>Current Salary (₱)</label>
                    <input 
                      type="text" 
                      value={getCurrentSalary().toLocaleString()} 
                      disabled 
                      style={{backgroundColor:'#f5f5f5',cursor:'not-allowed'}}
                    />
                  </div>
                  <div className="form-group"><label>Status</label>
                    <select value={form.status} onChange={e=>set('status',e.target.value)}>
                      <option>Active</option><option>Inactive</option>
                    </select>
                  </div>
                  <div className="form-group"><label>Employment Type</label>
                    <input
                      type="text"
                      value={selectedPlantilla?.appointment_status || selectedPosition?.employment_type || form.employee_type || '—'}
                      disabled
                      style={{backgroundColor:'#f5f5f5',cursor:'not-allowed'}}
                    />
                    <small style={{fontSize:11,color:'var(--text-muted)'}}>
                      Inherited from the seated plantilla item's appointment status.
                    </small>
                  </div>
                  <div className="form-group"><label>Date Hired</label><input type="date" value={form.date_hired} onChange={e=>set('date_hired',e.target.value)}/></div>
                </div>
              ) : (
                <div className="info-grid">
                  <div className="info-item"><label>Employee ID</label><p>{emp.emp_id}</p></div>
                  <div className="info-item"><label>Biometric ID</label><p>{emp.biometric_id}</p></div>
                  <div className="info-item"><label>Email</label><p>{emp.email}</p></div>
                  <div className="info-item"><label>Department</label><p>{departments.find(d => d.id === emp.deployed_department_id)?.name || emp.department}</p></div>
                  <div className="info-item"><label>Division / Office</label><p>{divisions.find(dv => dv.id === emp.deployed_division_id)?.name || '—'}</p></div>
                  <div className="info-item"><label>Sub Unit</label><p>{(() => { const s = subUnits.find(u => u.id === emp.deployed_sub_unit_id); return s ? (s.description || s.name) : '—' })()}</p></div>
                  <div className="info-item"><label>Position</label><p>{emp.position || selectedPlantilla?.position_title || selectedPosition?.title || '—'}</p></div>
                  {selectedPlantilla && (
                    <div className="info-item"><label>Plantilla Item</label><p>{selectedPlantilla.position_title} ({selectedPlantilla.item_number})</p></div>
                  )}
                  <div className="info-item"><label>Salary Grade & Step</label><p>{selectedSalaryGrade ? `SG ${selectedSalaryGrade} - Step ${emp.step || 1}` : '—'}</p></div>
                  <div className="info-item"><label>Current Salary</label><p>₱{getCurrentSalary().toLocaleString()}</p></div>
                  <div className="info-item"><label>Role</label><p>{emp.role}</p></div>
                  <div className="info-item"><label>Employment Type</label>
                    <p>
                      <span className="badge badge-info">
                        {emp.employee_type || '—'}
                      </span>
                    </p>
                  </div>
                  <div className="info-item"><label>Date Hired</label><p>{emp.date_hired||'—'}</p></div>
                  <div className="info-item"><label>Status</label><p>{emp.status}</p></div>
                  <div className="info-item"><label>Vacation Leave</label><p>{emp.leave_balances?.vacation_leave??0} days</p></div>
                  <div className="info-item"><label>Sick Leave</label><p>{emp.leave_balances?.sick_leave??0} days</p></div>
                </div>
              )}
            </div>
          </div>
          <div className="card">
            <div className="card-header"><h3>Attendance</h3>
              <Link to={`/attendance/dtr/${employeeId}/${attendance.length > 0 ? attendance[0].date.substring(0, 7) : new Date().toISOString().substring(0, 7)}`} className="btn btn-secondary btn-sm">View DTR</Link>
            </div>
            <div className="table-wrapper"><table>
              <thead><tr><th>Date</th><th>In</th><th>Out</th><th>Status</th></tr></thead>
              <tbody>
                {attendance.slice(0,6).map(a=>(
                  <tr key={a.log_id}><td>{a.date}</td><td>{a.time_in||'—'}</td><td>{a.time_out||'—'}</td>
                    <td><span className={`badge badge-${a.status==='Present'?'success':a.status==='Late'?'warning':'danger'}`}>{a.status}</span></td>
                  </tr>
                ))}
                {attendance.length===0&&<tr><td colSpan="4" style={{textAlign:'center',color:'var(--text-muted)',padding:20}}>No records.</td></tr>}
              </tbody>
            </table></div>
          </div>
          {payrolls.length>0&&(
            <div className="card mt-16">
              <div className="card-header"><h3>Payroll History</h3></div>
              <div className="table-wrapper"><table>
                <thead><tr><th>Period</th><th>Basic Pay</th><th>Deductions</th><th>Net Pay</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {payrolls.map(p=>{const td=Object.values(p.deductions||{}).reduce((s,v)=>s+v,0);return(
                    <tr key={p.payroll_id}>
                      <td>{p.period_start} – {p.period_end}</td>
                      <td>₱{parseFloat(p.basic_pay).toLocaleString()}</td>
                      <td>₱{td.toLocaleString()}</td>
                      <td style={{fontWeight:600}}>₱{parseFloat(p.net_pay).toLocaleString()}</td>
                      <td><span className={`badge badge-${p.status==='Released'?'success':'warning'}`}>{p.status}</span></td>
                      <td><Link to={`/payroll/payslip/${p.payroll_id}`} className="btn btn-secondary btn-sm">Payslip</Link></td>
                    </tr>
                  )})}
                </tbody>
              </table></div>
            </div>
          )}
        </>
      )}

      {/* ===== TAB: DOCUMENTS ===== */}
      {activeTab==='documents' && (
        <EmployeeDocumentFolders
          employeeId={employeeId}
          employeeName={`${emp.first_name} ${emp.last_name}`}
          summary={documentSummary}
          pdsRecords={pdsRecords}
          canManage={isHR()}
          canUpload={isHR() || user?.emp_id === employeeId}
          onChanged={reloadDocumentSummary}
          onRetry={reloadDocumentSummary}
        />
      )}

      {/* ===== TAB: PERSONAL INFO ===== */}
      {activeTab==='personal' && (
        <div className="card">
          <div className="card-header"><h3>I. Personal Information <span style={{fontSize:11,color:'var(--text-muted)'}}>CS Form 212 §I</span></h3></div>
          <div className="card-body">
            <div className="form-grid">
              <div className="form-group"><label>1. Surname</label>{canEditPds?<input value={form.last_name} onChange={e=>set('last_name',e.target.value)}/>:<p>{emp.last_name}</p>}</div>
              <div className="form-group"><label>2. First Name</label>{canEditPds?<input value={form.first_name} onChange={e=>set('first_name',e.target.value)}/>:<p>{emp.first_name}</p>}</div>
              <div className="form-group"><label>Middle Name</label>{canEditPds?<input value={pds.middle_name} onChange={e=>setPDS('middle_name',e.target.value)}/>:<p>{pds.middle_name||'—'}</p>}</div>
              <div className="form-group"><label>Name Extension</label>{canEditPds?<input value={pds.name_extension} onChange={e=>setPDS('name_extension',e.target.value)} placeholder="JR., SR., III, etc."/>:<p>{pds.name_extension==='Other'?(pds.name_extension_other||'Other'):(pds.name_extension||'N/A')}</p>}</div>
              <div className="form-group"><label>3. Date of Birth (dd/mm/yyyy)</label>{canEditPds?<input type="date" value={pds.date_of_birth} onChange={e=>setPDS('date_of_birth',e.target.value)}/>:<p>{pds.date_of_birth||'—'}</p>}</div>
              <div className="form-group"><label>4. Place of Birth</label>{canEditPds?<input value={pds.place_of_birth} onChange={e=>setPDS('place_of_birth',e.target.value)}/>:<p>{pds.place_of_birth||'—'}</p>}</div>
              <div className="form-group"><label>5. Sex at Birth</label>
                {canEditPds?<select value={pds.sex} onChange={e=>setPDS('sex',e.target.value)}><option value="">Select...</option><option>Male</option><option>Female</option></select>:<p>{pds.sex||'—'}</p>}
              </div>
              <div className="form-group"><label>6. Civil Status</label>
                {canEditPds?<select value={pds.civil_status} onChange={e=>setPDS('civil_status',e.target.value)}>
                  <option value="">Select...</option><option>Single</option><option>Married</option><option>Widowed</option><option>Separated</option><option>Other/s</option>
                </select>:<p>{pds.civil_status||'—'}{pds.civil_status==='Other/s'&&pds.civil_status_other?' – '+pds.civil_status_other:''}</p>}
              </div>
              {(canEditPds?pds.civil_status==='Other/s':pds.civil_status==='Other/s')&&(
                <div className="form-group"><label>Please Specify</label>{canEditPds?<input value={pds.civil_status_other} onChange={e=>setPDS('civil_status_other',e.target.value)}/>:<p>{pds.civil_status_other||'—'}</p>}</div>
              )}
              <div className="form-group"><label>7. Height (cm)</label>{canEditPds?<input type="number" min="50" max="250" value={pds.height_cm} onChange={e=>setPDS('height_cm',e.target.value)}/>:<p>{pds.height_cm||'—'}</p>}</div>
              <div className="form-group"><label>8. Weight (kg)</label>{canEditPds?<input type="number" value={pds.weight_kg} onChange={e=>setPDS('weight_kg',e.target.value)}/>:<p>{pds.weight_kg||'—'}</p>}</div>
              <div className="form-group"><label>9. Blood Type</label>{canEditPds?<select value={pds.blood_type} onChange={e=>setPDS('blood_type',e.target.value)}>
                <option value="">Select...</option>{['A+','A-','B+','B-','AB+','AB-','O+','O-'].map(x=><option key={x}>{x}</option>)}
              </select>:<p>{pds.blood_type||'—'}</p>}</div>

              <div style={{gridColumn:'span 2'}}><hr style={{margin:'12px 0',borderColor:'var(--border)'}}/><p style={{fontWeight:600,fontSize:13,margin:'0 0 8px'}}>Government IDs</p></div>
              <div className="form-group"><label>10. UMID ID No.</label>{canEditPds?<input value={pds.umid_id} onChange={e=>setPDS('umid_id',e.target.value)}/>:<p>{pds.umid_id||'—'}</p>}</div>
              <div className="form-group"><label>11. PAG-IBIG ID No.</label>{canEditPds?<input value={pds.pagibig_id} onChange={e=>setPDS('pagibig_id',e.target.value)}/>:<p>{pds.pagibig_id||'—'}</p>}</div>
              <div className="form-group"><label>12. PhilHealth No.</label>{canEditPds?<input value={pds.philhealth_no} onChange={e=>setPDS('philhealth_no',e.target.value)}/>:<p>{pds.philhealth_no||'—'}</p>}</div>
              <div className="form-group"><label>13. PhilSys Number (PSN)</label>{canEditPds?<input value={pds.philsys_no} onChange={e=>setPDS('philsys_no',e.target.value)}/>:<p>{pds.philsys_no||'—'}</p>}</div>
              <div className="form-group"><label>SSS No.</label>{canEditPds?<input value={pds.sss_no} onChange={e=>setPDS('sss_no',e.target.value)}/>:<p>{pds.sss_no||'—'}</p>}</div>
              <div className="form-group"><label>GSIS BP No.</label>{canEditPds?<input value={pds.gsis_no} onChange={e=>setPDS('gsis_no',e.target.value)}/>:<p>{pds.gsis_no||'—'}</p>}</div>
              <div className="form-group"><label>14. TIN No.</label>{canEditPds?<input value={pds.tin_no} onChange={e=>setPDS('tin_no',e.target.value)}/>:<p>{pds.tin_no||'—'}</p>}</div>
              <div className="form-group"><label>15. Agency Employee No.</label>{canEditPds?<input value={pds.agency_employee_no} onChange={e=>setPDS('agency_employee_no',e.target.value)}/>:<p>{pds.agency_employee_no||'—'}</p>}</div>

              <div style={{gridColumn:'span 2'}}><hr style={{margin:'12px 0',borderColor:'var(--border)'}}/><p style={{fontWeight:600,fontSize:13,margin:'0 0 8px'}}>16. Citizenship</p></div>
              <div className="form-group"><label>Type</label>
                {canEditPds?<select value={pds.citizenship} onChange={e=>setPDS('citizenship',e.target.value)}>
                  <option>Filipino</option><option>Dual Citizenship</option><option>Other</option>
                </select>:<p>{pds.citizenship||'—'}</p>}
              </div>
              {pds.citizenship==='Dual Citizenship'&&(
                <div className="form-group"><label>By</label>
                  {canEditPds?<select value={pds.dual_citizenship_type} onChange={e=>setPDS('dual_citizenship_type',e.target.value)}>
                    <option value="">Select...</option><option>by birth</option><option>by naturalization</option>
                  </select>:<p>{pds.dual_citizenship_type||'—'}</p>}
                </div>
              )}
              {(pds.citizenship==='Dual Citizenship'||pds.citizenship==='Other')&&(
                <div className="form-group"><label>Country</label>{canEditPds?<input value={pds.dual_citizenship_country} onChange={e=>setPDS('dual_citizenship_country',e.target.value)}/>:<p>{pds.dual_citizenship_country||'—'}</p>}</div>
              )}

              <div style={{gridColumn:'span 2'}}><hr style={{margin:'12px 0',borderColor:'var(--border)'}}/><p style={{fontWeight:600,fontSize:13,margin:'0 0 8px'}}>Contact</p></div>
              <div className="form-group"><label>19. Telephone No.</label>{canEditPds?<input value={pds.telephone_no} onChange={e=>setPDS('telephone_no',e.target.value)}/>:<p>{pds.telephone_no||'—'}</p>}</div>
              <div className="form-group"><label>20. Mobile No.</label>{canEditPds?<input value={pds.mobile_no} onChange={e=>setPDS('mobile_no',e.target.value)}/>:<p>{pds.mobile_no||'—'}</p>}</div>

              <div style={{gridColumn:'span 2'}}><hr style={{margin:'12px 0',borderColor:'var(--border)'}}/><p style={{fontWeight:600,fontSize:13,margin:'0 0 8px'}}>17. Residential Address</p></div>
              <AddressBlock label="17. Residential Address" addr={pds.residential_address} canEditPds={canEditPds} onChange={(k,v)=>setAddr('residential_address',k,v)}/>
              <div style={{gridColumn:'span 2'}}><hr style={{margin:'12px 0',borderColor:'var(--border)'}}/><p style={{fontWeight:600,fontSize:13,margin:'0 0 8px'}}>18. Permanent Address</p></div>
              <AddressBlock label="18. Permanent Address" addr={pds.permanent_address} canEditPds={canEditPds} onChange={(k,v)=>setAddr('permanent_address',k,v)}/>
            </div>
          </div>
        </div>
      )}

      {/* ===== TAB: FAMILY BACKGROUND ===== */}
      {activeTab==='family' && (
        <div className="card">
          <div className="card-header"><h3>II. Family Background <span style={{fontSize:11,color:'var(--text-muted)'}}>CS Form 212 §II</span></h3></div>
          <div className="card-body">
            <p style={{fontWeight:600,marginBottom:8}}>22. Spouse</p>
            <div className="form-grid">
              {[['surname','Surname'],['first_name','First Name'],['middle_name','Middle Name'],
                ['occupation','Occupation'],['employer','Employer/Business Name'],['business_address','Business Address'],['telephone_no','Telephone No.']
              ].map(([k,lbl])=>(
                <div className="form-group" key={k}>
                  <label>{lbl}</label>
                  {canEditPds?<input value={pds.spouse?.[k]||''} onChange={e=>setSpouse(k,e.target.value)}/>:<p>{pds.spouse?.[k]||'—'}</p>}
                </div>
              ))}
              <div className="form-group">
                <label>Extension</label>
                <p>{pds.spouse?.name_extension==='Other'?(pds.spouse?.name_extension_other||'Other'):(pds.spouse?.name_extension||'N/A')}</p>
              </div>
            </div>
            <hr style={{margin:'16px 0',borderColor:'var(--border)'}}/>
            <p style={{fontWeight:600,marginBottom:8}}>23. Children</p>
            {canEditPds&&<button className="btn btn-secondary btn-sm" style={{marginBottom:10}} onClick={addChild}>+ Add Child</button>}
            {(pds.children||[]).length===0&&!canEditPds&&<p style={{color:'var(--text-muted)',fontSize:13}}>No children recorded.</p>}
            {(pds.children||[]).map((c,i)=>(
              <div key={i} className="responsive-grid" style={{display:'grid',gridTemplateColumns:'1fr 180px auto',gap:10,marginBottom:8,alignItems:'center'}}>
                {canEditPds?<>
                  <input placeholder="Full Name" value={c.name} onChange={e=>setChild(i,'name',e.target.value)}/>
                  <input type="date" value={c.date_of_birth} onChange={e=>setChild(i,'date_of_birth',e.target.value)}/>
                  <button className="btn btn-danger btn-sm" onClick={()=>removeChild(i)}>✕</button>
                </>:<>
                  <span>{c.name}</span><span style={{fontSize:12,color:'var(--text-muted)'}}>{c.date_of_birth}</span><span/>
                </>}
              </div>
            ))}
            <hr style={{margin:'16px 0',borderColor:'var(--border)'}}/>
            <p style={{fontWeight:600,marginBottom:8}}>24. Father's Details</p>
            <div className="form-grid">
              {[['surname','Surname'],['first_name','First Name'],['middle_name','Middle Name']].map(([k,lbl])=>(
                <div className="form-group" key={k}>
                  <label>{lbl}</label>
                  {canEditPds?<input value={pds.father?.[k]||''} onChange={e=>setParent('father',k,e.target.value)}/>:<p>{pds.father?.[k]||'—'}</p>}
                </div>
              ))}
              <div className="form-group">
                <label>Extension</label>
                <p>{pds.father?.name_extension==='Other'?(pds.father?.name_extension_other||'Other'):(pds.father?.name_extension||'N/A')}</p>
              </div>
            </div>
            <hr style={{margin:'16px 0',borderColor:'var(--border)'}}/>
            <p style={{fontWeight:600,marginBottom:8}}>25. Mother's Maiden Name</p>
            <div className="form-grid">
              {[['surname','Surname'],['first_name','First Name'],['middle_name','Middle Name']].map(([k,lbl])=>(
                <div className="form-group" key={k}>
                  <label>{lbl}</label>
                  {canEditPds?<input value={pds.mother?.[k]||''} onChange={e=>setParent('mother',k,e.target.value)}/>:<p>{pds.mother?.[k]||'—'}</p>}
                </div>
              ))}
              <div className="form-group">
                <label>Extension</label>
                <p>{pds.mother?.name_extension==='Other'?(pds.mother?.name_extension_other||'Other'):(pds.mother?.name_extension||'N/A')}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== TAB: EDUCATION ===== */}
      {activeTab==='education' && (
        <div className="card">
          <div className="card-header"><h3>III. Educational Background <span style={{fontSize:11,color:'var(--text-muted)'}}>CS Form 212 §III</span></h3></div>
          <div className="card-body">
            <div className="table-wrapper">
              <table>
                <thead><tr>
                  <th style={{minWidth:130}}>Level</th><th style={{minWidth:180}}>Name of School</th><th style={{minWidth:200}}>Degree/Course</th>
                  <th>From</th><th>To</th><th style={{minWidth:100}}>Units Earned</th><th>Yr Grad.</th><th style={{minWidth:160}}>Scholarship/Honors</th>
                </tr></thead>
                <tbody>
                  {(pds.education||EMPTY_PDS.education).map((row,i)=>(
                    <tr key={i}>
                      <td><strong>{row.level}</strong></td>
                      {canEditPds?<>
                        <td><input style={{width:'100%'}} value={row.school} onChange={e=>setEdu(i,'school',e.target.value)}/></td>
                        <td><input style={{width:'100%'}} value={row.course} onChange={e=>setEdu(i,'course',e.target.value)}/></td>
                        <td><input style={{width:60}} value={row.from_year} onChange={e=>setEdu(i,'from_year',e.target.value)}/></td>
                        <td><input style={{width:60}} value={row.to_year} onChange={e=>setEdu(i,'to_year',e.target.value)}/></td>
                        <td><input style={{width:80}} value={row.units_earned} onChange={e=>setEdu(i,'units_earned',e.target.value)}/></td>
                        <td><input style={{width:60}} value={row.year_graduated} onChange={e=>setEdu(i,'year_graduated',e.target.value)}/></td>
                        <td><input style={{width:'100%'}} value={row.scholarship} onChange={e=>setEdu(i,'scholarship',e.target.value)}/></td>
                      </>:<>
                        <td>{row.school||'—'}</td><td>{row.course||'—'}</td>
                        <td>{row.from_year||'—'}</td><td>{row.to_year||'—'}</td>
                        <td>{row.units_earned||'—'}</td><td>{row.year_graduated||'—'}</td>
                        <td>{row.scholarship||'—'}</td>
                      </>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===== TAB: SERVICE RECORD ===== */}
      {activeTab==='service-record' && (
        <div className="card">
          <div className="card-header">
            <h3>Service Record</h3>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Employment history — positions, salary changes, and status movements
            </span>
          </div>
          <div className="card-body" style={{ padding: 0 }}>
            {employmentHistory.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
                <div style={{ fontSize: 32, marginBottom: 12 }}>📋</div>
                <p style={{ margin: 0, fontWeight: 500 }}>No service record entries yet.</p>
                <p style={{ margin: '8px 0 0', fontSize: 13 }}>
                  Changes to this employee's position, salary grade, status, or employment type
                  will be automatically recorded here.
                </p>
              </div>
            ) : (
              <div style={{ position: 'relative', padding: '8px 24px 24px' }}>
                {/* Timeline vertical line */}
                <div style={{
                  position: 'absolute', left: 44, top: 0, bottom: 0,
                  width: 2, background: 'var(--border)'
                }} />

                {employmentHistory.map((entry, idx) => {
                  const typeConfig = {
                    HIRED:                  { icon: '🎉', color: '#16a34a', bg: '#dcfce7', label: 'Hired' },
                    POSITION_CHANGE:        { icon: '📌', color: '#2563eb', bg: '#dbeafe', label: 'Position Change' },
                    SALARY_CHANGE:          { icon: '💰', color: '#7c3aed', bg: '#ede9fe', label: 'Salary Change' },
                    STEP_INCREMENT:         { icon: '⬆️', color: '#0891b2', bg: '#cffafe', label: 'Step Increment' },
                    STATUS_CHANGE:          { icon: '🔄', color: '#d97706', bg: '#fef3c7', label: 'Status Change' },
                    EMPLOYMENT_TYPE_CHANGE: { icon: '📝', color: '#9333ea', bg: '#f3e8ff', label: 'Employment Type Change' },
                    DEPARTMENT_CHANGE:      { icon: '🏢', color: '#0f766e', bg: '#ccfbf1', label: 'Department Change' },
                    NOTE:                   { icon: '📎', color: '#64748b', bg: '#f1f5f9', label: 'Note' },
                  }
                  const cfg = typeConfig[entry.change_type] || typeConfig.NOTE
                  const nv  = entry.new_value || {}
                  const ov  = entry.old_value || {}
                  const date = entry.effective_date
                    ? new Date(entry.effective_date).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })
                    : '—'
                  const recordedBy = entry.recorded_by_first
                    ? `${entry.recorded_by_first} ${entry.recorded_by_last}`
                    : 'System'

                  return (
                    <div key={entry.id} style={{ display: 'flex', gap: 16, marginTop: 20, position: 'relative' }}>
                      {/* Icon bubble */}
                      <div style={{
                        flexShrink: 0, width: 36, height: 36, borderRadius: '50%',
                        background: cfg.bg, border: `2px solid ${cfg.color}`,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 16, zIndex: 1, marginTop: 2
                      }}>
                        {cfg.icon}
                      </div>

                      {/* Content */}
                      <div style={{
                        flex: 1, background: 'var(--surface2)', borderRadius: 8,
                        padding: '12px 16px', border: '1px solid var(--border)'
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
                          <div>
                            <span style={{
                              fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4,
                              background: cfg.bg, color: cfg.color, textTransform: 'uppercase', letterSpacing: '0.05em'
                            }}>
                              {cfg.label}
                            </span>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'right' }}>
                            <div style={{ fontWeight: 600 }}>{date}</div>
                            <div>by {recordedBy}</div>
                          </div>
                        </div>

                        {/* Change details */}
                        <div style={{ marginTop: 10, fontSize: 13 }}>
                          {entry.change_type === 'POSITION_CHANGE' && (
                            <div>
                              {ov.position_id && <div style={{ color: 'var(--text-muted)', marginBottom: 4 }}>From: {ov.position_title || `Position ID ${ov.position_id}`} · Step {ov.step || 1}</div>}
                              <div style={{ fontWeight: 600 }}>
                                {nv.position_title || `Position ID ${nv.position_id}`} · Step {nv.step || 1}
                                {nv.grade && <span style={{ marginLeft: 8, color: 'var(--primary)', fontSize: 12 }}>SG {nv.grade}</span>}
                              </div>
                              {nv.monthly_salary && <div style={{ color: 'var(--success)', marginTop: 2 }}>₱{parseFloat(nv.monthly_salary).toLocaleString()} / month</div>}
                            </div>
                          )}
                          {entry.change_type === 'STEP_INCREMENT' && (
                            <div>
                              <span style={{ color: 'var(--text-muted)' }}>Step {ov.step || '?'}</span>
                              <span style={{ margin: '0 8px', color: 'var(--text-muted)' }}>→</span>
                              <span style={{ fontWeight: 600, color: cfg.color }}>Step {nv.step}</span>
                              {nv.grade && <span style={{ marginLeft: 8, color: 'var(--primary)', fontSize: 12 }}>SG {nv.grade}</span>}
                              {nv.monthly_salary && <span style={{ marginLeft: 8, color: 'var(--success)' }}>₱{parseFloat(nv.monthly_salary).toLocaleString()}</span>}
                            </div>
                          )}
                          {entry.change_type === 'SALARY_CHANGE' && (
                            <div>
                              <div style={{ fontWeight: 600 }}>
                                SG {nv.grade || '—'} · Step {nv.step || '—'}
                              </div>
                              {nv.monthly_salary && <div style={{ color: 'var(--success)', marginTop: 2 }}>₱{parseFloat(nv.monthly_salary).toLocaleString()} / month</div>}
                            </div>
                          )}
                          {entry.change_type === 'STATUS_CHANGE' && (
                            <div>
                              <span style={{ color: 'var(--text-muted)' }}>{ov.status}</span>
                              <span style={{ margin: '0 8px', color: 'var(--text-muted)' }}>→</span>
                              <span style={{ fontWeight: 600, color: nv.status === 'Active' ? 'var(--success)' : 'var(--danger)' }}>{nv.status}</span>
                            </div>
                          )}
                          {entry.change_type === 'EMPLOYMENT_TYPE_CHANGE' && (
                            <div>
                              <span style={{ color: 'var(--text-muted)' }}>{ov.employee_type}</span>
                              <span style={{ margin: '0 8px', color: 'var(--text-muted)' }}>→</span>
                              <span style={{ fontWeight: 600, color: cfg.color }}>{nv.employee_type}</span>
                            </div>
                          )}
                          {entry.change_type === 'DEPARTMENT_CHANGE' && (
                            <div>
                              <span style={{ color: 'var(--text-muted)' }}>{ov.department}</span>
                              <span style={{ margin: '0 8px', color: 'var(--text-muted)' }}>→</span>
                              <span style={{ fontWeight: 600 }}>{nv.department}</span>
                            </div>
                          )}
                          {entry.change_type === 'HIRED' && (
                            <div style={{ fontWeight: 600 }}>
                              Joined as {nv.position_title || nv.position || 'Employee'}
                              {nv.department && <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}> · {nv.department}</span>}
                            </div>
                          )}
                          {entry.change_type === 'NOTE' && (
                            <div style={{ color: 'var(--text-muted)' }}>{nv.note || entry.notes}</div>
                          )}
                          {entry.notes && entry.change_type !== 'NOTE' && (
                            <div style={{ marginTop: 6, fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                              Note: {entry.notes}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===== TAB: PDS (CS FORM 212) ===== */}
      {activeTab==='pds' && (
        <PDSForm emp={emp} form={form} setForm={setForm} editing={editing} isHR={isHR()}
          documentSummary={documentSummary} canUploadProof={isHR() || user?.emp_id === employeeId}
          onDocumentsChanged={reloadDocumentSummary} />
      )}

      {/* ── Password Modal ── */}
      {showPasswordModal && (
        <PasswordModal
          isHR={isHR()}
          targetEmpId={employeeId}
          targetName={emp ? `${emp.first_name} ${emp.last_name}` : ''}
          onClose={() => setShowPasswordModal(false)}
          showSuccess={showSuccess}
          showError={showError}
        />
      )}
    </>
  )
}

// ── Password Change / Reset Modal ─────────────────────────────────────────────
function PasswordModal({ isHR, targetEmpId, targetName, onClose, showSuccess, showError }) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (newPassword !== confirmPassword) {
      showError('Passwords do not match.', 'Validation Error')
      return
    }
    if (newPassword.length < 8) {
      showError('Password must be at least 8 characters long.', 'Validation Error')
      return
    }

    setLoading(true)
    try {
      const { apiPost } = await import('../../utils/api')
      let result

      if (isHR) {
        // HR resets any employee's password directly
        result = await apiPost(`/employees/${targetEmpId}/set-password`, { new_password: newPassword })
      } else {
        // Employee changes their own password (requires current password)
        result = await apiPost('/auth/change-password', {
          current_password: currentPassword,
          new_password: newPassword,
        })
      }

      showSuccess(result.message || 'Password updated successfully.')
      onClose()
    } catch (err) {
      showError(err.message, 'Error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{isHR ? `Reset Password — ${targetName}` : 'Change My Password'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {isHR ? (
              <div className="alert alert-warning" style={{ fontSize: 13 }}>
                You are setting a new password for <strong>{targetName}</strong>.
                They will need to use this new password to log in.
              </div>
            ) : (
              <div className="form-group">
                <label>Current Password</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={e => setCurrentPassword(e.target.value)}
                  placeholder="Enter your current password"
                  required
                  autoFocus
                />
              </div>
            )}

            <div className="form-group">
              <label>New Password</label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showNew ? 'text' : 'password'}
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  required
                  minLength={8}
                  style={{ paddingRight: 40 }}
                />
                <button
                  type="button"
                  onClick={() => setShowNew(v => !v)}
                  style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13 }}
                >
                  {showNew ? '🙈' : '👁'}
                </button>
              </div>
              {newPassword.length > 0 && newPassword.length < 8 && (
                <small style={{ color: 'var(--danger)', fontSize: 11 }}>At least 8 characters required</small>
              )}
            </div>

            <div className="form-group">
              <label>Confirm New Password</label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showConfirm ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  required
                  minLength={8}
                  style={{ paddingRight: 40 }}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(v => !v)}
                  style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13 }}
                >
                  {showConfirm ? '🙈' : '👁'}
                </button>
              </div>
              {confirmPassword.length > 0 && newPassword !== confirmPassword && (
                <small style={{ color: 'var(--danger)', fontSize: 11 }}>Passwords do not match</small>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || newPassword.length < 8 || newPassword !== confirmPassword}
            >
              {loading ? 'Saving...' : isHR ? 'Reset Password' : 'Change Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
