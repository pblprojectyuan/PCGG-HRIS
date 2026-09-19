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

  // ---- Leave Requests ----
  const getLeaveRequests = async (filters = {}) => {
    const params = new URLSearchParams()
    if (filters.emp_id) params.set('emp_id', filters.emp_id)
    if (filters.status) params.set('status', filters.status)
    const query = params.toString()
    return await apiGet(`/leaves${query ? `?${query}` : ''}`)
  }

  const addLeaveRequest = async (req) => {
    await apiPost('/leaves', req)
    refresh()
  }

  const updateLeaveRequest = async (id, data) => {
    await apiPut(`/leaves/${id}`, data)
    refresh()
  }

  const approveLeave = async (leaveId, approverId, approved, hr_action) => {
    await apiPut(`/leaves/${leaveId}/approve`, { approved, approverId, hr_action })
    refresh()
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

  // ---- Training Records ----
  const getTrainingRecords = async (filters = {}) => {
    const params = new URLSearchParams()
    if (filters.emp_id) params.set('emp_id', filters.emp_id)
    if (filters.status) params.set('status', filters.status)
    const query = params.toString()
    return await apiGet(`/training${query ? `?${query}` : ''}`)
  }

  const addTrainingRecord = async (record) => {
    await apiPost('/training', record)
    refresh()
  }

  const updateTrainingRecord = async (id, data) => {
    await apiPut(`/training/${id}`, data)
    refresh()
  }

  // ---- Promotion Requirements ----
  const getPromotionRequirements = async () => {
    return await apiGet('/training/promotions')
  }

  const addPromotionRequirement = async (req) => {
    await apiPost('/training/promotions', req)
    refresh()
  }

  return (
    <DataContext.Provider value={{
      tick,
      getEmployees, getEmployee, addEmployee, updateEmployee, deleteEmployee,
      getAttendance,
      getLeaveRequests, addLeaveRequest, updateLeaveRequest, approveLeave,
      getPayrollRecords, updatePayroll,
      getAuditLogs, addAuditLog,
      getTrainingRecords, addTrainingRecord, updateTrainingRecord,
      getPromotionRequirements, addPromotionRequirement,
    }}>
      {children}
    </DataContext.Provider>
  )
}

export const useData = () => useContext(DataContext)
