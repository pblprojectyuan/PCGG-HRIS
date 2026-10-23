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
    await apiPost('/employees', emp)
    refresh()
  }

  const updateEmployee = async (id, data) => {
    await apiPut(`/employees/${id}`, data)
    refresh()
  }

  const deleteEmployee = async (id) => {
    await apiDelete(`/employees/${id}`)
    refresh()
  }

  // ---- Attendance ----
  const getAttendance = async (filters = {}) => {
    const params = new URLSearchParams()
    if (filters.emp_id) params.set('emp_id', filters.emp_id)
    if (filters.month) params.set('month', filters.month)
    const query = params.toString()
    return await apiGet(`/attendance${query ? `?${query}` : ''}`)
  }

  // ---- Payroll ----
  const getPayrollRecords = async (filters = {}) => {
    const params = new URLSearchParams()
    if (filters.emp_id) params.set('emp_id', filters.emp_id)
    if (filters.status) params.set('status', filters.status)
    const query = params.toString()
    return await apiGet(`/payroll${query ? `?${query}` : ''}`)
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
      getAttendance,
      getPayrollRecords, updatePayroll,
      getAuditLogs, addAuditLog,
      getTrainingRecords,
    }}>
      {children}
    </DataContext.Provider>
  )
}

export const useData = () => useContext(DataContext)
