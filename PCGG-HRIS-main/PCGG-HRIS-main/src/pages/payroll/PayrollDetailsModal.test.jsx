import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import PayrollDetailsModal from './PayrollDetailsModal'
import { formatDeductionName, getEmployeeDeductions } from '../../modules/compensation/payroll-display-functions'

describe('PayrollDetailsModal', () => {
  test('renders employee, computation, and employee-specific deduction details', () => {
    const markup = renderToStaticMarkup(createElement(PayrollDetailsModal, {
      payroll: {
        emp_id: 'EMP-1',
        computation_details: {
          salary_grade: 10,
          salary_step: 2,
          employment_type: 'Casual',
          daily_rate: 1000,
          days_present: 2,
          working_days_present: 2,
          absent_days: 0,
          total_late_minutes: 0,
          total_undertime_minutes: 0,
          lwop_days: 0,
          shift_type: 'FIXED',
          shift_time_in: '08:00',
          shift_time_out: '17:00',
          holiday_days_worked: [],
          overtime_hours: 0,
        },
        deductions: {
          sss: 0, philhealth: 0, pagibig: 0, tax: 0,
          late: 0, undertime: 0, lwop: 0, loan_deduction: 5,
        },
        basic_pay: 2000,
        allowances: { rice: 100 },
        overtime_pay: 0,
        gross_pay: 2100,
        net_pay: 2095,
      },
      empName: 'Ada Employee',
      onClose: () => {},
      formatDeductionName,
      getEmployeeDeductions,
    }))

    expect(markup).toContain('Ada Employee')
    expect(markup).toContain('Salary Grade: SG 10 - Step 2')
    expect(markup).toContain('Loan Deduction:')
    expect(markup).toContain('Net Pay:')
  })
})
