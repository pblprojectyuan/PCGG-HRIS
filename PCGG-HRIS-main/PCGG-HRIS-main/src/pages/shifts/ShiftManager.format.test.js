import { expect, test } from 'vitest'
import { computeShiftDuration, formatMinutes, formatShiftTime, shiftTimeRange } from './ShiftManager'

test('shift times read as 12-hour clock times', () => {
  expect(formatShiftTime('08:00')).toBe('8:00 AM')
  expect(formatShiftTime('17:30:00')).toBe('5:30 PM')
  expect(formatShiftTime('00:15')).toBe('12:15 AM')
  expect(formatShiftTime('12:00')).toBe('12:00 PM')
  expect(formatShiftTime('')).toBe('—')
})

test('durations read in hours and minutes', () => {
  expect(formatMinutes(480)).toBe('8 h')
  expect(formatMinutes(450)).toBe('7 h 30 m')
  expect(formatMinutes(null)).toBe('—')
  expect(formatMinutes(computeShiftDuration('08:00', '17:00', 60))).toBe('8 h')
})

test('fixed and flexi shifts show the right range', () => {
  expect(shiftTimeRange({ shift_type: 'FIXED', time_in: '08:00', time_out: '17:00' })).toBe('8:00 AM – 5:00 PM')
  expect(shiftTimeRange({ shift_type: 'FLEXI', flexi_window_start: '07:00', time_in: '10:00' })).toBe('In 7:00 AM – 10:00 AM')
})
