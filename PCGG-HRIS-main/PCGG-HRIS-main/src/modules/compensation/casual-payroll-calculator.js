import { analyzeAttendance } from './attendance-analysis'
import { calculateLateDeduction, calculateUndertimeDeduction, calculateEmployeeDeduction } from './pay-components'

/**
 * Compute payroll for a CASUAL employee.
 *
 * Casual government employees are on a daily-rate basis:
 *   - Pay = daily_rate × days_present
 *   - daily_rate = monthly_salary / 22
 *   - Regular Holidays are NOT paid (no work, no pay)
 *   - Special Non-Working Holidays: paid if they worked, no pay if absent
 *   - No SSS, PhilHealth, or Pag-IBIG deductions (casual employees in
 *     government are typically not covered by these mandatory contributions)
 *   - Late and undertime deductions still apply (per-minute rate of daily rate)
 *   - LWOP: absent days are already excluded from days_present, so no separate
 *     LWOP deduction is needed
 *
 * @param {Object} employee          - Employee data with monthly_salary
 * @param {Array}  attendanceRecords - Attendance records for the period
 * @param {Array}  leaveRecords      - Leave records (used for LWOP flag only)
 * @param {string} periodStart       - YYYY-MM-DD
 * @param {string} periodEnd         - YYYY-MM-DD
 * @param {Array}  employeeDeductions - Employee-specific deductions
 * @param {Object|null} shift        - Shift template
 * @param {Object} holidayMap        - date → { holiday_type, holiday_name }
 * @returns {Object} Payroll result in the same shape as computePayroll()
 */
export function computeCasualPayroll(employee, attendanceRecords, leaveRecords, periodStart, periodEnd, employeeDeductions = [], shift = null, holidayMap = {}) {
  const monthlySalary = parseFloat(employee.monthly_salary)
  const dailyRate     = monthlySalary / 22

  // Count days present — exclude Regular Holidays (no work, no pay)
  let daysPresent        = 0
  let totalLateMinutes   = 0
  let totalUndertimeMinutes = 0
  let regularHolidayDaysAbsent = 0

  attendanceRecords.forEach(record => {
    const holiday = holidayMap[record.date]
    const isRegularHoliday = holiday?.holiday_type === 'Regular Holiday'

    if (record.status === 'Absent') {
      // Regular holidays: already no pay, don't count as absent deduction
      // Other absences: simply not counted in daysPresent
      if (isRegularHoliday) regularHolidayDaysAbsent++
      return
    }

    // Present or Late
    if (isRegularHoliday) {
      // Casual employees who work on a Regular Holiday still get paid for that day
      // (they chose to come in — they get their daily rate, no premium)
      daysPresent++
    } else {
      daysPresent++
      const analysis = analyzeAttendance(record, shift)
      totalLateMinutes      += analysis.lateMinutes
      totalUndertimeMinutes += analysis.undertimeMinutes
    }
  })

  // Basic pay = daily rate × days present
  const basicPay = Math.round(dailyRate * daysPresent * 100) / 100

  // No standard allowances for casual employees (they are not entitled to
  // rice and transportation allowances under most government casual contracts)
  const allowances = { rice: 0, transportation: 0 }

  // Late and undertime deductions (same formula, based on daily rate)
  const lateDeduction      = calculateLateDeduction(monthlySalary, totalLateMinutes)
  const undertimeDeduction = calculateUndertimeDeduction(monthlySalary, totalUndertimeMinutes)

  // No government contributions for casual employees
  const sss        = 0
  const philhealth = 0
  const pagibig    = 0
  const tax        = 0  // No withholding tax on casual daily-rate pay in most government setups

  // Gross pay = basic pay (no allowances, no holiday premium for casual)
  const grossPay = basicPay

  // Employee-specific deductions (loans, etc.) — still apply if assigned
  const activeDeductions = employeeDeductions.filter(ded => {
    if (ded.status !== 'Active') return false
    if (ded.start_date && ded.start_date > periodEnd) return false
    if (ded.end_date   && ded.end_date   < periodStart) return false
    return true
  })

  const employeeDeductionAmounts = {}
  activeDeductions.forEach(ded => {
    try {
      const amount = calculateEmployeeDeduction(ded, basicPay, grossPay)
      const key    = ded.deduction_code || `deduction_${ded.id}`
      employeeDeductionAmounts[key] = Math.round(amount * 100) / 100
    } catch {
      const key = ded.deduction_code || `deduction_${ded.id}`
      employeeDeductionAmounts[key] = 0
    }
  })

  const deductions = {
    tax:        0,
    sss:        0,
    philhealth: 0,
    pagibig:    0,
    late:       Math.round(lateDeduction      * 100) / 100,
    undertime:  Math.round(undertimeDeduction * 100) / 100,
    lwop:       0, // Casual: absence = no pay, already excluded from daysPresent
    ...employeeDeductionAmounts
  }

  const totalDeductions = Object.values(deductions).reduce((a, b) => a + b, 0)
  const netPay          = grossPay - totalDeductions

  return {
    basic_pay:   Math.round(basicPay  * 100) / 100,
    allowances,
    holiday_pay: 0,
    deductions,
    gross_pay:   Math.round(grossPay  * 100) / 100,
    net_pay:     Math.round(netPay    * 100) / 100,
    computation_details: {
      employment_type:          'Casual',
      daily_rate:               Math.round(dailyRate * 100) / 100,
      days_present:             daysPresent,
      regular_holiday_days_absent: regularHolidayDaysAbsent,
      total_late_minutes:       totalLateMinutes,
      total_undertime_minutes:  totalUndertimeMinutes,
      lwop_days:                attendanceRecords.filter(r => r.status === 'Absent').length,
      absent_days:              attendanceRecords.filter(r => r.status === 'Absent').length,
      working_days_present:     daysPresent,
      salary_grade:             employee.grade || null,
      salary_step:              employee.step  || null,
      shift_name:               shift?.shift_name || null,
      shift_type:               shift?.shift_type || 'FIXED',
      shift_time_in:            shift?.time_in    || '08:00',
      shift_time_out:           shift?.time_out   || '17:00',
      flexi_window_start:       shift?.flexi_window_start || null,
      required_hours:           shift?.required_hours     || 8,
      holiday_days_worked:      [],
      holiday_pay_premium:      0
    }
  }
}
