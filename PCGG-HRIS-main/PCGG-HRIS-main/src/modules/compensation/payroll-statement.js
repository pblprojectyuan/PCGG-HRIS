import { formatDeductionName } from './payroll-display-functions'

export const DEDUCTION_LABELS = {
  tax: 'Withholding Tax',
  gsis: 'GSIS Life & Retirement',
  sss: 'SSS Contribution',
  philhealth: 'PhilHealth',
  pagibig: 'Pag-IBIG',
  late: 'Late',
  undertime: 'Undertime',
  tax_distribution: 'Tax Distribution',
}

export const ALLOWANCE_LABELS = {
  rice: 'Rice Subsidy',
  transportation: 'Transportation Allowance',
}

// Deduction keys the payroll engine always produces; anything else is a loan,
// dues or another employee-specific deduction coded by its deduction type.
export const STANDARD_DEDUCTION_KEYS = ['tax', 'gsis', 'sss', 'philhealth', 'pagibig', 'late', 'undertime', 'lwop', 'tax_distribution']

const num = value => {
  const parsed = parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}
const round2 = value => Math.round(value * 100) / 100

/**
 * Lays one payroll record out the way Finance reads it:
 *  - Income side: basic salary, with Leave Without Pay shown as a negative
 *    line, plus holiday and overtime pay.
 *  - Deduction side: every deduction except LWOP, followed by the allowances
 *    as credit lines.
 * Nothing is recomputed: income − deductions + allowances equals the stored
 * net pay, so the same numbers are simply grouped differently.
 */
export function buildPayrollStatement(record, { allowanceLabels = {}, deductionLabels = {} } = {}) {
  const deductionValues = record?.deductions || {}
  const details = record?.computation_details || {}
  const lwop = num(deductionValues.lwop)
  const holiday = num(record?.holiday_pay)
  const overtime = num(record?.overtime_pay ?? details.overtime_pay)

  const income = [{ key: 'basic', label: 'Basic Salary', amount: num(record?.basic_pay) }]
  if (lwop > 0) income.push({ key: 'lwop', label: 'Less: Leave Without Pay (LWOP)', amount: -lwop })
  if (holiday > 0) income.push({ key: 'holiday', label: 'Holiday Pay Premium', amount: holiday })
  if (overtime > 0) income.push({ key: 'overtime', label: 'Overtime Pay', amount: overtime })

  const deductions = Object.entries(deductionValues)
    .filter(([key, value]) => key !== 'lwop' && num(value) > 0)
    .map(([key, value]) => ({
      key,
      label: deductionLabels[key] || DEDUCTION_LABELS[key] || formatDeductionName(key),
      amount: num(value),
    }))

  const allowances = Object.entries(record?.allowances || {})
    .filter(([, value]) => num(value) > 0)
    .map(([key, value]) => ({
      key,
      label: allowanceLabels[key] || ALLOWANCE_LABELS[key] || formatDeductionName(key),
      amount: num(value),
    }))

  const sum = lines => round2(lines.reduce((total, line) => total + line.amount, 0))
  const incomeTotal = sum(income)
  const deductionsTotal = sum(deductions)
  const allowancesTotal = sum(allowances)

  return {
    income,
    incomeTotal,
    deductions,
    deductionsTotal,
    allowances,
    allowancesTotal,
    net: round2(incomeTotal - deductionsTotal + allowancesTotal),
  }
}

/**
 * Column layout for a Payroll Register over many records. Columns that are
 * zero for everyone (for example SSS when nobody is Job Order) are left out,
 * and each distinct loan/dues code gets its own column.
 */
export function buildRegisterColumns(records, labels = {}) {
  const statements = records.map(record => buildPayrollStatement(record, labels))
  const has = (pick) => statements.some(statement => pick(statement) > 0)
  const deductionAmount = (statement, key) => statement.deductions.find(line => line.key === key)?.amount || 0
  const incomeAmount = (statement, key) => statement.income.find(line => line.key === key)?.amount || 0

  const income = [{ key: 'basic', label: 'Basic Salary', value: s => incomeAmount(s, 'basic') }]
  if (statements.some(s => incomeAmount(s, 'lwop') !== 0)) {
    income.push({ key: 'lwop', label: 'Less: LWOP', value: s => incomeAmount(s, 'lwop') })
  }
  if (has(s => incomeAmount(s, 'overtime'))) income.push({ key: 'overtime', label: 'Overtime', value: s => incomeAmount(s, 'overtime') })
  if (has(s => incomeAmount(s, 'holiday'))) income.push({ key: 'holiday', label: 'Holiday Pay', value: s => incomeAmount(s, 'holiday') })

  const keyOrder = []
  statements.forEach(statement => statement.deductions.forEach(line => {
    if (!keyOrder.includes(line.key)) keyOrder.push(line.key)
  }))
  const standardFirst = STANDARD_DEDUCTION_KEYS.filter(key => keyOrder.includes(key))
  const custom = keyOrder.filter(key => !STANDARD_DEDUCTION_KEYS.includes(key)).sort()
  const labelFor = key => labels.deductionLabels?.[key] || DEDUCTION_LABELS[key] || formatDeductionName(key)
  const deductions = [...standardFirst, ...custom].map(key => ({
    key, label: labelFor(key), value: s => deductionAmount(s, key),
  }))

  const allowanceKeys = []
  statements.forEach(statement => statement.allowances.forEach(line => {
    if (!allowanceKeys.includes(line.key)) allowanceKeys.push(line.key)
  }))
  const allowanceAmount = (statement, key) => statement.allowances.find(line => line.key === key)?.amount || 0
  const allowances = allowanceKeys.map(key => ({
    key,
    label: labels.allowanceLabels?.[key] || ALLOWANCE_LABELS[key] || formatDeductionName(key),
    value: s => allowanceAmount(s, key),
  }))

  return { statements, income, deductions, allowances }
}
