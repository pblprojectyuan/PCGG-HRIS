import { describe, expect, test } from 'vitest'
import {
  appliesToEmployee,
  categoryLabel,
  exceedsMaximum,
  frequencyLabel,
  maximumText,
} from './deduction-catalog'

describe('deduction catalog helpers', () => {
  test('labels categories and frequencies, defaulting unknown values', () => {
    expect(categoryLabel('LOAN')).toBe('Loans')
    expect(categoryLabel('mystery')).toBe('Other')
    expect(frequencyLabel('ONE_TIME')).toBe('One-time')
    expect(frequencyLabel(undefined)).toBe('Every payroll period')
  })

  test('describes the maximum as an amount, a note, or both', () => {
    expect(maximumText({ max_amount: '20000.00' })).toBe('₱20,000')
    expect(maximumText({ max_amount: null, max_note: 'Depends on net take home pay' })).toBe('Depends on net take home pay')
    expect(maximumText({ max_amount: 10000, max_note: '90% of savings' })).toBe('₱10,000 · 90% of savings')
    expect(maximumText({})).toBe('—')
  })

  test('flags a loan above its numeric maximum but never when none is set', () => {
    expect(exceedsMaximum({ max_amount: '20000.00' }, '20001')).toBe(true)
    expect(exceedsMaximum({ max_amount: '20000.00' }, 20000)).toBe(false)
    expect(exceedsMaximum({ max_amount: null }, 999999999)).toBe(false)
    expect(exceedsMaximum({ max_amount: 20000 }, '')).toBe(false)
  })

  test('scopes types to an employment type but allows ALL and legacy values', () => {
    const sss = { applies_to: 'Contract of Service' }
    expect(appliesToEmployee(sss, { employee_type: 'Contract of Service' })).toBe(true)
    expect(appliesToEmployee(sss, { employee_type: 'Permanent' })).toBe(false)
    expect(appliesToEmployee({ applies_to: 'ALL' }, { employee_type: 'Permanent' })).toBe(true)
    expect(appliesToEmployee({ applies_to: 'INDIVIDUAL' }, { employee_type: 'Permanent' })).toBe(true)
  })
})
