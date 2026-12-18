import { describe, expect, test } from 'vitest'
import {
  approvedLeaveDates, approvedOvertimeHours, buildDtr, dayLabel, formatClock, formatFraction,
  formatHHMM, minutesToDayFraction, periodBounds,
} from './dtr-computation'

const flexi = { shift_type: 'FLEXI', time_in: '10:00', time_out: '19:00', break_duration: 60, required_hours: 8 }
const fixed = { shift_type: 'FIXED', time_in: '08:00', time_out: '17:00', break_duration: 60 }

describe('minutesToDayFraction (CSC conversion of minutes to a day)', () => {
  test.each([
    [0, 0], [1, 0.002], [2, 0.004], [3, 0.006], [4, 0.008], [5, 0.01], [6, 0.012], [7, 0.015],
    [8, 0.017], [9, 0.019], [10, 0.021], [11, 0.023], [12, 0.025], [15, 0.031], [19, 0.04],
    [20, 0.042], [30, 0.062], [31, 0.065], [45, 0.094], [59, 0.123], [60, 0.125], [120, 0.25],
    [240, 0.5], [480, 1],
  ])('%i minutes = %f', (minutes, expected) => {
    expect(minutesToDayFraction(minutes)).toBe(expected)
  })

  test('ignores negatives and junk', () => {
    expect(minutesToDayFraction(-5)).toBe(0)
    expect(minutesToDayFraction('abc')).toBe(0)
  })
})

describe('formatting', () => {
  test('HH:MM, fractions and clock times', () => {
    expect(formatHHMM(0)).toBe('00:00')
    expect(formatHHMM(485)).toBe('08:05')
    expect(formatFraction(0)).toBe('0.000')
    expect(formatFraction(0.0625)).toBe('0.063')
    expect(formatClock('08:32')).toBe('8:32 am')
    expect(formatClock('18:52:10')).toBe('6:52 pm')
    expect(formatClock('00:05')).toBe('12:05 am')
    expect(formatClock('12:00')).toBe('12:00 pm')
    expect(formatClock(null)).toBe('')
    expect(dayLabel('2026-11-16')).toBe('16-Nov(Mon)')
  })
})

describe('periods', () => {
  test('first half, second half and whole month', () => {
    expect(periodBounds('2026-11', '1')).toEqual({ start: '2026-11-01', end: '2026-11-15' })
    expect(periodBounds('2026-11', '2')).toEqual({ start: '2026-11-16', end: '2026-11-30' })
    expect(periodBounds('2026-02', 'all')).toEqual({ start: '2026-02-01', end: '2026-02-28' })
    expect(periodBounds('2028-02', '2')).toEqual({ start: '2028-02-16', end: '2028-02-29' })
  })
})

describe('leave and overtime inputs', () => {
  test('only approved leave counts, preferring recorded working dates', () => {
    const dates = approvedLeaveDates([
      { status: 'Approved', working_dates: ['2026-11-18', '2026-11-19'] },
      { status: 'Approved', start_date: '2026-11-20', end_date: '2026-11-23' },
      { status: 'Pending', start_date: '2026-11-25', end_date: '2026-11-25' },
      { status: 'Rejected', working_dates: ['2026-11-26'] },
    ])
    expect([...dates].sort()).toEqual(['2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23'])
  })

  test('only approved overtime with recorded actual hours counts', () => {
    expect(approvedOvertimeHours([
      { status: 'Approved', actual_hours: '1.50', overtime_date: '2026-11-19T00:00:00.000Z' },
      { status: 'Approved', actual_hours: 1, overtime_date: '2026-11-19' },
      { status: 'Approved', actual_hours: null, overtime_date: '2026-11-20' },
      { status: 'Pending', actual_hours: 3, overtime_date: '2026-11-21' },
    ])).toEqual({ '2026-11-19': 2.5 })
  })
})

