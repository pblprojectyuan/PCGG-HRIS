import { calculateEmployeeDeduction } from './pay-components'
import { STATUTORY_DEDUCTION_CODES } from './statutory-deductions'

const STATUTORY_CODES = Object.values(STATUTORY_DEDUCTION_CODES)

export function calculateEmployeeDeductions(employeeDeductions, basicPay, grossPay, periodStart, periodEnd) {
  // Filter active employee deductions for this payroll period
  const activeDeductions = employeeDeductions.filter(ded => {
    // Must be Active status
    if (ded.status !== 'Active') return false

    // GSIS, PhilHealth and Pag-IBIG are computed automatically from the
    // statutory rules; an assigned copy would deduct them twice.
    if (STATUTORY_CODES.includes(ded.deduction_code)) return false

    // Check date range: deduction must be active during this period
    const startDate = ded.start_date
    const endDate = ded.end_date

    // If start_date is after period end, deduction hasn't started yet
    if (startDate && startDate > periodEnd) return false

    // If end_date is before period start, deduction has already ended
    if (endDate && endDate < periodStart) return false

    return true
  })

  const employeeDeductionAmounts = {}
  activeDeductions.forEach(ded => {
    try {
      const amount = calculateEmployeeDeduction(ded, basicPay, grossPay)
      // Use deduction_code as key, or fallback to deduction_${id}
      const key = ded.deduction_code || `deduction_${ded.id}`
      employeeDeductionAmounts[key] = Math.round(amount * 100) / 100
    } catch (error) {
      // Handle invalid calculation methods or null values gracefully
      console.warn(`Failed to calculate deduction ${ded.id}:`, error)
      const key = ded.deduction_code || `deduction_${ded.id}`
      employeeDeductionAmounts[key] = 0
    }
  })

  return employeeDeductionAmounts
}

export function calculateTaxDistributionDeduction(taxDistributions) {
  // Filter active tax distributions for this payroll period
  const activeTaxDistributions = taxDistributions.filter(td => {
    // Must be Active status
    if (td.status !== 'Active') return false

    // Must have months remaining
    if (!td.months_remaining || td.months_remaining <= 0) return false

    return true
  })

  // Calculate total tax distribution deduction (semi-monthly)
  let taxDistDeduction = 0
  activeTaxDistributions.forEach(td => {
    try {
      const monthlyAmount = parseFloat(td.monthly_deduction || 0)
      // Divide by 2 for semi-monthly payroll processing
      const semiMonthlyAmount = monthlyAmount / 2
      taxDistDeduction += semiMonthlyAmount
    } catch (error) {
      // Handle null or invalid monthly_deduction values gracefully
      console.warn(`Failed to calculate tax distribution ${td.id}:`, error)
    }
  })

  // Round tax distribution deduction to 2 decimal places
  return Math.round(taxDistDeduction * 100) / 100
}
