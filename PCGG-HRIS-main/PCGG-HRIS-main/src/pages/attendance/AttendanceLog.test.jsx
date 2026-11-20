// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ThemeProvider } from '../../context/ThemeContext'
import AttendanceLog from './AttendanceLog'

const { auth, data } = vi.hoisted(() => ({
  auth: { user: null },
  data: { getEmployees: vi.fn(), getAttendance: vi.fn(), getAttendanceMonths: vi.fn() },
}))
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: auth.user,
    isHR: () => ['HR Administrator', 'Super Administrator'].includes(auth.user.role),
  }),
}))
vi.mock('../../context/DataContext', () => ({ useData: () => data }))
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
const open = () => render(<ThemeProvider><MemoryRouter><AttendanceLog /></MemoryRouter></ThemeProvider>)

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

test.each(['Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor'])('%s retains the personal log without the organization-wide chart', async role => {
  auth.user.role = role
  open()
  await waitFor(() => expect(data.getAttendance).toHaveBeenCalledWith({ emp_id: 'SELF', month: '2026-11' }))
  expect(await screen.findByText('2026-11-02')).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'ATTENDANCE & ABSENTEES' })).toBeNull()
  expect(screen.queryByTestId('attendance-chart')).toBeNull()
  expect(data.getAttendance).toHaveBeenCalledTimes(1)
})
