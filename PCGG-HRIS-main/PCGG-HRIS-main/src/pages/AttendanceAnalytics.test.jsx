// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import AttendanceAnalytics from './AttendanceAnalytics'
import { buildAnalyticsDemoEmployees } from '../modules/core-hr/analytics-demo'
import { ThemeProvider, THEME_STORAGE_KEY } from '../context/ThemeContext'

const { getAttendance, charts } = vi.hoisted(() => ({ getAttendance: vi.fn(), charts: [] }))
vi.mock('../context/DataContext', () => ({ useData: () => ({ getAttendance }) }))
vi.mock('../modules/core-hr/attendance-analytics', async original => ({
  ...await original(), philippineToday: () => '2026-11-11',
}))
vi.mock('react-chartjs-2', () => ({ Bar: props => { charts.push(props); return <div data-testid="attendance-chart" /> } }))
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
})
afterEach(() => { cleanup(); vi.clearAllMocks(); charts.length = 0; vi.unstubAllGlobals(); localStorage.clear(); delete document.documentElement.dataset.theme })
const employees = buildAnalyticsDemoEmployees(new Date(2026, 10, 11))
const openPicker = () => {
  fireEvent.click(screen.getByRole('button', { name: /^Attendance date range:/ }))
  return screen.getByRole('dialog', { name: 'Choose attendance date range' })
}
const done = picker => fireEvent.click(within(picker).getByRole('button', { name: 'Done' }))

test('demo starts with a compact monthly range and grouped chart, with no calendar below or network calls', () => {
  render(<AttendanceAnalytics demo employees={employees} />, { wrapper: ThemeProvider })
  expect(getAttendance).not.toHaveBeenCalled()
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getAllByTestId('attendance-chart')).toHaveLength(1)
  expect(screen.getByText('8', { selector: 'strong' })).toBeTruthy()
  const chart = charts.at(-1)
  expect(chart.data.datasets.map(item => item.label)).toEqual(['Attendees', 'Absentees'])
  expect(chart.data.datasets[0].data[0]).toBeNull()
  expect(chart.data.datasets.every(item => item.maxBarThickness === 12 && item.borderRadius === 0)).toBe(true)
  expect(chart.data.datasets.map(item => item.backgroundColor)).toEqual(['#3181b9', '#c95d78'])
  expect(chart.options.scales.x.stacked).toBe(false)
  expect(chart.options.scales.y.stacked).toBe(false)
  expect(screen.getByRole('region', { name: 'Attendance and Absence bar chart', exact: true })).toBeTruthy()
  expect(chart.data.datasets[0].data[1] + chart.data.datasets[1].data[1]).toBe(60)
  expect(chart.data.datasets.every(item => item.data.slice(11).every(value => value === null))).toBe(true)
  expect(chart.data.datasets[0].data[10] + chart.data.datasets[1].data[10]).toBe(60)
  expect(screen.getByRole('button', { name: 'Attendance date range: Nov 01, 2026 to Nov 30, 2026' })).toBeTruthy()
  expect(screen.queryByLabelText('Attendance start date')).toBeNull()
  expect(screen.queryByText(/shown by day/i)).toBeNull()
  expect(screen.getByText('Nov 1 → Nov 30')).toBeTruthy()
  expect(chart.options.scales.x.ticks.callback(10)).toBe('Nov 11')
  expect(chart.options.plugins.tooltip.callbacks.title([{ label: '2026-11-11' }])).toBe('Nov 11')
})

