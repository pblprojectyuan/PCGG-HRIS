// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Chart as ChartJS } from 'chart.js'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import Dashboard, { DashboardAnalytics } from './Dashboard'
import { apiGet } from '../utils/api'
import { ThemeProvider, THEME_STORAGE_KEY } from '../context/ThemeContext'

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
vi.mock('../components/PdsComplianceNotice', () => ({ default: () => <p>PDS dashboard reminder</p> }))
vi.mock('../components/PdsOverduePanel', () => ({ default: () => <p>Overdue compliance follow-up</p> }))
vi.mock('./QmodsimCharts', () => ({
  ArrivalsChart: () => null,
  AttendanceChart: () => null,
  BiometricCharts: () => null,
  BufferChart: () => null,
  QueueCharts: () => null,
  RiskCharts: () => null,
  StrategyCharts: () => null,
}))
vi.mock('../utils/api', async importOriginal => ({
  ...await importOriginal(),
  apiGet: vi.fn(),
}))
vi.mock('react-chartjs-2', () => ({
  Pie: props => { charts.push(props); return <div data-testid="pie-chart" /> },
  Bar: props => { charts.push(props); return <div data-testid="bar-chart" /> },
  Line: props => { charts.push(props); return <div data-testid="line-chart" /> },
}))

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
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
  vi.clearAllMocks()
  charts.length = 0
  auth.user = { ...user, role: 'HR Administrator' }
  data.getEmployees.mockResolvedValue(employees)
  const firstMonday = new Date()
  firstMonday.setDate(1)
  firstMonday.setDate(1 + (8 - firstMonday.getDay()) % 7)
  data.getAttendance.mockResolvedValue([{ emp_id: user.emp_id,
    date: `${firstMonday.getFullYear()}-${String(firstMonday.getMonth() + 1).padStart(2, '0')}-${String(firstMonday.getDate()).padStart(2, '0')}`,
    status: 'Present' }])
  data.getPayrollRecords.mockResolvedValue([payroll])
  data.getPayrollSummary.mockResolvedValue({ draft_count: 1, released_count: 2, released_net_total: 30000, recent: [payroll] })
  apiGet.mockImplementation(url => url === '/dashboard/qmodsim'
    ? Promise.resolve({
      scenario: { id: 'pcgg-demo-v2', version: 2, source: 'database_observations' },
      provenance: { arrivals: 'Synthetic test observations', m6: 'Synthetic embeddings only' },
      model_inputs: { seed: 20261124 },
      results: {
        m1: { expected_arrivals: 10, peak_rate_per_min: 5, service_mean_seconds: 8 },
        m2: { terminals: 4, capacity: 12, mean_wait_minutes: 0.1, blocking_probability: 0.01 },
        m3: { stationary_state_share: { 'On-Time': 0.7 } },
        m4: {
          iterations: 20000,
          scenarios: [{
            name: 'Payroll / DTR tampering',
            analytic_ale_php: 1515000,
            estimated_ale_php: 1510000,
            ale_ci95_php: [1490000, 1530000],
            var95_php: 4390000,
            cvar95_php: 6090000,
            ale_after_controls_php: 682000,
            rosi: 1.38,
            loss_exceedance_curve: [{ annual_loss_php: 1000000, probability: 0.6 }],
          }],
        },
        m5: {
          synthetic_employee_strategy_mix: { Honest: 1 },
          synthetic_control_strategy_mix: { 'Standard 2D': 1 },
          illustrative_game_value_php: 0,
          equilibrium_deviation_gain_php: 0,
        },
        m6: {
          quantised_marginal_entropy_bits: 32,
          nominal_embedding_entropy_bits: 64,
          participation_ratio_effective_dim: 12,
          eer: 0.01,
          operating_point: { target_fmr: 0.001, fmr: 0.001, fnmr: 0.02 },
          roc_curve: [{ fmr: 0.01, genuine_accept_rate: 0.98 }],
          token_entropy_bits_secure: { measured: 128, nominal: 128 },
          token_entropy_bits_weak: { measured: 24, nominal: 36.5 },
          probability_success_1000_guesses: 0.63,
        },
        m7: {
          single_unit_chain_availability: 0.99,
          illustrative_two_unit_chain_availability: 0.999,
          buffer_hours: 72,
          buffered_sync_probability: 0.995,
        },
      },
    })
    : Promise.resolve({
    pending_total: 0,
    queues: ['pass-slips', 'overtime', 'shift-changes', 'dtr-corrections', 'internal-reports', 'administrative-cases', 'licenses'].map(key => ({ key, total: 0, rows: [] })),
    incomplete_proofs: { total: 0, page: 1, per_page: 5, rows: [] },
    }))
})
afterEach(() => { cleanup(); localStorage.clear(); delete document.documentElement.dataset.theme })

