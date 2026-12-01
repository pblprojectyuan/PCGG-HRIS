import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { apiGet } from '../../utils/api'
import { buildRegisterColumns } from '../../modules/compensation/payroll-statement'
import {
  filterRegisterRecords,
  registerAdjustment,
  registerNetPay,
  registerPeriodLabel,
  registerPeriodOptions,
} from '../../modules/compensation/payroll-register'
import './PayrollRegister.css'
import EmployeeTable from '../../components/EmployeeTable'
import useReconnectVersion from '../../hooks/useReconnectVersion'
import BackButton from '../../components/BackButton'

const money = value => Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// Zero shows as a dash and negatives in brackets, the way registers are read.
const amount = value => (!value ? '—' : value < 0 ? `(${money(-value)})` : money(value))
const sumOf = (statements, pick) => statements.reduce((total, statement) => total + pick(statement), 0)

export default function PayrollRegister() {
  const reconnectVersion = useReconnectVersion()
  const { getPayrollRecords, getEmployees } = useData()
  const { user, isPayroll, isHR } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const [records, setRecords] = useState([])
  const [employees, setEmployees] = useState([])
  const [labels, setLabels] = useState({ allowanceLabels: {}, deductionLabels: {} })
  const [state, setState] = useState('loading')

  const period = searchParams.get('period') || ''
  const cutoff = searchParams.get('cutoff') || ''
  const status = searchParams.get('status') || ''

  const canView = isHR() || isPayroll() || user?.role === 'Finance / Auditor' || user?.role === 'Department Supervisor'

  useEffect(() => {
    if (!canView) return
    let cancelled = false
    const load = async () => {
      try {
        const [payroll, people, deductionTypes, earningTypes] = await Promise.all([
          getPayrollRecords(),
          getEmployees(),
          apiGet('/deductions/types').catch(() => []),
          apiGet('/earnings/types').catch(() => []),
        ])
        if (cancelled) return
        setRecords(payroll)
        setEmployees(people)
        setLabels({
          deductionLabels: Object.fromEntries((deductionTypes || []).filter(t => t?.deduction_code).map(t => [t.deduction_code, t.name])),
          allowanceLabels: Object.fromEntries((earningTypes || []).filter(t => t?.earning_code).map(t => [t.earning_code, t.name])),
        })
        setState('ready')
      } catch (err) {
        console.error('Load payroll register error:', err)
        if (!cancelled) setState('error')
      }
    }
    load()
    return () => { cancelled = true }
  }, [canView, reconnectVersion])

  const nameOf = empId => {
    const employee = employees.find(item => item.emp_id === empId)
    return employee ? `${employee.last_name}, ${employee.first_name}` : empId
  }

  const rows = useMemo(() => filterRegisterRecords(records, { period, cutoff, status })
    .sort((a, b) => nameOf(a.emp_id).localeCompare(nameOf(b.emp_id)) || a.period_start.localeCompare(b.period_start)),
  [records, employees, period, cutoff, status])

  const columns = useMemo(() => buildRegisterColumns(rows, labels), [rows, labels])
  const { statements } = columns
  const hasAdjustments = rows.some(record => registerAdjustment(record) !== 0)

  const setFilter = (key, value) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next, { replace: true })
  }

  if (!canView) {
    return (
      <div className="page-content">
        <div className="alert alert-danger">You do not have permission to view the payroll register.</div>
        <Link to="/payroll" className="btn btn-secondary">← Back to Payroll</Link>
      </div>
    )
  }

  const groupSpan = {
    income: columns.income.length + 1,
    deductions: columns.deductions.length + 1,
    allowances: columns.allowances.length + (columns.allowances.length ? 1 : 0),
  }
  const heading = registerPeriodLabel(period, cutoff)
  const columnCount = 4 + columns.income.length + columns.deductions.length
    + columns.allowances.length + (columns.allowances.length ? 1 : 0) + (hasAdjustments ? 1 : 0) + 2

  return (
    <>
      <style>{`@media print { @page { size: 356mm 216mm landscape; margin: 6mm; } }`}</style>

      <BackButton fallback="/payroll" />
      <div className="breadcrumb no-print">
        <Link to="/payroll">Payroll</Link>
        <span>›</span>
        <span>Payroll Register</span>
      </div>

      <div className="page-header no-print">
        <div className="page-header-left">
          <h2>Payroll Register</h2>
          <p>Income, deductions and allowances for every employee in the period</p>
        </div>
        <button className="btn btn-primary" onClick={() => window.print()} disabled={rows.length === 0}>
          Print Payroll Register
        </button>
      </div>

      <div className="card no-print" style={{ marginBottom: 16 }}>
        <div className="card-body">
          <div className="register-filters">
            <label>
              <span>Month</span>
              <select className="filter-select" aria-label="Month" value={period} onChange={e => setFilter('period', e.target.value)}>
                <option value="">All periods</option>
                {registerPeriodOptions(records).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>
              <span>Cut-off</span>
              <select className="filter-select" aria-label="Cut-off" value={cutoff} onChange={e => setFilter('cutoff', e.target.value)}>
                <option value="">Both cut-offs</option>
                <option value="A">1st (1–15)</option>
                <option value="B">2nd (16–end)</option>
              </select>
            </label>
            <label>
              <span>Status</span>
              <select className="filter-select" aria-label="Status" value={status} onChange={e => setFilter('status', e.target.value)}>
                <option value="">All status</option>
                <option>Draft</option>
                <option>Released</option>
              </select>
            </label>
          </div>
        </div>
      </div>

      {state === 'loading' && <p className="no-print">Loading payroll records...</p>}
      {state === 'error' && <div className="alert alert-danger no-print" role="alert">The payroll records could not be loaded. Refresh the page to try again.</div>}

      {state === 'ready' && (
        <div className="card register-print">
          <div className="card-body">
            <div className="register-title">
              <img src="/pcgg-logo.png" alt="" className="register-logo" />
              <div>
                <h2>PAYROLL REGISTER</h2>
                <p>Presidential Commission on Good Government</p>
                <p className="register-period">
                  {heading}{status ? ` · ${status} only` : ''}
                </p>
              </div>
            </div>

            {rows.length === 0 ? (
              <p className="register-empty">No payroll records match these filters.</p>
            ) : (
              <EmployeeTable rows={rows.map((record, index) => ({
                ...record, employee_name: nameOf(record.emp_id), statement: statements[index],
              }))} label="payroll register" dateKey="period_start" dateLabel="period start" className="register-scroll">
                {visibleRows => {
                  const visibleStatements = visibleRows.map(record => record.statement)
                  return (
                <table className={`register-table${columnCount > 26 ? ' dense' : ''}`}>
                  <thead>
                    <tr className="register-groups">
                      <th rowSpan={2}>No.</th>
                      <th rowSpan={2} className="register-name">Employee</th>
                      <th colSpan={groupSpan.income}>Income</th>
                      <th colSpan={groupSpan.deductions}>Deductions</th>
                      {columns.allowances.length > 0 && <th colSpan={groupSpan.allowances}>Allowances (added to pay)</th>}
                      <th rowSpan={2}>Period</th>
                      {hasAdjustments && <th rowSpan={2}>Adjustments</th>}
                      <th rowSpan={2}>Net Pay</th>
                    </tr>
                    <tr>
                      {columns.income.map(column => <th key={column.key}>{column.label}</th>)}
                      <th>Total Income</th>
                      {columns.deductions.map(column => <th key={column.key}>{column.label}</th>)}
                      <th>Total Deductions</th>
                      {columns.allowances.map(column => <th key={column.key}>{column.label}</th>)}
                      {columns.allowances.length > 0 && <th>Total Allowances</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((record, index) => {
                      const statement = record.statement
                      return (
                        <tr key={record.payroll_id}>
                          <td>{index + 1}</td>
                          <td className="register-name">
                            {nameOf(record.emp_id)}
                            <small>{record.emp_id}</small>
                          </td>
                          {columns.income.map(column => <td key={column.key} className="num">{amount(column.value(statement))}</td>)}
                          <td className="num strong">{amount(statement.incomeTotal)}</td>
                          {columns.deductions.map(column => <td key={column.key} className="num">{amount(column.value(statement))}</td>)}
                          <td className="num strong">{amount(statement.deductionsTotal)}</td>
                          {columns.allowances.map(column => <td key={column.key} className="num">{amount(column.value(statement))}</td>)}
                          {columns.allowances.length > 0 && <td className="num strong">{amount(statement.allowancesTotal)}</td>}
                          <td className="period">{String(record.period_start).slice(5, 10)}–{String(record.period_end).slice(5, 10)}</td>
                          {hasAdjustments && <td className="num">{amount(registerAdjustment(record))}</td>}
                          <td className="num strong">{money(registerNetPay(record))}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={2}>TOTAL ({visibleRows.length})</td>
                      {columns.income.map(column => <td key={column.key} className="num">{amount(sumOf(visibleStatements, column.value))}</td>)}
                      <td className="num">{amount(sumOf(visibleStatements, s => s.incomeTotal))}</td>
                      {columns.deductions.map(column => <td key={column.key} className="num">{amount(sumOf(visibleStatements, column.value))}</td>)}
                      <td className="num">{amount(sumOf(visibleStatements, s => s.deductionsTotal))}</td>
                      {columns.allowances.map(column => <td key={column.key} className="num">{amount(sumOf(visibleStatements, column.value))}</td>)}
                      {columns.allowances.length > 0 && <td className="num">{amount(sumOf(visibleStatements, s => s.allowancesTotal))}</td>}
                      <td />
                      {hasAdjustments && <td className="num">{amount(visibleRows.reduce((total, record) => total + registerAdjustment(record), 0))}</td>}
                      <td className="num">{money(visibleRows.reduce((total, record) => total + registerNetPay(record), 0))}</td>
                    </tr>
                  </tfoot>
                </table>
                  )
                }}
              </EmployeeTable>
            )}

            <p className="register-note">
              Leave Without Pay is shown as a negative income line. Allowances are listed with the deductions and added back to arrive at net pay. Amounts in Philippine pesos.
            </p>

            <div className="register-signatures">
              {['Prepared by: Payroll Officer', 'Certified correct: HR Administrator', 'Approved by'].map(label => (
                <div key={label}><div>{label}</div></div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
