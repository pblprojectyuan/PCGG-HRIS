export function createBatchPayrollCalculator(computePayroll) {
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
  return function generateBatchPayroll(employees, allAttendance, allLeaves, periodStart, periodEnd, allEmployeeDeductions = [], allTaxDistributions = [], shiftsByEmpId = {}, holidayMap = {}, allOvertimeRecords = [], allEmployeeEarnings = [], earningTypes = [], statutoryRules = undefined) {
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
      const payroll = computePayroll(employee, fullAttendance, empLeaves, periodStart, periodEnd, empDeductions, empTaxDist, empShift, holidayMap, empOvertime, empEarnings, statutoryRules)
      const periodCode = periodStart.substring(0, 7)
      const cutoff = parseInt(periodStart.split('-')[2]) <= 15 ? 'A' : 'B'
      const payrollId = `PAY-${periodCode}-${cutoff}-${employee.emp_id.split('-').pop()}`

      payrollRecords.push({
        payroll_id: payrollId,
        emp_id: employee.emp_id,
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
}
