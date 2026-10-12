import { describe, expect, test } from 'vitest'
import {
  calculateLateDeduction,
  calculateUndertimeDeduction,
  calculateLWOPDeduction,
  calculateHolidayPay,
  calculateEmployeeDeduction,
  calculateEmployeeEarning,
} from './pay-components'
import { calculateSSS } from '../../utils/payrollEngine'

describe('pay component calculations', () => {
  test('calculates lateness, undertime, and LWOP deductions', () => {
    expect(calculateLateDeduction(22000, 60)).toBe(125)
    expect(calculateUndertimeDeduction(22000, 30)).toBe(62.5)
    expect(calculateLWOPDeduction(22000, 1.5)).toBe(1500)
  })

  test('calculates employee-specific deduction methods and custom overrides', () => {
    expect(calculateEmployeeDeduction({ calculation_method: 'FIXED', fixed_amount: '25' }, 1000, 1200)).toBe(25)
    expect(calculateEmployeeDeduction({ calculation_method: 'PERCENTAGE_BASIC', rate: '10' }, 1000, 1200)).toBe(100)
    expect(calculateEmployeeDeduction({ calculation_method: 'PERCENTAGE_GROSS', rate: '5' }, 1000, 1200)).toBe(60)
    expect(calculateEmployeeDeduction({ calculation_method: 'FIXED', fixed_amount: 25, custom_amount: '30.126' }, 1000, 1200)).toBe(30.13)
    expect(calculateEmployeeDeduction({ calculation_method: 'FORMULA', formula: 'not evaluated' }, 1000, 1200)).toBe(0)
  })

  test('calculates employee-specific earning methods', () => {
    expect(calculateEmployeeEarning({ calculation_method: 'FIXED', fixed_amount: 25 }, 1000, 1200)).toBe(25)
    expect(calculateEmployeeEarning({ calculation_method: 'PERCENTAGE_BASIC', rate: 10 }, 1000, 1200)).toBe(100)
    expect(calculateEmployeeEarning({ calculation_method: 'PERCENTAGE_GROSS', rate: 5 }, 1000, 1200)).toBe(60)
    expect(calculateEmployeeEarning({ calculation_method: 'FIXED', fixed_amount: 25, custom_amount: '30.126' }, 1000, 1200)).toBe(30.13)
  })

  test('keeps the current no-holiday-premium policy', () => {
    expect(calculateHolidayPay(22000, 3)).toBe(0)
  })

  test('keeps the existing payrollEngine import facade compatible', () => {
    expect(calculateSSS(4250)).toBe(180)
  })
})
