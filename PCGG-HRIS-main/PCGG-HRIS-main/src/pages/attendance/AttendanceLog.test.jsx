// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ThemeProvider } from '../../context/ThemeContext'
import AttendanceLog from './AttendanceLog'

const { auth, data, download, api } = vi.hoisted(() => ({
  api: { apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn() },
  auth: { user: null },
  data: { getEmployees: vi.fn(), getAttendance: vi.fn(), getAttendanceMonths: vi.fn() },
  download: { saveBlob: vi.fn() },
}))
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: auth.user,
    isHR: () => ['HR Administrator', 'Super Administrator'].includes(auth.user.role),
  }),
}))
vi.mock('../../context/DataContext', () => ({ useData: () => data }))
vi.mock('../../utils/api', () => api)
vi.mock('../../utils/download', () => ({ saveBlob: download.saveBlob }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../modules/core-hr/attendance-analytics', async original => ({
  ...await original(), philippineToday: () => '2026-11-11',
}))
vi.mock('react-chartjs-2', () => ({
  Bar: () => <div data-testid="attendance-chart" />,
}))

beforeEach(() => {
  vi.clearAllMocks()
  auth.user = { emp_id: 'SELF', role: 'HR Administrator' }
  data.getEmployees.mockResolvedValue([
    { emp_id: 'SELF', first_name: 'Sample', last_name: 'Employee', status: 'Active' },
  ])
  data.getAttendanceMonths.mockResolvedValue(['2026-11'])
  data.getAttendance.mockResolvedValue([
    { log_id: 'LOG-1', emp_id: 'SELF', date: '2026-11-02', status: 'Present' },
  ])
})
afterEach(cleanup)
const open = (initialEntries = ['/attendance']) => render(<ThemeProvider><MemoryRouter initialEntries={initialEntries}><AttendanceLog /></MemoryRouter></ThemeProvider>)

test.each(['Super Administrator', 'Employee'])('%s sees attendance without source or synthetic labels', async role => {
  auth.user.role = role
  data.getAttendance.mockResolvedValue([
    { log_id: 'LOG-1', emp_id: 'SELF', date: '2026-11-02', time_in: '08:00', time_out: '17:00',
      status: 'Present', source: 'Dummy attendance (synthetic)', remarks: 'Synthetic demo: regular workday.' },
  ])
  open()
  await screen.findByText('2026-11-02')
  const table = screen.getByRole('table')
  expect(within(table).queryByRole('columnheader', { name: 'Source' })).toBeNull()
  expect(screen.queryByText(/synthetic/i)).toBeNull()
  expect(screen.getByText('Employee attendance records')).toBeTruthy()
  const row = within(table).getByText('2026-11-02').closest('tr')
  expect(within(row).getAllByRole('cell')).toHaveLength(role === 'Super Administrator' ? 6 : 4)
  expect(within(row).getByText('08:00')).toBeTruthy()
  expect(within(row).getByText('17:00')).toBeTruthy()
  expect(within(row).getByText('Present')).toBeTruthy()
})

test.each(['HR Administrator', 'Super Administrator'])('%s sees recorded Attendance & Absence on the Attendance page', async role => {
  auth.user.role = role
  open()
  expect(screen.getByRole('heading', { name: 'Attendance Log' })).toBeTruthy()
  expect(await screen.findByTestId('attendance-chart')).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'ATTENDANCE & ABSENTEES' })).toBeTruthy()
  expect(screen.getByText('RECORDED DATA')).toBeTruthy()
  expect(screen.queryByText(/Demo preview|DEMO DATA/)).toBeNull()
  expect(data.getAttendance).toHaveBeenCalledWith({ month: '2026-11' })
})

test('downloads a CSV template containing only the attendance punch input columns', async () => {
  auth.user.role = 'HR Administrator'
  open()
  fireEvent.click(screen.getByRole('button', { name: 'CSV Template' }))

  const [blob, filename] = download.saveBlob.mock.calls[0]
  expect(filename).toBe('attendance-template.csv')
  await expect(blob.text()).resolves.toBe('emp_id,date,time_in,time_out')
})

