import { isAttendedStatus } from '../attendance/attendance-presence'
export function attendanceMonthDays(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new RangeError('Invalid attendance month')
  const first = new Date(`${month}-01T00:00:00Z`)
  if (!Number.isFinite(first.getTime())) throw new RangeError('Invalid attendance month')
  const days = []
  for (let day = 1; day <= 31; day++) {
    const date = new Date(first)
    date.setUTCDate(day)
    if (date.getUTCMonth() !== first.getUTCMonth()) break
    days.push({
      date: `${month}-${String(day).padStart(2, '0')}`, day,
      weekday: date.getUTCDay(), weekend: [0, 6].includes(date.getUTCDay()),
    })
  }
  return days
}

export function philippineToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const value = type => parts.find(part => part.type === type).value
  return `${value('year')}-${value('month')}-${value('day')}`
}

export function shiftAttendanceDate(date, days) {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

export function attendanceRangeMonths(from, to) {
  const valid = date => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    attendanceMonthDays(date.slice(0, 7)).some(day => day.date === date)
  if (!valid(from) || !valid(to) || from > to) throw new RangeError('Choose valid dates with the start on or before the end.')
  if ((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000 >= 366) {
    throw new RangeError('Select a date range of 366 days or fewer.')
  }
  const months = []
  let month = from.slice(0, 7)
  while (month <= to.slice(0, 7)) {
    months.push(month)
    month = shiftAttendanceDate(attendanceMonthDays(month).at(-1).date, 1).slice(0, 7)
  }
  return months
}

export function summarizeAttendanceMonth(records, month, from = `${month}-01`, to = attendanceMonthDays(month).at(-1).date) {
  const days = attendanceMonthDays(month)
  if (!days.some(day => day.date === from) || !days.some(day => day.date === to) || from > to) {
    throw new RangeError('Choose an ordered date range within the selected month')
  }
  return summarizeDays(records, days, from, to)
}

export function summarizeAttendanceRange(records, from, to) {
  const days = attendanceRangeMonths(from, to).flatMap(attendanceMonthDays)
  return summarizeDays(records, days, from, to)
}

function summarizeDays(records, days, from, to) {
  const byDate = new Map(days.map(day => [day.date, new Map()]))
  let excluded = 0
  for (const record of records) {
    const date = String(record.date || '').slice(0, 10)
    const daily = byDate.get(date)
    if (!daily || !record.emp_id || !(isAttendedStatus(record.status) || record.status === 'Absent')) {
      excluded++
      continue
    }
    // Multiple clock records count once per employee/day; attendance overrides an absence.
    const attended = record.status !== 'Absent'
    daily.set(record.emp_id, attended || daily.get(record.emp_id) === true)
  }
  const daily = days.map(day => {
    const statuses = [...byDate.get(day.date).values()]
    return {
      ...day, inRange: day.date >= from && day.date <= to, recorded: statuses.length > 0,
      attendees: statuses.filter(Boolean).length,
      absentees: statuses.filter(attended => !attended).length,
    }
  })
  const workingDays = daily.filter(day => day.inRange && !day.weekend && day.recorded)
  return {
    days: daily, recordedDays: workingDays.length, excluded,
    averageAttendees: workingDays.length ? workingDays.reduce((sum, day) => sum + day.attendees, 0) / workingDays.length : null,
    averageAbsentees: workingDays.length ? workingDays.reduce((sum, day) => sum + day.absentees, 0) / workingDays.length : null,
  }
}
