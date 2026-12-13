import { describe, expect, test, vi } from 'vitest'
import { createRequire } from 'node:module'
import { generateBatchPayroll } from '../../utils/payrollEngine'
import {
  attendanceWindows,
  loadPayrollInputs,
  calculatePayrollPreview,
  findDuplicatePayrollRecords,
  savePayrollRecords,
} from './payroll-generation-service'

const require = createRequire(import.meta.url)
const { createAttendanceCsvService } = require('../../../server/modules/attendance/attendance-csv-service')
const { createAttendanceService } = require('../../../server/modules/attendance/attendance-service')

describe('payroll generation service', () => {
  test.each([
    ['2026-10-01', '2026-10-15', [{ from: '2026-10-01', to: '2026-10-15' }]],
    ['2026-10-01', '2026-10-31', [{ from: '2026-10-01', to: '2026-10-31' }]],
    ['2026-01-01', '2026-03-05', [
      { from: '2026-01-01', to: '2026-01-31' },
      { from: '2026-02-01', to: '2026-03-03' },
      { from: '2026-03-04', to: '2026-03-05' },
    ]],
    ['2026-10-05', '2026-10-05', [{ from: '2026-10-05', to: '2026-10-05' }]],
  ])('splits %s..%s into contiguous <= 31-day attendance windows', (start, end, expected) => {
    expect(attendanceWindows(start, end)).toEqual(expected)
  })

  test('loads a long period through several bounded attendance reads and concatenates them', async () => {
    const getAttendance = vi.fn(async ({ from }) => [{ emp_id: 'EMP-1', date: from }])
    const inputs = await loadPayrollInputs({
      getEmployees: vi.fn().mockResolvedValue([]), getAttendance, apiGet: vi.fn().mockResolvedValue([]),
      periodStart: '2026-01-01', periodEnd: '2026-02-15',
    })
    expect(getAttendance).toHaveBeenCalledTimes(2)
    expect(inputs.allAttendance).toEqual([{ emp_id: 'EMP-1', date: '2026-01-01' }, { emp_id: 'EMP-1', date: '2026-02-01' }])
  })

  test('CSV attendance and absences feed the next payroll preview', async () => {
    let stored = []
    const client = {
      query: vi.fn(async (sql, params) => {
        if (sql.includes('INSERT INTO attendance')) stored = JSON.parse(params[0]).map(row => ({ ...row, source: 'CSV Import' }))
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    const pool = {
      connect: vi.fn().mockResolvedValue(client),
      query: vi.fn(async (sql, params) => ({
        rows: stored.filter(row => row.date >= params[0] && row.date <= params[1]),
      })),
    }
    await createAttendanceCsvService(pool).importCsv(
      'emp_id,date,time_in,time_out,status,remarks\n' +
      'EMP-1,2026-10-01,,,Absent,\n' +
      'EMP-1,2026-10-02,08:30,16:00,Late,',
      'HR-1'
    )
    const attendance = createAttendanceService(pool, {})
    const inputs = await loadPayrollInputs({
      getEmployees: vi.fn().mockResolvedValue([
        { emp_id: 'EMP-1', status: 'Active', employee_type: 'Permanent', monthly_salary: 22000, salary_grade_id: 1 },
      ]),
      getAttendance: filters => attendance.listAttendance({ role: 'Payroll Officer', emp_id: 'PAY-1' }, filters),
      apiGet: vi.fn().mockResolvedValue([]),
      periodStart: '2026-10-01',
      periodEnd: '2026-10-02',
    })
    const [payroll] = calculatePayrollPreview({
      ...inputs, periodStart: '2026-10-01', periodEnd: '2026-10-02',
      filters: { plantilla_office: '', employee_type: '' },
    }, generateBatchPayroll)

    expect(payroll.computation_details).toMatchObject({
      absent_days: 1, lwop_days: 1, working_days_present: 1,
      total_late_minutes: 30, total_undertime_minutes: 60,
    })
    expect(payroll.deductions).toMatchObject({ lwop: 1000, late: 62.5, undertime: 125 })
  })

  test('loads shared and optional payroll inputs, defaulting failed integrations to empty arrays', async () => {
    const getEmployees = vi.fn().mockResolvedValue([{ emp_id: 'EMP-1' }])
    const getAttendance = vi.fn().mockResolvedValue([{ emp_id: 'EMP-1', date: '2026-10-01' }])
    const apiGet = vi.fn(async path => {
      if (path === '/integrations/hrdd/leave-records') throw new Error('HRDD unavailable')
      if (path === '/deductions/employee/all') return [{ emp_id: 'EMP-1' }]
      if (path === '/earnings/employee/all') return [{ emp_id: 'EMP-1' }]
      if (path === '/earnings/types?is_active=true') return [{ earning_code: 'rice' }]
      if (path === '/tax-distributions') return [{ emp_id: 'EMP-1' }]
      if (path === '/shifts/assignments') return [{ emp_id: 'EMP-1' }]
      if (path === '/holidays?year=2026') return [{ holiday_date: '2026-10-05' }]
      if (path === '/overtime/payroll-pending') return [{ emp_id: 'EMP-1' }]
      if (path === '/deductions/types') return [{ deduction_code: 'GSIS' }]
      return []
    })

    const inputs = await loadPayrollInputs({ getEmployees, getAttendance, apiGet, periodStart: '2026-10-01', periodEnd: '2026-10-15' })

    expect(getEmployees).toHaveBeenCalledOnce()
    expect(getAttendance).toHaveBeenCalledOnce()
    expect(getAttendance).toHaveBeenCalledWith({ from: '2026-10-01', to: '2026-10-15' })
    expect(inputs).toEqual({
      employees: [{ emp_id: 'EMP-1' }],
      allAttendance: [{ emp_id: 'EMP-1', date: '2026-10-01' }],
      allLeaves: [],
      employeeDeductions: [{ emp_id: 'EMP-1' }],
      employeeEarnings: [{ emp_id: 'EMP-1' }],
      earningTypes: [{ earning_code: 'rice' }],
      taxDistributions: [{ emp_id: 'EMP-1' }],
      shiftAssignments: [{ emp_id: 'EMP-1' }],
      holidays: [{ holiday_date: '2026-10-05' }],
      overtimeRecords: [{ emp_id: 'EMP-1' }],
      deductionTypes: [{ deduction_code: 'GSIS' }],
    })
  })

  test('HRIS-approved leave for the period is merged with the HRDD mirror; its failure is not hidden', async () => {
    const hrddLeave = { emp_id: 'EMP-1', status: 'Approved', source: 'HRDD' }
    const hrisLeave = { emp_id: 'EMP-2', status: 'Approved', source: 'HRIS' }
    const apiGet = vi.fn(async path => {
      if (path === '/integrations/hrdd/leave-records') return [hrddLeave]
      if (path === '/leave/payroll-records?from=2026-10-01&to=2026-10-15') return [hrisLeave]
      return []
    })
    const args = {
      getEmployees: vi.fn().mockResolvedValue([]), getAttendance: vi.fn().mockResolvedValue([]),
      apiGet, periodStart: '2026-10-01', periodEnd: '2026-10-15',
    }
    expect((await loadPayrollInputs(args)).allLeaves).toEqual([hrddLeave, hrisLeave])
    apiGet.mockImplementation(async path => {
      if (path.startsWith('/leave/payroll-records')) throw new Error('Leave unavailable')
      return []
    })
    await expect(loadPayrollInputs(args)).rejects.toThrow('Leave unavailable')
  })

  test('a failed deduction-type load yields null so default statutory rates still apply', async () => {
    const apiGet = vi.fn(async path => {
      if (path === '/deductions/types') throw new Error('offline')
      return []
    })
    const inputs = await loadPayrollInputs({
      getEmployees: vi.fn().mockResolvedValue([]), getAttendance: vi.fn().mockResolvedValue([]),
      apiGet, periodStart: '2026-10-01', periodEnd: '2026-10-15',
    })
    expect(inputs.deductionTypes).toBeNull()
  })

  test('filters employees and selects the latest active shift for the period', () => {
    const generateBatchPayroll = vi.fn().mockReturnValue([{ payroll_id: 'PAY-1' }])
    const inputs = {
      employees: [
        { emp_id: 'EMP-1', employee_type: 'Permanent', plantilla_id: 1, official_department_id: 4 },
        { emp_id: 'EMP-2', employee_type: 'Permanent', plantilla_id: null, official_department_id: null },
        { emp_id: 'EMP-3', employee_type: 'Casual', plantilla_id: 2, official_department_id: 4 },
      ],
      allAttendance: [{ emp_id: 'EMP-1' }],
      allLeaves: [{ emp_id: 'EMP-1' }],
      employeeDeductions: [{ emp_id: 'EMP-1' }],
      employeeEarnings: [{ emp_id: 'EMP-1' }],
      earningTypes: [{ earning_code: 'rice' }],
      taxDistributions: [{ emp_id: 'EMP-1' }],
      shiftAssignments: [
        { emp_id: 'EMP-1', effective_date: '2026-08-01', end_date: '2026-09-30', shift_name: 'Old' },
        { emp_id: 'EMP-1', effective_date: '2026-09-01', end_date: null, shift_name: 'Earlier' },
        { emp_id: 'EMP-1', effective_date: '2026-09-15', end_date: null, shift_name: 'Current', shift_type: 'FLEXI', time_in: '10:00' },
        { emp_id: 'EMP-1', effective_date: '2026-10-10', end_date: null, shift_name: 'Future' },
      ],
      holidays: [
        { holiday_date: '2026-10-05T00:00:00.000Z', holiday_type: 'Special', holiday_name: 'In period' },
        { holiday_date: '2026-11-01', holiday_type: 'Regular', holiday_name: 'Outside' },
      ],
      overtimeRecords: [{ emp_id: 'EMP-1' }],
      periodStart: '2026-10-01',
      periodEnd: '2026-10-15',
      filters: { plantilla_office: '4', employee_type: 'Permanent' },
    }

    const result = calculatePayrollPreview(inputs, generateBatchPayroll)

    expect(result).toEqual([{ payroll_id: 'PAY-1' }])
    expect(generateBatchPayroll).toHaveBeenCalledWith(
      [inputs.employees[0]],
      inputs.allAttendance,
      inputs.allLeaves,
      '2026-10-01',
      '2026-10-15',
      inputs.employeeDeductions,
      inputs.taxDistributions,
      { 'EMP-1': expect.objectContaining({ shift_name: 'Current', shift_type: 'FLEXI', _effectiveDate: '2026-09-15' }) },
      { '2026-10-05': { holiday_type: 'Special', holiday_name: 'In period' } },
      inputs.overtimeRecords,
      inputs.employeeEarnings,
      inputs.earningTypes,
      expect.objectContaining({ gsis: expect.objectContaining({ rate: 9 }), philhealth: expect.objectContaining({ rate: 2.5 }) }),
    )
  })

  test('finds duplicate payroll periods while normalizing timestamp fields', () => {
    const existing = [
      { payroll_id: 'PAY-1', period_start: '2026-10-01T00:00:00.000Z', period_end: '2026-10-15T00:00:00.000Z' },
      { payroll_id: 'PAY-2', period_start: '2026-09-16', period_end: '2026-09-30' },
    ]

    expect(findDuplicatePayrollRecords(existing, '2026-10-01', '2026-10-15')).toEqual([existing[0]])
  })

  test('saves records sequentially and audits the completed batch', async () => {
    const records = [{ payroll_id: 'PAY-1' }, { payroll_id: 'PAY-2' }]
    const apiPost = vi.fn().mockResolvedValue({})
    const addAuditLog = vi.fn().mockResolvedValue(undefined)
    const user = { emp_id: 'HR-1' }

    await expect(savePayrollRecords({
      records, apiPost, addAuditLog, user,
      periodStart: '2026-10-01', periodEnd: '2026-10-15',
    })).resolves.toBe(2)

    expect(apiPost.mock.calls).toEqual([
      ['/payroll', records[0]],
      ['/payroll', records[1]],
    ])
    expect(addAuditLog).toHaveBeenCalledWith({
      emp_id: 'HR-1',
      action: 'Payroll Generated',
      target: '2 records for 2026-10-01 to 2026-10-15',
      ip: '192.168.1.100',
    })
  })
})
