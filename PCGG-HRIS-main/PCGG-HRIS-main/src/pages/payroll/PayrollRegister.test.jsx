// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import PayrollRegister from './PayrollRegister'

const records = [
  {
    payroll_id: 'PAY-2026-10-A-001', emp_id: 'EMP-001', period_start: '2026-10-01', period_end: '2026-10-15',
    status: 'Released', basic_pay: 11000, allowances: { rice: 750 }, holiday_pay: 0,
    deductions: { tax: 0, gsis: 990, sss: 0, philhealth: 275, pagibig: 50, lwop: 500, GINHAWA_EMERG: 1250 },
    net_pay: 8685, computation_details: {},
  },
  {
    payroll_id: 'PAY-2026-10-B-001', emp_id: 'EMP-001', period_start: '2026-10-16', period_end: '2026-10-31',
    status: 'Draft', basic_pay: 11000, allowances: { rice: 750 }, holiday_pay: 0,
    deductions: { gsis: 990, philhealth: 275, pagibig: 50 }, net_pay: 10435, computation_details: {},
  },
]

const mocks = vi.hoisted(() => ({ role: 'Payroll Officer' }))

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: { role: mocks.role },
    isHR: () => mocks.role === 'HR Administrator',
    isPayroll: () => mocks.role === 'Payroll Officer',
  }),
}))
vi.mock('../../context/DataContext', () => ({
  useData: () => ({
    getPayrollRecords: () => Promise.resolve(records),
    getEmployees: () => Promise.resolve([{ emp_id: 'EMP-001', first_name: 'Ana', last_name: 'Reyes' }]),
  }),
}))
vi.mock('../../utils/api', () => ({
  apiGet: vi.fn(path => Promise.resolve(path === '/deductions/types'
    ? [{ deduction_code: 'GINHAWA_EMERG', name: 'Ginhawa Emergency Loan' }]
    : [])),
}))

beforeEach(() => { mocks.role = 'Payroll Officer' })
afterEach(cleanup)

const open = (url = '/payroll/register') => render(
  <MemoryRouter initialEntries={[url]}><PayrollRegister /></MemoryRouter>
)

test('lays out income with LWOP negative, deductions with loans by name, and allowances as credits', async () => {
  open('/payroll/register?period=2026-10&cutoff=A')
  const table = await screen.findByRole('table')

  const headers = within(table).getAllByRole('columnheader').map(cell => cell.textContent)
  expect(headers).toEqual(expect.arrayContaining([
    'Income', 'Deductions', 'Allowances (added to pay)', 'Less: LWOP', 'GSIS Life & Retirement', 'Ginhawa Emergency Loan', 'Rice Subsidy', 'Net Pay',
  ]))
  expect(headers).not.toContain('SSS Contribution')

  const row = within(table).getByText('Reyes, Ana').closest('tr')
  const cells = within(row).getAllByRole('cell').map(cell => cell.textContent)
  expect(cells).toContain('(500.00)')
  expect(cells).toContain('1,250.00')
  expect(cells).toContain('8,685.00')
  expect(screen.getByText('October 1–15, 2026')).toBeTruthy()
})

test('filters to the chosen cut-off and status and explains an empty result', async () => {
  open('/payroll/register?status=Draft')
  await screen.findByRole('table')
  expect(screen.getAllByText('Reyes, Ana')).toHaveLength(1)

  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'Released' } })
  fireEvent.change(screen.getByLabelText('Cut-off'), { target: { value: 'B' } })
  expect(await screen.findByText('No payroll records match these filters.')).toBeTruthy()
})

test('prints the register from the print button', async () => {
  const print = vi.spyOn(window, 'print').mockImplementation(() => {})
  open()
  await screen.findByRole('table')
  fireEvent.click(screen.getByRole('button', { name: 'Print Payroll Register' }))
  expect(print).toHaveBeenCalledOnce()
})

test('regular employees cannot open the register', () => {
  mocks.role = 'Employee'
  open()
  expect(screen.getByText('You do not have permission to view the payroll register.')).toBeTruthy()
  expect(screen.queryByRole('table')).toBeNull()
})

test('date sorting keeps each payroll calculation attached to its record and totals visible rows', async () => {
  open()
  const table = await screen.findByRole('table')
  fireEvent.change(screen.getByLabelText('Sort payroll register'), { target: { value: 'newest' } })
  const bodyRows = table.querySelectorAll('tbody tr')
  expect(bodyRows).toHaveLength(2)
  expect(bodyRows[0].textContent).toContain('10,435.00')
  expect(bodyRows[0].textContent).not.toContain('1,250.00')
  expect(bodyRows[1].textContent).toContain('8,685.00')
  expect(bodyRows[1].textContent).toContain('1,250.00')
  expect(table.querySelector('tfoot').textContent).toContain('19,120.00')

  fireEvent.click(screen.getByRole('button', { name: 'Search payroll register', exact: true }))
  fireEvent.change(screen.getByRole('combobox', { name: 'Search payroll register by name or ID' }), {
    target: { value: 'not-an-employee' },
  })
  expect(table.querySelectorAll('tbody tr')).toHaveLength(0)
  expect(table.querySelector('tfoot').textContent).toContain('TOTAL (0)')
  expect(table.querySelector('tfoot').lastElementChild.lastElementChild.textContent).toBe('0.00')
})
