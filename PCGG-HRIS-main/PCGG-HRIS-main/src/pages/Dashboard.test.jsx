// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Chart as ChartJS } from 'chart.js'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import Dashboard from './Dashboard'

const { auth, data, charts } = vi.hoisted(() => ({
  auth: { user: null },
  data: {
    getEmployees: vi.fn(),
    getAttendance: vi.fn(),
    getPayrollRecords: vi.fn(),
    getPayrollSummary: vi.fn(),
  },
  charts: [],
}))

vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../context/DataContext', () => ({ useData: () => data }))
vi.mock('../components/PageGuide', () => ({ default: () => null }))
vi.mock('react-chartjs-2', () => ({
  Pie: props => { charts.push(props); return <div data-testid="pie-chart" /> },
  Bar: props => { charts.push(props); return <div data-testid="bar-chart" /> },
}))

const palette = ['#E1AD01', '#8091B3', '#F0D680', '#B3BDD1', '#C7A23C', '#99A7C2', '#F6E6B3', '#CCD3E0']
const user = {
  emp_id: 'DEMO-001',
  first_name: 'Sample',
  department: 'Demo Office',
  position: 'Analyst',
  leave_balances: { vacation_leave: 12, sick_leave: 10 },
}
const employees = [
  {
    ...user, last_name: 'Reyes', status: 'Active', employee_type: 'Permanent',
    plantilla_id: 1, official_department_name: 'Demo Office',
    date_hired: `${new Date().getFullYear()}-01-01`,
    pds: { sex: 'Female', date_of_birth: `${new Date().getFullYear() - 62}-01-01`, civil_status: 'Single' },
  },
  {
    ...user, emp_id: 'DEMO-002', status: 'Active', employee_type: 'Casual',
    pds: { sex: 'Male', date_of_birth: `${new Date().getFullYear() - 28}-01-01`, civil_status: 'Married' },
  },
]
const payroll = { payroll_id: 'DEMO-PAY', emp_id: user.emp_id, period_start: '2026-11-01', period_end: '2026-11-15', net_pay: 15000, status: 'Draft' }

beforeEach(() => {
  vi.clearAllMocks()
  charts.length = 0
  auth.user = { ...user, role: 'HR Administrator' }
  data.getEmployees.mockResolvedValue(employees)
  data.getAttendance.mockResolvedValue([{ emp_id: user.emp_id, status: 'Present' }])
  data.getPayrollRecords.mockResolvedValue([payroll])
  data.getPayrollSummary.mockResolvedValue({ draft_count: 1, released_count: 2, released_net_total: 30000, recent: [payroll] })
})
afterEach(cleanup)

function openDashboard() {
  return render(<MemoryRouter><Dashboard /></MemoryRouter>)
}

