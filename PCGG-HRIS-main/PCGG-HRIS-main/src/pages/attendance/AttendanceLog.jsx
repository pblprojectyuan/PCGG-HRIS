import { useState, useEffect, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { CheckCircleIcon, ClockIcon, CalendarIcon } from '../../components/Icons'
import PageGuide from '../../components/PageGuide'
import EmployeeTable from '../../components/EmployeeTable'
import AttendanceAnalytics from '../AttendanceAnalytics'
import AttendanceStatusChange from './AttendanceStatusChange'
import UploadProgress, { afterUploadSettles, useUploadProgress } from '../../components/UploadProgress'
import { saveBlob } from '../../utils/download'
import { useModal } from '../../components/AppModals'
import useReconnectVersion from '../../hooks/useReconnectVersion'
import { isOnTimeStatus } from '../../modules/attendance/attendance-presence'

const csvTemplateColumns = ['emp_id', 'date', 'time_in', 'time_out']
const csvExportColumns = [...csvTemplateColumns, 'status', 'remarks']

function downloadCsv(filename, rows, columns) {
  const cell = value => {
    let text = String(value ?? '')
    if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`
    return `"${text.replace(/"/g, '""')}"`
  }
  const csv = [columns.join(','), ...rows.map(row => columns.map(key => cell(row[key])).join(','))].join('\r\n')
  saveBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), filename)
}

function statusBadgeClass(status) {
  if (status === 'Present') return 'badge badge-success'
  if (status === 'Late') return 'badge badge-warning'
  if (status === 'Absent') return 'badge badge-danger'
  return 'badge badge-info'
}