function openDashboard() {
  return render(<ThemeProvider><MemoryRouter><Dashboard /></MemoryRouter></ThemeProvider>)
}

function openAnalytics() {
  return render(<ThemeProvider><MemoryRouter><DashboardAnalytics /></MemoryRouter></ThemeProvider>)
}

describe('dashboard modules', () => {
  test('employee overview places payslips before attendance and wraps position text', async () => {
    auth.user = { ...user, role: 'Regular Employee', position: 'A very long position title' }
    data.getAttendance.mockResolvedValue([{ log_id: 'A1', date: '2026-11-01', time_in: '08:00', time_out: '17:00', status: 'Present' }])
    apiGet.mockResolvedValue([])
    const { container } = openDashboard()
    await screen.findByText('08:00')
    const position = screen.getByText('A very long position title')
    expect(position.style.fontSize).toBe('20px')
    expect(position.style.overflowWrap).toBe('anywhere')
    expect(screen.getByText('Recent payslips').compareDocumentPosition(screen.getByText('Recent attendance')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const attendanceCard = screen.getByText('Recent attendance').closest('.card')
    const payslipCard = screen.getByText('Recent payslips').closest('.card')
    expect(within(payslipCard).getByRole('link', { name: /View All/ }).getAttribute('href')).toBe('/my-payslips')
    expect(payslipCard.nextElementSibling).toBe(attendanceCard)
    expect(container.querySelector('.dashboard-attendance-table').textContent).toContain('Time out')
  })

  test('employee leave credits come from the live leave summary and link to the Leave page', async () => {
    auth.user = { ...user, role: 'Regular Employee' }
    apiGet.mockImplementation(url => Promise.resolve(url === '/leave/summary'
      ? { balances: { vacation_leave: 7.5, sick_leave: 4 } }
      : []))
    openDashboard()
    // The credits saved at sign-in say 12 and 10; the live summary says 7.5 and 4.
    const vacation = (await screen.findByText('Vacation Leave Balance')).closest('div[style]').parentElement
    await waitFor(() => expect(within(vacation).getByText('7.5')).toBeTruthy())
    expect(within(screen.getByText('Sick Leave Balance').closest('div[style]').parentElement).getByText('4')).toBeTruthy()
    expect(apiGet).toHaveBeenCalledWith('/leave/summary')
    expect(screen.getByRole('link', { name: 'View leave credits and history' }).getAttribute('href')).toBe('/leave')
  })

  test('employee leave credits fall back to the credits saved at sign-in when the summary cannot load', async () => {
    auth.user = { ...user, role: 'Regular Employee' }
    apiGet.mockImplementation(url => (url === '/leave/summary' ? Promise.reject(new Error('offline')) : Promise.resolve([])))
    openDashboard()
    const vacation = (await screen.findByText('Vacation Leave Balance')).closest('div[style]').parentElement
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/leave/summary'))
    expect(within(vacation).getByText('12')).toBeTruthy()
  })

  test('employee request activity updates without reopening the dashboard', async () => {
    let refresh
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    const original = window.setInterval
    vi.spyOn(window, 'setInterval').mockImplementation((callback, delay, ...args) => {
      if (delay === 20000) refresh = callback
      return original(callback, delay, ...args)
    })
    auth.user = { ...user, role: 'Regular Employee' }
    apiGet.mockResolvedValue([])
    openDashboard()
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/dtr-corrections'))
    apiGet.mockImplementation(url => Promise.resolve(url === '/dtr-corrections'
      ? [{ id: 1, emp_id: user.emp_id, correction_date: '2026-01-01', status: 'Approved' }]
      : []))
    await act(async () => { await refresh() })
    expect(screen.getByText('DTR correction')).toBeTruthy()
    expect(screen.getByText('Approved')).toBeTruthy()
    vi.restoreAllMocks()
  })

  test('regular employee Updates emphasizes their reminder without showing other overdue personnel', () => {
    auth.user.role = 'Regular Employee'
    openDashboard()
    expect(screen.getByText('PDS dashboard reminder')).toBeTruthy()
    expect(screen.queryByText('Overdue compliance follow-up')).toBeNull()
  })

  test.each(['HR Administrator', 'Super Administrator'])('%s Updates folds overdue personnel into the PDS proof table instead of a separate panel', role => {
    auth.user.role = role
    openDashboard()
    expect(screen.queryByText('Overdue compliance follow-up')).toBeNull()
    expect(screen.queryByText('PDS dashboard reminder')).toBeNull()
  })

  test.each(['Department Supervisor', 'Payroll Officer', 'Finance / Auditor'])('%s does not see another role’s PDS reminder or HR overdue list', role => {
    auth.user.role = role
    openDashboard()
    expect(screen.queryByText('PDS dashboard reminder')).toBeNull()
    expect(screen.queryByText('Overdue compliance follow-up')).toBeNull()
  })

  test('dark appearance recolors the retirement forecast and pie canvases', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    openAnalytics()
    await screen.findByText('Sample Reyes')
    const forecast = charts.find(chart => chart.data.datasets.some(item => item.label === 'Retiring Employees'))
    expect(forecast.data.datasets[0].borderColor).toBe('#64b1e4')
    expect(forecast.data.datasets[0].pointBackgroundColor).toBe('#0c1118')
    expect(forecast.options.scales.y.ticks.color).toBe('#c6d0dc')
    expect(forecast.options.scales.y.grid.color).toBe('#263140')
    const pie = charts.find(chart => chart.data.labels.includes('Female'))
    expect(pie.data.datasets[0].borderColor).toBe('#0c1118')
    expect(pie.options.plugins.workforcePieDepth).toEqual({ label: '#c6d0dc', line: '#4e5f73' })
  })

  test('Analytics uses recorded data without a demo toggle', async () => {
    openAnalytics()
    await screen.findByText('Sample Reyes')
    expect(screen.queryByRole('checkbox', { name: 'Demo data' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'ATTENDANCE & ABSENTEES' })).toBeNull()
    expect(screen.queryByText('Demo Employee 060')).toBeNull()
    expect(data.getEmployees).toHaveBeenCalledTimes(1)
    expect(data.getAttendance).not.toHaveBeenCalled()
    const realGender = charts.findLast(chart => chart.data.labels.includes('Female'))
    expect(realGender.data.datasets[0].data.reduce((sum, value) => sum + value, 0)).toBe(2)
  })

  test('hover and focus do not open details; clicking opens a modal with the correct employees', async () => {
    data.getEmployees.mockResolvedValue([...employees, {
      emp_id: 'INACTIVE-1', first_name: 'Inactive', last_name: 'Person', status: 'Inactive',
    }])
    openDashboard()
    await screen.findByText('2 active')
    const total = screen.getByRole('button', { name: 'Show Total Headcount details' })
    fireEvent.mouseEnter(total.parentElement)
    fireEvent.focus(total)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(total)
    const panel = screen.getByRole('dialog', { name: 'Total Headcount details' })
    expect(panel.getAttribute('aria-modal')).toBe('true')
    expect(document.body.style.overflow).toBe('hidden')
    expect(within(panel).getByText('Inactive Person')).toBeTruthy()
    expect(within(panel).getByRole('table').querySelectorAll('tbody tr')).toHaveLength(3)
    // Status pills narrow the list; the footer says how many are shown.
    fireEvent.click(within(panel).getByRole('button', { name: /^Active/ }))
    expect(within(panel).getByRole('table').querySelectorAll('tbody tr')).toHaveLength(2)
    expect(within(panel).getByText('Showing 2 of 3')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: /^All/ }))
    expect(within(panel).getByRole('link', { name: /Open Employee List/ }).getAttribute('href')).toBe('/employees')
    fireEvent.mouseLeave(total.parentElement)
    expect(screen.getByRole('dialog')).toBe(panel)
    fireEvent.click(within(panel).getByRole('button', { name: 'Close Total Headcount details' }))
    expect(panel.dataset.closing).toBe('true')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(total)
    expect(document.body.style.overflow).not.toBe('hidden')
    const active = screen.getByRole('button', { name: 'Show Active Employees details' })
    fireEvent.keyDown(active, { key: 'Enter' })
    const activePanel = screen.getByRole('dialog', { name: 'Active Employees details' })
    expect(within(activePanel).queryByText('Inactive Person')).toBeNull()
    expect(within(activePanel).getByRole('table').querySelectorAll('tbody tr')).toHaveLength(2)
    fireEvent(activePanel, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  test('Space opens the modal and backdrop click dismisses it', async () => {
    openDashboard()
    await screen.findByText('2 active')
    fireEvent.keyDown(screen.getByRole('button', { name: 'Show Total Headcount details' }), { key: ' ' })
    const modal = screen.getByRole('dialog')
    fireEvent.click(within(modal).getByRole('table'))
    expect(modal.dataset.closing).toBe('false')
    fireEvent.click(modal)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  test('draft details load the entire Draft-filtered list only when opened and support retry', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    data.getPayrollRecords.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([payroll])
    openDashboard()
    await screen.findByText('2 active')
    expect(data.getPayrollRecords).not.toHaveBeenCalled()
    const trigger = screen.getByRole('button', { name: 'Show Draft Payrolls details' })
    fireEvent.click(trigger)
    expect((await screen.findByRole('alert')).textContent).toContain('Draft payroll records could not be loaded.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry drafts' }))
    const record = await screen.findByRole('link', { name: 'DEMO-PAY' })
    expect(record.getAttribute('href')).toBe('/payroll')
    expect(data.getPayrollRecords).toHaveBeenLastCalledWith({ status: 'Draft' })
    fireEvent.click(screen.getByRole('button', { name: 'Close Draft Payrolls details' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Draft Payrolls details' })).toBeNull())
    log.mockRestore()
  })

  test('Updates shows the headcount, active and draft payroll cards without any charts', async () => {
    openDashboard()
    expect(screen.getByRole('heading', { name: 'Workforce Updates' })).toBeTruthy()
    await screen.findByText('2 active')
    expect(screen.getByText('Total Headcount')).toBeTruthy()
    expect(screen.getByText('Active Employees')).toBeTruthy()
    expect(screen.getByText('Draft Payrolls')).toBeTruthy()
    expect(screen.getByText('100.0% of total')).toBeTruthy()
    expect(screen.queryByTestId('pie-chart')).toBeNull()
    expect(screen.queryByTestId('bar-chart')).toBeNull()
    expect(screen.queryByText('WORKFORCE DEMOGRAPHICS')).toBeNull()
  })

  test('Analytics shows the charts without the summary cards', async () => {
    openAnalytics()
    expect(screen.getByRole('heading', { name: 'Workforce Analytics' })).toBeTruthy()
    expect(await screen.findByText('WORKFORCE DEMOGRAPHICS')).toBeTruthy()
    expect(screen.getAllByTestId('pie-chart').length).toBeGreaterThan(0)
    expect(screen.queryByText('Total Headcount')).toBeNull()
    expect(screen.queryByText('Draft Payrolls')).toBeNull()
    expect(apiGet).toHaveBeenCalledWith('/dashboard/qmodsim')
  })

  test('Active Employees reads sensibly before any employees load', async () => {
    data.getEmployees.mockResolvedValue([])
    openDashboard()
    expect(await screen.findByText('No employees yet')).toBeTruthy()
    expect(screen.queryByText(/NaN/)).toBeNull()
  })

  test('regular employee analytics redirects to their dashboard', async () => {
    auth.user.role = 'Regular Employee'
    render(<ThemeProvider><MemoryRouter initialEntries={['/dashboard/analytics']}>
      <Routes>
        <Route path="/dashboard/analytics" element={<DashboardAnalytics />} />
        <Route path="/dashboard" element={<p>Personal dashboard</p>} />
      </Routes>
    </MemoryRouter></ThemeProvider>)
    expect(await screen.findByText('Personal dashboard')).toBeTruthy()
    expect(data.getEmployees).not.toHaveBeenCalled()
  })

  test('supervisors use the server-scoped employee list without fetching payroll', async () => {
    auth.user.role = 'Department Supervisor'
    openAnalytics()
    await screen.findByText('Sample Reyes')
    expect(data.getEmployees).toHaveBeenCalledTimes(1)
    expect(data.getPayrollSummary).not.toHaveBeenCalled()
  })

  test.each(['Payroll Officer', 'Finance / Auditor', 'Recruitment Officer'])(
    'Analytics redirects %s to Updates', async role => {
      auth.user = { ...user, role }
      render(<ThemeProvider><MemoryRouter initialEntries={['/dashboard/analytics']}>
        <Routes><Route path="/dashboard/analytics" element={<DashboardAnalytics />} /><Route path="/dashboard" element={<p>Updates page</p>} /></Routes>
      </MemoryRouter></ThemeProvider>)
      expect(await screen.findByText('Updates page')).toBeTruthy()
      expect(data.getEmployees).not.toHaveBeenCalled()
      expect(apiGet).not.toHaveBeenCalled()
    })
})

describe('dashboard presentation', () => {
  test('uses two layered pies, three department waves and only a linear retirement forecast', async () => {
    openAnalytics()
    await screen.findByText('WORKFORCE DEMOGRAPHICS')
    expect(screen.getByRole('heading', { name: 'PREDICTIVE ANALYSIS' })).toBeTruthy()
    await waitFor(() => expect(screen.getAllByTestId('pie-chart')).toHaveLength(2))
    await screen.findByText('Sample Reyes')
    await waitFor(() => expect(screen.getAllByTestId('line-chart')).toHaveLength(4))
    expect(screen.queryByTestId('bar-chart')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Civil Status' })).toBeNull()
    const retirement = charts.findLast(chart => chart.data.datasets[0].label === 'Retiring Employees')
    expect(retirement.data.datasets).toHaveLength(1)
    expect(retirement.data.datasets[0]).toMatchObject({ tension: 0, fill: false, borderColor: '#3181b9', pointBackgroundColor: '#ffffff' })
    expect(retirement.options.scales.y.grid.color).toBe('#e1e4e9')
    expect(retirement.options.scales.x.ticks.color).toBe('#69717e')
    expect(screen.getByRole('heading', { name: 'Retirement Forecast (Next 5 Years)' })
      .closest('.dashboard-retirement-card').classList.contains('workforce-chart')).toBe(true)
    expect(retirement.data.labels).toHaveLength(5)
    expect(retirement.data.datasets[0].data.reduce((sum, value) => sum + value, 0)).toBe(1)
    expect(retirement.options.scales.x.title.text).toBe('Year')
    expect(retirement.options.scales.y.title.text).toBe('Retiring employees')
    for (const name of ['Tenure Distribution', 'Leave Utilization Rate', 'Attrition Risk Indicators']) {
      expect(screen.queryByRole('heading', { name })).toBeNull()
    }
    const genderChart = charts.findLast(chart => chart.data.labels.includes('Female'))
    expect(genderChart.data.labels).toEqual(['Female', 'Male'])
    expect(genderChart.data.datasets[0].data).toEqual([1, 1])
    expect(genderChart.plugins[0].id).toBe('workforcePieDepth')
    expect(ChartJS.defaults.font.family).toContain('Mulish Variable')
  })

  test('keeps the navy and gold summary cards on Updates', async () => {
    openDashboard()
    await screen.findByText('2 active')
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
    openAnalytics()
    expect(await screen.findByText('Sample Reyes')).toBeTruthy()
    expect(screen.getByText('Past Retiree')).toBeTruthy()
    expect(screen.getByText('PAST 65')).toBeTruthy()
    expect(screen.queryByText('Far Future')).toBeNull()
    expect(screen.queryByText('Gone Inactive')).toBeNull()
    expect(screen.getByText(/Compulsory retirement at age 65/)).toBeTruthy()
    expect(screen.getByText(/1 active employee without a valid birth date is excluded/)).toBeTruthy()
  })

  test('keeps every forecast employee below the single retirement chart', async () => {
    const year = new Date().getFullYear()
    data.getEmployees.mockResolvedValue(Array.from({ length: 30 }, (_, index) => ({
      ...employees[0],
      emp_id: `FORECAST-${index}`,
      first_name: `Employee ${index}`,
      pds: { date_of_birth: `${year - 62}-01-01` },
    })))
    openAnalytics()
    const region = await screen.findByRole('region', { name: 'Employees in retirement forecast' })
    expect(region.tabIndex).toBe(0)
    const table = within(region).getByRole('table', { name: 'Compulsory retirement forecast' })
    expect(within(table).getAllByRole('row')).toHaveLength(31)
    expect(within(table).getAllByRole('columnheader').map(cell => cell.textContent)).toEqual([
      'Employee', 'Office', 'Retirement date',
    ])
    expect(within(table).getByText('Employee 29 Reyes')).toBeTruthy()
    const retirementCard = screen.getByRole('heading', { name: 'Retirement Forecast (Next 5 Years)' }).closest('.dashboard-forecast-grid > div')
    expect(retirementCard).toBeTruthy()
    expect(retirementCard.parentElement.children).toHaveLength(1)
    expect(retirementCard.querySelector('.dashboard-forecast-chart')).toBeTruthy()
    expect(retirementCard.contains(region)).toBe(false)
    const details = screen.getByRole('region', { name: 'Compulsory Retirement Employee List' })
    expect(details.classList.contains('workforce-chart')).toBe(true)
    expect(details.querySelectorAll('.retirement-stat')).toHaveLength(2)
    expect(details.contains(region)).toBe(true)
    const models = retirementCard.parentElement.nextElementSibling
    expect(models.getAttribute('aria-label')).toBe('Attendance and biometric predictive models')
    expect(models.nextElementSibling).toBe(details)
  })

  test.each([
    ['Regular Employee', 'My Updates'],
    ['Department Supervisor', 'Team Updates'],
    ['HR Administrator', 'Workforce Updates'],
    ['Super Administrator', 'Workforce Updates'],
    ['Payroll Officer', 'Payroll Updates'],
    ['Finance / Auditor', 'Payroll Updates'],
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
