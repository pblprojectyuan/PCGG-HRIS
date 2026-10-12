import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import PayrollPreviewSection from './PayrollPreviewSection'

describe('PayrollPreviewSection', () => {
  test('renders payroll preview rows, summary totals, and supplied callbacks', () => {
    const payroll = {
      payroll_id: 'PAY-2026-10-A-001',
      emp_id: 'EMP-001',
      basic_pay: 1000,
      allowances: { rice: 100 },
      overtime_pay: 50,
      holiday_pay: 0,
      gross_pay: 1150,
      net_pay: 1050,
      deductions: {
        sss: 25, philhealth: 20, pagibig: 10, tax: 15,
        late: 5, undertime: 10, lwop: 0, loan_repayment: 15,
      },
      computation_details: { salary_grade: 10, salary_step: 2 },
    }
    const onCancel = vi.fn()
    const onGenerate = vi.fn()
    const onViewDetails = vi.fn()
    const markup = renderToStaticMarkup(createElement(PayrollPreviewSection, {
      preview: [payroll],
      employees: [{ emp_id: 'EMP-001', first_name: 'Ada', last_name: 'Employee' }],
      onCancel,
      onGenerate,
      onViewDetails,
    }))

    expect(markup).toContain('Step 2: Review Computed Payroll')
    expect(markup).toContain('Ada Employee')
    expect(markup).toContain('SG 10-2')
    expect(markup).toContain('Loan Repayment')
    expect(markup).toContain('Total Gross Pay')
    expect(markup).toContain('Total Net Pay')
    expect(markup).toContain('Generate 1 Payroll Records')
  })
})
