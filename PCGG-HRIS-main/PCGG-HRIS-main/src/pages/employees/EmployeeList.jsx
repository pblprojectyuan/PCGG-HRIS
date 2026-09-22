import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { apiGet, apiPost } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import Pagination from '../../components/Pagination'
import { useModal } from '../../components/AppModals'
import { NAME_EXTENSIONS, NAME_EXTENSION_LABELS } from '../../utils/pdsValidation'

function Modal({ onClose, onSave, departments, positions, salaryGrades, existingEmails }) {
  const [form, setForm] = useState({
    emp_id: '', first_name: '', last_name: '', middle_name: '', name_extension: '', name_extension_other: '',
    email: '', password: 'pcgg1234', role: 'Regular Employee', department: '',
    position: '', position_id: '', step: 1, status: 'Active', date_hired: '',
    leave_balances: { vacation_leave: 15, sick_leave: 15 }, biometric_id: '',
    pds: null,
  })
  const [customPosition, setCustomPosition] = useState(false)
  const [emailError, setEmailError] = useState('')
  const { modal, showAlert } = useModal()

  useEffect(() => {
    apiGet('/employees/next-id')
      .then(({ emp_id, biometric_id }) => setForm(f => ({ ...f, emp_id, biometric_id })))
      .catch(() => {})
  }, [])

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const handleEmailChange = (email) => {
    set('email', email)
    // Check for duplicate email
    if (email && existingEmails.includes(email.toLowerCase())) {
      setEmailError('This email is already in use')
    } else {
      setEmailError('')
    }
  }

  const handlePositionChange = (positionId) => {
    if (positionId === 'custom') {
      setCustomPosition(true)
      set('position_id', '')
      set('position', '')
    } else {
      setCustomPosition(false)
      const selectedPos = positions.find(p => p.id === parseInt(positionId))
      if (selectedPos) {
        set('position_id', selectedPos.id)
        set('position', selectedPos.title)
      }
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    
    // Validate email
    if (emailError) {
      showAlert('Please use a different email address. This email is already registered.', 'Duplicate Email')
      return
    }
    
    // Validate position and salary grade
    if (!form.position_id && !customPosition) {
      showAlert('Please select a position or choose "Other" to enter a custom position.', 'Position Required')
      return
    }
    
    if (!customPosition && !form.step) {
      showAlert('Please select a step for the salary grade.', 'Step Required')
      return
    }
    
    // The employees table has no top-level middle_name/name_extension
    // columns — they belong in the PDS (CS Form No. 212) JSON blob.
    const { middle_name, name_extension, name_extension_other, ...rest } = form
    onSave({
      ...rest,
      pds: { ...(form.pds || {}), middle_name, name_extension, name_extension_other },
    })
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
                <select value={form.department} onChange={e => set('department', e.target.value)} required>
                  <option value="">Select...</option>
                  {departments.filter(d=>d.is_active).map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label>Position</label>
                {!customPosition ? (
                  <select onChange={e => handlePositionChange(e.target.value)} required>
                    <option value="">Select Position...</option>
                    {positions.filter(p => p.is_active).map(p => (
                      <option key={p.id} value={p.id}>{p.title}</option>
                    ))}
                    <option value="custom">Other (Enter Custom Position)</option>
                  </select>
                ) : (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input 
                      value={form.position} 
                      onChange={e => set('position', e.target.value)} 
                      placeholder="Enter position title"
                      required 
                      style={{ flex: 1 }}
                    />
                    <button 
                      type="button" 
                      className="btn btn-secondary btn-sm" 
                      onClick={() => { setCustomPosition(false); set('position', ''); }}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
              <div className="form-group">
                <label>Role</label>
                <select value={form.role} onChange={e => set('role', e.target.value)}>
                  {['Super Administrator','HR Administrator','Payroll Officer','Department Supervisor','Regular Employee','Finance / Auditor'].map(r => <option key={r}>{r}</option>)}
                </select>
              </div>
              {!customPosition && form.position_id && (
                <div className="form-group">
                  <label>Step</label>
                  <select value={form.step} onChange={e => set('step', parseInt(e.target.value))} required>
                    {[1,2,3,4,5,6,7,8].map(s => <option key={s} value={s}>Step {s}</option>)}
                  </select>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                    Salary will be calculated based on position's salary grade and step
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={!!emailError || !form.emp_id}>Save Employee</button>
          </div>
        </form>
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
              <div className="table-wrapper" style={{maxHeight:350,overflowY:'auto'}}>
                <table>
                  <thead><tr><th></th><th>Name</th><th>Position</th><th>SG</th><th>Step</th><th>Next</th></tr></thead>
                  <tbody>
                    {eligibleEmps.map(e => (
                      <tr key={e.emp_id}>
                        <td><input type="checkbox" checked={selected.includes(e.emp_id)} onChange={() => toggleSelect(e.emp_id)}/></td>
                        <td>{e.first_name} {e.last_name}</td>
                        <td style={{fontSize:12}}>{e.position_title || e.position || '—'}</td>
                        <td>SG {e.grade}</td>
                        <td>Step {e.step || 1}</td>
                        <td style={{color:'var(--success)',fontWeight:500}}>Step {(e.step || 1) + 1}</td>
                      </tr>
                    ))}
                    {maxStepEmps.map(e => (
                      <tr key={e.emp_id} style={{opacity:0.5}}>
                        <td><input type="checkbox" disabled/></td>
                        <td>{e.first_name} {e.last_name}</td>
                        <td style={{fontSize:12}}>{e.position_title || e.position || '—'}</td>
                        <td>SG {e.grade}</td>
                        <td>Step {e.step}</td>
                        <td><span className="badge badge-default">Max Step</span></td>
                      </tr>
                    ))}
                    {eligibleEmps.length === 0 && maxStepEmps.length === 0 && (
                      <tr><td colSpan="6" style={{textAlign:'center',padding:'var(--space-lg)',color:'var(--text-muted)'}}>No employees with salary grades found.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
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
  const [search, setSearch] = useState('')
  const [deptFilter, setDeptFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [showModal, setShowModal] = useState(false)
  const [employees, setEmployees] = useState([])
  const [departments, setDepartments] = useState([])
  const [positions, setPositions] = useState([])
  const [salaryGrades, setSalaryGrades] = useState([])
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage] = useState(10)
  const { modal, showConfirm } = useModal()

  const loadEmployees = async () => {
    try {
      const [empData, deptData, posData, sgData] = await Promise.all([
        getEmployees(),
        apiGet('/departments').catch(() => []),
        apiGet('/positions').catch(() => []),
        apiGet('/salary-grades').catch(() => [])
      ])
      setEmployees(empData)
      setDepartments(deptData)
      setPositions(posData)
      setSalaryGrades(sgData)
    } catch (err) { console.error('Load employees error:', err) }
  }

  useEffect(() => { loadEmployees() }, [])

  const [positionFilter, setPositionFilter] = useState('')
  const [salaryGradeFilter, setSalaryGradeFilter] = useState('')

  // Get unique positions and salary grades for filters
  const uniquePositions = [...new Set(employees.map(e => e.position_title).filter(Boolean))].sort()
  const uniqueSalaryGrades = [...new Set(employees.map(e => e.grade).filter(Boolean))].sort((a, b) => a - b)

  const filtered = employees.filter(e => {
    const q = search.toLowerCase()
    const matchSearch = !q || e.first_name.toLowerCase().includes(q) || e.last_name.toLowerCase().includes(q) || e.emp_id.toLowerCase().includes(q) || e.email.toLowerCase().includes(q)
    const matchDept = !deptFilter || e.department === deptFilter
    const matchStatus = !statusFilter || e.status === statusFilter
    const matchPosition = !positionFilter || e.position_title === positionFilter
    const matchSalaryGrade = !salaryGradeFilter || e.grade === parseInt(salaryGradeFilter)
    return matchSearch && matchDept && matchStatus && matchPosition && matchSalaryGrade
  })

  // Pagination
  const totalItems = filtered.length
  const totalPages = Math.ceil(totalItems / itemsPerPage)
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedEmployees = filtered.slice(startIndex, endIndex)

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1)
  }, [search, deptFilter, statusFilter, positionFilter, salaryGradeFilter])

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
  const totalDepartments = [...new Set(employees.map(e => e.department).filter(Boolean))].length

  return (
    <>
      {modal}
      <PageGuide pageId="employee-list" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Employee Management</h2>
          <p>{filtered.length} of {employees.length} employees</p>
        </div>
        {isHR() && <button className="btn btn-primary" onClick={() => setShowModal(true)}>+ Add Employee</button>}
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
            <div className="search-input" style={{ width: '280px' }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input placeholder="Search by name, ID, or email..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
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
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Employee ID</th><th>Name</th><th>Department</th><th>Position</th><th>Salary Grade</th><th>Role</th><th>Status</th>{isHR() && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {paginatedEmployees.map(e => {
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
                  <td>{e.department}</td>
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
              {paginatedEmployees.length === 0 && <tr><td colSpan="8" style={{ textAlign: 'center', padding: 'var(--space-xxl)', color: 'var(--text-muted)' }}>No employees found.</td></tr>}
            </tbody>
          </table>
        </div>
        
        {/* Pagination */}
        <Pagination
          currentPage={currentPage}
          totalItems={totalItems}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
        />
      </div>

      {showModal && <Modal onClose={() => setShowModal(false)} onSave={handleAdd} departments={departments} positions={positions} salaryGrades={salaryGrades} existingEmails={employees.map(e => e.email.toLowerCase())} />}
    </>
  )
}
