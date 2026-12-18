import { computeCasualPayroll } from './casual-payroll-calculator'
import { calculateWithholdingTax, calculateStatutoryDeductions } from './statutory-deductions'
import {
  calculateAttendanceSummary,
  calculateLWOPDays,
  calculateAttendanceDeductions,
  calculateOvertimePay,
} from './payroll-period-calculations'
import { calculateDynamicEarnings } from './payroll-earning-calculations'
import {
  calculateEmployeeDeductions,
  calculateTaxDistributionDeduction,
} from './payroll-deduction-calculations'
import { isAttendedStatus } from '../attendance/attendance-presence'

/**
 * Main payroll computation function
 * Integrates: Employee Data + Attendance + Leaves → Payroll
 *
 * Branches automatically based on employee.employee_type:
 *   'Casual' → computeCasualPayroll() — daily rate, no contributions, no Regular Holiday pay
 *   All others → standard monthly-rate computation
 *
 * @param {Object} employee - Employee data including salary
 * @param {Array} attendanceRecords - Attendance records for the payroll period
 * @param {Array} leaveRecords - Leave records for the payroll period
 * @param {string} periodStart - Start date of payroll period (YYYY-MM-DD)
 * @param {string} periodEnd - End date of payroll period (YYYY-MM-DD)
 * @param {Array} employeeDeductions - Employee-specific deductions (loans, advances, etc.) - defaults to empty array
 * @param {Array} taxDistributions - Tax distributions (13th/14th month pay tax spreading) - defaults to empty array
 * @param {Object|null} shift - Employee's assigned shift template { time_in, time_out, break_duration } - defaults to null (uses 8-5)
 * @param {Object} holidayMap - Map of date string (YYYY-MM-DD) → { holiday_type, holiday_name } - defaults to empty object
 * @returns {Object} Payroll computation result
 */
export function computePayroll(employee, attendanceRecords, leaveRecords, periodStart, periodEnd, employeeDeductions = [], taxDistributions = [], shift = null, holidayMap = {}, overtimeRecords = [], employeeEarnings = [], statutoryRules = undefined) {
  // Get monthly salary from salary grade system
  if (!employee.monthly_salary || !employee.salary_grade_id) {
    throw new Error(`Employee ${employee.emp_id} does not have a salary grade assignment. All employees must be assigned to a position with a salary grade.`)
  }

  // ── CASUAL BRANCH ──────────────────────────────────────────────────────────
  if (employee.employee_type === 'Casual') {
    return computeCasualPayroll(
      employee, attendanceRecords, leaveRecords,
      periodStart, periodEnd,
      employeeDeductions, shift, holidayMap
    )
  }

  // ── REGULAR / PERMANENT / CONTRACTUAL / JO BRANCH ─────────────────────────
  const monthlySalary = parseFloat(employee.monthly_salary)
  const semiMonthlyBasic = monthlySalary / 2
  
  const {
    totalLateMinutes,
    totalUndertimeMinutes,
    absentDays,
    holidayDaysWorked,
    holidayPayPremium,
  } = calculateAttendanceSummary(monthlySalary, attendanceRecords, shift, holidayMap)
  
  const lwopDays = calculateLWOPDays(attendanceRecords, leaveRecords, periodStart, periodEnd)
  
  // Calculate deductions
  const { lateDeduction, undertimeDeduction, lwopDeduction } = calculateAttendanceDeductions(
    monthlySalary, totalLateMinutes, totalUndertimeMinutes, lwopDays
  )
  const { overtimePayTotal, overtimeHoursTotal } = calculateOvertimePay(
    monthlySalary, overtimeRecords, periodStart, periodEnd
  )

  // Government contributions (monthly, but deducted semi-monthly)
  const { gsis, sss, philhealth, pagibig } = calculateStatutoryDeductions(monthlySalary, {
    employeeType: employee.employee_type,
    rules: statutoryRules || undefined,
  })
  
  // Calculate taxable income
  // -------------------------------------------------------------------------
  // Employee Earnings (dynamic allowance-like earnings)
  // -------------------------------------------------------------------------
  const { allowances, nonTaxableDynamic, grossPay } = calculateDynamicEarnings(
    employee, employeeEarnings, semiMonthlyBasic, holidayPayPremium, overtimePayTotal, periodStart, periodEnd
  )
  const taxableIncome = grossPay - nonTaxableDynamic - gsis - sss - philhealth - pagibig
  const annualTaxableIncome = taxableIncome * 24
  const tax = calculateWithholdingTax(annualTaxableIncome)
  
  const employeeDeductionAmounts = calculateEmployeeDeductions(
    employeeDeductions, semiMonthlyBasic, grossPay, periodStart, periodEnd
  )
  const taxDistDeduction = calculateTaxDistributionDeduction(taxDistributions)
  
  // Total deductions
  const deductions = {
    tax: Math.round(tax * 100) / 100,
    gsis: Math.round(gsis * 100) / 100,
    sss: Math.round(sss * 100) / 100,
    philhealth: Math.round(philhealth * 100) / 100,
    pagibig: Math.round(pagibig * 100) / 100,
    late: Math.round(lateDeduction * 100) / 100,
    undertime: Math.round(undertimeDeduction * 100) / 100,
    lwop: Math.round(lwopDeduction * 100) / 100,
    ...employeeDeductionAmounts,
    ...(taxDistDeduction > 0 ? { tax_distribution: taxDistDeduction } : {})
  }
  
  const totalDeductions = Object.values(deductions).reduce((a, b) => a + b, 0)
  const netPay = grossPay - totalDeductions
  
  return {
    basic_pay: Math.round(semiMonthlyBasic * 100) / 100,
    allowances,
    holiday_pay: Math.round(holidayPayPremium * 100) / 100,
    overtime_pay: overtimePayTotal,
    deductions,
    gross_pay: Math.round(grossPay * 100) / 100,
    net_pay: Math.round(netPay * 100) / 100,
    computation_details: {
      employment_type: employee.employee_type || 'Permanent',
      total_late_minutes: totalLateMinutes,
      total_undertime_minutes: totalUndertimeMinutes,
      lwop_days: lwopDays,
      absent_days: absentDays,
      working_days_present: attendanceRecords.filter(r => isAttendedStatus(r.status)).length,
      overtime_hours: overtimeHoursTotal,
      overtime_pay: overtimePayTotal,
      salary_grade: employee.grade || null,
      salary_step: employee.step || null,
      shift_name: shift?.shift_name || null,
      shift_type: shift?.shift_type || 'FIXED',
      shift_time_in: shift?.time_in || '08:00',
      shift_time_out: shift?.time_out || '17:00',
      flexi_window_start: shift?.flexi_window_start || null,
      required_hours: shift?.required_hours || 8,
      holiday_days_worked: holidayDaysWorked,
      holiday_pay_premium: 0  // holidays are no-pay per PCGG policy
    }
  }
}
