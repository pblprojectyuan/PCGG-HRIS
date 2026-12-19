import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useData } from '../context/DataContext'
import { formatDate } from '../utils/api'
import EmployeeTable from '../components/EmployeeTable'
import useReconnectVersion from '../hooks/useReconnectVersion'

const initials = name => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase()
const fullName = row => row.employee_name || `${row.first_name || ''} ${row.last_name || ''}`.trim() || row.emp_id
const statusTone = status => (status === 'Active' ? 'is-active' : status ? 'is-inactive' : '')

function MetricRows({ employees, drafts }) {
  const reconnectVersion = useReconnectVersion()
  const { getPayrollRecords } = useData()
  const [records, setRecords] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [statusFilter, setStatusFilter] = useState('all')
  useEffect(() => {
    if (!drafts) return
    let cancelled = false
    setError('')
    getPayrollRecords({ status: 'Draft' }).then(rows => {
      if (!cancelled) setRecords(rows)
    }).catch(err => {
      console.error('Dashboard draft detail load error:', err)
      if (!cancelled) setError('Draft payroll records could not be loaded.')
    })
    return () => { cancelled = true }
  }, [drafts, retry, reconnectVersion])

  const errorMessage = error && <div className="metric-alert" role="alert">{error} <button type="button" className="btn btn-secondary btn-sm"
    onClick={() => setRetry(value => value + 1)}>Retry drafts</button></div>
  if (error && records === null) return <div className="metric-body">{errorMessage}</div>
  if (drafts && records === null) return <p className="metric-body" role="status">Loading draft payrolls...</p>
  const people = new Map(employees.map(employee => [employee.emp_id, employee]))
  const allRows = drafts ? records.map(record => {
    const employee = people.get(record.emp_id)
    return { ...record, employee_name: employee ? `${employee.first_name} ${employee.last_name || ''}`.trim() : record.emp_id }
  }) : employees
  const activeCount = drafts ? 0 : allRows.filter(row => row.status === 'Active').length
  const mixed = !drafts && activeCount > 0 && activeCount < allRows.length
  const rows = !mixed || statusFilter === 'all' ? allRows
    : allRows.filter(row => (statusFilter === 'active' ? row.status === 'Active' : row.status !== 'Active'))
  const filters = [
    { key: 'all', label: 'All', count: allRows.length },
    { key: 'active', label: 'Active', count: activeCount },
    { key: 'inactive', label: 'Not active', count: allRows.length - activeCount },
  ]

  return <>
    <div className="metric-stats" aria-label="Summary">
      {drafts ? <>
        <span className="metric-stat"><b>{allRows.length}</b> draft payroll{allRows.length === 1 ? '' : 's'}</span>
        <span className="metric-stat"><b>{new Set(allRows.map(row => row.emp_id)).size}</b> employees</span>
      </> : <>
        <span className="metric-stat"><b>{allRows.length}</b> total</span>
        <span className="metric-stat is-active"><b>{activeCount}</b> active</span>
        {allRows.length - activeCount > 0 && <span className="metric-stat is-inactive"><b>{allRows.length - activeCount}</b> not active</span>}
      </>}
    </div>
    <div className="metric-body">
      {errorMessage}
      {mixed && <div className="metric-filters" role="group" aria-label="Filter by status">
        {filters.map(filter => <button key={filter.key} type="button" aria-pressed={statusFilter === filter.key}
          className={`metric-filter${statusFilter === filter.key ? ' is-on' : ''}`} onClick={() => setStatusFilter(filter.key)}>
          {filter.label} <span>{filter.count}</span>
        </button>)}
      </div>}
      <EmployeeTable rows={rows} label={drafts ? 'draft payroll details' : 'employee details'} searchVariant="inline"
        searchPlaceholder={drafts ? 'Search employee, ID or payroll record...' : 'Search employee, ID or office...'}
        className="metric-table"
        dateKey={drafts ? 'period_start' : 'updated_at'} dateLabel={drafts ? 'payroll period start' : 'employee record last updated'}>
        {visible => <table>
          <colgroup><col className="metric-col-person" /><col /><col className="metric-col-status" /></colgroup>
          <thead><tr><th scope="col">Employee</th><th scope="col">{drafts ? 'Payroll period' : 'Position / Office'}</th><th scope="col">{drafts ? 'Record' : 'Status'}</th></tr></thead>
          <tbody>{visible.map(row => <tr key={drafts ? row.payroll_id : row.emp_id}>
            <td>
              <div className="metric-person">
                <span className="metric-avatar" aria-hidden="true">{initials(fullName(row))}</span>
                <span className="metric-person__text">
                  <Link to={`/employees/${encodeURIComponent(row.emp_id)}`}>{fullName(row)}</Link>
                  <small className="metric-id">{row.emp_id}</small>
                </span>
              </div>
            </td>
            <td>{drafts
              ? <span className="metric-primary">{formatDate(row.period_start)} – {formatDate(row.period_end)}</span>
              : <><span className="metric-primary">{row.position || 'No position'}</span><small>{row.department || 'No office'}</small></>}</td>
            <td>{drafts
              ? <Link className="metric-record" to="/payroll">{row.payroll_id}</Link>
              : <span className={`metric-status ${statusTone(row.status)}`}>{row.status || '—'}</span>}</td>
          </tr>)}
          {!visible.length && <tr><td colSpan={3} className="metric-empty">No matching {drafts ? 'draft payrolls' : 'employees'}.</td></tr>}
          </tbody>
        </table>}
      </EmployeeTable>
    </div>
    <footer className="metric-footer">
      <span>Showing {rows.length} of {allRows.length}</span>
      <Link to={drafts ? '/payroll' : '/employees'}>{drafts ? 'Open Payroll' : 'Open Employee List'} <span aria-hidden="true">→</span></Link>
    </footer>
  </>
}

