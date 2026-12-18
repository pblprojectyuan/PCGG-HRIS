import { analyzeAttendance } from '../compensation/attendance-analysis'

// Standard remarks (see attendance_statuses). Any other status stored on an
// attendance row (e.g. one HR added) is shown as it is.
export const REMARK_PRESENT = 'Present'
export const REMARK_ABSENT = 'Absent'
export const REMARK_WFH = 'Work From Home'
export const REMARK_LEAVE = 'Leave'
export const REMARK_OB = 'Official Business'

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WORKDAY_MINUTES = 480
const DEFAULT_BREAK_MINUTES = 60

function toMinutes(time) {
  if (!time) return null
  const [hours, minutes] = String(time).split(':').map(Number)
  return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 60 + minutes : null
}

/**
 * Converts minutes into a fraction of a working day (8 hours = 1.000) the way the
 * Civil Service Commission's conversion table does: minutes / 480, rounded to three
 * decimals with halves going to the even digit (6 min = 0.012, 30 min = 0.062,
 * 60 min = 0.125). Integer arithmetic only, so no floating point drift.
 */
export function minutesToDayFraction(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0))
  const scaled = total * 25 // thousandths of a day, times 12
  let thousandths = Math.floor(scaled / 12)
  const remainder = scaled % 12
  if (remainder * 2 > 12 || (remainder * 2 === 12 && thousandths % 2 === 1)) thousandths += 1
  return thousandths / 1000
}

export function formatFraction(value) {
  return Number(value || 0).toFixed(3)
}

export function formatHHMM(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export function formatClock(time) {
  const minutes = toMinutes(time)
  if (minutes == null) return ''
  const hour24 = Math.floor(minutes / 60)
  const suffix = hour24 >= 12 ? 'pm' : 'am'
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
  return `${hour12}:${String(minutes % 60).padStart(2, '0')} ${suffix}`
}

export function dayLabel(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number)
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return `${String(day).padStart(2, '0')}-${MONTH_ABBR[month - 1]}(${DAY_NAMES[dow]})`
}

function dayOfWeek(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

function lastDayOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** period: '1' (1st–15th), '2' (16th–end of month) or 'all'. */
export function periodBounds(month, period = 'all') {
  const [year, mon] = month.split('-').map(Number)
  const last = lastDayOfMonth(year, mon)
  const pad = value => String(value).padStart(2, '0')
  const first = period === '2' ? 16 : 1
  const end = period === '1' ? 15 : last
  return { start: `${month}-${pad(first)}`, end: `${month}-${pad(end)}` }
}

export function datesBetween(start, end) {
  const dates = []
  const [year, month, day] = start.split('-').map(Number)
  const cursor = new Date(Date.UTC(year, month - 1, day))
  const stop = new Date(`${end}T00:00:00Z`)
  while (cursor <= stop) {
    dates.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return dates
}

/** Dates covered by approved leave. Uses the working days HR recorded when approving. */
export function approvedLeaveDates(leaves = []) {
  const dates = new Set()
  for (const leave of leaves) {
    if (leave.status !== 'Approved') continue
    if (Array.isArray(leave.working_dates) && leave.working_dates.length) {
      leave.working_dates.forEach(date => dates.add(String(date).slice(0, 10)))
    } else if (leave.start_date && leave.end_date) {
      datesBetween(String(leave.start_date).slice(0, 10), String(leave.end_date).slice(0, 10))
        .filter(date => ![0, 6].includes(dayOfWeek(date)))
        .forEach(date => dates.add(date))
    }
  }
  return dates
}

export function approvedOvertimeHours(overtime = []) {
  const hours = {}
  for (const request of overtime) {
    const hoursWorked = Number(request.actual_hours)
    if (request.status !== 'Approved' || !(hoursWorked > 0)) continue
    const date = String(request.overtime_date || '').slice(0, 10)
    if (date) hours[date] = (hours[date] || 0) + hoursWorked
  }
  return hours
}

function remarkFor({ record, working, onLeave, future }) {
  if (record) {
    const status = record.status
    if (status === 'Present' || status === 'Late' || !status) {
      if (!record.time_in && !status) return working && !future ? REMARK_ABSENT : ''
      return String(record.source || '').startsWith('Web WFH') ? REMARK_WFH : REMARK_PRESENT
    }
    if (status === 'Absent') {
      if (onLeave) return REMARK_LEAVE
      return working ? REMARK_ABSENT : ''
    }
    return status
  }
  if (onLeave) return REMARK_LEAVE
  if (!working || future) return ''
  return REMARK_ABSENT
}

/**
 * Builds the DTR sheet for one employee and period.
 * Late/undertime minutes use the same rules payroll uses (analyzeAttendance).
 */
export function buildDtr({ start, end, records = [], shift = null, holidays = {}, leaveDates = new Set(), overtimeHours = {}, today }) {
  const breakMinutes = Number(shift?.break_duration ?? DEFAULT_BREAK_MINUTES)
  const byDate = new Map()
  for (const record of records) {
    const existing = byDate.get(record.date)
    if (!existing || (!existing.time_in && record.time_in)) byDate.set(record.date, record)
  }

  const rows = datesBetween(start, end).map(date => {
    const record = byDate.get(date) || null
    const restDay = [0, 6].includes(dayOfWeek(date))
    const holiday = holidays[date] || null
    const working = !restDay && !holiday
    const onLeave = leaveDates.has(date)
    const future = Boolean(today) && date > today

    const hasPunch = Boolean(record && (record.time_in || record.time_out))
    const counts = hasPunch && record.status !== 'Absent'
    let lateMinutes = 0
    let undertimeMinutes = 0
    let workedMinutes = 0
    if (counts) {
      try {
        ;({ lateMinutes, undertimeMinutes } = analyzeAttendance(record, shift))
      } catch {
        // A published simulation without confirmed minutes is incomplete data: show no figures.
      }
      const timeIn = toMinutes(record.time_in)
      const timeOut = toMinutes(record.time_out)
      if (record.is_simulated && record.simulation_minutes != null) {
        workedMinutes = Math.max(0, Number(record.simulation_minutes) || 0)
      } else if (timeIn != null && timeOut != null) {
        workedMinutes = Math.max(0, timeOut - timeIn - breakMinutes)
      }
    }

    const overtime = overtimeHours[date] || 0
    return {
      date,
      label: dayLabel(date),
      timeIn: record?.time_in ? formatClock(record.time_in) : '',
      timeOut: record?.time_out ? formatClock(record.time_out) : '',
      workedMinutes,
      lateMinutes,
      lateFraction: minutesToDayFraction(lateMinutes),
      undertimeMinutes,
      undertimeFraction: minutesToDayFraction(undertimeMinutes),
      overtimeHours: overtime,
      remarks: remarkFor({ record, working, onLeave, future }),
    }
  })

  const sum = key => rows.reduce((total, row) => total + row[key], 0)
  const lateMinutes = sum('lateMinutes')
  const undertimeMinutes = sum('undertimeMinutes')
  const totals = {
    workedMinutes: sum('workedMinutes'),
    lateMinutes,
    lateFraction: minutesToDayFraction(lateMinutes),
    undertimeMinutes,
    undertimeFraction: minutesToDayFraction(undertimeMinutes),
    overtimeHours: sum('overtimeHours'),
  }
  return { rows, totals }
}

export { WORKDAY_MINUTES }