export default function AttendanceLog() {
  const reconnectVersion = useReconnectVersion()
  const { getEmployees, getAttendance, getAttendanceMonths } = useData()
  const { user, isHR } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { modal, showAlert, showError } = useModal()

  const [employees, setEmployees] = useState([])
  const [records, setRecords] = useState([])
  const [availableMonths, setAvailableMonths] = useState([])
  const [selectedEmpId, setSelectedEmpId] = useState(isHR() ? searchParams.get('emp_id') || '' : user.emp_id)
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const month = searchParams.get('month') || ''
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : ''
  })
  const [empSearch, setEmpSearch] = useState('')
  const [showSuggestions, setShowSuggestions] = useState(false)
  const searchRef = useRef(null)
  const csvInputRef = useRef(null)
  const [importingCsv, setImportingCsv] = useState(false)
  const [csvFile, setCsvFile] = useState(null)
  const csvUpload = useUploadProgress()
  const [editingRecord, setEditingRecord] = useState(null)
  const [loadedFilter, setLoadedFilter] = useState('')

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        // The month index comes from the server; downloading every attendance
        // row just to derive it fails once history exceeds the list budget.
        const [empData, months] = await Promise.all([
          getEmployees(),
          getAttendanceMonths()
        ])
        if (!active) return
        setEmployees(empData)
        setAvailableMonths(months)
        
        // Set default to most recent month
        if (months.length > 0 && !months.includes(selectedMonth)) {
          setSelectedMonth(months[0])
        }
      } catch (err) { if (active) console.error('Load attendance error:', err) }
    }
    load()
    return () => { active = false }
  }, [reconnectVersion])

  useEffect(() => {
    // Wait for a month: an unfiltered request would read the whole history.
    if (!selectedMonth) return
    let active = true
    setLoadedFilter('')
    const load = async () => {
      try {
        const data = await getAttendance({
          emp_id: selectedEmpId || undefined,
          month: selectedMonth,
        })
        if (active) {
          setRecords(data)
          setLoadedFilter(`${selectedMonth}|${selectedEmpId}`)
        }
      } catch (err) {
        if (active) {
          setRecords([])
          showError(err.message, 'Load attendance records')
        }
      }
    }
    load()
    return () => { active = false }
  }, [selectedEmpId, selectedMonth, reconnectVersion])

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

  const handleSelectYear = event => {
    const year = event.target.value
    const sameMonth = `${year}-${selectedMonth.slice(5)}`
    const months = availableMonths.filter(month => month.startsWith(`${year}-`)).sort()
    setSelectedMonth(months.includes(sameMonth) ? sameMonth : months[months.length - 1])
  }

  const handleCsvImport = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setImportingCsv(true)
    setCsvFile(file)
    csvUpload.attach(file)
    let imported = false
    try {
      const form = new FormData()
      form.append('file', file)
      const result = await csvUpload.upload('/attendance/csv-import', form)
      imported = true
      afterUploadSettles(1500).then(() => { setCsvFile(null); csvUpload.reset() })
      setLoadedFilter('')
      const months = await getAttendanceMonths()
      setAvailableMonths(months)
      const month = selectedMonth || months[0]
      if (month) {
        if (month !== selectedMonth) setSelectedMonth(month)
        else {
          setRecords(await getAttendance({ emp_id: selectedEmpId || undefined, month }))
          setLoadedFilter(`${month}|${selectedEmpId}`)
        }
      }
      showAlert(`Imported ${result.imported} attendance records. They will be used in the next payroll preview; existing payroll records are not automatically recalculated.`, 'Import complete')
    } catch (error) {
      showError(imported ? `Import succeeded, but the attendance view could not refresh: ${error.message}` : error.message, 'CSV import')
    } finally {
      setImportingCsv(false)
    }
  }

  const present = records.filter(r => isOnTimeStatus(r.status)).length
  const late = records.filter(r => r.status === 'Late').length
  const absent = records.filter(r => r.status === 'Absent').length
  const hasSimulationRecords = records.some(record => record.is_simulated)
  const selectedYear = selectedMonth.slice(0, 4)
  const availableYears = [...new Set(availableMonths.map(month => month.slice(0, 4)))].sort().reverse()
  const monthsInSelectedYear = availableMonths.filter(month => month.startsWith(`${selectedYear}-`)).sort()

  const getEmpName = (id) => {
    const e = employees.find(e => e.emp_id === id)
    return e ? `${e.first_name} ${e.last_name}` : id
  }

  return (
    <>
      <PageGuide pageId="attendance-log" />
      {modal}
      {editingRecord && (
        <AttendanceStatusChange
          record={editingRecord}
          employeeName={getEmpName(editingRecord.emp_id)}
          onClose={() => setEditingRecord(null)}
          onChanged={updated => {
            setRecords(current => current.map(item => (item.id === updated.id ? { ...item, status: updated.status } : item)))
            showAlert(`Status for ${getEmpName(updated.emp_id)} on ${updated.date} is now ${updated.status}.`, 'Status changed')
            setEditingRecord(null)
          }}
        />
      )}
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Attendance Log</h2>
          <p>Employee attendance records</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <Link to="/attendance/wfh-clock" className="btn btn-primary">
            Time In / Out
          </Link>
          {isHR() && (
            <>
              <button className="btn btn-secondary" onClick={() => downloadCsv('attendance-template.csv', [], csvTemplateColumns)}>CSV Template</button>
              <button className="btn btn-secondary" onClick={() => downloadCsv(`attendance-${selectedMonth}.csv`, records, csvExportColumns)} disabled={!selectedMonth || loadedFilter !== `${selectedMonth}|${selectedEmpId}` || importingCsv}>Export CSV</button>
              <button className="btn btn-secondary" onClick={() => csvInputRef.current?.click()} disabled={importingCsv}>{importingCsv ? 'Importing...' : 'Import CSV'}</button>
              <input ref={csvInputRef} type="file" accept=".csv,text/csv" onChange={handleCsvImport} style={{ display: 'none' }} aria-label="Select attendance CSV" />
              <Link to="/attendance/simulator" className="btn btn-secondary">
                Import / Clear Data
              </Link>
              <Link to="/attendance/statuses" className="btn btn-secondary">Attendance Statuses</Link>
            </>
          )}
          {selectedMonth && (selectedEmpId || !isHR()) && (
            <button className="btn btn-primary" onClick={() => navigate(`/attendance/dtr/${selectedEmpId || user.emp_id}/${selectedMonth}`)}>
                Generate DTR
            </button>
          )}
        </div>
      </div>

      {csvFile && (
        <div style={{ maxWidth: 520, marginBottom: 16 }}>
          <UploadProgress file={csvFile} status={csvUpload.status} loaded={csvUpload.loaded} total={csvUpload.total}
            onRemove={csvUpload.status === 'error' ? () => { setCsvFile(null); csvUpload.reset() } : undefined} />
        </div>
      )}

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
            <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                Month
                <select aria-label="Month" className="filter-select" style={{ width: '150px' }} value={selectedMonth} onChange={e => setSelectedMonth(e.target.value)} disabled={!availableMonths.length}>
                  {availableMonths.length === 0 && <option value="">No attendance data</option>}
                  {monthsInSelectedYear.map(month => {
                    const [year, monthNum] = month.split('-')
                    const monthName = new Date(year, monthNum - 1).toLocaleString('default', { month: 'long' })
                    return <option key={month} value={month}>{monthName}</option>
                  })}
                </select>
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                Year
                <select aria-label="Year" className="filter-select" style={{ width: '100px' }} value={selectedYear} onChange={handleSelectYear} disabled={!availableMonths.length}>
                  {availableYears.length === 0 && <option value="">No attendance data</option>}
                  {availableYears.map(year => <option key={year} value={year}>{year}</option>)}
                </select>
              </label>
            </div>
          </div>
        </div>
        <EmployeeTable rows={records.map(row => ({ ...row, employee_name: getEmpName(row.emp_id) }))}
          label="attendance records" dateKey="date" dateLabel="attendance date" defaultSort="newest">
          {rows => (
          <table>
            <thead>
              <tr>
                {isHR() && <th>Employee</th>}
                <th>Date</th><th>Time In</th><th>Time Out</th><th>Status</th>
                {hasSimulationRecords && <th>Confirmed Hours</th>}
                {isHR() && <th><span style={{ position: 'absolute', left: -9999 }}>Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.log_id}>
                  {isHR() && <td><div style={{ fontWeight: 500 }}>{getEmpName(r.emp_id)}</div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.emp_id}</div></td>}
                  <td>{r.date}</td>
                  <td>{r.time_in || <span className="text-muted">—</span>}</td>
                  <td>{r.time_out || <span className="text-muted">—</span>}</td>
                  <td><span className={statusBadgeClass(r.status)}>{r.status}</span>
                    {r.is_simulated && <span className="badge badge-warning">SIMULATED</span>}</td>
                  {hasSimulationRecords && <td>{r.is_simulated ? `${(Number(r.simulation_minutes) / 60).toFixed(2)} hours` : '—'}</td>}
                  {isHR() && (
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label={`Change status for ${getEmpName(r.emp_id)} on ${r.date}`}
                        onClick={() => setEditingRecord(r)}
                      >
                        Change status
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={(isHR() ? 6 : 4) + Number(hasSimulationRecords)} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                  No attendance records for this selection.
                </td></tr>
              )}
            </tbody>
          </table>
          )}
        </EmployeeTable>
      </div>
      {isHR() && <AttendanceAnalytics demo={false} />}
    </>
  )
}
