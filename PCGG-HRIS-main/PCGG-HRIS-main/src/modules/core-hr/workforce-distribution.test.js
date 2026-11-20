import { expect, test } from 'vitest'
import { ageSummaryWavePoints, departmentAgeDistribution, distributionStatistics, totalWavePoints, workforceDepartmentCounts, workforceEmploymentCounts } from './workforce-distribution'

test('computes the mean and median of category counts and modal category', () => {
  expect(distributionStatistics({ Permanent: 10, Casual: 2, Contractual: 3 }))
    .toEqual({ mean: 5, median: 3, modes: ['Permanent'] })
  expect(distributionStatistics({ A: 1, B: 3, C: 7, D: 9 }))
    .toEqual({ mean: 5, median: 5, modes: ['D'] })
})

test('horizontal age waves place summary markers at exact X ages and rise around the median', () => {
  const points = ageSummaryWavePoints(35.5, [20, 40], 15, 50)
  expect(points.filter(point => point.statistic).map(point => [point.x, point.statistic]))
    .toEqual([[20, 'Mode'], [35.5, 'Median'], [40, 'Mode']])
  expect(points.find(point => point.x === 35.5).y).toBe(1)
  expect(points[0].y).toBeLessThan(.01)
  expect(points.at(-1).y).toBeLessThan(.02)
  expect(points.every((point, index) => !index || point.x > points[index - 1].x)).toBe(true)
  expect(ageSummaryWavePoints(30, [30], 20, 40).find(point => point.x === 30).statistic).toBe('Median / Mode')
  expect(ageSummaryWavePoints(30, [], 20, 40).filter(point => point.statistic)).toHaveLength(1)
  expect(ageSummaryWavePoints(null, [], 20, 40)).toEqual([])
})

test('reports all tied modal categories and empty distributions without NaN', () => {
  expect(distributionStatistics({ A: 2, B: 2 }).modes).toEqual(['A', 'B'])
  expect(distributionStatistics({})).toEqual({ mean: 0, median: 0, modes: [] })
})

test('counts exact ages per department, includes zeros and respects birthdays', () => {
  const person = (department, birth) => ({ status: 'Active', department, pds: { date_of_birth: birth } })
  const result = departmentAgeDistribution([
    person('Legal', '1996-11-11'), person('Legal', '1996-11-11'),
    person('Finance', '1996-11-12'), person('Finance', '1994-11-11'),
    { ...person('Legal', '1996-11-11'), status: 'Inactive' },
  ], new Date(2026, 10, 11))
  expect(result.included).toBe(4)
  expect(result.excluded).toBe(0)
  expect(result.series[0]).toMatchObject({ department: 'Finance', points: [
    { x: 1, y: 29 }, { x: 0, y: 30 }, { x: 0, y: 31 }, { x: 1, y: 32 },
  ] })
  expect(result.series[1].points.find(point => point.y === 30).x).toBe(2)
})

test('excludes impossible, missing, future and implausible birth dates without hiding unassigned employees', () => {
  const employees = ['2025-02-29', '', '2027-01-01', '1800-01-01', '2000-02-29']
    .map(birth => ({ status: 'Active', pds: { date_of_birth: birth } }))
  const result = departmentAgeDistribution(employees, new Date(2026, 10, 11))
  expect(result.excluded).toBe(4)
  expect(result.series).toMatchObject([{ department: 'No department', points: [{ x: 1, y: 26 }] }])
  expect(departmentAgeDistribution([], new Date(2026, 10, 11))).toEqual({ series: [], included: 0, excluded: 0 })
})

