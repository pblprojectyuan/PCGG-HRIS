import { describe, expect, test } from 'vitest'
import { buildRetirementForecast, formatRetirementDate } from './retirement-forecast'

const today = new Date(2026, 10, 9)
const person = (emp_id, date_of_birth, extra = {}) => ({
  emp_id, first_name: 'Demo', last_name: emp_id, status: 'Active', pds: { date_of_birth }, ...extra,
})
const forecast = employees => buildRetirementForecast(employees, { today })

describe('retirement forecast', () => {
  test('uses the exact 65th birthday rather than the calendar-year difference', () => {
    const result = forecast([
      person('TODAY', '1961-11-09'),
      person('TOMORROW', '1961-11-10'),
      person('DECEMBER', '1961-12-31'),
      person('YESTERDAY', '1961-11-08'),
    ])
    expect(result.entries.map(e => [e.emp_id, e.retirementDate, e.reached])).toEqual([
      ['YESTERDAY', '2026-11-08', true],
      ['TODAY', '2026-11-09', true],
      ['TOMORROW', '2026-11-10', false],
      ['DECEMBER', '2026-12-31', false],
    ])
    expect(result.reachedCount).toBe(2)
    expect(result.upcomingCount).toBe(2)
  })

  test('covers this calendar year through the fifth year and excludes later retirements', () => {
    const result = forecast([
      person('Y2026', '1961-12-01'),
      person('Y2027', '1962-01-01'),
      person('Y2030', '1965-12-31'),
      person('Y2031', '1966-01-01'),
      person('OPTIONAL_AGE', '1966-06-01'),
    ])
    expect(result.byYear).toEqual([
      { year: 2026, count: 1 }, { year: 2027, count: 1 }, { year: 2028, count: 0 },
      { year: 2029, count: 0 }, { year: 2030, count: 1 },
    ])
    expect(result.entries.map(e => e.emp_id)).toEqual(['Y2026', 'Y2027', 'Y2030'])
  })

  test('lists only active employees and counts missing or invalid birth dates', () => {
    const result = forecast([
      person('ACTIVE', '1962-03-04'),
      person('INACTIVE', '1962-03-04', { status: 'Inactive' }),
      person('MISSING', undefined),
      person('BLANK', ''),
      person('INVALID', '1962-02-30'),
      { emp_id: 'NOPDS', status: 'Active' },
    ])
    expect(result.entries.map(e => e.emp_id)).toEqual(['ACTIVE'])
    expect(result.missingBirthDate).toBe(4)
  })

  test('moves a 29 February birthday to 28 February in a non-leap retirement year', () => {
    const [entry] = forecast([person('LEAP', '1964-02-29')]).entries
    expect(entry.retirementDate).toBe('2029-02-28')
    expect(entry.retirementYear).toBe(2029)
  })

  test('prefers official office and plantilla title and falls back safely', () => {
    const [full, bare] = forecast([
      person('FULL', '1962-03-04', { official_department_name: 'Official Office', department: 'Detail Office', position_title: 'Title', position: 'Legacy' }),
      { emp_id: 'BARE', status: 'Active', pds: { date_of_birth: '1962-03-05' } },
    ]).entries
    expect([full.office, full.position, full.name]).toEqual(['Official Office', 'Title', 'Demo FULL'])
    expect([bare.office, bare.position, bare.name]).toEqual(['', '', 'BARE'])
  })

  test('handles an empty or missing employee list', () => {
    expect(forecast([]).entries).toEqual([])
    expect(forecast(undefined).upcomingCount).toBe(0)
  })

  test('formats the date without a timezone shift', () => {
    expect(formatRetirementDate('2026-12-31')).toContain('31')
    expect(formatRetirementDate('2026-12-31')).toContain('2026')
  })
})
