// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import TaxDistributionManager from './TaxDistributionManager'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import { publishReconnected } from '../../utils/live-refresh-events'

vi.mock('../../utils/api', () => ({
  apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn(), apiDelete: vi.fn(), formatDate: value => value,
}))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ isPayroll: () => true, isHR: () => true }) }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/AppModals', () => ({
  useModal: () => ({ modal: null, showError: vi.fn(), showConfirm: vi.fn(), showSuccess: vi.fn() }),
}))

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks() })

function renderPage() {
  return render(<MemoryRouter><TaxDistributionManager /></MemoryRouter>)
}

function setupApi(payroll = []) {
  apiGet.mockImplementation(path => {
    if (path === '/payroll') return Promise.resolve(payroll)
    if (path === '/employees') return Promise.resolve([{ emp_id: 'EMP-1', first_name: 'Test', last_name: 'User' }])
    if (path === '/tax-distributions' || path === '/tax-distributions/settings') return Promise.resolve([])
    return Promise.reject(new Error(`Unexpected request: ${path}`))
  })
}

test('shows draft and released payroll with saved deductions and payslip links', async () => {
  setupApi([
    { payroll_id: 'PAY-1', emp_id: 'EMP-1', period_start: '2026-01-01', period_end: '2026-01-15', status: 'Draft', deductions: { tax_distribution: 150.25 } },
    { payroll_id: 'PAY-2', emp_id: 'EMP-1', period_start: '2026-01-16', period_end: '2026-01-31', status: 'Released', deductions: {} },
  ])
  renderPage()
  const first = (await screen.findByText('PAY-1')).closest('tr')
  const second = screen.getByText('PAY-2').closest('tr')
  expect(screen.getByRole('heading', { name: 'Active Distributions' })).toBeTruthy()
  expect(screen.queryByText('Current Payroll Records')).toBeNull()
  expect(within(first).getByText('Draft')).toBeTruthy()
  expect(within(first).getByText('₱150.25')).toBeTruthy()
  expect(within(first).getByRole('link', { name: 'View payslip' }).getAttribute('href')).toBe('/payroll/payslip/PAY-1')
  expect(within(second).getByText('Released')).toBeTruthy()
  expect(within(second).getByText('—')).toBeTruthy()
  expect(within(first).getByRole('button', { name: 'Edit tax deduction' })).toBeTruthy()
  expect(within(second).getByRole('button', { name: 'Edit tax deduction' })).toBeTruthy()
  expect(apiGet).toHaveBeenCalledWith('/payroll')
})

test('edits a draft deduction and shows the updated saved amount', async () => {
  setupApi([{ payroll_id: 'PAY-1', emp_id: 'EMP-1', status: 'Draft', deductions: { tax_distribution: 150.25 } }])
  apiPut.mockResolvedValue({ payroll_id: 'PAY-1', deductions: { tax_distribution: 200 } })
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Edit tax deduction' }))
  fireEvent.change(screen.getByLabelText('Tax distribution deduction (₱)'), { target: { value: '200.00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save deduction' }))
  expect(await screen.findByText('₱200.00')).toBeTruthy()
  expect(apiPut).toHaveBeenCalledWith('/payroll/PAY-1/tax-distribution', { amount: '200.00', expected_amount: '150.25' })
})

test('allows released payroll edits and warns that the payslip will change', async () => {
  setupApi([{ payroll_id: 'PAY-2', emp_id: 'EMP-1', status: 'Released', deductions: { tax_distribution: 20 } }])
  apiPut.mockResolvedValue({ payroll_id: 'PAY-2', status: 'Released', deductions: { tax_distribution: 35.5 } })
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Edit tax deduction' }))
  expect(screen.getByText(/changes a released payroll record and its payslip/i)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Tax distribution deduction (₱)'), { target: { value: '35.50' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save deduction' }))
  expect(await screen.findByText('₱35.50')).toBeTruthy()
  expect(apiPut).toHaveBeenCalledWith('/payroll/PAY-2/tax-distribution', { amount: '35.50', expected_amount: '20' })
})

test('requires a new calculation after changing bonus schedule inputs', async () => {
  setupApi()
  apiPost.mockResolvedValue({
    bonus_amount: 100000, tax_free_threshold: 90000, taxable_amount: 10000,
    total_tax_due: 2000, monthly_deduction: 166.67, distribution_months: 12,
  })
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Calculate & Create Distribution' }))
  fireEvent.change(screen.getByLabelText('Employee ID *'), { target: { value: 'EMP-1' } })
  fireEvent.change(screen.getByLabelText('Bonus Amount *'), { target: { value: '100000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))
  expect(await screen.findByRole('button', { name: 'Create Distribution' })).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Bonus Amount *'), { target: { value: '120000' } })
  expect(screen.queryByRole('button', { name: 'Create Distribution' })).toBeNull()
})

test('shows save errors without dismissing the editor', async () => {
  setupApi([{ payroll_id: 'PAY-1', emp_id: 'EMP-1', status: 'Draft', deductions: {} }])
  apiPut.mockRejectedValue(new Error('The tax distribution changed. Refresh and try again.'))
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Edit tax deduction' }))
  fireEvent.change(screen.getByLabelText('Tax distribution deduction (₱)'), { target: { value: '0' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save deduction' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Refresh and try again')
  expect(apiPut).toHaveBeenCalledWith('/payroll/PAY-1/tax-distribution', { amount: '0', expected_amount: null })
  expect(screen.getByRole('dialog')).toBeTruthy()
})

test('shows a payroll loading error and can retry without hiding tax settings', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  apiGet.mockImplementation(path => {
    if (path === '/payroll') return Promise.reject(new Error('Payroll unavailable'))
    return Promise.resolve([])
  })
  renderPage()
  expect((await screen.findByRole('alert')).textContent).toContain('Payroll unavailable')
  expect(screen.getByText('Bonus Type Settings')).toBeTruthy()
  expect(screen.queryByText('No current payroll records found.')).toBeNull()
  setupApi()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('No current payroll records found.')).toBeTruthy()
  expect(consoleError).toHaveBeenCalled()
})

test('refreshes current payroll on reconnect', async () => {
  setupApi([{ payroll_id: 'OLD', emp_id: 'EMP-1', status: 'Draft', period_start: '2026-01-01', period_end: '2026-01-15' }])
  renderPage()
  expect(await screen.findByText('OLD')).toBeTruthy()
  setupApi([{ payroll_id: 'NEW', emp_id: 'EMP-1', status: 'Released', period_start: '2026-02-01', period_end: '2026-02-15' }])
  await act(async () => publishReconnected())
  expect(await screen.findByText('NEW')).toBeTruthy()
  expect(screen.queryByText('OLD')).toBeNull()
})