test('chart dates include the new year after a range crosses December into January', () => {
  render(<AttendanceAnalytics demo employees={employees} />, { wrapper: ThemeProvider })
  const picker = openPicker()
  fireEvent.click(within(picker).getByRole('button', { name: 'Previous year' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Next month' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Dec 30, 2025' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Jan 03, 2026' }))
  done(picker)
  const chart = charts.at(-1)
  expect(screen.getByText('Dec 30 → Jan 3, 2026')).toBeTruthy()
  expect(chart.data.labels).toEqual(['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03'])
  expect(chart.options.scales.x.ticks.callback(1)).toBe('Dec 31')
  expect(chart.options.scales.x.ticks.callback(2)).toBe('Jan 1, 2026')
  expect(chart.options.scales.x.ticks.callback(3)).toBe('Jan 2, 2026')
  expect(chart.options.plugins.tooltip.callbacks.title([{ label: '2026-01-02' }])).toBe('Jan 2, 2026')
})

test('real mode fetches the bounded month, displays averages and respects reduced motion', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  getAttendance.mockResolvedValue([
    { emp_id: 'A', date: '2026-11-02', status: 'Late' },
    { emp_id: 'B', date: '2026-11-02', status: 'Absent' },
  ])
  render(<AttendanceAnalytics demo={false} employees={[]} />, { wrapper: ThemeProvider })
  await screen.findByTestId('attendance-chart')
  expect(getAttendance).toHaveBeenLastCalledWith({ month: '2026-11' })
  expect(charts.at(-1).options.animation).toBe(false)
  expect(charts.at(-1).data.datasets.map(item => item.data[1])).toEqual([1, 1])
  expect(screen.getAllByText('1.0')).toHaveLength(2)
})

test('dark appearance recolors the attendance chart canvas', () => {
  localStorage.setItem(THEME_STORAGE_KEY, 'dark')
  render(<AttendanceAnalytics demo employees={employees} />, { wrapper: ThemeProvider })
  const chart = charts.at(-1)
  expect(chart.data.datasets.map(item => item.backgroundColor)).toEqual(['#64b1e4', '#e4849e'])
  expect(chart.options.scales.y.ticks.color).toBe('#c6d0dc')
  expect(chart.options.scales.y.grid.color).toBe('#263140')
  expect(chart.options.plugins.legend.labels.color).toBe('#c6d0dc')
})

test('half-month and custom dates apply only on Done; filters update locally', () => {
  render(<AttendanceAnalytics demo employees={employees} />, { wrapper: ThemeProvider })
  let picker = openPicker()
  fireEvent.click(within(picker).getByRole('button', { name: '1–15', exact: true }))
  expect(charts.at(-1).data.labels).toHaveLength(30)
  done(picker)
  expect(charts.at(-1).data.labels).toHaveLength(15)
  expect(charts.at(-1).data.labels.at(-1)).toBe('2026-11-15')
  picker = openPicker()
  fireEvent.click(within(picker).getByRole('button', { name: '16–end', exact: true }))
  done(picker)
  expect(screen.queryByTestId('attendance-chart')).toBeNull()
  expect(screen.getByText(/No recorded working days/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Attendance date range: Nov 16, 2026 to Nov 30, 2026' })).toBeTruthy()
  picker = openPicker()
  fireEvent.click(within(picker).getByRole('button', { name: 'Nov 04, 2026' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Nov 09, 2026' }))
  done(picker)
  expect(charts.at(-1).data.labels).toEqual(['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09'])
  fireEvent.change(screen.getByLabelText('Attendance or absence filter'), { target: { value: 'absentees' } })
  expect(charts.at(-1).data.datasets.map(item => item.label)).toEqual(['Absentees'])
  fireEvent.change(screen.getByLabelText('Attendance or absence filter'), { target: { value: 'attendees' } })
  expect(charts.at(-1).data.datasets.map(item => item.label)).toEqual(['Attendees'])
  fireEvent.change(screen.getByLabelText('Attendance or absence filter'), { target: { value: 'both' } })
  expect(charts.at(-1).data.datasets.map(item => item.label)).toEqual(['Attendees', 'Absentees'])
  expect(getAttendance).not.toHaveBeenCalled()
})

test('multi-month presets request bounded months; in-month selection and Show filters do not refetch', async () => {
  getAttendance.mockResolvedValue([])
  render(<AttendanceAnalytics demo={false} employees={[]} />, { wrapper: ThemeProvider })
  await screen.findByText(/No recorded working days/)
  const picker = openPicker()
  fireEvent.click(within(picker).getByRole('button', { name: 'Last 30 days', exact: true }))
  done(picker)
  await waitFor(() => expect(getAttendance).toHaveBeenCalledTimes(3))
  expect(getAttendance.mock.calls.map(([filter]) => filter)).toEqual([
    { month: '2026-11' }, { month: '2026-10' }, { month: '2026-11' },
  ])
  await screen.findByText(/No recorded working days/)
  fireEvent.change(screen.getByLabelText('Attendance or absence filter'), { target: { value: 'absentees' } })
  const secondPicker = openPicker()
  fireEvent.click(within(secondPicker).getByRole('button', { name: 'Oct 20, 2026' }))
  fireEvent.click(within(secondPicker).getByRole('button', { name: 'Next month' }))
  fireEvent.click(within(secondPicker).getByRole('button', { name: 'Nov 05, 2026' }))
  done(secondPicker)
  expect(getAttendance).toHaveBeenCalledTimes(3)
})

test('real mode reports errors, retries and has an explicit empty range rather than fake zero averages', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  getAttendance.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([])
  render(<AttendanceAnalytics demo={false} employees={[]} />, { wrapper: ThemeProvider })
  expect((await screen.findByRole('alert')).textContent).toContain('Attendance could not be loaded')
  fireEvent.click(screen.getByRole('button', { name: 'Retry attendance' }))
  await screen.findByText(/No recorded working days for this period/)
  expect(screen.getAllByText('—', { selector: 'strong' })).toHaveLength(2)
  expect(screen.queryByTestId('attendance-chart')).toBeNull()
  log.mockRestore()
})

test('365-day ranges load every needed month with at most three requests in flight', async () => {
  let inFlight = 0
  let peak = 0
  getAttendance.mockImplementation(async () => {
    inFlight++
    peak = Math.max(peak, inFlight)
    await Promise.resolve()
    inFlight--
    return []
  })
  render(<AttendanceAnalytics demo={false} employees={[]} />, { wrapper: ThemeProvider })
  await screen.findByText(/No recorded working days/)
  getAttendance.mockClear()
  const picker = openPicker()
  fireEvent.click(within(picker).getByRole('button', { name: 'Last 365 days', exact: true }))
  done(picker)
  await screen.findByText(/No recorded working days/)
  expect(getAttendance).toHaveBeenCalledTimes(13)
  expect(peak).toBeLessThanOrEqual(3)
  expect(getAttendance.mock.calls[0][0]).toEqual({ month: '2025-11' })
  expect(getAttendance.mock.calls.at(-1)[0]).toEqual({ month: '2026-11' })
})

test('late responses cannot replace a newer range or demo mode', async () => {
  const pending = []
  getAttendance.mockImplementation(() => new Promise(resolve => pending.push(resolve)))
  const view = render(<AttendanceAnalytics demo={false} employees={employees} />, { wrapper: ThemeProvider })
  const picker = openPicker()
  fireEvent.click(within(picker).getByRole('button', { name: 'October', exact: true }))
  done(picker)
  await act(async () => pending.at(-1)([{ emp_id: 'A', date: '2026-10-02', status: 'Present' }]))
  expect(screen.getByTestId('attendance-chart')).toBeTruthy()
  await act(async () => pending[0]([]))
  expect(screen.getByTestId('attendance-chart')).toBeTruthy()
  view.rerender(<AttendanceAnalytics demo employees={employees} />)
  expect(screen.getByText(/Demo preview/)).toBeTruthy()
  await waitFor(() => expect(screen.getByTestId('attendance-chart')).toBeTruthy())
})
