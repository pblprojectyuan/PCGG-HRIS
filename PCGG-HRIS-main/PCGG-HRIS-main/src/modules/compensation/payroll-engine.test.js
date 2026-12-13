import { describe, expect, test, vi } from 'vitest'
import { analyzeAttendance } from './attendance-analysis'
import { computeCasualPayroll } from './casual-payroll-calculator'
import { createBatchPayrollCalculator } from './batch-payroll-calculator'
import { computePayroll, generateBatchPayroll } from '../../utils/payrollEngine'

describe('payroll calculation modules', () => {
  test('analyzes fixed and flexi shift attendance', () => {
    expect(analyzeAttendance({ time_in: '08:11', time_out: '16:30' })).toEqual({
      lateMinutes: 11,
      undertimeMinutes: 30,
    })
    expect(analyzeAttendance({ time_in: '10:15', time_out: '18:00' }, {
      shift_type: 'FLEXI',
      time_in: '10:00',
      break_duration: 60,
      required_hours: 8,
    })).toEqual({ lateMinutes: 15, undertimeMinutes: 75 })
  })

  test('flexi payroll uses confirmed simulation session minutes instead of the clock envelope or a second break deduction', () => {
    const shift = { shift_type: 'FLEXI', time_in: '10:00', required_hours: 8, break_duration: 60 }
    expect(analyzeAttendance({ time_in: '08:00', time_out: '17:00', is_simulated: true, simulation_minutes: '360' }, shift))
      .toEqual({ lateMinutes: 0, undertimeMinutes: 120 })
    expect(analyzeAttendance({ time_in: '08:00', time_out: '17:00', is_simulated: true, simulation_minutes: 540 }, shift))
      .toEqual({ lateMinutes: 0, undertimeMinutes: 0 })
  })

  test('computes casual daily-rate pay independently', () => {
    const result = computeCasualPayroll({
      emp_id: 'EMP-1',
      monthly_salary: 22000,
      employee_type: 'Casual',
    }, [{
      emp_id: 'EMP-1', date: '2026-10-01', time_in: '08:00', time_out: '17:00', status: 'Present',
    }, {
      emp_id: 'EMP-1', date: '2026-10-02', time_in: null, time_out: null, status: 'Absent',
    }], [], '2026-10-01', '2026-10-15');

    expect(result).toMatchObject({
      basic_pay: 1000,
      gross_pay: 1000,
      net_pay: 1000,
      deductions: { tax: 0, sss: 0, philhealth: 0, pagibig: 0, lwop: 0 },
      computation_details: { employment_type: 'Casual', days_present: 1, absent_days: 1 },
    });
  })

  test('computes regular payroll using the extracted calculation functions', () => {
    const result = computePayroll({
      emp_id: 'EMP-1',
      monthly_salary: 22000,
      salary_grade_id: 3,
      employee_type: 'Permanent',
      grade: 10,
      step: 1,
    }, [{
      emp_id: 'EMP-1', date: '2026-10-01', time_in: '08:00', time_out: '17:00', status: 'Present',
    }], [], '2026-10-01', '2026-10-15');

    expect(result).toMatchObject({
      basic_pay: 11000,
      gross_pay: 11000,
      net_pay: 9685,
      deductions: { gsis: 990, sss: 0, philhealth: 275, pagibig: 50, tax: 0 },
    });
  })

  test('Contract of Service payroll deducts SSS instead of GSIS', () => {
    const result = computePayroll({
      emp_id: 'EMP-2',
      monthly_salary: 22000,
      salary_grade_id: 3,
      employee_type: 'Contract of Service',
    }, [{
      emp_id: 'EMP-2', date: '2026-10-01', time_in: '08:00', time_out: '17:00', status: 'Present',
    }], [], '2026-10-01', '2026-10-15');

    expect(result.deductions).toMatchObject({ gsis: 0, sss: 450, philhealth: 275, pagibig: 50 });
  })

  test('batch calculator supplies absent working days and preserves the public facade', () => {
    const compute = vi.fn().mockReturnValue({
      basic_pay: 100, allowances: {}, holiday_pay: 0, overtime_pay: 0,
      deductions: {}, gross_pay: 100, net_pay: 100, computation_details: {},
    });
    const generate = createBatchPayrollCalculator(compute);
    const employees = [{ emp_id: 'EMP-001', employee_type: 'Permanent', status: 'Active' }];

    const batch = generate(employees, [], [], '2026-10-01', '2026-10-01');

    expect(compute).toHaveBeenCalledWith(
      employees[0],
      [expect.objectContaining({ date: '2026-10-01', status: 'Absent', source: 'System (no record)' })],
      [],
      '2026-10-01',
      '2026-10-01',
      [],
      [],
      null,
      {},
      [],
      [],
      undefined
    );
    expect(batch[0]).toMatchObject({ payroll_id: 'PAY-2026-10-A-001', emp_id: 'EMP-001', status: 'Draft' });
    expect(generateBatchPayroll).toBeTypeOf('function');
  })
})
