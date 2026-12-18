import { describe, expect, test } from 'vitest'
import {
  calculateAttendanceSummary,
  calculateAttendanceDeductions,
  calculateLWOPDays,
  calculateOvertimePay,
} from './payroll-period-calculations'
import { calculateDynamicEarnings } from './payroll-earning-calculations'
import { calculateEmployeeDeductions, calculateTaxDistributionDeduction } from './payroll-deduction-calculations'
import { calculateStatutoryDeductions } from './statutory-deductions'
import { calculateLWOPDays as calculateLWOPDaysFromFacade } from './payroll-input-calculations'

describe('payroll input calculation functions', () => {
  test('summarizes attendance minutes and worked holidays', () => {
    const result = calculateAttendanceSummary(22000, [
      { date: '2026-10-01', time_in: '08:11', time_out: '16:30', status: 'Present' },
      { date: '2026-10-02', time_in: null, time_out: null, status: 'Absent' },
    ], null, {
      '2026-10-01': { holiday_type: 'Special Non-Working Holiday', holiday_name: 'Test Day' },
    })

    expect(result).toEqual({
      totalLateMinutes: 11,
      totalUndertimeMinutes: 30,
      absentDays: 1,
      holidayDaysWorked: [{
        holiday_type: 'Special Non-Working Holiday', holiday_name: 'Test Day', date: '2026-10-01',
      }],
      holidayPayPremium: 0,
    })
  })

  test('a Work From Home day on a holiday counts as a holiday worked and is not absent', () => {
    const result = calculateAttendanceSummary(22000, [
      { date: '2026-10-01', time_in: '08:00', time_out: '17:00', status: 'Work From Home' },
    ], null, {
      '2026-10-01': { holiday_type: 'Special Non-Working Holiday', holiday_name: 'Test Day' },
    })
    expect(result.absentDays).toBe(0)
    expect(result.holidayDaysWorked).toHaveLength(1)
  })

  test('calculates attendance and LWOP deduction amounts', () => {
    expect(calculateAttendanceDeductions(22000, 60, 30, 1.5)).toEqual({
      lateDeduction: 125,
      undertimeDeduction: 62.5,
      lwopDeduction: 1500,
    })
  })

  test('counts explicit LWOP and uncovered absences without double-counting approved leave', () => {
    const result = calculateLWOPDays([
      { date: '2026-10-05', status: 'Absent' },
      { date: '2026-10-06', status: 'Absent' },
      { date: '2026-10-07', status: 'Absent' },
    ], [{
      status: 'Approved',
      start_date: '2026-10-05',
      end_date: '2026-10-06',
      hr_action: { approved_days_with_pay: 1, approved_days_without_pay: 1 },
    }], '2026-10-01', '2026-10-15')

    expect(result).toBe(2)
  })

  test('HRIS leave counts only its own without-pay dates inside the period, holidays already excluded', () => {
    const leave = {
      status: 'Approved', start_date: '2026-10-14', end_date: '2026-10-19',
      hr_action: {
        approved_days_with_pay: 2, approved_days_without_pay: 2,
        with_pay_dates: ['2026-10-14', '2026-10-15'], without_pay_dates: ['2026-10-16', '2026-10-19'],
      },
    }
    const absent = ['2026-10-14', '2026-10-15', '2026-10-16'].map(date => ({ date, status: 'Absent' }))
    // 1st half: only 10-16 falls in the period without pay; the with-pay absences are covered.
    expect(calculateLWOPDays(absent, [leave], '2026-10-01', '2026-10-16')).toBe(1)
    expect(calculateLWOPDays([{ date: '2026-10-19', status: 'Absent' }], [leave], '2026-10-17', '2026-10-31')).toBe(1)
  })

  test('includes only approved Pay overtime within the payroll period', () => {
    const result = calculateOvertimePay(22000, [
      { status: 'Approved', compensation_type: 'Pay', overtime_date: '2026-10-05', actual_hours: 2 },
      { status: 'Approved', compensation_type: 'CTO', overtime_date: '2026-10-05', actual_hours: 4 },
      { status: 'Pending', compensation_type: 'Pay', overtime_date: '2026-10-05', actual_hours: 3 },
      { status: 'Approved', compensation_type: 'Pay', overtime_date: '2026-09-30', planned_hours: 2 },
      { status: 'Approved', compensation_type: 'Pay', overtime_date: '2026-10-05', planned_hours: 5, actual_hours: null },
    ], '2026-10-01', '2026-10-15')

    expect(result).toEqual({ overtimePayTotal: 250, overtimeHoursTotal: 2 })
  })

  test('calculates basic, gross, and non-taxable dynamic earnings in two phases', () => {
    const result = calculateDynamicEarnings({ emp_id: 'EMP-1', employee_type: 'Permanent' }, [
      { id: 1, emp_id: 'EMP-1', earning_code: 'rice', calculation_method: 'FIXED', fixed_amount: 100, is_taxable: false, status: 'Active' },
      { id: 2, emp_id: 'EMP-1', earning_code: 'performance', calculation_method: 'PERCENTAGE_BASIC', rate: 10, status: 'Active' },
      { id: 3, emp_id: 'EMP-1', earning_code: 'bonus', calculation_method: 'PERCENTAGE_GROSS', rate: 10, status: 'Active' },
      { id: 4, emp_id: 'EMP-1', earning_code: 'inactive', calculation_method: 'FIXED', fixed_amount: 900, status: 'Inactive' },
      { id: 5, emp_id: 'EMP-2', earning_code: 'other', calculation_method: 'FIXED', fixed_amount: 500, status: 'Active' },
    ], 10000, 0, 0, '2026-10-01', '2026-10-15')

    expect(result).toEqual({
      allowances: { rice: 100, performance: 1000, bonus: 1110 },
      nonTaxableDynamic: 100,
      grossPay: 12210,
    })
  })

  test('filters employee deductions by active status and date range', () => {
    const result = calculateEmployeeDeductions([
      { id: 1, deduction_code: 'loan', status: 'Active', fixed_amount: 50, calculation_method: 'FIXED' },
      { id: 2, deduction_code: 'old', status: 'Active', fixed_amount: 500, calculation_method: 'FIXED', end_date: '2026-09-30' },
      { id: 3, deduction_code: 'pending', status: 'Pending', fixed_amount: 500, calculation_method: 'FIXED' },
    ], 1000, 2000, '2026-10-01', '2026-10-15')

    expect(result).toEqual({ loan: 50 })
  })

  test('splits monthly loans across both cut-offs and takes one-time dues in full', () => {
    const result = calculateEmployeeDeductions([
      { id: 1, deduction_code: 'GINHAWA_EMERG', status: 'Active', calculation_method: 'FIXED', frequency: 'MONTHLY', custom_amount: 2500, start_date: '2026-09-01', end_date: '2027-02-28' },
      { id: 2, deduction_code: 'MEMBER_DUES', status: 'Active', calculation_method: 'FIXED', frequency: 'ONE_TIME', custom_amount: 300, start_date: '2026-10-05', end_date: '2026-10-05' },
      { id: 3, deduction_code: 'COOP', status: 'Active', calculation_method: 'FIXED', frequency: 'PER_PERIOD', fixed_amount: 500 },
    ], 1000, 2000, '2026-10-01', '2026-10-15')

    expect(result).toEqual({ GINHAWA_EMERG: 1250, MEMBER_DUES: 300, COOP: 500 })
  })

  test('stops a loan after its end date and does not start it early', () => {
    const loan = { id: 1, deduction_code: 'HDMF_MPL', status: 'Active', calculation_method: 'FIXED', frequency: 'MONTHLY', custom_amount: 1000 }
    expect(calculateEmployeeDeductions([{ ...loan, start_date: '2026-10-16', end_date: '2027-03-31' }], 1000, 2000, '2026-10-01', '2026-10-15')).toEqual({})
    expect(calculateEmployeeDeductions([{ ...loan, start_date: '2026-04-01', end_date: '2026-09-30' }], 1000, 2000, '2026-10-01', '2026-10-15')).toEqual({})
    expect(calculateEmployeeDeductions([{ ...loan, start_date: '2026-04-01', end_date: '2026-10-15' }], 1000, 2000, '2026-10-01', '2026-10-15')).toEqual({ HDMF_MPL: 500 })
  })

  test('ignores assigned GSIS, PhilHealth and Pag-IBIG so they are not deducted twice', () => {
    const result = calculateEmployeeDeductions([
      { id: 1, deduction_code: 'GSIS', status: 'Active', calculation_method: 'PERCENTAGE_BASIC', rate: 9 },
      { id: 2, deduction_code: 'PHIC', status: 'Active', calculation_method: 'PERCENTAGE_BASIC', rate: 2.5 },
      { id: 3, deduction_code: 'HDMF', status: 'Active', calculation_method: 'FIXED', fixed_amount: 100 },
      { id: 4, deduction_code: 'loan', status: 'Active', calculation_method: 'FIXED', fixed_amount: 50 },
    ], 1000, 2000, '2026-10-01', '2026-10-15')

    expect(result).toEqual({ loan: 50 })
  })

  test('spreads active tax distributions semi-monthly and returns statutory contributions', () => {
    expect(calculateTaxDistributionDeduction([
      { status: 'Active', months_remaining: 3, monthly_deduction: 120 },
      { status: 'Inactive', months_remaining: 3, monthly_deduction: 200 },
      { status: 'Active', months_remaining: 0, monthly_deduction: 300 },
    ])).toBe(60)
    expect(calculateStatutoryDeductions(22000)).toEqual({ gsis: 990, sss: 0, philhealth: 275, pagibig: 50 })
  })

  test('retains the payroll input calculation compatibility barrel', () => {
    expect(calculateLWOPDaysFromFacade).toBe(calculateLWOPDays)
  })
})
