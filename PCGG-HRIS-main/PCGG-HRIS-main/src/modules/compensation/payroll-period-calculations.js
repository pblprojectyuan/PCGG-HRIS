import { analyzeAttendance } from './attendance-analysis'
import {
  calculateLateDeduction,
  calculateUndertimeDeduction,
  calculateLWOPDeduction,
  calculateHolidayPay,
} from './pay-components'
import { isAttendedStatus } from '../attendance/attendance-presence'

export function calculateAttendanceSummary(monthlySalary, attendanceRecords, shift, holidayMap) {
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
    if (isAttendedStatus(record.status)) {
      const holiday = holidayMap[record.date]
      if (holiday) {
        holidayDaysWorked.push({ holiday_type: holiday.holiday_type, holiday_name: holiday.holiday_name, date: record.date })
      }
    }
  })

  return {
    totalLateMinutes,
    totalUndertimeMinutes,
    absentDays,
    holidayDaysWorked,
    holidayPayPremium: calculateHolidayPay(monthlySalary, holidayDaysWorked),
  }
}

export function calculateLWOPDays(attendanceRecords, leaveRecords, periodStart, periodEnd) {
  // Calculate LWOP from leave records
  let lwopDays = 0

  // Build sets of dates covered by approved leave so absent attendance records
  // on those dates are not double-counted as LWOP.
  // - approvedWithPayDates:    dates covered by the "with pay" portion → not LWOP
  // - approvedWithoutPayDates: dates covered by the "without pay" (LWOP) portion
  //                            → already counted via hr_action, skip in attendance loop
  const approvedWithPayDates = new Set()
  const approvedWithoutPayDates = new Set()

  leaveRecords.forEach(leave => {
    if (leave.status !== 'Approved' || !leave.hr_action) return

    // HRIS leave names its exact with/without-pay working dates (holidays
    // already excluded), so only dates inside this period count.
    const { with_pay_dates: withPayList, without_pay_dates: withoutPayList } = leave.hr_action
    if (Array.isArray(withPayList) || Array.isArray(withoutPayList)) {
      const inPeriod = date => date >= periodStart && date <= periodEnd
      ;(withPayList || []).filter(inPeriod).forEach(date => approvedWithPayDates.add(date))
      ;(withoutPayList || []).filter(inPeriod).forEach(date => {
        if (!approvedWithoutPayDates.has(date)) lwopDays++
        approvedWithoutPayDates.add(date)
      })
      return
    }

    const lwopFromHR = parseFloat(leave.hr_action.approved_days_without_pay) || 0
    const paidDays = parseFloat(leave.hr_action.approved_days_with_pay) || 0

    // Add the explicit LWOP days recorded by HR
    lwopDays += lwopFromHR

    if ((paidDays > 0 || lwopFromHR > 0) && leave.start_date && leave.end_date) {
      // Walk through each working day in the leave range and mark it as covered.
      // We mark the first `paidDays` working days as "with pay" and the rest as
      // "without pay" so the attendance loop doesn't double-count either bucket.
      const start = new Date(leave.start_date)
      const end = new Date(leave.end_date)
      let paidCount = 0
      let lwopCount = 0

      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const dow = d.getDay()
        if (dow === 0 || dow === 6) continue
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

  return lwopDays
}

export function calculateAttendanceDeductions(monthlySalary, totalLateMinutes, totalUndertimeMinutes, lwopDays) {
  return {
    lateDeduction: calculateLateDeduction(monthlySalary, totalLateMinutes),
    undertimeDeduction: calculateUndertimeDeduction(monthlySalary, totalUndertimeMinutes),
    lwopDeduction: calculateLWOPDeduction(monthlySalary, lwopDays),
  }
}

export function calculateOvertimePay(monthlySalary, overtimeRecords, periodStart, periodEnd) {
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
    const hours = Number(ot.actual_hours)
    if (!Number.isFinite(hours) || hours <= 0) return
    overtimeHoursTotal += hours
    overtimePayTotal += hourlyRate * hours
  })

  overtimePayTotal = Math.round(overtimePayTotal * 100) / 100
  return { overtimePayTotal, overtimeHoursTotal }
}
