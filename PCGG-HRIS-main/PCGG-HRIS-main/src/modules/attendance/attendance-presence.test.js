import { expect, test } from 'vitest'
import { isAttendedStatus, isOnTimeStatus } from './attendance-presence'

test.each([
  ['Present', true, true], ['Late', true, false], ['Work From Home', true, true],
  ['Absent', false, false], ['Official Business', false, false], ['Leave', false, false], [undefined, false, false],
])('%s attended=%s onTime=%s', (status, attended, onTime) => {
  expect(isAttendedStatus(status)).toBe(attended)
  expect(isOnTimeStatus(status)).toBe(onTime)
})