test.each(['Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor'])('%s retains the personal log without the organization-wide chart', async role => {
  auth.user.role = role
  open()
  await waitFor(() => expect(data.getAttendance).toHaveBeenCalledWith({ emp_id: 'SELF', month: '2026-11' }))
  expect(await screen.findByText('2026-11-02')).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'ATTENDANCE & ABSENTEES' })).toBeNull()
  expect(screen.queryByTestId('attendance-chart')).toBeNull()
  expect(data.getAttendance).toHaveBeenCalledTimes(1)
})

test.each(['Super Administrator', 'HR Administrator', 'Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor'])('%s filters with separate year and chronologically ordered months', async role => {
  auth.user.role = role
  data.getAttendanceMonths.mockResolvedValue(['2026-11', '2026-10', '2026-02', '2026-01', '2025-12', '2025-02'])
  open()
  const month = screen.getByRole('combobox', { name: 'Month' })
  const year = screen.getByRole('combobox', { name: 'Year' })
  await waitFor(() => expect(month.value).toBe('2026-11'))
  expect(screen.getByRole('link', { name: 'Time In / Out', exact: true }).getAttribute('href')).toBe('/attendance/wfh-clock')
  expect(screen.queryByRole('link', { name: 'WFH Time In / Out', exact: true })).toBeNull()
  expect(year.value).toBe('2026')
  expect(within(month).getAllByRole('option').map(option => option.textContent)).toEqual(['January', 'February', 'October', 'November'])
  expect(within(year).getAllByRole('option').map(option => option.textContent)).toEqual(['2026', '2025'])

  const emp_id = ['Super Administrator', 'HR Administrator'].includes(role) ? undefined : 'SELF'
  fireEvent.change(month, { target: { value: '2026-02' } })
  await waitFor(() => expect(data.getAttendance).toHaveBeenLastCalledWith({ emp_id, month: '2026-02' }))
  fireEvent.change(year, { target: { value: '2025' } })
  await waitFor(() => expect(data.getAttendance).toHaveBeenLastCalledWith({ emp_id, month: '2025-02' }))
  expect(month.value).toBe('2025-02')
  expect(within(month).getAllByRole('option').map(option => option.textContent)).toEqual(['February', 'December'])

  fireEvent.change(month, { target: { value: '2025-12' } })
  await waitFor(() => expect(data.getAttendance).toHaveBeenLastCalledWith({ emp_id, month: '2025-12' }))
  fireEvent.change(year, { target: { value: '2026' } })
  await waitFor(() => expect(data.getAttendance).toHaveBeenLastCalledWith({ emp_id, month: '2026-11' }))
  expect(month.value).toBe('2026-11')
  expect(year.value).toBe('2026')
})

test('empty attendance leaves both period filters disabled without fetching all history', async () => {
  auth.user.role = 'Employee'
  data.getAttendanceMonths.mockResolvedValue([])
  open()
  await waitFor(() => expect(data.getAttendanceMonths).toHaveBeenCalled())
  for (const name of ['Month', 'Year']) {
    const filter = screen.getByRole('combobox', { name })
    expect(filter.disabled).toBe(true)
    expect(filter.value).toBe('')
    expect(within(filter).getByRole('option').textContent).toBe('No attendance data')
  }
  expect(data.getAttendance).not.toHaveBeenCalled()
})

test('simulation attendance link selects its employee/month and displays real clock times and confirmed hours', async () => {
  data.getAttendanceMonths.mockResolvedValue(['2026-12', '2026-11'])
  data.getAttendance.mockResolvedValue([{ log_id: 'SIM-1', emp_id: 'SELF', date: '2026-11-22',
    time_in: '08:00:00', time_out: '17:00:00', status: 'Present', source: 'Admin Simulation',
    is_simulated: true, simulation_minutes: '360' }])
  open(['/attendance?month=2026-11&emp_id=SELF'])
  const row = (await screen.findByText('2026-11-22')).closest('tr')
  expect(within(row).getByText('08:00:00')).toBeTruthy()
  expect(within(row).getByText('17:00:00')).toBeTruthy()
  expect(within(row).getByText('SIMULATED')).toBeTruthy()
  expect(within(row).getByText('6.00 hours')).toBeTruthy()
  expect(screen.getByRole('combobox', { name: 'Month' }).value).toBe('2026-11')
  expect(data.getAttendance).toHaveBeenCalledWith({ emp_id: 'SELF', month: '2026-11' })
})