test('age waves summarize median and mode without exposing employee-specific points', () => {
  const result = departmentAgeDistribution([
    { emp_id: 'B', first_name: 'Ben', status: 'Active', department: 'Legal', pds: { date_of_birth: '1990-01-01' } },
    { emp_id: 'C', first_name: 'Cara', status: 'Active', department: 'Legal', pds: { date_of_birth: '2000-01-01' } },
    { emp_id: 'A', first_name: 'Ana', status: 'Active', department: 'Legal', pds: { date_of_birth: '2000-01-01' } },
  ], new Date(2026, 10, 11))
  expect(result.series[0]).toMatchObject({ count: 3, median: 26, modes: [26] })
  expect(result.series[0].summaryPoints).toEqual([
    { x: 0, y: 26, statistic: 'Median' },
    { x: 4, y: 26, statistic: 'Mode' },
    { x: 8, y: 26, statistic: 'Median' },
  ])
  expect(result.series[0]).not.toHaveProperty('employeePoints')
})

test('uses weighted median, retains every tied mode and has no mode when all ages are unique', () => {
  const person = (department, age) => ({ status: 'Active', department, pds: { date_of_birth: `${2026 - age}-01-01` } })
  const result = departmentAgeDistribution([
    ...[20, 20, 40, 40].map(age => person('Tied', age)),
    ...[20, 30, 40, 41].map(age => person('Unique', age)),
    person('Single', 25),
    { status: 'Active', department: 'Missing' },
  ], new Date(2026, 10, 11))
  const tied = result.series.find(item => item.department === 'Tied')
  expect(tied).toMatchObject({ count: 4, median: 30, modes: [20, 40] })
  expect(tied.summaryPoints.map(point => point.y)).toEqual([30, 20, 40, 30])
  expect(result.series.find(item => item.department === 'Unique')).toMatchObject({ median: 35, modes: [] })
  expect(result.series.find(item => item.department === 'Single')).toMatchObject({ median: 25, modes: [] })
  expect(result.series.find(item => item.department === 'Missing')).toMatchObject({ count: 0, median: null, modes: [], summaryPoints: [] })
  const weighted = departmentAgeDistribution([20, 20, 20, 60].map(age => person('Weighted', age)), new Date(2026, 10, 11))
  expect(weighted.series[0]).toMatchObject({ median: 20, modes: [20] })
})

test('decorative waves preserve exact peak totals without adding values above the total', () => {
  for (const total of [0, 1, 25, 1000]) {
    for (let index = 0; index < 12; index++) {
      const points = totalWavePoints(total, index)
      expect(points).toHaveLength(9)
      expect(points[0].y).toBe(0)
      expect(points[8].y).toBe(0)
      expect(Math.max(...points.map(point => point.y))).toBe(total)
      expect(points.every(point => point.y >= 0 && point.y <= total)).toBe(true)
    }
  }
})

test('department headcounts include missing dates and unassigned active staff, but not inactive staff', () => {
  expect({ ...workforceDepartmentCounts([
    { department: 'Legal', status: 'Active' }, { department: 'Legal', status: 'Active' },
    { status: 'Active' }, { department: 'Legal', status: 'Inactive' },
  ]) }).toEqual({ Legal: 2, 'No department': 1 })
})

test('employment department filter counts only that department and retains existing Permanent fallback', () => {
  const employees = [
    { status: 'Active', department: 'Legal', employee_type: 'Casual' },
    { status: 'Active', department: 'Legal' },
    { status: 'Inactive', department: 'Legal', employee_type: 'Casual' },
    { status: 'Active', department: 'Finance', employee_type: 'Permanent' },
    { status: 'Active', employee_type: 'Co-Terminus' },
  ]
  expect({ ...workforceEmploymentCounts(employees, 'Legal') }).toEqual({ Casual: 1, Permanent: 1 })
  expect({ ...workforceEmploymentCounts(employees, 'No department') }).toEqual({ 'Co-Terminus': 1 })
  expect({ ...workforceEmploymentCounts(employees) }).toEqual({ Casual: 1, Permanent: 2, 'Co-Terminus': 1 })
  expect({ ...workforceEmploymentCounts(employees, 'Empty') }).toEqual({})
})
