import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { apiDelete, apiPost, apiGet } from '../../utils/api'
import { FileCheckIcon, CoinsIcon, DollarSignIcon } from '../../components/Icons'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import Pagination from '../../components/Pagination'

export default function PayrollList() {
  const { getPayrollRecords, getEmployees, updatePayroll } = useData()
  const { user, isPayroll, isHR } = useAuth()
  const [activeTab, setActiveTab]   = useState('active')   // 'active' | 'archived'
  const [periodFilter, setPeriodFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [empFilter, setEmpFilter]   = useState('')
  const [yearFilter, setYearFilter] = useState('')
  const [success, setSuccess]       = useState('')
  const [employees, setEmployees]   = useState([])
  const [records, setRecords]       = useState([])
  const [archived, setArchived]     = useState([])
  const [loadingArchived, setLoadingArchived] = useState(false)
  const { modal, showConfirm, showError, showSuccess: showSuccessModal } = useModal()
  
  // Pagination for Active table
  const [currentPageActive, setCurrentPageActive] = useState(1)
  const [itemsPerPageActive] = useState(15)
  
  // Pagination for Archive table
  const [currentPageArchive, setCurrentPageArchive] = useState(1)
  const [itemsPerPageArchive] = useState(15)

  const isFinanceAuditor = user?.role === 'Finance / Auditor'
  const isDeptSupervisor = user?.role === 'Department Supervisor'
  const isRegularEmployee = !isHR() && !isPayroll() && !isFinanceAuditor && !isDeptSupervisor
  const isSuperAdmin = user?.role === 'Super Administrator'

  const loadData = async () => {
    try {
      const [emp, pay] = await Promise.all([getEmployees(), getPayrollRecords()])
      setEmployees(emp)
      setRecords(pay)
    } catch (err) { console.error('Load payroll error:', err) }
  }

  const loadArchived = async () => {
    setLoadingArchived(true)
    try {
      const params = new URLSearchParams()
      if (yearFilter) params.append('year', yearFilter)
      if (empFilter)  params.append('emp_id', empFilter)
      const query = params.toString() ? `?${params.toString()}` : ''
      const data = await apiGet(`/payroll/archived${query}`)
      setArchived(data || [])
    } catch (err) { console.error('Load archived error:', err) }
    finally { setLoadingArchived(false) }
  }

  useEffect(() => { loadData() }, [])

  useEffect(() => {
    if (isFinanceAuditor) setStatusFilter('Released')
  }, [isFinanceAuditor])
  useEffect(() => { if (activeTab === 'archived') loadArchived() }, [activeTab, yearFilter, empFilter])

  const getEmpName = (id) => {
    const e = employees.find(e => e.emp_id === id)
    return e ? `${e.first_name} ${e.last_name}` : id
  }

  const filtered = records.filter(p => {
    const pStart = typeof p.period_start === 'string' ? p.period_start : new Date(p.period_start).toISOString()
    const matchPeriod = !periodFilter || pStart.startsWith(periodFilter)
    const matchStatus = !statusFilter || p.status === statusFilter
    const matchEmp    = !empFilter    || p.emp_id === empFilter
    return matchPeriod && matchStatus && matchEmp
  })

  // Pagination for Active table
  const totalItemsActive = filtered.length
  const startIndexActive = (currentPageActive - 1) * itemsPerPageActive
  const endIndexActive = startIndexActive + itemsPerPageActive
  const paginatedActive = filtered.slice(startIndexActive, endIndexActive)

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPageActive(1)
  }, [periodFilter, statusFilter, empFilter])

  const totalNet = filtered.reduce((s, p) => {
    const net = p.adjusted_net_pay != null ? parseFloat(p.adjusted_net_pay) : parseFloat(p.net_pay || 0)
    return s + net
  }, 0)
  const totalGross = filtered.reduce((s, p) =>
    s + parseFloat(p.basic_pay || 0) + Object.values(p.allowances || {}).reduce((a, v) => a + v, 0), 0)

  const flash = (msg) => { setSuccess(msg); setTimeout(() => setSuccess(''), 3500) }

  // ── Release ──────────────────────────────────────────────────────────────
  const handleRelease = async (id) => {
    await updatePayroll(id, { status: 'Released' })
    await loadData()
    flash('Payroll released successfully!')
  }

  // ── Delete Draft ─────────────────────────────────────────────────────────
  const handleDelete = (payrollId) => {
    showConfirm({
      title: 'Delete Draft Payroll',
      message: `Delete draft record ${payrollId}? This permanently removes the record and any adjustments. This cannot be undone.`,
      confirmLabel: 'Delete',
      confirmClass: 'btn-danger',
      onConfirm: async () => {
        try {
          await apiDelete(`/payroll/${payrollId}`)
          await loadData()
          flash('Draft payroll record deleted.')
        } catch (err) {
          showError(err.message, 'Error Deleting Record')
        }
      }
    })
  }

  // ── Archive single ────────────────────────────────────────────────────────
  const handleArchive = (payrollId) => {
    showConfirm({
      title: 'Archive Payroll Record',
      message: `Archive ${payrollId}? The record will be moved to the archive and hidden from the active list. It can be restored by a Super Administrator.`,
      confirmLabel: 'Archive',
      confirmClass: 'btn-secondary',
      onConfirm: async () => {
        try {
          await apiPost(`/payroll/${payrollId}/archive`, {})
          await loadData()
          flash('Payroll record archived.')
        } catch (err) {
          showError(err.message, 'Error Archiving Record')
        }
      }
    })
  }

  // ── Archive entire period ─────────────────────────────────────────────────
  const handleArchivePeriod = () => {
    if (!periodFilter) {
      showError('Select a period filter first to archive all Released records for that period.', 'No Period Selected')
      return
    }
    const releasedInPeriod = filtered.filter(p => p.status === 'Released')
    if (releasedInPeriod.length === 0) {
      showError('No Released records found for the selected period.', 'Nothing to Archive')
      return
    }
    // Derive period_start and period_end from the filtered records
    const starts = releasedInPeriod.map(p => (typeof p.period_start === 'string' ? p.period_start : new Date(p.period_start).toISOString().split('T')[0]))
    const ends   = releasedInPeriod.map(p => (typeof p.period_end   === 'string' ? p.period_end   : new Date(p.period_end).toISOString().split('T')[0]))
    const period_start = starts.sort()[0]
    const period_end   = ends.sort().reverse()[0]

    showConfirm({
      title: 'Archive Entire Period',
      message: `Archive all ${releasedInPeriod.length} Released payroll record(s) for ${period_start} – ${period_end}? They will be moved to the archive.`,
      confirmLabel: 'Archive All',
      confirmClass: 'btn-secondary',
      onConfirm: async () => {
        try {
          const result = await apiPost('/payroll/archive-period', { period_start, period_end })
          await loadData()
          flash(result.message || `${result.archived_count} records archived.`)
        } catch (err) {
          showError(err.message, 'Error Archiving Period')
        }
      }
    })
  }

  // ── Unarchive ─────────────────────────────────────────────────────────────
  const handleUnarchive = (payrollId) => {
    showConfirm({
      title: 'Restore from Archive',
      message: `Restore ${payrollId} to the active payroll list?`,
      confirmLabel: 'Restore',
      confirmClass: 'btn-primary',
      onConfirm: async () => {
        try {
          await apiPost(`/payroll/${payrollId}/unarchive`, {})
          await loadArchived()
          await loadData()
          flash('Payroll record restored from archive.')
        } catch (err) {
          showError(err.message, 'Error Restoring Record')
        }
      }
    })
  }

  // ── Unique years from archived records for filter ─────────────────────────
  const archivedYears = [...new Set(archived.map(p => {
    const d = typeof p.period_start === 'string' ? p.period_start : new Date(p.period_start).toISOString()
    return d.substring(0, 4)
  }))].sort((a, b) => b.localeCompare(a))

  // Pagination for Archive table
  const totalItemsArchive = archived.length
  const startIndexArchive = (currentPageArchive - 1) * itemsPerPageArchive
  const endIndexArchive = startIndexArchive + itemsPerPageArchive
  const paginatedArchive = archived.slice(startIndexArchive, endIndexArchive)

  // Reset archive page when filters change
  useEffect(() => {
    setCurrentPageArchive(1)
  }, [yearFilter, empFilter])

  return (
    <>
      {modal}
      <PageGuide pageId="payroll-list" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Payroll Records</h2>
          <p>Semi-monthly payroll management</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {isPayroll() && activeTab === 'active' && periodFilter && filtered.some(p => p.status === 'Released') && (
            <button className="btn btn-secondary" onClick={handleArchivePeriod}>
              📦 Archive Period
            </button>
          )}
          {isPayroll() && (
            <Link to="/payroll/generate" className="btn btn-primary">
              Generate Payroll
            </Link>
          )}
        </div>
      </div>

      {success && <div className="alert alert-success">{success}</div>}

      {/* Tab switcher — only show Archive tab to HR/Payroll */}
      {!isRegularEmployee && (
        <div className="tab-nav">
          <button
            className={`tab-nav-button${activeTab === 'active' ? ' active' : ''}`}
            onClick={() => setActiveTab('active')}
          >
            Active Records
          </button>
          <button
            className={`tab-nav-button${activeTab === 'archived' ? ' active' : ''}`}
            onClick={() => setActiveTab('archived')}
          >
            Archive
          </button>
        </div>
      )}

      {/* ── ACTIVE TAB ── */}
      {activeTab === 'active' && (
        <>
          <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 20 }}>
            <div className="stat-card"><div className="stat-card-header"><div className="stat-card-icon"><FileCheckIcon /></div><div className="stat-card-label">Payroll Records</div></div><div className="stat-card-value">{filtered.length}</div></div>
            <div className="stat-card"><div className="stat-card-header"><div className="stat-card-icon"><CoinsIcon /></div><div className="stat-card-label">Total Gross Pay</div></div><div className="stat-card-value">₱{totalGross.toLocaleString()}</div></div>
            <div className="stat-card"><div className="stat-card-header"><div className="stat-card-icon"><DollarSignIcon /></div><div className="stat-card-label">Total Net Pay</div></div><div className="stat-card-value">₱{totalNet.toLocaleString()}</div></div>
          </div>

          {!isRegularEmployee && (
            <div className="card" style={{ marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottom: 'none' }}>
              <div className="card-body" style={{ paddingBottom: 'var(--space-xs)' }}>
                <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center' }}>
                  <select className="filter-select" value={empFilter} onChange={e => setEmpFilter(e.target.value)} style={{ width: '200px' }}>
                    <option value="">All Employees</option>
                    {employees.filter(e => e.status === 'Active').map(e => (
                      <option key={e.emp_id} value={e.emp_id}>{e.first_name} {e.last_name}</option>
                    ))}
                  </select>
                  <select className="filter-select" value={periodFilter} onChange={e => setPeriodFilter(e.target.value)} style={{ width: '180px' }}>
                    <option value="">All Periods</option>
                    {(() => {
                      const periods = new Map()
                      records.forEach(p => {
                        const dateStr = typeof p.period_start === 'string' ? p.period_start : new Date(p.period_start).toISOString()
                        const ym = dateStr.substring(0, 7)
                        if (!periods.has(ym)) {
                          const [y, m] = ym.split('-')
                          const label = new Date(parseInt(y), parseInt(m) - 1).toLocaleString('en-US', { month: 'long', year: 'numeric' })
                          periods.set(ym, label)
                        }
                      })
                      return [...periods.entries()]
                        .sort((a, b) => b[0].localeCompare(a[0]))
                        .map(([value, label]) => <option key={value} value={value}>{label}</option>)
                    })()}
                  </select>
                  <select className="filter-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ width: '140px' }}>
                    <option value="">All Status</option>
                    <option>Draft</option>
                    <option>Released</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          <div className="card" style={!isRegularEmployee ? { borderTopLeftRadius: 0, borderTopRightRadius: 0 } : {}}>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    {!isRegularEmployee && <th>Employee</th>}
                    <th>Period</th><th>Basic Pay</th><th>Allowances</th><th>Deductions</th><th>Net Pay</th><th>Status</th><th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedActive.map(p => {
                    const totalAllow = Object.values(p.allowances || {}).reduce((s, v) => s + v, 0)
                    const totalDed   = Object.values(p.deductions || {}).reduce((s, v) => s + v, 0)
                    const displayNet = p.adjusted_net_pay != null ? parseFloat(p.adjusted_net_pay) : parseFloat(p.net_pay)
                    const hasAdj     = p.adjusted_net_pay != null && parseFloat(p.adjusted_net_pay) !== parseFloat(p.net_pay)
                    return (
                      <tr key={p.payroll_id}>
                        {!isRegularEmployee && (
                          <td>
                            <div style={{ fontWeight: 500 }}>{getEmpName(p.emp_id)}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{p.emp_id}</div>
                          </td>
                        )}
                        <td style={{ fontSize: 12 }}>{p.period_start}<br />{p.period_end}</td>
                        <td>₱{parseFloat(p.basic_pay).toLocaleString()}</td>
                        <td style={{ color: 'var(--success)' }}>+₱{totalAllow.toLocaleString()}</td>
                        <td style={{ color: 'var(--danger)' }}>-₱{totalDed.toLocaleString()}</td>
                        <td style={{ fontWeight: 700, color: 'var(--primary)' }}>
                          ₱{displayNet.toLocaleString()}
                          {hasAdj && (
                            <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400 }}>
                              <span title={`Engine: ₱${parseFloat(p.net_pay).toLocaleString()} + adjustments`}>✏️ adjusted</span>
                            </div>
                          )}
                        </td>
                        <td><span className={`badge badge-${p.status === 'Released' ? 'success' : 'warning'}`}>{p.status}</span></td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <Link to={`/payroll/payslip/${p.payroll_id}`} className="btn btn-secondary btn-sm">Payslip</Link>
                            {isPayroll() && p.status === 'Draft' && (
                              <>
                                <Link to={`/payroll/adjust/${p.payroll_id}`} className="btn btn-secondary btn-sm">Adjust</Link>
                                <button className="btn btn-success btn-sm" onClick={() => handleRelease(p.payroll_id)}>Release</button>
                                <button className="btn btn-danger btn-sm" onClick={() => handleDelete(p.payroll_id)}>Delete</button>
                              </>
                            )}
                            {isPayroll() && p.status === 'Released' && (
                              <button className="btn btn-secondary btn-sm" onClick={() => handleArchive(p.payroll_id)}>Archive</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                  {paginatedActive.length === 0 && (
                    <tr>
                      <td colSpan={isRegularEmployee ? 7 : 8} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>
                        No payroll records found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={currentPageActive}
              totalItems={totalItemsActive}
              itemsPerPage={itemsPerPageActive}
              onPageChange={setCurrentPageActive}
            />
          </div>
        </>
      )}

      {/* ── ARCHIVE TAB ── */}
      {activeTab === 'archived' && !isRegularEmployee && (
        <>
          <div style={{ background: 'var(--warning-bg, #fffbeb)', border: '1px solid var(--warning, #f59e0b)', borderRadius: 8, padding: '10px 16px', marginBottom: 16, fontSize: 13 }}>
            📦 Archived records are read-only. {isSuperAdmin ? 'You can restore records using the Restore button.' : 'Only Super Administrators can restore archived records.'}
          </div>

          <div className="card" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap', padding: '12px 16px' }}>
              <div className="form-group" style={{ margin: 0, minWidth: 160 }}>
                <label style={{ fontSize: 12, marginBottom: 4, display: 'block' }}>Employee</label>
                <select value={empFilter} onChange={e => setEmpFilter(e.target.value)}>
                  <option value="">All Employees</option>
                  {employees.filter(e => e.status === 'Active').map(e => (
                    <option key={e.emp_id} value={e.emp_id}>{e.first_name} {e.last_name}</option>
                  ))}
                </select>
              </div>
              <div className="form-group" style={{ margin: 0, minWidth: 120 }}>
                <label style={{ fontSize: 12, marginBottom: 4, display: 'block' }}>Year</label>
                <select value={yearFilter} onChange={e => setYearFilter(e.target.value)}>
                  <option value="">All Years</option>
                  {archivedYears.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
              {(empFilter || yearFilter) && (
                <button className="btn btn-secondary btn-sm" style={{ marginTop: 18 }} onClick={() => { setEmpFilter(''); setYearFilter('') }}>
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="card">
            {loadingArchived ? (
              <p style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>Loading archive...</p>
            ) : (
              <>
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Period</th>
                        <th>Net Pay</th>
                        <th>Archived By</th>
                        <th>Archived Date</th>
                        <th style={{ textAlign: 'center' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedArchive.map(p => (
                        <tr key={p.payroll_id} style={{ opacity: 0.85 }}>
                          <td>
                            <div style={{ fontWeight: 500 }}>{p.first_name} {p.last_name}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{p.emp_id}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{p.payroll_id}</div>
                          </td>
                          <td style={{ fontSize: 12 }}>{p.period_start}<br />{p.period_end}</td>
                          <td style={{ fontWeight: 600, color: 'var(--text-muted)' }}>
                            ₱{parseFloat(p.adjusted_net_pay ?? p.net_pay).toLocaleString()}
                          </td>
                          <td style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                            {p.archived_by_first ? `${p.archived_by_first} ${p.archived_by_last}` : p.archived_by || '—'}
                          </td>
                          <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {p.archived_at ? new Date(p.archived_at).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
                          </td>
                          {isSuperAdmin && (
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
                                <Link to={`/payroll/payslip/${p.payroll_id}`} className="btn btn-secondary btn-sm">
                                  Payslip
                                </Link>
                                <button className="btn btn-secondary btn-sm" onClick={() => handleUnarchive(p.payroll_id)}>
                                  Restore
                                </button>
                              </div>
                            </td>
                          )}
                          {!isSuperAdmin && (
                            <td style={{ textAlign: 'center' }}>
                              <Link to={`/payroll/payslip/${p.payroll_id}`} className="btn btn-secondary btn-sm">
                                Payslip
                              </Link>
                            </td>
                          )}
                        </tr>
                      ))}
                      {paginatedArchive.length === 0 && (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                            No archived payroll records found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  currentPage={currentPageArchive}
                  totalItems={totalItemsArchive}
                  itemsPerPage={itemsPerPageArchive}
                  onPageChange={setCurrentPageArchive}
                />
              </>
            )}
          </div>
        </>
      )}
    </>
  )
}