const METRIC_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
)
const DRAFT_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
  </svg>
)

export default function DashboardMetricDetails({ label, employees, drafts = false, loading = false, error = '', children }) {
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const trigger = useRef(null)
  const dialog = useRef(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const element = dialog.current
    const previousOverflow = document.body.style.overflow
    element.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      element.close()
      document.body.style.overflow = previousOverflow
      trigger.current?.focus({ preventScroll: true })
    }
  }, [open])
  useEffect(() => {
    if (!closing) return
    const timeout = setTimeout(() => {
      setOpen(false)
      setClosing(false)
    }, window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 180)
    return () => clearTimeout(timeout)
  }, [closing])
  const close = () => setClosing(true)

  return <div className="dashboard-metric-details">
    {children({
      ref: trigger, role: 'button', tabIndex: 0, 'aria-expanded': open,
      'aria-controls': id, 'aria-haspopup': 'dialog', 'aria-label': `Show ${label} details`,
      onClick: () => setOpen(true),
      onKeyDown: event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          setOpen(true)
        }
      },
    })}
    {open && createPortal(<dialog ref={dialog} id={id} aria-modal="true" aria-labelledby={`${id}-title`}
      className="dashboard-metric-panel" data-closing={closing}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}
      onCancel={event => { event.preventDefault(); close() }}
      onClick={event => { if (event.target === event.currentTarget) close() }}>
      <div className="dashboard-metric-content">
      <header className="metric-head">
        <span className="metric-head__icon">{drafts ? DRAFT_ICON : METRIC_ICON}</span>
        <div className="metric-head__text">
          <p className="metric-head__eyebrow">Workforce details</p>
          <h2 id={`${id}-title`}>{label} details</h2>
          <p>Search, filter and open any record.</p>
        </div>
        <button type="button" className="metric-close" aria-label={`Close ${label} details`} onClick={close}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>
      {loading ? <p className="metric-body" role="status">Loading workforce details...</p>
        : error ? <p className="metric-body" role="alert">{error}</p>
          : <MetricRows employees={employees} drafts={drafts} />}
      </div>
    </dialog>, document.body)}
  </div>
}
