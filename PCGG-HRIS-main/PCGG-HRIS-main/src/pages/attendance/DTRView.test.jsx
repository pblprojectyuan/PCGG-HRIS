// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import DTRView from './DTRView'

const mocks = vi.hoisted(() => ({ apiGet: vi.fn(), getEmployee: vi.fn(), getAttendance: vi.fn() }))
vi.mock('../../utils/api', () => ({ apiGet: mocks.apiGet }))
vi.mock('../../context/DataContext', () => ({
  useData: () => ({ getEmployee: mocks.getEmployee, getAttendance: mocks.getAttendance }),
}))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/BackButton', () => ({ default: () => null }))
vi.mock('../../hooks/useReconnectVersion', () => ({ default: () => 0 }))

const flexi = { shift_type: 'FLEXI', time_in: '10:00', time_out: '19:00', break_duration: 60, required_hours: 8 }

beforeEach(() => {
  mocks.getEmployee.mockResolvedValue({ emp_id: 'PCGG-2024-001', first_name: 'Juan', last_name: 'Dela Cruz' })
  mocks.getAttendance.mockResolvedValue([
    { date: '2026-11-19', time_in: '08:32', time_out: '19:08', status: 'Present' },
    { date: '2026-11-23', time_in: '10:30', time_out: '17:30', status: 'Late' },
    { date: '2026-11-26', time_in: '09:00', time_out: '18:00', status: 'Official Business' },
  ])
  mocks.apiGet.mockImplementation(async path => {
    if (path.startsWith('/shifts/current')) return flexi
    if (path.startsWith('/holidays')) return []
    if (path.startsWith('/leave')) return [{ status: 'Approved', working_dates: ['2026-11-24'] }]
    if (path === '/overtime') return [
      { emp_id: 'PCGG-2024-001', status: 'Approved', actual_hours: 2.25, overtime_date: '2026-11-19' },
      { emp_id: 'SOMEONE-ELSE', status: 'Approved', actual_hours: 9, overtime_date: '2026-11-19' },
    ]
    return []
  })
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

const renderPage = (search = '?period=2') => render(
  <MemoryRouter initialEntries={[`/attendance/dtr/PCGG-2024-001/2026-11${search}`]}>
    <Routes><Route path="/attendance/dtr/:empId/:month" element={<DTRView />} /></Routes>
  </MemoryRouter>
)
const rowOf = label => screen.getByRole('rowheader', { name: label }).closest('tr')
const cells = row => within(row).getAllByRole('cell').map(cell => cell.textContent)

test('shows the PCGG header, the period and the employee code/name', async () => {
  renderPage()
  expect(await screen.findByText('PRESIDENTIAL COMMISSION ON GOOD GOVERNMENT')).toBeTruthy()
  expect(screen.getByText(/for the period of November 16, 2026 – November 30, 2026/)).toBeTruthy()
  expect(screen.getByText(/PCGG-2024-001 — Dela Cruz, Juan/)).toBeTruthy()
  expect(screen.getByText('I hereby certify that the above record are true and correct')).toBeTruthy()
  expect(screen.getByText("Employee's Signature")).toBeTruthy()
})

test('lists only the selected half of the month with the specified columns', async () => {
  renderPage()
  await screen.findByRole('rowheader', { name: '16-Nov(Mon)' })
  expect(screen.queryByRole('rowheader', { name: '15-Nov(Sun)' })).toBeNull()
  expect(screen.getByRole('rowheader', { name: '30-Nov(Mon)' })).toBeTruthy()
  expect(screen.getAllByRole('columnheader').map(header => header.textContent))
    .toEqual(['Date', 'In', 'Out', 'In', 'Out', 'Hour', 'Late', 'Late Conv', 'UT', 'UT Conv', 'OT', 'Remarks'])
})

test('computes hours, OT and remarks for each day', async () => {
  renderPage()
  await screen.findByRole('rowheader', { name: '19-Nov(Thu)' })
  // in, (lunch out), (lunch in), out, hour, late, late conv, ut, ut conv, ot, remarks
  expect(cells(rowOf('19-Nov(Thu)'))).toEqual(['8:32 am', '', '', '7:08 pm', '09:36', '00:00', '0.000', '00:00', '0.000', '2.250', 'Present'])
  expect(cells(rowOf('23-Nov(Mon)'))).toEqual(['10:30 am', '', '', '5:30 pm', '06:00', '00:30', '0.062', '02:00', '0.250', '0.000', 'Present'])
  expect(cells(rowOf('24-Nov(Tue)')).at(-1)).toBe('Leave')
  expect(cells(rowOf('26-Nov(Thu)')).at(-1)).toBe('Official Business')
  expect(cells(rowOf('17-Nov(Tue)')).at(-1)).toBe('Absent')
  expect(cells(rowOf('21-Nov(Sat)')).at(-1)).toBe('')
})

test("overtime of other employees is not added to this employee's DTR", async () => {
  renderPage()
  await screen.findByRole('rowheader', { name: '19-Nov(Thu)' })
  expect(cells(rowOf('19-Nov(Thu)')).at(-2)).toBe('2.250')
})

test('the TOTAL row sums hours, late, undertime and overtime', async () => {
  renderPage()
  await screen.findByRole('rowheader', { name: '19-Nov(Thu)' })
  const total = screen.getByText(/^TOTAL/).closest('tr')
  expect(cells(total)).toEqual([expect.stringMatching(/^TOTAL/), '23:36', '00:30', '0.062', '02:00', '0.250', '2.250', ''])
})

test('changing the period reloads the sheet for that half', async () => {
  renderPage('')
  await screen.findByRole('rowheader', { name: '01-Nov(Sun)' })
  fireEvent.change(screen.getByRole('combobox', { name: 'Period' }), { target: { value: '2' } })
  await waitFor(() => expect(screen.queryByRole('rowheader', { name: '01-Nov(Sun)' })).toBeNull())
  expect(screen.getByRole('rowheader', { name: '16-Nov(Mon)' })).toBeTruthy()
})

test('a failed load says what happened', async () => {
  mocks.getEmployee.mockRejectedValue(new Error('boom'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  renderPage()
  expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded')
})
