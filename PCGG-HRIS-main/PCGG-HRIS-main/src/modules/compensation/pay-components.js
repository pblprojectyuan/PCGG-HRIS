/**
 * Calculate undertime deduction
 * Formula: (Monthly Salary / 22 working days / 8 hours) * undertime hours
 */
export function calculateUndertimeDeduction(monthlySalary, undertimeMinutes) {
  const hourlyRate = monthlySalary / 22 / 8
  const undertimeHours = undertimeMinutes / 60
  return Math.round(hourlyRate * undertimeHours * 100) / 100
}

/**
 * Calculate late deduction
 * Formula: (Monthly Salary / 22 working days / 8 hours) * late hours
 */
export function calculateLateDeduction(monthlySalary, lateMinutes) {
  const hourlyRate = monthlySalary / 22 / 8
  const lateHours = lateMinutes / 60
  return Math.round(hourlyRate * lateHours * 100) / 100
}

/**
 * Calculate LWOP (Leave Without Pay) deduction
 * Formula: (Monthly Salary / 22 working days) * LWOP days
 */
export function calculateLWOPDeduction(monthlySalary, lwopDays) {
  const dailyRate = monthlySalary / 22
  return Math.round(dailyRate * lwopDays * 100) / 100
}

/**
 * Calculate holiday pay premium for days worked on holidays.
 *
 * PCGG policy: Holidays are NO PAY regardless of attendance.
 * Employees are not entitled to additional pay for working on holidays
 * unless a specific overtime/holiday order is issued separately.
 *
 * This function is kept for reference but always returns 0.
 *
 * @returns {number} Always 0
 */
export function calculateHolidayPay(monthlySalary, holidayDaysWorked) {
  return 0
}

/**
 * Calculate employee-specific deduction amount based on calculation method
 * 
 * @param {Object} deduction - The deduction object containing calculation details
 * @param {string} deduction.calculation_method - Method: FIXED, PERCENTAGE_BASIC, PERCENTAGE_GROSS, or FORMULA
 * @param {number} [deduction.fixed_amount] - Fixed amount for FIXED method
 * @param {number} [deduction.custom_amount] - Custom override amount (takes precedence)
 * @param {number} [deduction.rate] - Percentage rate for PERCENTAGE_BASIC or PERCENTAGE_GROSS methods
 * @param {string} [deduction.formula] - Formula string for FORMULA method (not yet implemented)
 * @param {number} basicPay - Employee's semi-monthly basic pay
 * @param {number} grossPay - Employee's semi-monthly gross pay (basic + allowances)
 * @returns {number} Calculated deduction amount rounded to 2 decimal places
 */
export function calculateEmployeeDeduction(deduction, basicPay, grossPay) {
  // MONTHLY types (loan amortizations, association dues) hold a monthly amount
  // that is taken evenly across the two semi-monthly cut-offs. ONE_TIME types
  // are deducted in full in the single period their dates fall in.
  const splitMonthly = amount => (deduction.frequency === 'MONTHLY' ? amount / 2 : amount)

  // If custom_amount is specified, use it instead of calculated amount
  if (deduction.custom_amount != null && deduction.custom_amount !== '') {
    const amount = splitMonthly(parseFloat(deduction.custom_amount))
    return Math.round(amount * 100) / 100
  }

  let amount = 0

  switch (deduction.calculation_method) {
    case 'FIXED':
      // Use fixed_amount for FIXED calculation method
      amount = splitMonthly(parseFloat(deduction.fixed_amount || 0))
      break

    case 'PERCENTAGE_BASIC': {
      // Calculate as percentage of basic pay
      const rateBasic = parseFloat(deduction.rate || 0)
      amount = (basicPay * rateBasic) / 100
      break
    }

    case 'PERCENTAGE_GROSS': {
      // Calculate as percentage of gross pay
      const rateGross = parseFloat(deduction.rate || 0)
      amount = (grossPay * rateGross) / 100
      break
    }

    case 'FORMULA':
      // Placeholder for formula evaluation (not yet implemented)
      // Future implementation would parse and evaluate deduction.formula
      amount = 0
      break

    default:
      // Unknown calculation method, return 0
      amount = 0
      break
  }

  // Round to 2 decimal places
  return Math.round(amount * 100) / 100
}

/**
 * Calculate employee-specific earning amount based on calculation method.
 *
 * Mirrors calculateEmployeeDeduction but supports taxable/non-taxable via type metadata
 * (handled by the caller).
 *
 * Supported methods:
 *  - FIXED
 *  - PERCENTAGE_BASIC
 *  - PERCENTAGE_GROSS
 */
export function calculateEmployeeEarning(earning, basicPay, grossPay) {
  // If custom_amount is specified, use it instead of calculated amount
  if (earning.custom_amount != null && earning.custom_amount !== '') {
    const amount = parseFloat(earning.custom_amount || 0)
    return Math.round(amount * 100) / 100
  }

  let amount = 0
  switch (earning.calculation_method) {
    case 'FIXED':
      amount = parseFloat(earning.fixed_amount || 0)
      break
    case 'PERCENTAGE_BASIC': {
      const rateBasic = parseFloat(earning.rate || 0)
      amount = (basicPay * rateBasic) / 100
      break
    }
    case 'PERCENTAGE_GROSS': {
      const rateGross = parseFloat(earning.rate || 0)
      amount = (grossPay * rateGross) / 100
      break
    }
    default:
      amount = 0
      break
  }

  return Math.round(amount * 100) / 100
}