describe('buildDtr', () => {
  const run = (overrides = {}) => buildDtr({
    start: '2026-11-16', end: '2026-11-30', shift: flexi, today: '2026-12-01', ...overrides,
  })
  const row = (dtr, date) => dtr.rows.find(item => item.date === date)

  test('flexi: no late or undertime when in before the cutoff and 8+ hours worked', () => {
    const dtr = run({ records: [{ date: '2026-11-19', time_in: '08:32', time_out: '19:08', status: 'Present' }] })
    const day = row(dtr, '2026-11-19')
    expect(day).toMatchObject({
      timeIn: '8:32 am', timeOut: '7:08 pm', lateMinutes: 0, undertimeMinutes: 0, remarks: 'Present',
    })
    expect(formatHHMM(day.workedMinutes)).toBe('09:36')
  })

  test('flexi: late after the cutoff and undertime below the required hours', () => {
    const dtr = run({ records: [{ date: '2026-11-19', time_in: '10:30', time_out: '17:30', status: 'Late' }] })
    const day = row(dtr, '2026-11-19')
    expect(day.lateMinutes).toBe(30)
    expect(day.lateFraction).toBe(0.062)
    expect(day.undertimeMinutes).toBe(120) // 6h net of 8h required
    expect(day.undertimeFraction).toBe(0.25)
    expect(day.remarks).toBe('Present') // late arrivals still read Present
  })

  test('fixed shift: grace period then late; early out is undertime', () => {
    const dtr = run({ shift: fixed, records: [{ date: '2026-11-19', time_in: '08:20', time_out: '16:30', status: 'Late' }] })
    const day = row(dtr, '2026-11-19')
    expect(day.lateMinutes).toBe(20)
    expect(day.undertimeMinutes).toBe(30)
  })

  test('approved overtime hours appear on the day and in the total', () => {
    const dtr = run({
      records: [{ date: '2026-11-19', time_in: '08:00', time_out: '20:00', status: 'Present' }],
      overtimeHours: { '2026-11-19': 2.25 },
    })
    expect(row(dtr, '2026-11-19').overtimeHours).toBe(2.25)
    expect(dtr.totals.overtimeHours).toBe(2.25)
  })

  test('working day with nothing recorded is Absent; rest days and holidays are blank', () => {
    const dtr = run({ holidays: { '2026-11-30': { holiday_name: 'Bonifacio Day' } } })
    expect(row(dtr, '2026-11-16').remarks).toBe('Absent') // Monday
    expect(row(dtr, '2026-11-21').remarks).toBe('') // Saturday
    expect(row(dtr, '2026-11-22').remarks).toBe('') // Sunday
    expect(row(dtr, '2026-11-30').remarks).toBe('') // holiday
  })

  test('future days are not marked Absent', () => {
    const dtr = run({ today: '2026-11-18' })
    expect(row(dtr, '2026-11-17').remarks).toBe('Absent')
    expect(row(dtr, '2026-11-19').remarks).toBe('')
  })

  test('approved leave reads Leave, including over an Absent row', () => {
    const dtr = run({
      leaveDates: new Set(['2026-11-17', '2026-11-18']),
      records: [{ date: '2026-11-18', status: 'Absent', time_in: null, time_out: null }],
    })
    expect(row(dtr, '2026-11-17').remarks).toBe('Leave')
    expect(row(dtr, '2026-11-18').remarks).toBe('Leave')
  })

  test('Work From Home and Official Business come from the record', () => {
    const dtr = run({
      records: [
        { date: '2026-11-20', time_in: '09:00', time_out: '18:00', status: 'Present', source: 'Web WFH (Friday)' },
        { date: '2026-11-23', time_in: '09:00', time_out: '17:00', status: 'Official Business', source: 'ZKTeco Biometrics' },
      ],
    })
    expect(row(dtr, '2026-11-20').remarks).toBe('Work From Home')
    expect(row(dtr, '2026-11-23').remarks).toBe('Official Business')
  })

  test('a custom status stored on a record is shown as it is', () => {
    const dtr = run({ records: [{ date: '2026-11-24', status: 'Training', time_in: null, time_out: null }] })
    const day = row(dtr, '2026-11-24')
    expect(day.remarks).toBe('Training')
    expect(day.lateMinutes + day.undertimeMinutes + day.workedMinutes).toBe(0)
  })

  test('an Absent record on a rest day stays blank', () => {
    const dtr = run({ records: [{ date: '2026-11-21', status: 'Absent' }] })
    expect(row(dtr, '2026-11-21').remarks).toBe('')
  })

  test('totals convert the total minutes, not the daily fractions', () => {
    const records = ['2026-11-16', '2026-11-17', '2026-11-18'].map(date => (
      { date, time_in: '10:01', time_out: '19:01', status: 'Late' }
    ))
    const dtr = run({ records })
    expect(dtr.totals.lateMinutes).toBe(3)
    expect(dtr.totals.lateFraction).toBe(minutesToDayFraction(3))
    expect(dtr.rows.filter(item => item.lateMinutes === 1).every(item => item.lateFraction === 0.002)).toBe(true)
  })

  test('simulated attendance without confirmed minutes shows no figures instead of failing', () => {
    const dtr = run({ records: [{ date: '2026-11-19', time_in: '09:00', time_out: '18:00', status: 'Present', is_simulated: true }] })
    expect(row(dtr, '2026-11-19')).toMatchObject({ lateMinutes: 0, undertimeMinutes: 0, remarks: 'Present' })
  })
})
