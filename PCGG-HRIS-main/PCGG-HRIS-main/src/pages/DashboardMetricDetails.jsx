import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useData } from '../context/DataContext'
import { formatDate } from '../utils/api'
import EmployeeTable from '../components/EmployeeTable'
import useReconnectVersion from '../hooks/useReconnectVersion'

function MetricRows({ employees, drafts }) {
  const reconnectVersion = useReconnectVersion()
  const { getPayrollRecords } = useData()
  const [records, setRecords] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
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

  const errorMessage = error && <div role="alert">{error} <button type="button" className="btn btn-secondary btn-sm"
    onClick={() => setRetry(value => value + 1)}>Retry drafts</button></div>
  if (error && records === null) return errorMessage
  if (drafts && records === null) return <p role="status">Loading draft payrolls...</p>
  const people = new Map(employees.map(employee => [employee.emp_id, employee]))
  const rows = drafts ? records.map(record => {
    const employee = people.get(record.emp_id)
    return { ...record, employee_name: employee ? `${employee.first_name} ${employee.last_name || ''}`.trim() : record.emp_id }
  }) : employees

  return <>{errorMessage}<EmployeeTable rows={rows} label={drafts ? 'draft payroll details' : 'employee details'}
    dateKey={drafts ? 'period_start' : 'updated_at'} dateLabel={drafts ? 'payroll period start' : 'employee record last updated'}>
    {visible => <table>
      <thead><tr><th>Employee / ID</th><th>{drafts ? 'Payroll period' : 'Position / Office'}</th><th>{drafts ? 'Record' : 'Status'}</th></tr></thead>
      <tbody>{visible.map(row => <tr key={drafts ? row.payroll_id : row.emp_id}>
        <td><Link to={`/employees/${encodeURIComponent(row.emp_id)}`}>{row.employee_name || `${row.first_name} ${row.last_name || ''}`.trim()}</Link><small>{row.emp_id}</small></td>
        <td>{drafts ? `${formatDate(row.period_start)} - ${formatDate(row.period_end)}` : <>{row.position || 'No position'}<small>{row.department || 'No office'}</small></>}</td>
        <td>{drafts ? <Link to="/payroll">{row.payroll_id}</Link> : row.status}</td>
      </tr>)}
      {!visible.length && <tr><td colSpan={3}>No matching {drafts ? 'draft payrolls' : 'employees'}.</td></tr>}
      </tbody>
    </table>}
  </EmployeeTable></>
}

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
      <header><div><h2 id={`${id}-title`}>{label} details</h2><p>Search, sort and review the complete list.</p></div>
        <button type="button" className="btn btn-secondary btn-sm" aria-label={`Close ${label} details`}
        onClick={close}>Close</button></header>
      {loading ? <p role="status">Loading workforce details...</p>
        : error ? <p role="alert">{error}</p>
          : <MetricRows employees={employees} drafts={drafts} />}
      </div>
    </dialog>, document.body)}
  </div>
}
