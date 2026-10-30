import { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { CheckCircleIcon, ClockIcon, CalendarIcon } from '../../components/Icons'
import PageGuide from '../../components/PageGuide'
import Pagination from '../../components/Pagination'

export default function AttendanceLog() {
  const { getEmployees, getAttendance, getAttendanceMonths } = useData()
  const { user, isHR } = useAuth()
  const navigate = useNavigate()

  const [employees, setEmployees] = useState([])
  const [records, setRecords] = useState([])
  const [availableMonths, setAvailableMonths] = useState([])
  const [selectedEmpId, setSelectedEmpId] = useState(isHR() ? '' : user.emp_id)
  const [selectedMonth, setSelectedMonth] = useState('')
  const [empSearch, setEmpSearch] = useState('')
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage] = useState(20)
  const searchRef = useRef(null)

  useEffect(() => {
    const load = async () => {
      try {
        // The month index comes from the server; downloading every attendance
        // row just to derive it fails once history exceeds the list budget.
        const [empData, months] = await Promise.all([
          getEmployees(),
          getAttendanceMonths()
        ])
        setEmployees(empData)
        setAvailableMonths(months)
        
        // Set default to most recent month
        if (months.length > 0 && !selectedMonth) {
          setSelectedMonth(months[0])
        }
      } catch (err) { console.error('Load attendance error:', err) }
    }
    load()
  }, [])

  useEffect(() => {
    // Wait for a month: an unfiltered request would read the whole history.
    if (!selectedMonth) return
    const load = async () => {
      try {
        const data = await getAttendance({
          emp_id: selectedEmpId || undefined,
          month: selectedMonth,
        })
        setRecords(data)
      } catch (err) { console.error('Load attendance records error:', err) }
    }
    load()
  }, [selectedEmpId, selectedMonth])

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1)
  }, [selectedEmpId, selectedMonth])

  // Close suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setShowSuggestions(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Filter employees based on search
  const filteredEmployees = employees
    .filter(e => e.status === 'Active')
    .filter(e => {
      if (!empSearch) return true
      const search = empSearch.toLowerCase()
      return (
        e.first_name.toLowerCase().includes(search) ||
        e.last_name.toLowerCase().includes(search) ||
        e.emp_id.toLowerCase().includes(search)
      )
    })
    .slice(0, 10) // Limit to 10 suggestions

  const handleSelectEmployee = (emp) => {
    setSelectedEmpId(emp.emp_id)
    setEmpSearch(`${emp.first_name} ${emp.last_name} (${emp.emp_id})`)
    setShowSuggestions(false)
  }

  const handleClearEmployee = () => {
    setSelectedEmpId('')
    setEmpSearch('')
    setShowSuggestions(false)
  }

  const present = records.filter(r => r.status === 'Present').length
  const late = records.filter(r => r.status === 'Late').length
  const absent = records.filter(r => r.status === 'Absent').length

  // Pagination
  const totalItems = records.length
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedRecords = records.slice(startIndex, endIndex)

  const getEmpName = (id) => {
    const e = employees.find(e => e.emp_id === id)
    return e ? `${e.first_name} ${e.last_name}` : id
  }

  return (
    <>
      <PageGuide pageId="attendance-log" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Attendance Log</h2>
          <p>ZKTeco biometric attendance records</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          {!isHR() && (
            <Link to="/attendance/wfh-clock" className="btn btn-primary">
              Time In / Out (Friday WFH)
            </Link>
          )}
          {isHR() && (
            <Link to="/attendance/simulator" className="btn btn-secondary">
              Import / Clear Data
            </Link>
          )}
          {selectedMonth && (selectedEmpId || !isHR()) && (
            <button className="btn btn-primary" onClick={() => navigate(`/attendance/dtr/${selectedEmpId || user.emp_id}/${selectedMonth}`)}>
                Generate DTR
            </button>
          )}
        </div>
      </div>

      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: 'var(--success-bg)' }}>
              <CheckCircleIcon style={{ stroke: 'var(--success)' }} />
            </div>
            <div className="stat-card-label">Present</div>
          </div>
          <div className="stat-card-value">{present}</div>
        </div>
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: 'var(--warning-bg)' }}>
              <ClockIcon style={{ stroke: 'var(--warning)' }} />
            </div>
            <div className="stat-card-label">Late</div>
          </div>
          <div className="stat-card-value">{late}</div>
        </div>
        <div className="stat-card">
          <div className="stat-card-header">
            <div className="stat-card-icon" style={{ background: 'var(--danger-bg)' }}>
              <CalendarIcon style={{ stroke: 'var(--danger)' }} />
            </div>
            <div className="stat-card-label">Absent</div>
          </div>
          <div className="stat-card-value">{absent}</div>
        </div>
      </div>

      <div className="card">
        <div className="card-body" style={{ paddingBottom: 8 }}>
          <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center', justifyContent: 'space-between' }}>
            {isHR() && (
              <div ref={searchRef} style={{ position: 'relative', minWidth: 280 }}>
                <div style={{ position: 'relative' }}>
                  <input
                    type="text"
                    className="filter-select"
                    placeholder="Search employee..."
                    value={empSearch}
                    onChange={(e) => {
                      setEmpSearch(e.target.value)
                      setShowSuggestions(true)
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    style={{ width: '100%', paddingRight: selectedEmpId ? '30px' : '12px' }}
                  />
                  {selectedEmpId && (
                    <button
                      onClick={handleClearEmployee}
                      style={{
                        position: 'absolute',
                        right: '8px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--text-muted)',
                        fontSize: '18px',
                        padding: '0 4px',
                        lineHeight: 1
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
                {showSuggestions && empSearch && (
                  <div style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    background: 'white',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                    marginTop: '4px',
                    maxHeight: '300px',
                    overflowY: 'auto',
                    boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
                    zIndex: 1000
                  }}>
                    {filteredEmployees.length > 0 ? (
                      filteredEmployees.map(emp => (
                        <div
                          key={emp.emp_id}
                          onClick={() => handleSelectEmployee(emp)}
                          style={{
                            padding: '10px 12px',
                            cursor: 'pointer',
                            borderBottom: '1px solid var(--border-light)',
                            transition: 'background 0.15s'
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = 'var(--surface2)'}
                          onMouseLeave={(e) => e.currentTarget.style.background = 'white'}
                        >
                          <div style={{ fontWeight: 500, fontSize: '14px', lineHeight: 1.4 }}>
                            {emp.first_name} {emp.last_name}
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                            {emp.emp_id} • {emp.department}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div style={{ padding: '12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                        No employees found
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <select className="filter-select" style={{ width: '180px' }} value={selectedMonth} onChange={e => setSelectedMonth(e.target.value)}>
              {availableMonths.length === 0 && <option value="">No attendance data</option>}
              {availableMonths.map(month => {
                const [year, monthNum] = month.split('-')
                const monthName = new Date(year, monthNum - 1).toLocaleString('default', { month: 'long', year: 'numeric' })
                return <option key={month} value={month}>{monthName}</option>
              })}
            </select>
          </div>
        </div>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                {isHR() && <th>Employee</th>}
                <th>Date</th><th>Time In</th><th>Time Out</th><th>Status</th><th>Source</th>
              </tr>
            </thead>
            <tbody>
              {paginatedRecords.map(r => (
                <tr key={r.log_id}>
                  {isHR() && <td><div style={{ fontWeight: 500 }}>{getEmpName(r.emp_id)}</div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.emp_id}</div></td>}
                  <td>{r.date}</td>
                  <td>{r.time_in || <span className="text-muted">—</span>}</td>
                  <td>{r.time_out || <span className="text-muted">—</span>}</td>
                  <td><span className={`badge badge-${r.status === 'Present' ? 'success' : r.status === 'Late' ? 'warning' : 'danger'}`}>{r.status}</span></td>
                  <td><span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.source}</span></td>
                </tr>
              ))}
              {paginatedRecords.length === 0 && (
                <tr><td colSpan={isHR() ? 6 : 5} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                  No attendance records for this selection.
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        
        <Pagination
          currentPage={currentPage}
          totalItems={totalItems}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
        />
      </div>
    </>
  )
}
