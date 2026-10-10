import { describe, expect, test } from 'vitest'
import {
  calculateSSS,
  calculatePhilHealth,
  calculatePagIBIG,
  calculateWithholdingTax,
} from './statutory-deductions'

describe('statutory payroll deductions', () => {
  test('selects SSS brackets by monthly salary', () => {
    expect(calculateSSS(4250)).toBe(180)
    expect(calculateSSS(4250.01)).toBe(202.5)
    expect(calculateSSS(30000)).toBe(900)
  })

  test('applies PhilHealth salary floor and cap', () => {
    expect(calculatePhilHealth(5000)).toBe(250)
    expect(calculatePhilHealth(50000)).toBe(1250)
    expect(calculatePhilHealth(150000)).toBe(2500)
  })

  test('applies Pag-IBIG percentage and monthly cap', () => {
    expect(calculatePagIBIG(2000)).toBe(40)
    expect(calculatePagIBIG(10000)).toBe(100)
  })

  test('computes semi-monthly withholding tax from the 2024 tax brackets', () => {
    expect(calculateWithholdingTax(250000)).toBe(0)
    expect(calculateWithholdingTax(400000)).toBe(938)
    expect(calculateWithholdingTax(500000)).toBe(1771)
  })
})
