/**
 * PCGG HRIS Payroll Computation Engine
 * Integrates: Timekeeping → Leaves → Payroll
 * 
 * Meeting Priority: "Timekeeping, Leaves, and Payroll must go together"
 * Automatically computes undertime, late deductions, and LWOP
 */

// Government contribution rates (2024)
const CONTRIBUTION_RATES = {
  sss: {
    brackets: [
      { max: 4250, ee: 180, er: 400 },
      { max: 4750, ee: 202.50, er: 450 },
      { max: 5250, ee: 225, er: 500 },
      { max: 5750, ee: 247.50, er: 550 },
      { max: 6250, ee: 270, er: 600 },
      { max: 6750, ee: 292.50, er: 650 },
      { max: 7250, ee: 315, er: 700 },
      { max: 7750, ee: 337.50, er: 750 },
      { max: 8250, ee: 360, er: 800 },
      { max: 8750, ee: 382.50, er: 850 },
      { max: 9250, ee: 405, er: 900 },
      { max: 9750, ee: 427.50, er: 950 },
      { max: 10250, ee: 450, er: 1000 },
      { max: 10750, ee: 472.50, er: 1050 },
      { max: 11250, ee: 495, er: 1100 },
      { max: 11750, ee: 517.50, er: 1150 },
      { max: 12250, ee: 540, er: 1200 },
      { max: 12750, ee: 562.50, er: 1250 },
      { max: 13250, ee: 585, er: 1300 },
      { max: 13750, ee: 607.50, er: 1350 },
      { max: 14250, ee: 630, er: 1400 },
      { max: 14750, ee: 652.50, er: 1450 },
      { max: 15250, ee: 675, er: 1500 },
      { max: 15750, ee: 697.50, er: 1550 },
      { max: 16250, ee: 720, er: 1600 },
      { max: 16750, ee: 742.50, er: 1650 },
      { max: 17250, ee: 765, er: 1700 },
      { max: 17750, ee: 787.50, er: 1750 },
      { max: 18250, ee: 810, er: 1800 },
      { max: 18750, ee: 832.50, er: 1850 },
      { max: 19250, ee: 855, er: 1900 },
      { max: 19750, ee: 877.50, er: 1950 },
      { max: Infinity, ee: 900, er: 2000 }
    ]
  },
  philhealth: {
    rate: 0.05, // 5% of monthly salary (2.5% employee share)
    min: 10000,
    max: 100000
  },
  pagibig: {
    rate: 0.02, // 2% of monthly salary
    max: 100 // max 100 per month
  }
}

// Tax brackets (2024 TRAIN Law)
const TAX_BRACKETS = [
  { max: 250000, rate: 0, base: 0 },
  { max: 400000, rate: 0.15, base: 0 },
  { max: 800000, rate: 0.20, base: 22500 },
  { max: 2000000, rate: 0.25, base: 102500 },
  { max: 8000000, rate: 0.30, base: 402500 },
  { max: Infinity, rate: 0.35, base: 2202500 }
]

/**
 * Calculate SSS contribution based on monthly salary
 */
export function calculateSSS(monthlySalary) {
  const bracket = CONTRIBUTION_RATES.sss.brackets.find(b => monthlySalary <= b.max)
  return bracket ? bracket.ee : 900
}

/**
 * Calculate PhilHealth contribution
 */
export function calculatePhilHealth(monthlySalary) {
  const baseSalary = Math.min(Math.max(monthlySalary, CONTRIBUTION_RATES.philhealth.min), CONTRIBUTION_RATES.philhealth.max)
  return Math.round((baseSalary * CONTRIBUTION_RATES.philhealth.rate) / 2) // Employee share is half
}

/**
 * Calculate Pag-IBIG contribution
 */
export function calculatePagIBIG(monthlySalary) {
  return Math.min(monthlySalary * CONTRIBUTION_RATES.pagibig.rate, CONTRIBUTION_RATES.pagibig.max)
}

