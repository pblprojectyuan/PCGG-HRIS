// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import PayrollList from './PayrollList'

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({
  user: { role: 'Finance / Auditor' }, isHR: () => false, isPayroll: () => false,
}) }))
vi.mock('../../context/DataContext', () => ({ useData: () => ({
  getEmployees: () => Promise.resolve([]), getPayrollRecords: () => Promise.resolve([]), updatePayroll: vi.fn(),
}) }))
vi.mock('../../utils/api', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/AppModals', () => ({ useModal: () => ({
  modal: null, showConfirm: vi.fn(), showError: vi.fn(), showSuccess: vi.fn(),
}) }))
afterEach(cleanup)

test('finance has payroll read access but not the HR-only archive tab', async () => {
  render(<MemoryRouter><PayrollList /></MemoryRouter>)
  expect(await screen.findByText('No payroll records found.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Generate Payroll' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Print Payroll Register' })).toBeTruthy()
})
