// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Payslip from './Payslip'
import { apiGet } from '../../utils/api'

const auth = vi.hoisted(() => ({ role: 'Finance / Auditor', empId: 'SELF' }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({
  user: { role: auth.role, emp_id: auth.empId },
  isHR: () => ['HR Administrator', 'Super Administrator'].includes(auth.role),
  isPayroll: () => ['HR Administrator', 'Super Administrator', 'Payroll Officer'].includes(auth.role),
}) }))
vi.mock('../../context/DataContext', () => ({ useData: () => ({
  getEmployee: () => Promise.resolve({ emp_id: 'EMP-1', first_name: 'Sample', last_name: 'Person', department: 'Office' }),
}) }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../utils/api', () => ({ apiGet: vi.fn() }))
beforeEach(() => {
  auth.role = 'Finance / Auditor'
  apiGet.mockImplementation(path => Promise.resolve(path.startsWith('/payroll/PAY-1')
    ? { payroll_id: 'PAY-1', emp_id: 'EMP-1', period_start: '2026-01-01', period_end: '2026-01-15',
      status: 'Released', basic_pay: 100, net_pay: 100, allowances: {}, deductions: {} }
    : []))
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

function open(path) {
  render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/payroll/payslip/:payrollId" element={<Payslip />} />
    <Route path="/my-payslips/:payrollId" element={<Payslip />} />
  </Routes></MemoryRouter>)
}

test('finance can view an authorized employee payslip without payroll adjustment access', async () => {
  open('/payroll/payslip/PAY-1')
  expect(await screen.findByText('Electronic Payslip')).toBeTruthy()
  expect(screen.queryByText('Access Denied')).toBeNull()
  expect(apiGet.mock.calls.some(([path]) => path.startsWith('/payroll-adjustments'))).toBe(false)
})

test('personal payslip view does not show another employee even to a finance user', async () => {
  open('/my-payslips/PAY-1')
  expect(await screen.findByText('Access Denied')).toBeTruthy()
  expect(screen.getByRole('link', { name: /Back/ }).getAttribute('href')).toBe('/my-payslips')
})
