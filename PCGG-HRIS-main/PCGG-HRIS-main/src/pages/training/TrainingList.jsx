import { useState, useEffect } from 'react'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'

function AddTrainingModal({ onClose, onSave, employees }) {
  const [form, setForm] = useState({
    emp_id: '', title: '', provider: '', type: 'Certificate',
    date_completed: '', hours: '', certificate_no: '',
  })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const handleSubmit = (e) => {
    e.preventDefault()
    onSave({ ...form, hours: parseInt(form.hours) || 0 })
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Add Training / Certificate</h3>
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-grid">
              <div className="form-group full-width">
                <label>Employee</label>
                <select value={form.emp_id} onChange={e => set('emp_id', e.target.value)} required>
                  <option value="">Select employee...</option>
                  {employees.filter(e => e.status === 'Active').map(e => (
                    <option key={e.emp_id} value={e.emp_id}>{e.first_name} {e.last_name} ({e.emp_id})</option>
                  ))}
                </select>
              </div>
              <div className="form-group full-width">
                <label>Training / Certificate Title</label>
                <input value={form.title} onChange={e => set('title', e.target.value)} required />
              </div>
              <div className="form-group">
                <label>Provider / Institution</label>
                <input value={form.provider} onChange={e => set('provider', e.target.value)} required />
              </div>
              <div className="form-group">
                <label>Type</label>
                <select value={form.type} onChange={e => set('type', e.target.value)}>
                  <option>Certificate</option><option>Seminar</option><option>Workshop</option><option>Degree</option>
                </select>
              </div>
              <div className="form-group">
                <label>Date Completed</label>
                <input type="date" value={form.date_completed} onChange={e => set('date_completed', e.target.value)} required />
              </div>
              <div className="form-group">
                <label>Hours</label>
                <input type="number" value={form.hours} onChange={e => set('hours', e.target.value)} required />
              </div>
              <div className="form-group full-width">
                <label>Certificate Number</label>
                <input value={form.certificate_no} onChange={e => set('certificate_no', e.target.value)} placeholder="e.g. CSC-PAG-2024-001" />
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Record</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function PromotionAssessment({ employees, trainingRecords, promotionReqs }) {
  const today = new Date()

  const assessments = employees.filter(e => e.status === 'Active').map(emp => {
    const empTraining = trainingRecords.filter(t => t.emp_id === emp.emp_id && t.status === 'Verified')
    const totalHours = empTraining.reduce((s, t) => s + t.hours, 0)
    const certTitles = empTraining.filter(t => t.type === 'Certificate').map(t => t.title)
    const hireDate = new Date(emp.date_hired)
    const yearsService = Math.floor((today - hireDate) / (365.25 * 24 * 60 * 60 * 1000))

    const matchReq = promotionReqs.find(r => r.from_position_title === emp.position)
    if (!matchReq) return null

    const metYears = yearsService >= matchReq.min_years_service
    const metHours = totalHours >= matchReq.min_training_hours
    const reqCerts = matchReq.required_certifications || []
    const metCerts = reqCerts.every(c => certTitles.includes(c))
    const totalMet = [metYears, metHours, metCerts].filter(Boolean).length
    const allMet = totalMet === 3

    return { emp, matchReq, yearsService, totalHours, certTitles, metYears, metHours, metCerts, totalMet, allMet, reqCerts }
  }).filter(Boolean).sort((a, b) => b.totalMet - a.totalMet)

  if (assessments.length === 0) {
    return (
      <div className="card" style={{ marginTop: 24 }}>
        <div className="card-header"><h3>Promotion Viability Assessment</h3></div>
        <div className="card-body">
          <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 20 }}>No matching promotion tracks found for current employees.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="card" style={{ marginTop: 24 }}>
      <div className="card-header"><h3>Promotion Viability Assessment</h3></div>
      <div className="table-wrapper">
        <table>
          <thead><tr><th>Employee</th><th>Current Position</th><th>Target Position</th><th>Years of Service</th><th>Training Hours</th><th>Certifications</th><th>Viability</th></tr></thead>
          <tbody>
            {assessments.map(a => (
              <tr key={a.emp.emp_id}>
                <td><div style={{ fontWeight: 500 }}>{a.emp.first_name} {a.emp.last_name}</div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.emp.department}</div></td>
                <td>{a.emp.position}</td>
                <td style={{ fontWeight: 500 }}>{a.matchReq.to_position_title}</td>
                <td><span className={`badge badge-${a.metYears ? 'success' : 'danger'}`}>{a.yearsService} / {a.matchReq.min_years_service} yrs</span></td>
                <td><span className={`badge badge-${a.metHours ? 'success' : 'danger'}`}>{a.totalHours} / {a.matchReq.min_training_hours} hrs</span></td>
                <td><span className={`badge badge-${a.metCerts ? 'success' : 'danger'}`}>{a.reqCerts.length === 0 ? 'None req.' : `${a.reqCerts.filter(c => a.certTitles.includes(c)).length}/${a.reqCerts.length}`}</span></td>
                <td>{a.allMet ? (<span className="badge badge-success" style={{ fontSize: 12 }}>Eligible</span>) : (<span className="badge badge-warning" style={{ fontSize: 12 }}>{a.totalMet}/3 met</span>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default function TrainingList() {
  const { getTrainingRecords, getEmployees, addTrainingRecord, updateTrainingRecord, getPromotionRequirements } = useData()
  const { user, isHR } = useAuth()
  const employeeView = !isHR()
  const [showModal, setShowModal] = useState(false)
  const [empFilter, setEmpFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState('records')
  const [employees, setEmployees] = useState([])
  const [records, setRecords] = useState([])
  const [promotionReqs, setPromotionReqs] = useState([])
  const [sortField, setSortField] = useState('date_completed')
  const [sortOrder, setSortOrder] = useState('desc')

  const loadData = async () => {
    try {
      const trainingFilters = employeeView && user?.emp_id ? { emp_id: user.emp_id } : {}
      const [emp, tr, pr] = await Promise.all([
        getEmployees(),
        getTrainingRecords(trainingFilters),
        getPromotionRequirements(),
      ])
      setEmployees(employeeView ? emp.filter(e => e.emp_id === user.emp_id) : emp)
      setRecords(tr)
      setPromotionReqs(pr)
    } catch (err) { console.error('Load training error:', err) }
  }

  useEffect(() => {
    if (user?.emp_id || !employeeView) loadData()
  }, [user?.emp_id, employeeView])

  const empMap = Object.fromEntries(employees.map(e => [e.emp_id, e]))

  const filtered = records.filter(r => {
    const q = search.toLowerCase()
    const matchSearch = !q || r.title.toLowerCase().includes(q) || r.provider.toLowerCase().includes(q) || r.certificate_no?.toLowerCase().includes(q)
    const matchEmp = !empFilter || r.emp_id === empFilter
    const matchType = !typeFilter || r.type === typeFilter
    return matchSearch && matchEmp && matchType
  })

  // Apply sorting
  const sorted = [...filtered].sort((a, b) => {
    let aVal, bVal
    
    if (sortField === 'employee') {
      const empA = empMap[a.emp_id]
      const empB = empMap[b.emp_id]
      aVal = empA ? `${empA.last_name} ${empA.first_name}` : a.emp_id
      bVal = empB ? `${empB.last_name} ${empB.first_name}` : b.emp_id
    } else if (sortField === 'title') {
      aVal = a.title
      bVal = b.title
    } else if (sortField === 'provider') {
      aVal = a.provider
      bVal = b.provider
    } else if (sortField === 'type') {
      aVal = a.type
      bVal = b.type
    } else if (sortField === 'hours') {
      aVal = a.hours
      bVal = b.hours
    } else if (sortField === 'date_completed') {
      aVal = new Date(a.date_completed)
      bVal = new Date(b.date_completed)
    } else if (sortField === 'status') {
      aVal = a.status
      bVal = b.status
    }

    if (typeof aVal === 'string') {
      return sortOrder === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal)
    } else {
      return sortOrder === 'asc' ? aVal - bVal : bVal - aVal
    }
  })

  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  const SortIcon = ({ field }) => {
    if (sortField !== field) return <span style={{ opacity: 0.3, marginLeft: 4, display: 'inline' }}>↕</span>
    return <span style={{ marginLeft: 4, display: 'inline' }}>{sortOrder === 'asc' ? '↑' : '↓'}</span>
  }

  const totalCerts = records.filter(r => r.type === 'Certificate' && r.status === 'Verified').length
  const totalHours = records.filter(r => r.status === 'Verified').reduce((s, r) => s + r.hours, 0)
  const uniqueEmployees = new Set(records.map(r => r.emp_id)).size

  const handleAdd = async (form) => {
    const id = `TR-${String(records.length + 1).padStart(3, '0')}`
    await addTrainingRecord({ training_id: id, ...form, status: 'Pending' })
    await loadData()
    setShowModal(false)
  }

  const handleVerify = async (id) => {
    await updateTrainingRecord(id, { status: 'Verified' })
    await loadData()
  }

  return (
    <>
      <PageGuide pageId="training-list" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Training & Development</h2>
          <p>{employeeView ? 'Your certifications, training hours, and promotion readiness' : 'Track certifications, training hours, and promotion readiness'}</p>
        </div>
        {isHR() && <button className="btn btn-primary" onClick={() => setShowModal(true)}>+ Add Training Record</button>}
      </div>

      {/* Stat Cards */}
      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: 'var(--info-bg)', color: 'var(--info)' }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/>
                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
              </svg>
            </div>
            <div className="stat-card-label">Total Records</div>
          </div>
          <div className="stat-card-value">{records.length}</div>
        </div>

        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                <polyline points="22 4 12 14.01 9 11.01"/>
              </svg>
            </div>
            <div className="stat-card-label">Verified Certificates</div>
          </div>
          <div className="stat-card-value">{totalCerts}</div>
        </div>

        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: 'var(--warning-bg)', color: 'var(--warning)' }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10"/>
                <polyline points="12 6 12 12 16 14"/>
              </svg>
            </div>
            <div className="stat-card-label">Total Training Hours</div>
          </div>
          <div className="stat-card-value">{totalHours.toLocaleString()}</div>
        </div>

        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: '#fce7f3', color: '#be185d' }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                <circle cx="9" cy="7" r="4"/>
                <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
                <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
              </svg>
            </div>
            <div className="stat-card-label">Employees with Training</div>
          </div>
          <div className="stat-card-value">{uniqueEmployees}</div>
        </div>
      </div>

      <div className="tab-bar">
        <button className={`tab-btn ${tab === 'records' ? 'active' : ''}`} onClick={() => setTab('records')}>Training Records</button>
        <button className={`tab-btn ${tab === 'promotion' ? 'active' : ''}`} onClick={() => setTab('promotion')}>Promotion Assessment</button>
      </div>

      {tab === 'records' && (
        <div className="card">
          <div className="card-body" style={{ paddingBottom: 8 }}>
            <div className="filter-bar">
              <div className="search-input">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input placeholder="Search by title, provider, or cert number..." value={search} onChange={e => setSearch(e.target.value)} />
              </div>
              {!employeeView && (
              <select className="filter-select" value={empFilter} onChange={e => setEmpFilter(e.target.value)} style={{ width: 200, flexShrink: 0 }}>
                <option value="">All Employees</option>
                {employees.filter(e => e.status === 'Active').map(e => (
                  <option key={e.emp_id} value={e.emp_id}>{e.first_name} {e.last_name}</option>
                ))}
              </select>
              )}
              <select className="filter-select" value={typeFilter} onChange={e => setTypeFilter(e.target.value)} style={{ width: 160, flexShrink: 0 }}>
                <option value="">All Types</option>
                <option>Certificate</option><option>Seminar</option><option>Workshop</option><option>Degree</option>
              </select>
            </div>
          </div>
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th onClick={() => handleSort('employee')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    Employee <SortIcon field="employee" />
                  </th>
                  <th onClick={() => handleSort('title')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    Training / Certificate <SortIcon field="title" />
                  </th>
                  <th onClick={() => handleSort('provider')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    Provider <SortIcon field="provider" />
                  </th>
                  <th onClick={() => handleSort('type')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    Type <SortIcon field="type" />
                  </th>
                  <th onClick={() => handleSort('hours')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    Hours <SortIcon field="hours" />
                  </th>
                  <th onClick={() => handleSort('date_completed')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    Date Completed <SortIcon field="date_completed" />
                  </th>
                  <th onClick={() => handleSort('status')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    Status <SortIcon field="status" />
                  </th>
                  {isHR() && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {sorted.map(r => {
                  const emp = empMap[r.emp_id]
                  return (
                    <tr key={r.training_id}>
                      <td><div style={{ fontWeight: 500 }}>{emp ? `${emp.first_name} ${emp.last_name}` : r.emp_id}</div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{emp?.position}</div></td>
                      <td><div style={{ fontWeight: 500 }}>{r.title}</div>{r.certificate_no && <div style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'monospace' }}>{r.certificate_no}</div>}</td>
                      <td>{r.provider}</td>
                      <td><span className={`badge badge-${r.type === 'Certificate' ? 'primary' : r.type === 'Seminar' ? 'info' : 'default'}`} style={{ borderRadius: 6 }}>{r.type}</span></td>
                      <td style={{ fontWeight: 500 }}>{r.hours}h</td>
                      <td>{r.date_completed}</td>
                      <td><span className={`badge badge-${r.status === 'Verified' ? 'success' : 'warning'}`}>{r.status}</span></td>
                      {isHR() && (
                        <td>{r.status === 'Pending' && (<button className="btn btn-success btn-sm" onClick={() => handleVerify(r.training_id)}>Verify</button>)}</td>
                      )}
                    </tr>
                  )
                })}
                {sorted.length === 0 && <tr><td colSpan="8" style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>No training records found.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'promotion' && (
        <PromotionAssessment employees={employees} trainingRecords={records} promotionReqs={promotionReqs} />
      )}

      {showModal && <AddTrainingModal onClose={() => setShowModal(false)} onSave={handleAdd} employees={employees} />}
    </>
  )
}
