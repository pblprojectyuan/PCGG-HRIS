import { describe, expect, test } from 'vitest'
import {
  calculateGSIS,
  calculateSSS,
  calculatePhilHealth,
  calculatePagIBIG,
  calculateStatutoryDeductions,
  calculateWithholdingTax,
  isJobOrderType,
  resolveStatutoryRules,
} from './statutory-deductions'

describe('statutory payroll deductions', () => {
  test('selects SSS brackets by monthly salary', () => {
    expect(calculateSSS(4250)).toBe(180)
    expect(calculateSSS(4250.01)).toBe(202.5)
    expect(calculateSSS(30000)).toBe(900)
  })

  test('GSIS is 9% of monthly basic salary', () => {
    expect(calculateGSIS(22000)).toBe(1980)
    expect(calculateGSIS(33333)).toBe(2999.97)
  })

  test('PhilHealth is 2.5% of monthly basic salary', () => {
    expect(calculatePhilHealth(22000)).toBe(550)
    expect(calculatePhilHealth(5000)).toBe(125)
  })

  test('Pag-IBIG is a fixed P100 regardless of salary', () => {
    expect(calculatePagIBIG(2000)).toBe(100)
    expect(calculatePagIBIG(80000)).toBe(100)
  })

  test('computes semi-monthly withholding tax from the 2024 tax brackets', () => {
    expect(calculateWithholdingTax(250000)).toBe(0)
    expect(calculateWithholdingTax(400000)).toBe(938)
    expect(calculateWithholdingTax(500000)).toBe(1771)
  })

  test('splits GSIS, PhilHealth and Pag-IBIG across the two cut-offs', () => {
    expect(calculateStatutoryDeductions(22000, { employeeType: 'Permanent' }))
      .toEqual({ gsis: 990, sss: 0, philhealth: 275, pagibig: 50 })
  })

  test('Job Order and Contract of Service workers contribute to SSS instead of GSIS', () => {
    expect(isJobOrderType('Contract of Service')).toBe(true)
    expect(isJobOrderType('Job Order')).toBe(true)
    expect(isJobOrderType('Permanent')).toBe(false)
    expect(calculateStatutoryDeductions(22000, { employeeType: 'Contract of Service' }))
      .toEqual({ gsis: 0, sss: 450, philhealth: 275, pagibig: 50 })
  })

  test('uses edited deduction-type rates and defaults when a type is missing', () => {
    const rules = resolveStatutoryRules([
      { deduction_code: 'GSIS', calculation_method: 'PERCENTAGE_BASIC', rate: '10', is_active: true },
      { deduction_code: 'HDMF', calculation_method: 'FIXED', fixed_amount: '200', is_active: true },
    ])
    expect(calculateStatutoryDeductions(20000, { rules }))
      .toEqual({ gsis: 1000, sss: 0, philhealth: 250, pagibig: 100 })
  })

  test('a deactivated statutory type stops that contribution, but a failed load keeps defaults', () => {
    const rules = resolveStatutoryRules([
      { deduction_code: 'PHIC', calculation_method: 'PERCENTAGE_BASIC', rate: '2.5', is_active: false },
    ])
    expect(calculateStatutoryDeductions(20000, { rules }).philhealth).toBe(0)
    expect(calculateStatutoryDeductions(20000, { rules: resolveStatutoryRules(null) }).philhealth).toBe(250)
  })
})