/**
 * Calculate withholding tax (semi-monthly)
 */
export function calculateWithholdingTax(annualTaxableIncome) {
  const bracket = TAX_BRACKETS.find(b => annualTaxableIncome <= b.max)
  if (!bracket) return 0
  
  const excess = annualTaxableIncome - (TAX_BRACKETS[TAX_BRACKETS.indexOf(bracket) - 1]?.max || 0)
  const tax = bracket.base + (excess * bracket.rate)
  
  // Return semi-monthly (divide by 24)
  return Math.round(tax / 24)
}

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
  // If custom_amount is specified, use it instead of calculated amount
  if (deduction.custom_amount != null && deduction.custom_amount !== '') {
    const amount = parseFloat(deduction.custom_amount)
    return Math.round(amount * 100) / 100
  }
  
  let amount = 0
  
  switch (deduction.calculation_method) {
    case 'FIXED':
      // Use fixed_amount for FIXED calculation method
      amount = parseFloat(deduction.fixed_amount || 0)
      break
      
    case 'PERCENTAGE_BASIC':
      // Calculate as percentage of basic pay
      const rateBasic = parseFloat(deduction.rate || 0)
      amount = (basicPay * rateBasic) / 100
      break
      
    case 'PERCENTAGE_GROSS':
      // Calculate as percentage of gross pay
      const rateGross = parseFloat(deduction.rate || 0)
      amount = (grossPay * rateGross) / 100
      break
      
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

/**
 * Parse time string to minutes since midnight
 */
function timeToMinutes(timeStr) {
  if (!timeStr) return null
  const [hours, minutes] = timeStr.split(':').map(Number)
  return hours * 60 + minutes
}

/**
 * Calculate undertime and late minutes from attendance record.
 *
 * Supports two shift types:
 *
 * FIXED (default):
 *   Standard fixed schedule (e.g. 8:00 AM – 5:00 PM).
 *   - Late      = time_in > shift.time_in + 10-min grace period
 *   - Undertime = time_out < shift.time_out
 *
 * FLEXI (PCGG flexible schedule):
 *   Employees may clock in anywhere between flexi_window_start and the
 *   cutoff time (shift.time_in, e.g. 10:00 AM).
 *   - Late      = time_in > cutoff (e.g. after 10:00 AM)
 *   - Undertime = total hours worked < required_hours (default 8 hrs)
 *                 regardless of what time they clocked out
 *   No grace period is applied to FLEXI shifts — the window itself is the grace.
 *
 * @param {Object} attendanceRecord - { time_in: 'HH:MM', time_out: 'HH:MM', status }
 * @param {Object|null} shift - Shift template from DB:
 *   {
 *     shift_type:         'FIXED' | 'FLEXI',   // defaults to 'FIXED' if absent
 *     time_in:            'HH:MM',              // FIXED: official start; FLEXI: latest allowed clock-in (cutoff)
 *     time_out:           'HH:MM',              // FIXED: official end;   FLEXI: informational only
 *     break_duration:     number,               // minutes (used for FLEXI total-hours calc)
 *     flexi_window_start: 'HH:MM' | null,       // FLEXI: earliest allowed clock-in (e.g. '07:00')
 *     required_hours:     number,               // FLEXI: minimum hours per day (default 8)
 *   }
 * @returns {{ lateMinutes: number, undertimeMinutes: number }}
 */
export function analyzeAttendance(attendanceRecord, shift = null) {
  const timeIn  = timeToMinutes(attendanceRecord.time_in)
  const timeOut = timeToMinutes(attendanceRecord.time_out)

  let lateMinutes      = 0
  let undertimeMinutes = 0

  const shiftType = shift?.shift_type || 'FIXED'

  if (shiftType === 'FLEXI') {
    // ── FLEXI SHIFT LOGIC ──────────────────────────────────────────────────
    // shift.time_in  = the CUTOFF (latest allowed clock-in, e.g. 10:00 AM)
    // shift.required_hours = minimum hours to work (default 8)
    // shift.break_duration = break in minutes (default 60)
    //
    // Late      → clocked in AFTER the cutoff (no grace period; the window is the grace)
    // Undertime → total hours worked (time_out - time_in - break) < required_hours

    const CUTOFF         = timeToMinutes(shift.time_in) // e.g. 10:00 = 600 min
    const REQUIRED_HOURS = parseFloat(shift.required_hours ?? 8)
    const REQUIRED_MINS  = REQUIRED_HOURS * 60
    const BREAK_MINS     = parseInt(shift.break_duration ?? 60)

    // Late: clocked in strictly after the cutoff
    if (timeIn != null && CUTOFF != null && timeIn > CUTOFF) {
      lateMinutes = timeIn - CUTOFF
    }

    // Undertime: total net hours worked is less than required
    if (timeIn != null && timeOut != null) {
      const workedMinutes = timeOut - timeIn - BREAK_MINS
      if (workedMinutes < REQUIRED_MINS) {
        undertimeMinutes = REQUIRED_MINS - workedMinutes
      }
    }

  } else {
    // ── FIXED SHIFT LOGIC (default) ────────────────────────────────────────
    // Falls back to standard 8:00 AM – 5:00 PM if no shift is provided.
    const OFFICIAL_IN  = shift ? timeToMinutes(shift.time_in)  : 8 * 60   // 8:00 AM
    const OFFICIAL_OUT = shift ? timeToMinutes(shift.time_out) : 17 * 60  // 5:00 PM
    const GRACE_PERIOD = 10 // 10-minute grace period

    // Late: clocked in after official start + grace period
    if (timeIn != null && OFFICIAL_IN != null && timeIn > OFFICIAL_IN + GRACE_PERIOD) {
      lateMinutes = timeIn - OFFICIAL_IN
    }

    // Undertime: clocked out before official end
    if (timeOut != null && OFFICIAL_OUT != null && timeOut < OFFICIAL_OUT) {
      undertimeMinutes = OFFICIAL_OUT - timeOut
    }
  }

  return { lateMinutes, undertimeMinutes }
}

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
function computeCasualPayroll(employee, attendanceRecords, leaveRecords, periodStart, periodEnd, employeeDeductions = [], shift = null, holidayMap = {}) {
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
    cost_center_id: employee.cost_center_id || null,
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


/**
 * Main payroll computation function
 * Integrates: Employee Data + Attendance + Leaves → Payroll
 *
 * Branches automatically based on employee.employee_type:
 *   'Casual' → computeCasualPayroll() — daily rate, no contributions, no Regular Holiday pay
 *   All others → standard monthly-rate computation
 *
 * @param {Object} employee - Employee data including salary and cost_center_id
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
export function computePayroll(employee, attendanceRecords, leaveRecords, periodStart, periodEnd, employeeDeductions = [], taxDistributions = [], shift = null, holidayMap = {}, overtimeRecords = [], employeeEarnings = []) {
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
  
  // Allowances / earnings are configured via Earning Types + Employee Earnings.
  // (Rice and Transportation are no longer hard-coded here.)
  const allowances = {}
  
  // Analyze attendance for undertime and late
  let totalLateMinutes = 0
  let totalUndertimeMinutes = 0
  let absentDays = 0
  
  attendanceRecords.forEach(record => {
    if (record.status === 'Absent') {
      absentDays++
    } else {
      const analysis = analyzeAttendance(record, shift)
      totalLateMinutes += analysis.lateMinutes
      totalUndertimeMinutes += analysis.undertimeMinutes
    }
  })

  // Identify holidays worked during this period and compute premium pay
  // An employee "worked" on a holiday if they have a Present/Late attendance record on that date
  const holidayDaysWorked = []
  attendanceRecords.forEach(record => {
    if (record.status === 'Present' || record.status === 'Late') {
      const holiday = holidayMap[record.date]
      if (holiday) {
        holidayDaysWorked.push({ holiday_type: holiday.holiday_type, holiday_name: holiday.holiday_name, date: record.date })
      }
    }
  })
  const holidayPayPremium = calculateHolidayPay(monthlySalary, holidayDaysWorked)
  
  // Calculate LWOP from leave records
  let lwopDays = 0

  // Build sets of dates covered by approved leave so absent attendance records
  // on those dates are not double-counted as LWOP.
  // - approvedWithPayDates:    dates covered by the "with pay" portion → not LWOP
  // - approvedWithoutPayDates: dates covered by the "without pay" (LWOP) portion
  //                            → already counted via hr_action, skip in attendance loop
  const approvedWithPayDates    = new Set()
  const approvedWithoutPayDates = new Set()

  leaveRecords.forEach(leave => {
    if (leave.status === 'Approved' && leave.hr_action) {
      const lwopFromHR = parseFloat(leave.hr_action.approved_days_without_pay) || 0
      const paidDays   = parseFloat(leave.hr_action.approved_days_with_pay)    || 0

      // Add the explicit LWOP days recorded by HR
      lwopDays += lwopFromHR

      if ((paidDays > 0 || lwopFromHR > 0) && leave.start_date && leave.end_date) {
        // Walk through each working day in the leave range and mark it as covered.
        // We mark the first `paidDays` working days as "with pay" and the rest as
        // "without pay" so the attendance loop doesn't double-count either bucket.
        const start = new Date(leave.start_date)
        const end   = new Date(leave.end_date)
        let paidCount = 0
        let lwopCount = 0

        for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
          const dow     = d.getDay()
          if (dow === 0 || dow === 6) continue  // skip weekends
          const dateStr = d.toISOString().split('T')[0]
          if (dateStr < periodStart || dateStr > periodEnd) continue

          if (paidCount < paidDays) {
            approvedWithPayDates.add(dateStr)
            paidCount++
          } else if (lwopCount < lwopFromHR) {
            approvedWithoutPayDates.add(dateStr)
            lwopCount++
          }
        }
      }
    }
  })

  // Add absent days to LWOP — but only if NOT already covered by an approved leave
  // (either with-pay or without-pay portion). Without-pay days are already counted
  // above via hr_action; with-pay days should never be LWOP.
  attendanceRecords.forEach(record => {
    if (
      record.status === 'Absent' &&
      !approvedWithPayDates.has(record.date) &&
      !approvedWithoutPayDates.has(record.date)
    ) {
      lwopDays++
    }
  })
  
  // Calculate deductions
  const lateDeduction = calculateLateDeduction(monthlySalary, totalLateMinutes)
  const undertimeDeduction = calculateUndertimeDeduction(monthlySalary, totalUndertimeMinutes)
  const lwopDeduction = calculateLWOPDeduction(monthlySalary, lwopDays)

  // Calculate overtime pay — only for approved 'Pay' type OT within this period
  const dailyRate = monthlySalary / 22
  const hourlyRate = dailyRate / 8
  let overtimePayTotal = 0
  let overtimeHoursTotal = 0
  ;(overtimeRecords || []).forEach(ot => {
    if (ot.status !== 'Approved') return
    if (ot.compensation_type !== 'Pay') return  // CTO type goes to CTO balance, not pay
    const otDate = ot.overtime_date?.split('T')[0] || ot.overtime_date
    if (!otDate || otDate < periodStart || otDate > periodEnd) return
    const hours = parseFloat(ot.actual_hours || ot.planned_hours || 0)
    if (hours <= 0) return
    overtimeHoursTotal += hours
    overtimePayTotal += hourlyRate * hours
  })
  overtimePayTotal = Math.round(overtimePayTotal * 100) / 100
  
  // Government contributions (monthly, but deducted semi-monthly)
  const sss = calculateSSS(monthlySalary) / 2
  const philhealth = calculatePhilHealth(monthlySalary) / 2
  const pagibig = calculatePagIBIG(monthlySalary) / 2
  
  // Calculate taxable income
  // -------------------------------------------------------------------------
  // Employee Earnings (dynamic allowance-like earnings)
  // -------------------------------------------------------------------------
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
  const nonTaxableAllowances = nonTaxableDynamic
  const taxableIncome = grossPay - nonTaxableAllowances - sss - philhealth - pagibig
  const annualTaxableIncome = taxableIncome * 24
  const tax = calculateWithholdingTax(annualTaxableIncome)
  
  // Filter active employee deductions for this payroll period
  const activeDeductions = employeeDeductions.filter(ded => {
    // Must be Active status
    if (ded.status !== 'Active') return false
    
    // Check date range: deduction must be active during this period
    const startDate = ded.start_date
    const endDate = ded.end_date
    
    // If start_date is after period end, deduction hasn't started yet
    if (startDate && startDate > periodEnd) return false
    
    // If end_date is before period start, deduction has already ended
    if (endDate && endDate < periodStart) return false
    
    return true
  })
  
  // Calculate employee deduction amounts
  const employeeDeductionAmounts = {}
  activeDeductions.forEach(ded => {
    try {
      const amount = calculateEmployeeDeduction(ded, semiMonthlyBasic, grossPay)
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
  taxDistDeduction = Math.round(taxDistDeduction * 100) / 100
  
  // Total deductions
  const deductions = {
    tax: Math.round(tax * 100) / 100,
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
    cost_center_id: employee.cost_center_id || null,
    computation_details: {
      employment_type: employee.employee_type || 'Permanent',
      total_late_minutes: totalLateMinutes,
      total_undertime_minutes: totalUndertimeMinutes,
      lwop_days: lwopDays,
      absent_days: absentDays,
      working_days_present: attendanceRecords.filter(r => r.status === 'Present' || r.status === 'Late').length,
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

/**
 * Get all working days (Mon–Fri, excluding holidays) in a date range.
 * Returns an array of YYYY-MM-DD strings.
 */
function getWorkingDays(periodStart, periodEnd, holidayMap = {}) {
  const days = []
  const cur = new Date(periodStart)
  const end = new Date(periodEnd)
  while (cur <= end) {
    const dow = cur.getDay()
    const dateStr = cur.toISOString().split('T')[0]
    if (dow !== 0 && dow !== 6 && !holidayMap[dateStr]) {
      days.push(dateStr)
    }
    cur.setDate(cur.getDate() + 1)
  }
  return days
}

/**
 * Generate payroll for all active employees for a given period
 * 
 * @param {Array} employees - Array of employee objects
 * @param {Array} allAttendance - Array of all attendance records
 * @param {Array} allLeaves - Array of all leave records
 * @param {string} periodStart - Start date of payroll period (YYYY-MM-DD)
 * @param {string} periodEnd - End date of payroll period (YYYY-MM-DD)
 * @param {Array} allEmployeeDeductions - Array of all employee-specific deductions (defaults to empty array)
 * @param {Array} allTaxDistributions - Array of all tax distributions (defaults to empty array)
 * @param {Object} shiftsByEmpId - Map of emp_id → shift template { time_in, time_out, break_duration, shift_name } (defaults to empty object)
 * @param {Object} holidayMap - Map of date string (YYYY-MM-DD) → { holiday_type, holiday_name } (defaults to empty object)
 * @returns {Array} Array of payroll records for all active employees
 */
export function generateBatchPayroll(employees, allAttendance, allLeaves, periodStart, periodEnd, allEmployeeDeductions = [], allTaxDistributions = [], shiftsByEmpId = {}, holidayMap = {}, allOvertimeRecords = [], allEmployeeEarnings = [], earningTypes = []) {
  const payrollRecords = []
  
  employees.filter(emp => emp.status === 'Active').forEach(employee => {
    const empAttendance = allAttendance.filter(att => 
      att.emp_id === employee.emp_id &&
      att.date >= periodStart &&
      att.date <= periodEnd
    )

    const workingDays = getWorkingDays(periodStart, periodEnd, holidayMap)
    const recordedDates = new Set(empAttendance.map(a => a.date))
    const fullAttendance = [...empAttendance]
    workingDays.forEach(date => {
      if (!recordedDates.has(date)) {
        fullAttendance.push({
          emp_id: employee.emp_id,
          date,
          time_in: null,
          time_out: null,
          status: 'Absent',
          source: 'System (no record)',
        })
      }
    })
    
    const empLeaves = allLeaves.filter(leave =>
      leave.emp_id === employee.emp_id &&
      leave.status === 'Approved' &&
      leave.start_date <= periodEnd &&
      leave.end_date >= periodStart
    )
    
    const empDeductions = allEmployeeDeductions.filter(ded => ded.emp_id === employee.emp_id)
    const empTaxDist = allTaxDistributions.filter(td => td.emp_id === employee.emp_id)
    const empShift = shiftsByEmpId[employee.emp_id] || null

    // Filter approved 'Pay' overtime for this employee within the period
    const empOvertime = allOvertimeRecords.filter(ot =>
      ot.emp_id === employee.emp_id &&
      ot.status === 'Approved' &&
      ot.compensation_type === 'Pay'
    )
    
    // Build earnings for this employee:
    // - defaults: rice + transportation from earningTypes (if active and applicable, non-casual)
    // - overrides/additions: assigned employee earnings (already joined with type metadata)
    const assigned = (allEmployeeEarnings || []).filter(er => er.emp_id === employee.emp_id)
    const assignedCodes = new Set(assigned.map(a => a.earning_code).filter(Boolean))

    const defaults = (earningTypes || [])
      .filter(t =>
        t &&
        t.is_active &&
        (t.earning_code === 'rice' || t.earning_code === 'transportation') &&
        employee.employee_type !== 'Casual' &&
        (t.applies_to === 'ALL' || t.applies_to === employee.employee_type) &&
        !assignedCodes.has(t.earning_code)
      )
      .map(t => ({
        // shape compatible with computePayroll earnings processing
        id: `default_${t.id}`,
        emp_id: employee.emp_id,
        earning_type_id: t.id,
        earning_code: t.earning_code,
        name: t.name,
        calculation_method: t.calculation_method,
        rate: t.rate,
        fixed_amount: t.fixed_amount,
        applies_to: t.applies_to,
        is_taxable: t.is_taxable,
        custom_amount: null,
        start_date: periodStart,
        end_date: null,
        status: 'Active',
        is_recurring: true,
      }))

    const empEarnings = [...defaults, ...assigned]

    const payroll = computePayroll(employee, fullAttendance, empLeaves, periodStart, periodEnd, empDeductions, empTaxDist, empShift, holidayMap, empOvertime, empEarnings)
    
    const periodCode = periodStart.substring(0, 7)
    const cutoff = parseInt(periodStart.split('-')[2]) <= 15 ? 'A' : 'B'
    const payrollId = `PAY-${periodCode}-${cutoff}-${employee.emp_id.split('-').pop()}`
    
    payrollRecords.push({
      payroll_id: payrollId,
      emp_id: employee.emp_id,
      cost_center_id: payroll.cost_center_id,
      period_start: periodStart,
      period_end: periodEnd,
      basic_pay: payroll.basic_pay,
      allowances: payroll.allowances,
      holiday_pay: payroll.holiday_pay,
      overtime_pay: payroll.overtime_pay,
      deductions: payroll.deductions,
      gross_pay: payroll.gross_pay,
      net_pay: payroll.net_pay,
      computation_details: payroll.computation_details,
      status: 'Draft',
      generated_date: new Date().toISOString().split('T')[0],
      generated_by: 'System'
    })
  })
  
  return payrollRecords
}
