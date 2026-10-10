import { describe, expect, test } from 'vitest'
import {
  getEmployeeName,
  formatDeductionName,
  getEmployeeDeductions,
  getPlantillaOffices,
  getQuickPayrollPeriod,
} from './payroll-display-functions'

describe('payroll display and period functions', () => {
  test('formats employee names and falls back to employee ID', () => {
    const employees = [{ emp_id: 'EMP-1', first_name: 'Ada', last_name: 'Lovelace' }]

    expect(getEmployeeName(employees, 'EMP-1')).toBe('Ada Lovelace')
    expect(getEmployeeName(employees, 'EMP-2')).toBe('EMP-2')
  })

  test('formats deduction codes and excludes standard deduction fields', () => {
    expect(formatDeductionName('employee_loan')).toBe('Employee Loan')
    expect(getEmployeeDeductions({
      tax: 100,
      sss: 50,
      employee_loan: 25,
      inactive_loan: 0,
    })).toEqual({ employee_loan: 25 })
  })

  test('builds sorted unique plantilla office options', () => {
    expect(getPlantillaOffices([
      { plantilla_id: 1, official_department_id: 2, official_department_name: 'Zeta' },
      { plantilla_id: 2, official_department_id: 1, official_department_name: 'Alpha' },
      { plantilla_id: 3, official_department_id: 2, official_department_name: 'Zeta renamed' },
      { plantilla_id: null, official_department_id: 3, official_department_name: 'Unseated' },
    ])).toEqual([
      ['1', 'Alpha'],
      ['2', 'Zeta renamed'],
    ])
  })

  test('returns the expected current and next semi-monthly periods', () => {
    const date = new Date(2026, 5, 10)

    expect(getQuickPayrollPeriod('current-a', date)).toEqual({ start: '2026-06-01', end: '2026-06-15' })
    expect(getQuickPayrollPeriod('current-b', date)).toEqual({ start: '2026-06-16', end: '2026-06-30' })
    expect(getQuickPayrollPeriod('next-a', date)).toEqual({ start: '2026-07-01', end: '2026-07-15' })
    expect(getQuickPayrollPeriod('unknown', date)).toBeUndefined()
  })
})
