import { describe, expect, test } from 'vitest'
import { buildPayrollStatement, buildRegisterColumns } from './payroll-statement'

const record = {
  payroll_id: 'PAY-1',
  basic_pay: '11000.00',
  allowances: { rice: 750, transportation: 250, meal: 0 },
  holiday_pay: 0,
  deductions: { tax: 120.5, gsis: 990, sss: 0, philhealth: 275, pagibig: 50, late: 20, undertime: 0, lwop: 500, GINHAWA_EMERG: 1000 },
  computation_details: { overtime_pay: 300 },
  net_pay: 9965.5,
}

describe('payroll statement layout', () => {
  test('shows LWOP as a negative line on the income side, not as a deduction', () => {
    const statement = buildPayrollStatement(record)

    expect(statement.income.map(line => [line.key, line.amount])).toEqual([
      ['basic', 11000], ['lwop', -500], ['overtime', 300],
    ])
    expect(statement.incomeTotal).toBe(10800)
    expect(statement.deductions.map(line => line.key)).not.toContain('lwop')
  })

  test('lists allowances on the deduction side as credits', () => {
    const statement = buildPayrollStatement(record, { allowanceLabels: { rice: 'Rice' } })

    expect(statement.allowances).toEqual([
      { key: 'rice', label: 'Rice', amount: 750 },
      { key: 'transportation', label: 'Transportation Allowance', amount: 250 },
    ])
    expect(statement.allowancesTotal).toBe(1000)
  })

  test('hides zero deductions and names loans from the deduction types', () => {
    const statement = buildPayrollStatement(record, { deductionLabels: { GINHAWA_EMERG: 'Ginhawa Emergency Loan' } })

    expect(statement.deductions.map(line => line.key)).toEqual(['tax', 'gsis', 'philhealth', 'pagibig', 'late', 'GINHAWA_EMERG'])
    expect(statement.deductions.find(line => line.key === 'gsis').label).toBe('GSIS Life & Retirement')
    expect(statement.deductions.find(line => line.key === 'GINHAWA_EMERG').label).toBe('Ginhawa Emergency Loan')
    expect(statement.deductionsTotal).toBe(2455.5)
  })

  test('regrouping keeps income − deductions + allowances equal to the stored net pay', () => {
    // 11000 − 500 + 300 − 2455.5 + 1000 = 9344.5 once holiday/overtime are counted
    const statement = buildPayrollStatement({ ...record, net_pay: 9344.5 })
    expect(statement.net).toBe(9344.5)

    const plain = buildPayrollStatement({
      basic_pay: 11000, allowances: { rice: 1500 }, deductions: { gsis: 990, lwop: 500 }, net_pay: 11010,
    })
    expect(plain.net).toBe(11010)
  })

  test('tolerates records with missing or malformed amounts', () => {
    const statement = buildPayrollStatement({ basic_pay: null, allowances: null, deductions: { tax: 'abc' } })
    expect(statement.net).toBe(0)
    expect(statement.deductions).toEqual([])
  })
})

describe('payroll register columns', () => {
  const records = [
    record,
    { ...record, payroll_id: 'PAY-2', deductions: { tax: 0, gsis: 0, sss: 450, philhealth: 275, pagibig: 50, HDMF_MPL: 800 }, allowances: { rice: 750 } },
  ]

  test('drops all-zero columns, itemises loans, and keeps allowances apart', () => {
    const columns = buildRegisterColumns(records)

    expect(columns.income.map(column => column.key)).toEqual(['basic', 'lwop', 'overtime'])
    expect(columns.deductions.map(column => column.key)).toEqual(['tax', 'gsis', 'sss', 'philhealth', 'pagibig', 'late', 'GINHAWA_EMERG', 'HDMF_MPL'])
    expect(columns.allowances.map(column => column.key)).toEqual(['rice', 'transportation'])
  })

  test('column accessors read each employee’s amount and default to zero', () => {
    const columns = buildRegisterColumns(records)
    const sss = columns.deductions.find(column => column.key === 'sss')
    const transport = columns.allowances.find(column => column.key === 'transportation')

    expect(columns.statements.map(statement => sss.value(statement))).toEqual([0, 450])
    expect(columns.statements.map(statement => transport.value(statement))).toEqual([250, 0])
  })

  test('omits optional income columns when nobody has them', () => {
    const columns = buildRegisterColumns([{ basic_pay: 100, deductions: {}, allowances: {} }])
    expect(columns.income.map(column => column.key)).toEqual(['basic'])
    expect(columns.deductions).toEqual([])
  })
})
