import { describe, expect, test } from 'vitest'
import {
  cutoffOf,
  filterRegisterRecords,
  registerAdjustment,
  registerNetPay,
  registerPeriodLabel,
  registerPeriodOptions,
} from './payroll-register'

const records = [
  { payroll_id: 'A', period_start: '2026-10-01', status: 'Released', net_pay: 100 },
  { payroll_id: 'B', period_start: '2026-10-16', status: 'Draft', net_pay: 200 },
  { payroll_id: 'C', period_start: '2026-09-16', status: 'Released', net_pay: 300 },
]

describe('payroll register helpers', () => {
  test('identifies the cut-off from the period start', () => {
    expect(cutoffOf({ period_start: '2026-10-01' })).toBe('A')
    expect(cutoffOf({ period_start: '2026-10-15' })).toBe('A')
    expect(cutoffOf({ period_start: '2026-10-16T00:00:00.000Z' })).toBe('B')
  })

  test('filters by month, cut-off and status together', () => {
    expect(filterRegisterRecords(records).length).toBe(3)
    expect(filterRegisterRecords(records, { period: '2026-10' }).map(r => r.payroll_id)).toEqual(['A', 'B'])
    expect(filterRegisterRecords(records, { period: '2026-10', cutoff: 'B' }).map(r => r.payroll_id)).toEqual(['B'])
    expect(filterRegisterRecords(records, { status: 'Released' }).map(r => r.payroll_id)).toEqual(['A', 'C'])
    expect(filterRegisterRecords(null)).toEqual([])
  })

  test('labels the period for the printed heading', () => {
    expect(registerPeriodLabel('', '')).toBe('All periods')
    expect(registerPeriodLabel('2026-10', '')).toBe('October 2026')
    expect(registerPeriodLabel('2026-10', 'A')).toBe('October 1–15, 2026')
    expect(registerPeriodLabel('2026-02', 'B')).toBe('February 16–28, 2026')
  })

  test('offers each month with records once, newest first', () => {
    expect(registerPeriodOptions(records)).toEqual([['2026-10', 'October 2026'], ['2026-09', 'September 2026']])
  })

  test('uses the adjusted net pay and reports the adjustment amount', () => {
    expect(registerNetPay({ net_pay: '100.00' })).toBe(100)
    expect(registerNetPay({ net_pay: 100, adjusted_net_pay: '120.5' })).toBe(120.5)
    expect(registerAdjustment({ net_pay: 100, adjusted_net_pay: '120.5' })).toBe(20.5)
    expect(registerAdjustment({ net_pay: 100 })).toBe(0)
  })
})
