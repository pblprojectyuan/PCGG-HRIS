import { expect, test } from 'vitest'
import { buildAnalyticsDemoAttendance, buildAnalyticsDemoEmployees } from './analytics-demo'
import { buildRetirementForecast } from './retirement-forecast'
import { departmentAgeDistribution, workforceEmploymentCounts } from './workforce-distribution'
import { summarizeAttendanceMonth } from './attendance-analytics'

test('deterministic fictional workforce populates every analytics chart and all forecast years', () => {
  const today = new Date(2026, 10, 11)
  const employees = buildAnalyticsDemoEmployees(today)
  expect(employees).toEqual(buildAnalyticsDemoEmployees(today))
  expect(employees).toHaveLength(60)
  expect(new Set(employees.map(row => row.emp_id)).size).toBe(60)
  expect(employees.every(row => row.emp_id.startsWith('PREVIEW-'))).toBe(true)
  expect(new Set(employees.map(row => row.department)).size).toBe(4)
  expect(Object.keys(workforceEmploymentCounts(employees))).toHaveLength(4)
  expect(departmentAgeDistribution(employees, today).included).toBe(60)
  expect(buildRetirementForecast(employees, { today }).byYear.map(row => row.count)).toEqual([2, 6, 5, 2, 3])
  expect(new Set(employees.map(row => row.pds.sex)).size).toBe(2)
  expect(employees.some(row => !row.plantilla_id)).toBe(true)
})

test('demo attendance varies each working day without touching or mutating input employees', () => {
  const employees = buildAnalyticsDemoEmployees(new Date(2026, 10, 11))
  const before = JSON.stringify(employees)
  const records = buildAnalyticsDemoAttendance(employees, '2026-11', '2026-11-11')
  expect(records).toEqual(buildAnalyticsDemoAttendance(employees, '2026-11', '2026-11-11'))
  const summary = summarizeAttendanceMonth(records, '2026-11')
  expect(summary.recordedDays).toBe(8)
  expect(records.every(record => record.date <= '2026-11-11')).toBe(true)
  expect(records.some(record => record.date === '2026-11-11')).toBe(true)
  expect(summary.excluded).toBe(0)
  expect(summary.days.filter(day => day.recorded).every(day => day.attendees + day.absentees === 60)).toBe(true)
  expect(new Set(summary.days.filter(day => day.recorded).map(day => day.attendees)).size).toBeGreaterThan(5)
  expect(JSON.stringify(employees)).toBe(before)
})

test('demo attendance preserves past months and leaves future months empty', () => {
  const employees = buildAnalyticsDemoEmployees(new Date(2026, 10, 11))
  const past = buildAnalyticsDemoAttendance(employees, '2026-10', '2026-11-11')
  expect(summarizeAttendanceMonth(past, '2026-10').recordedDays).toBe(22)
  expect(buildAnalyticsDemoAttendance(employees, '2026-12', '2026-11-11')).toEqual([])
})
