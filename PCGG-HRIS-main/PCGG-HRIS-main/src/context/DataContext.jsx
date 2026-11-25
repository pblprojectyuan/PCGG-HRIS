import { createContext, useContext, useState, useCallback } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../utils/api'

const DataContext = createContext(null)

export function DataProvider({ children }) {
  const [tick, setTick] = useState(0)
  const refresh = useCallback(() => setTick(t => t + 1), [])

  // ---- Employees ----
  const getEmployees = async () => {
    return await apiGet('/employees')
  }

  const getEmployee = async (id) => {
    return await apiGet(`/employees/${id}`)
  }

  const addEmployee = async (emp) => {
    const result = await apiPost('/employees', emp)
    refresh()
    return result
  }

  const updateEmployee = async (id, data) => {
    const result = await apiPut(`/employees/${id}`, data)
    refresh()
    return result
  }

  const deleteEmployee = async (id) => {
    await apiDelete(`/employees/${id}`)
    refresh()
  }

  // ---- Attendance ----
  // Prefer a bounded window (month, or from+to <= 31 days): open-ended
  // queries are capped at 5000 rows server-side.
  const getAttendance = async (filters = {}) => {
    const params = new URLSearchParams()
    if (filters.emp_id) params.set('emp_id', filters.emp_id)
    if (filters.month) params.set('month', filters.month)
    if (filters.from) params.set('from', filters.from)
    if (filters.to) params.set('to', filters.to)
    const query = params.toString()
    return await apiGet(`/attendance${query ? `?${query}` : ''}`)
  }

  // Months (YYYY-MM, newest first) that hold attendance the user may see.
  const getAttendanceMonths = async (filters = {}) => {
    const params = new URLSearchParams()
    if (filters.emp_id) params.set('emp_id', filters.emp_id)
    const query = params.toString()
    return await apiGet(`/attendance/months${query ? `?${query}` : ''}`)
  }

  // ---- Payroll ----
  const getPayrollRecords = async (filters = {}) => {
    const params = new URLSearchParams()
    if (filters.emp_id) params.set('emp_id', filters.emp_id)
    if (filters.status) params.set('status', filters.status)
    const query = params.toString()
    return await apiGet(`/payroll${query ? `?${query}` : ''}`)
  }

  // { draft_count, released_count, released_net_total, recent[5] } — aggregated
  // server-side so dashboards never download the full payroll history.
  const getPayrollSummary = async () => {
    return await apiGet('/payroll/summary')
  }

  const updatePayroll = async (id, data) => {
    await apiPut(`/payroll/${id}`, data)
    refresh()
  }

  // ---- Audit Logs ----
  const getAuditLogs = async () => {
    return await apiGet('/audit-trail')
  }

  const addAuditLog = async (log) => {
    await apiPost('/audit', log)
  }

  // ---- Training (Learning & Development, read from employee PDS) ----
  const getTrainingRecords = async (filters = {}) => {
    const params = new URLSearchParams()
    if (filters.emp_id) params.set('emp_id', filters.emp_id)
    const query = params.toString()
    return await apiGet(`/training${query ? `?${query}` : ''}`)
  }

  return (
    <DataContext.Provider value={{
      tick,
      getEmployees, getEmployee, addEmployee, updateEmployee, deleteEmployee,
      getAttendance, getAttendanceMonths,
      getPayrollRecords, getPayrollSummary, updatePayroll,
      getAuditLogs, addAuditLog,
      getTrainingRecords,
    }}>
      {children}
    </DataContext.Provider>
  )
}

export const useData = () => useContext(DataContext)
