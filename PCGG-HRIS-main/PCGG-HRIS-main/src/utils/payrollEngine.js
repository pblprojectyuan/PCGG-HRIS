/**
 * PCGG HRIS Payroll Computation Engine
 * Integrates: Timekeeping → Leaves → Payroll
 * 
 * Meeting Priority: "Timekeeping, Leaves, and Payroll must go together"
 * Automatically computes undertime, late deductions, and LWOP
 */

import { computePayroll } from '../modules/compensation/payroll-calculator'
import { createBatchPayrollCalculator } from '../modules/compensation/batch-payroll-calculator'

export {
  calculateSSS,
  calculateGSIS,
  calculatePhilHealth,
  calculatePagIBIG,
  calculateWithholdingTax,
} from '../modules/compensation/statutory-deductions'
export {
  calculateUndertimeDeduction,
  calculateLateDeduction,
  calculateLWOPDeduction,
  calculateHolidayPay,
  calculateEmployeeDeduction,
  calculateEmployeeEarning,
} from '../modules/compensation/pay-components'
export { analyzeAttendance } from '../modules/compensation/attendance-analysis'
export { computePayroll }

const generateBatchPayroll = createBatchPayrollCalculator(computePayroll)

export { generateBatchPayroll }