const statusList = [
  { id: 1, name: 'Present' }, { id: 2, name: 'Absent' }, { id: 3, name: 'Work From Home' },
  { id: 4, name: 'Leave' }, { id: 5, name: 'Official Business' }, { id: 9, name: 'Training' },
]

test.each(['HR Administrator', 'Super Administrator'])('%s changes a record to a custom status', async role => {
  auth.user.role = role
  data.getAttendance.mockResolvedValue([{ id: 7, log_id: 'LOG-7', emp_id: 'SELF', date: '2026-11-02', status: 'Absent' }])
  api.apiGet.mockResolvedValue(statusList)
  api.apiPut.mockResolvedValue({ id: 7, emp_id: 'SELF', date: '2026-11-02', status: 'Training' })
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Change status for Sample Employee on 2026-11-02' }))
  const dialog = await screen.findByRole('dialog', { name: 'Change attendance status' })
  expect(api.apiGet).toHaveBeenCalledWith('/attendance-statuses')
  const select = await within(dialog).findByLabelText('New status *')
  expect([...select.options].map(option => option.value)).toEqual(statusList.map(item => item.name))
  expect(select.value).toBe('Absent')
  fireEvent.change(select, { target: { value: 'Training' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save status' }))
  await waitFor(() => expect(api.apiPut).toHaveBeenCalledWith('/attendance/7/status', { status: 'Training' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Change attendance status' })).toBeNull())
  const row = screen.getByText('2026-11-02').closest('tr')
  expect(within(row).getByText('Training')).toBeTruthy()
})

test('other roles do not get a change-status control', async () => {
  auth.user.role = 'Employee'
  data.getAttendance.mockResolvedValue([{ id: 7, log_id: 'LOG-7', emp_id: 'SELF', date: '2026-11-02', status: 'Present' }])
  open()
  await screen.findByText('2026-11-02')
  expect(screen.queryByRole('button', { name: /Change status/ })).toBeNull()
})

test('a rejected status change keeps the dialog open and says why', async () => {
  data.getAttendance.mockResolvedValue([{ id: 7, log_id: 'LOG-7', emp_id: 'SELF', date: '2026-11-02', time_in: '08:00', status: 'Present' }])
  api.apiGet.mockResolvedValue(statusList)
  api.apiPut.mockRejectedValue(new Error('This record has clock times, so it cannot be marked Absent. Correct the time record first.'))
  open()
  fireEvent.click(await screen.findByRole('button', { name: /Change status for Sample Employee/ }))
  const dialog = await screen.findByRole('dialog', { name: 'Change attendance status' })
  fireEvent.change(await within(dialog).findByLabelText('New status *'), { target: { value: 'Absent' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save status' }))
  expect((await within(dialog).findByRole('alert')).textContent).toContain('cannot be marked Absent')
  expect(screen.getByRole('dialog', { name: 'Change attendance status' })).toBeTruthy()
})

test('a legacy Late record keeps Late shown but only offers the managed statuses to change to', async () => {
  data.getAttendance.mockResolvedValue([{ id: 8, log_id: 'LOG-8', emp_id: 'SELF', date: '2026-11-03', time_in: '10:30', status: 'Late' }])
  api.apiGet.mockResolvedValue(statusList)
  open()
  fireEvent.click(await screen.findByRole('button', { name: /Change status for Sample Employee/ }))
  const select = await screen.findByLabelText('New status *')
  expect(select.value).toBe('Late')
  expect([...select.options].map(option => option.value)).toContain('Present')
})
