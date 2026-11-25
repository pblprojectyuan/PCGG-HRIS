import { calculateEmployeeEarning } from './pay-components'

export function calculateDynamicEarnings(employee, employeeEarnings, semiMonthlyBasic, holidayPayPremium, overtimePayTotal, periodStart, periodEnd) {
  // Allowances / earnings are configured via Earning Types + Employee Earnings.
  // (Rice and Transportation are no longer hard-coded here.)
  const allowances = {}
  // Filter active employee earnings for this payroll period
  const activeEarnings = (employeeEarnings || []).filter(er => {
    if (er.emp_id && er.emp_id !== employee.emp_id) return false
    if (er.status && er.status !== 'Active') return false

    const startDate = er.start_date
    const endDate = er.end_date
    if (startDate && startDate > periodEnd) return false
    if (endDate && endDate < periodStart) return false

    // Applies_to gate (optional field from join); default allow if missing
    const appliesTo = er.applies_to
    if (appliesTo && appliesTo !== 'ALL' && appliesTo !== employee.employee_type) return false
    return true
  })

  // Phase 1: compute FIXED + %BASIC earnings first (no gross dependency)
  const phase1Earnings = []
  const phase2PercentGross = []
  activeEarnings.forEach(er => {
    if (er.calculation_method === 'PERCENTAGE_GROSS') phase2PercentGross.push(er)
    else phase1Earnings.push(er)
  })

  let nonTaxableDynamic = 0
  let dynamicTotalPhase1 = 0
  const dynamicAllowances = {}

  phase1Earnings.forEach(er => {
    try {
      const amt = calculateEmployeeEarning(er, semiMonthlyBasic, 0)
      const key = er.earning_code || `earning_${er.id}`
      dynamicAllowances[key] = Math.round((dynamicAllowances[key] || 0) + amt) * 100 / 100
      dynamicTotalPhase1 += amt
      if (er.is_taxable === false) nonTaxableDynamic += amt
    } catch (e) {
      const key = er.earning_code || `earning_${er.id}`
      dynamicAllowances[key] = dynamicAllowances[key] || 0
    }
  })

  // Preliminary gross excludes %GROSS earnings to avoid recursion
  const baseAllowanceTotal = Object.values(allowances).reduce((a, b) => a + b, 0)
  const preliminaryGross = semiMonthlyBasic + baseAllowanceTotal + dynamicTotalPhase1 + holidayPayPremium + overtimePayTotal

  // Phase 2: compute %GROSS earnings using preliminary gross
  let dynamicTotalPhase2 = 0
  phase2PercentGross.forEach(er => {
    try {
      const amt = calculateEmployeeEarning(er, semiMonthlyBasic, preliminaryGross)
      const key = er.earning_code || `earning_${er.id}`
      dynamicAllowances[key] = Math.round((dynamicAllowances[key] || 0) + amt) * 100 / 100
      dynamicTotalPhase2 += amt
      if (er.is_taxable === false) nonTaxableDynamic += amt
    } catch (e) {
      const key = er.earning_code || `earning_${er.id}`
      dynamicAllowances[key] = dynamicAllowances[key] || 0
    }
  })

  // Merge dynamic allowances into standard allowances (sum if same key)
  Object.keys(dynamicAllowances).forEach(k => {
    const v = dynamicAllowances[k]
    allowances[k] = Math.round(((allowances[k] || 0) + v) * 100) / 100
  })

  const grossPay = semiMonthlyBasic + Object.values(allowances).reduce((a, b) => a + b, 0) + holidayPayPremium + overtimePayTotal
  return { allowances, nonTaxableDynamic, grossPay }
}