describe('dashboard presentation', () => {
  test('uses the gold/navy-tint palette for every chart without changing headcount data', async () => {
    openDashboard()
    await screen.findByText('2 active')
    expect(screen.getAllByTestId('pie-chart')).toHaveLength(3)
    expect(screen.getAllByTestId('bar-chart')).toHaveLength(6)
    for (const chart of charts) {
      for (const dataset of chart.data.datasets) {
        expect(dataset.backgroundColor.length).toBeGreaterThan(0)
        expect(dataset.backgroundColor.every(color => palette.includes(color))).toBe(true)
      }
    }
    const genderChart = charts.findLast(chart => chart.data.labels.includes('Female'))
    expect(genderChart.data.labels).toEqual(['Female', 'Male'])
    expect(genderChart.data.datasets[0].data).toEqual([1, 1])
    expect(ChartJS.defaults.font.family).toContain('Mulish Variable')
    const card = screen.getByText('Total Headcount').parentElement
    expect(card.style.background).toBe('rgb(0, 35, 102)')
    expect(screen.getByText('2 active').style.color).toBe('rgb(225, 173, 1)')
  })

  test('lists employees reaching the CSC compulsory retirement age of 65', async () => {
    const year = new Date().getFullYear()
    data.getEmployees.mockResolvedValue([
      ...employees,
      { ...employees[1], emp_id: 'DEMO-003', first_name: 'Past', last_name: 'Retiree', pds: { date_of_birth: `${year - 66}-03-01` } },
      { ...employees[1], emp_id: 'DEMO-004', first_name: 'Far', last_name: 'Future', pds: { date_of_birth: `${year - 40}-03-01` } },
      { ...employees[1], emp_id: 'DEMO-005', first_name: 'Gone', last_name: 'Inactive', status: 'Inactive', pds: { date_of_birth: `${year - 62}-03-01` } },
      { ...employees[1], emp_id: 'DEMO-006', first_name: 'No', last_name: 'Birthdate', pds: {} },
    ])
    openDashboard()
    expect(await screen.findByText('Sample Reyes')).toBeTruthy()
    expect(screen.getByText('Past Retiree')).toBeTruthy()
    expect(screen.getByText('PAST 65')).toBeTruthy()
    expect(screen.queryByText('Far Future')).toBeNull()
    expect(screen.queryByText('Gone Inactive')).toBeNull()
    expect(screen.getByText(/Compulsory retirement at age 65/)).toBeTruthy()
    expect(screen.getByText(/1 active employee without a valid birth date is excluded/)).toBeTruthy()
  })

  test('keeps every forecast employee below the paired forecast and tenure charts', async () => {
    const year = new Date().getFullYear()
    data.getEmployees.mockResolvedValue(Array.from({ length: 30 }, (_, index) => ({
      ...employees[0],
      emp_id: `FORECAST-${index}`,
      first_name: `Employee ${index}`,
      pds: { date_of_birth: `${year - 62}-01-01` },
    })))
    openDashboard()
    const region = await screen.findByRole('region', { name: 'Employees in retirement forecast' })
    expect(region.tabIndex).toBe(0)
    const table = within(region).getByRole('table', { name: 'Compulsory retirement forecast' })
    expect(within(table).getAllByRole('row')).toHaveLength(31)
    expect(within(table).getAllByRole('columnheader').map(cell => cell.textContent)).toEqual([
      'Employee', 'Office', 'Retirement date',
    ])
    expect(within(table).getByText('Employee 29 Reyes')).toBeTruthy()
    const retirementCard = screen.getByRole('heading', { name: 'Retirement Forecast (Next 5 Years)' }).closest('.dashboard-forecast-grid > div')
    const tenureCard = screen.getByRole('heading', { name: 'Tenure Distribution' }).closest('.dashboard-forecast-grid > div')
    expect(retirementCard).toBeTruthy()
    expect(tenureCard).toBeTruthy()
    expect(retirementCard).not.toBe(tenureCard)
    expect(retirementCard.parentElement).toBe(tenureCard.parentElement)
    expect(retirementCard.querySelector('.dashboard-forecast-chart')).toBeTruthy()
    expect(tenureCard.querySelector('.dashboard-forecast-chart')).toBeTruthy()
    expect(retirementCard.contains(region)).toBe(false)
    const details = screen.getByRole('region', { name: 'Compulsory Retirement Employee List' })
    expect(details.contains(region)).toBe(true)
    expect(retirementCard.parentElement.nextElementSibling).toBe(details)
  })

  test.each([
    ['Regular Employee', 'My Dashboard'],
    ['Department Supervisor', 'Team Dashboard'],
    ['HR Administrator', 'Workforce Dashboard'],
    ['Super Administrator', 'Workforce Dashboard'],
    ['Payroll Officer', 'Payroll Dashboard'],
    ['Finance / Auditor', 'Payroll Dashboard'],
  ])('preserves the %s dashboard and navy metric cards', async (role, heading) => {
    auth.user = { ...user, role }
    const { container } = openDashboard()
    expect(screen.getByRole('heading', { name: heading })).toBeTruthy()
    await waitFor(() => {
      expect(data.getEmployees.mock.calls.length + data.getAttendance.mock.calls.length).toBeGreaterThan(0)
    })
    expect([...container.querySelectorAll('div')].some(element => element.style.background === 'rgb(0, 35, 102)')).toBe(true)
  })

  test('keeps status labels readable with navy text on gold', async () => {
    auth.user = { ...user, role: 'Payroll Officer' }
    openDashboard()
    const badge = await screen.findByText('Draft', { selector: 'span' })
    expect(badge.style.background).toBe('rgb(225, 173, 1)')
    expect(badge.style.color).toBe('rgb(0, 35, 102)')
    expect(screen.getByText('₱15,000')).toBeTruthy()
  })

  test('redraws canvas charts when Mulish finishes loading', async () => {
    let finishLoading
    const ready = new Promise(resolve => { finishLoading = resolve })
    const previousFonts = Object.getOwnPropertyDescriptor(document, 'fonts')
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } })
    const update = vi.fn()
    ChartJS.instances.fontTest = { update }
    try {
      openDashboard()
      finishLoading()
      await waitFor(() => expect(update).toHaveBeenCalledWith('none'))
    } finally {
      delete ChartJS.instances.fontTest
      if (previousFonts) Object.defineProperty(document, 'fonts', previousFonts)
      else delete document.fonts
    }
  })
})
