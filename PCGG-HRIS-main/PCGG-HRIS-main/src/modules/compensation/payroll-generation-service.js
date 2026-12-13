import { resolveStatutoryRules } from './statutory-deductions'

const MAX_ATTENDANCE_WINDOW_DAYS = 31
const DAY_MS = 86400000

// Splits an inclusive YYYY-MM-DD range into windows of at most 31 days — the
// server's bound for an org-wide attendance read (GET /attendance?from=&to=).
export function attendanceWindows(periodStart, periodEnd) {
  const toUtc = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))
  const fmt = ms => new Date(ms).toISOString().slice(0, 10)
  const end = toUtc(periodEnd)
  const windows = []
  for (let start = toUtc(periodStart); start <= end; start += MAX_ATTENDANCE_WINDOW_DAYS * DAY_MS) {
    windows.push({ from: fmt(start), to: fmt(Math.min(end, start + (MAX_ATTENDANCE_WINDOW_DAYS - 1) * DAY_MS)) })
  }
  return windows
}

// Only the payroll period's attendance is loaded: generateBatchPayroll uses
// rows inside [periodStart, periodEnd] and nothing else.
async function loadPeriodAttendance(getAttendance, periodStart, periodEnd) {
  const chunks = await Promise.all(attendanceWindows(periodStart, periodEnd).map(w => getAttendance(w)))
  return chunks.flat()
}

export async function loadPayrollInputs({ getEmployees, getAttendance, apiGet, periodStart, periodEnd }) {
  const [employees, allAttendance, hrddLeaves, hrisLeaves, employeeDeductions, employeeEarnings, earningTypes, taxDistributions, shiftAssignments, holidays, overtimeRecords, deductionTypes] = await Promise.all([
    getEmployees(),
    loadPeriodAttendance(getAttendance, periodStart, periodEnd),
    // HRDD's mirror of leave decided outside HRIS. Falls back to no records
    // (absences deducted in full) if the sync has no data yet.
    apiGet('/integrations/hrdd/leave-records').catch(() => []),
    // Leave applied for and approved in HRIS (CS Form 6). Not defaulted: a
    // failed read must stop the preview rather than over-deduct paid leave.
    apiGet(`/leave/payroll-records?from=${periodStart}&to=${periodEnd}`),
    apiGet('/deductions/employee/all').catch(() => []),
    apiGet('/earnings/employee/all').catch(() => []),
    apiGet('/earnings/types?is_active=true').catch(() => []),
    apiGet('/tax-distributions').catch(() => []),
    apiGet('/shifts/assignments').catch(() => []),
    apiGet(`/holidays?year=${periodStart.substring(0, 4)}`).catch(() => []),
    apiGet('/overtime/payroll-pending'),
    // null (not []) on failure so the default statutory rates still apply.
    apiGet('/deductions/types').catch(() => null),
  ])

  return {
    employees,
    allAttendance,
    allLeaves: [...(hrddLeaves || []), ...(hrisLeaves || [])],
    employeeDeductions,
    employeeEarnings,
    earningTypes,
    taxDistributions,
    shiftAssignments,
    holidays,
    overtimeRecords,
    deductionTypes,
  }
}

export function calculatePayrollPreview(inputs, generateBatchPayroll) {
  const {
    employees,
    allAttendance,
    allLeaves,
    employeeDeductions,
    employeeEarnings,
    earningTypes,
    taxDistributions,
    shiftAssignments,
    holidays,
    overtimeRecords,
    deductionTypes,
    periodStart,
    periodEnd,
    filters,
  } = inputs

  // Build holiday map: date string → { holiday_type, holiday_name }
  // Only include holidays that fall within the payroll period
  const holidayMap = {}
  ;(holidays || []).forEach(holiday => {
    const date = holiday.holiday_date?.split('T')[0] || holiday.holiday_date
    if (date && date >= periodStart && date <= periodEnd) {
      holidayMap[date] = { holiday_type: holiday.holiday_type, holiday_name: holiday.holiday_name }
    }
  })

  // Build a map of emp_id → current shift template for fast lookup
  // Use the period start date to find the active shift for each employee
  const shiftsByEmpId = {}
  shiftAssignments.forEach(assignment => {
    const effectiveDate = assignment.effective_date?.split('T')[0] || assignment.effective_date
    const endDate = assignment.end_date?.split('T')[0] || assignment.end_date
    // Assignment is active if effective_date <= periodStart AND (end_date is null OR end_date >= periodStart)
    if (effectiveDate <= periodStart && (!endDate || endDate >= periodStart)) {
      // If multiple assignments match (shouldn't happen due to overlap check), prefer the most recent
      const existing = shiftsByEmpId[assignment.emp_id]
      if (!existing || effectiveDate > (existing._effectiveDate || '')) {
        shiftsByEmpId[assignment.emp_id] = {
          shift_name: assignment.shift_name,
          shift_type: assignment.shift_type || 'FIXED',
          time_in: assignment.time_in,
          time_out: assignment.time_out,
          break_duration: assignment.break_duration,
          flexi_window_start: assignment.flexi_window_start || null,
          required_hours: assignment.required_hours || 8,
          _effectiveDate: effectiveDate,
        }
      }
    }
  })

  let filteredEmployees = employees
  if (filters.plantilla_office === 'none') {
    filteredEmployees = filteredEmployees.filter(employee => !employee.plantilla_id)
  } else if (filters.plantilla_office) {
    filteredEmployees = filteredEmployees.filter(employee =>
      employee.plantilla_id && String(employee.official_department_id) === filters.plantilla_office
    )
  }
  if (filters.employee_type) {
    filteredEmployees = filteredEmployees.filter(employee => employee.employee_type === filters.employee_type)
  }

  return generateBatchPayroll(
    filteredEmployees,
    allAttendance,
    allLeaves,
    periodStart,
    periodEnd,
    employeeDeductions,
    taxDistributions,
    shiftsByEmpId,
    holidayMap,
    overtimeRecords,
    employeeEarnings,
    earningTypes,
    resolveStatutoryRules(deductionTypes)
  )
}

export function findDuplicatePayrollRecords(existingRecords, periodStart, periodEnd) {
  return existingRecords.filter(record => {
    const existingStart = record.period_start?.substring?.(0, 10) || record.period_start
    const existingEnd = record.period_end?.substring?.(0, 10) || record.period_end
    return existingStart === periodStart && existingEnd === periodEnd
  })
}

export async function savePayrollRecords({ records, apiPost, addAuditLog, user, periodStart, periodEnd }) {
  let savedCount = 0
  for (const record of records) {
    await apiPost('/payroll', record)
    savedCount++
  }
  await addAuditLog({
    emp_id: user.emp_id,
    action: 'Payroll Generated',
    target: `${savedCount} records for ${periodStart} to ${periodEnd}`,
    ip: '192.168.1.100',
  })
  return savedCount
}
