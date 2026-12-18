import { expect, test } from 'vitest'
import { attendanceMonthDays, attendanceRangeMonths, philippineToday, shiftAttendanceDate, summarizeAttendanceMonth, summarizeAttendanceRange } from './attendance-analytics'

const row = (date, emp_id, status) => ({ date, emp_id, status })

test('calendar covers all days including leap February without timezone shifts', () => {
  expect(attendanceMonthDays('2028-02')).toHaveLength(29)
  expect(attendanceMonthDays('2026-02')).toHaveLength(28)
  expect(attendanceMonthDays('2026-11')[0]).toMatchObject({ date: '2026-11-01', weekday: 0, weekend: true })
  expect(() => attendanceMonthDays('2026-13')).toThrow(RangeError)
  expect(() => attendanceMonthDays('')).toThrow(RangeError)
})

test('Philippine dates cross UTC midnight correctly and relative presets preserve leap days', () => {
  expect(philippineToday(new Date('2026-11-10T16:30:00Z'))).toBe('2026-11-11')
  expect(philippineToday(new Date('2026-11-10T15:59:00Z'))).toBe('2026-11-10')
  expect(shiftAttendanceDate('2028-03-01', -1)).toBe('2028-02-29')
  expect(attendanceRangeMonths('2026-10-25', '2026-11-05')).toEqual(['2026-10', '2026-11'])
  expect(attendanceRangeMonths('2028-01-01', '2028-12-31')).toHaveLength(12)
  expect(() => attendanceRangeMonths('2026-11-31', '2026-12-01')).toThrow(RangeError)
  expect(() => attendanceRangeMonths('2026-01-01', '2027-01-02')).toThrow(/366 days/)
  const result = summarizeAttendanceRange([
    row('2026-10-30', 'A', 'Present'), row('2026-11-02', 'A', 'Absent'),
  ], '2026-10-30', '2026-11-02')
  expect(result).toMatchObject({ recordedDays: 2, averageAttendees: .5, averageAbsentees: .5 })
  expect(result.days.filter(day => day.inRange)).toHaveLength(4)
})

test('averages unique employees over recorded weekdays, includes Late, never invents absences', () => {
  const result = summarizeAttendanceMonth([
    row('2026-11-02', 'A', 'Absent'),
    row('2026-11-02', 'A', 'Present'),
    row('2026-11-02', 'A', 'Absent'),
    row('2026-11-02', 'B', 'Late'),
    row('2026-11-02', 'C', 'Absent'),
    row('2026-11-03', 'C', 'Absent'),
    row('2026-11-07', 'A', 'Present'),
  ], '2026-11')
  expect(result).toMatchObject({ recordedDays: 2, averageAttendees: 1, averageAbsentees: 1, excluded: 0 })
  expect(result.days[1]).toMatchObject({ attendees: 2, absentees: 1, recorded: true })
  expect(result.days[2]).toMatchObject({ attendees: 0, absentees: 1, recorded: true })
  expect(result.days[3]).toMatchObject({ attendees: 0, absentees: 0, recorded: false })
  expect(result.days[6]).toMatchObject({ weekend: true, attendees: 1, recorded: true })
})

test('Work From Home counts as attended, like Present', () => {
  const result = summarizeAttendanceMonth([
    row('2026-11-02', 'A', 'Work From Home'),
    row('2026-11-02', 'B', 'Absent'),
  ], '2026-11')
  expect(result.days[1]).toMatchObject({ attendees: 1, absentees: 1, recorded: true })
  expect(result.excluded).toBe(0)
})

test('empty months have no averages; invalid and unrelated records are explicitly counted', () => {
  const result = summarizeAttendanceMonth([
    row('2026-11-31', 'A', 'Present'),
    row('2026-10-01', 'B', 'Present'),
    row('2026-11-02', '', 'Absent'),
    row('2026-11-02', 'C', 'On Leave'),
  ], '2026-11')
  expect(result).toMatchObject({ recordedDays: 0, averageAttendees: null, averageAbsentees: null, excluded: 4 })
})

test('half-month and custom periods include endpoints and average only their recorded weekdays', () => {
  const records = [
    row('2026-11-02', 'A', 'Present'),
    row('2026-11-16', 'A', 'Absent'),
    row('2026-11-30', 'A', 'Present'),
    row('2026-11-30', 'B', 'Late'),
  ]
  expect(summarizeAttendanceMonth(records, '2026-11', '2026-11-01', '2026-11-15'))
    .toMatchObject({ recordedDays: 1, averageAttendees: 1, averageAbsentees: 0 })
  expect(summarizeAttendanceMonth(records, '2026-11', '2026-11-16', '2026-11-30'))
    .toMatchObject({ recordedDays: 2, averageAttendees: 1, averageAbsentees: .5 })
  const single = summarizeAttendanceMonth(records, '2026-11', '2026-11-30', '2026-11-30')
  expect(single).toMatchObject({ recordedDays: 1, averageAttendees: 2, averageAbsentees: 0 })
  expect(single.days.filter(day => day.inRange)).toHaveLength(1)
  expect(() => summarizeAttendanceMonth(records, '2026-11', '2026-11-16', '2026-11-15')).toThrow(RangeError)
  expect(() => summarizeAttendanceMonth(records, '2026-11', '2026-10-31', '2026-11-15')).toThrow(RangeError)
})
