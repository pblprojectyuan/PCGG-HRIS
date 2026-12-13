// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ThemeProvider } from '../../context/ThemeContext'
import TimeClock from './TimeClock'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), role: 'Regular Employee' }))
vi.mock('../../utils/api', () => ({ apiGet: api.get, apiPost: api.post, apiPut: api.put }))
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: { emp_id: 'SELF', first_name: 'Sample', last_name: 'Employee' },
    isAdmin: () => ['Super Administrator', 'HR Administrator'].includes(api.role),
    hasRole: (...roles) => roles.includes(api.role),
  }),
}))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))

const ready = () => ({
  date: '2026-11-22', manilaTime: '09:30', isFriday: false, dailyDebug: true, clockInAvailableAt: '08:55',
  blockedReason: null, record: null, canClockIn: true, canClockOut: false,
})
const open = wfh => render(<ThemeProvider><MemoryRouter><TimeClock wfh={wfh} /></MemoryRouter></ThemeProvider>)
beforeEach(() => {
  api.role = 'Regular Employee'
  api.get.mockReset().mockResolvedValue(ready())
  api.post.mockReset()
  api.put.mockReset()
})
afterEach(cleanup)

test.each([false, true])('wfh=%s uses its own clock endpoints and displays saved time in and out', async wfh => {
  const endpoint = wfh ? '/attendance/wfh' : '/attendance/clock'
  const source = wfh ? 'Web WFH (Friday)' : 'Web Time Clock'
  const record = { time_in: '09:30', time_out: null, status: 'Present', source }
  api.post.mockResolvedValueOnce({ ...ready(), record, canClockIn: false, canClockOut: false, clockOutAvailableAt: '09:31' })
  open(wfh)
  const timeIn = await screen.findByRole('button', { name: 'Time In', exact: true })
  const timeOut = screen.getByRole('button', { name: 'Time Out', exact: true })
  expect(api.get).toHaveBeenCalledWith(`${endpoint}/today`)
  expect(screen.getByRole('heading', { name: wfh ? 'WFH Time Clock' : 'Regular Time Clock', exact: true })).toBeTruthy()
  expect(screen.getByText(/Available from 08:55 \(Manila time\)/)).toBeTruthy()
  expect(screen.queryByText(/WFH time clock is only available on Fridays/)).toBeNull()
  if (wfh) expect(screen.getByText(/WFH day restriction is temporarily disabled/)).toBeTruthy()
  fireEvent.click(timeIn)
  await waitFor(() => expect(timeOut.disabled).toBe(true))
  expect(api.post).toHaveBeenCalledWith(`${endpoint}/clock-in`, {})
  expect(timeIn.disabled).toBe(true)
  expect(screen.getByText('Time Out will be available at 09:31 (Manila time) after 1 minute.')).toBeTruthy()
  expect(timeOut.disabled).toBe(true)
})

test.each([false, true])('wfh=%s enables time out only when the server allows it', async wfh => {
  const endpoint = wfh ? '/attendance/wfh' : '/attendance/clock'
  const source = wfh ? 'Web WFH (Friday)' : 'Web Time Clock'
  const record = { time_in: '09:30', time_out: null, status: 'Present', source }
  api.get.mockResolvedValue({
    ...ready(), record, canClockIn: false, canClockOut: true, clockOutAvailableAt: '09:31',
  })
  api.post.mockResolvedValue({
    ...ready(), record: { ...record, time_out: '09:31' }, canClockIn: false, canClockOut: false,
  })
  open(wfh)
  const timeOut = await screen.findByRole('button', { name: 'Time Out', exact: true })
  expect(timeOut.disabled).toBe(false)
  fireEvent.click(timeOut)
  await waitFor(() => expect(screen.getByText('09:31')).toBeTruthy())
  expect(api.post).toHaveBeenCalledWith(`${endpoint}/clock-out`, {})
  expect(timeOut.disabled).toBe(true)
  expect(screen.getByText(`You have completed today's ${wfh ? 'WFH ' : ''}attendance.`)).toBeTruthy()
})

test('time in remains disabled and shows the allowed time before the shift window opens', async () => {
  api.get.mockResolvedValue({
    ...ready(), manilaTime: '06:54', clockInAvailableAt: '06:55', canClockIn: false,
  })
  open(false)
  expect((await screen.findByRole('button', { name: 'Time In', exact: true })).disabled).toBe(true)
  expect(screen.getByText('Time In is available from 06:55 (Manila time).')).toBeTruthy()
  expect(api.post).not.toHaveBeenCalled()
})

test('a record from the other clock disables regular punches and explains the conflict', async () => {
  const blockedReason = 'Attendance for today was already recorded through another source.'
  api.get.mockResolvedValue({
    ...ready(), blockedReason, canClockIn: false, canClockOut: false,
    record: { source: 'Web WFH (Friday)', time_in: '08:00', time_out: null, status: 'Present' },
  })
  open(false)
  expect((await screen.findByRole('button', { name: 'Time In', exact: true })).disabled).toBe(true)
  expect(screen.getByRole('button', { name: 'Time Out', exact: true }).disabled).toBe(true)
  expect(screen.getAllByText(blockedReason).length).toBeGreaterThan(0)
  expect(api.post).not.toHaveBeenCalled()
})

test('a failed status request disables punches and offers an explicit retry', async () => {
  api.get.mockRejectedValueOnce(new Error('Service unavailable')).mockResolvedValue(ready())
  open(false)
  await screen.findByText(/Could not load time clock status: Service unavailable/)
  expect(screen.getByRole('button', { name: 'Time In', exact: true }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Retry', exact: true }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Time In', exact: true }).disabled).toBe(false))
  expect(api.get).toHaveBeenCalledTimes(2)
})

test.each([false, true])('wfh=%s admin can simulate punches and switch back to live server timestamps', async wfh => {
  api.role = 'Super Administrator'
  const simulated = { ...ready(), sessions: [], isSimulation: true, durationMinutes: 0, formattedHours: '0.00 hours' }
  api.get.mockImplementation(async path => path.includes('/simulation/') ? simulated : ready())
  open(wfh)
  const checkbox = await screen.findByRole('checkbox', { name: /Enable Simulation Mode/ })
  fireEvent.click(checkbox)
  const timeInPicker = await screen.findByLabelText('Simulated Time In (Asia/Manila)')
  const timeOutPicker = screen.getByLabelText('Simulated Time Out (Asia/Manila)')
  expect(timeInPicker.value).toBe('2026-11-22T08:00')
  expect(timeOutPicker.value).toBe('2026-11-22T17:00')
  fireEvent.change(timeInPicker, { target: { value: '2026-11-22T08:30' } })
  expect(timeOutPicker.value).toBe('2026-11-22T17:00')
  const session = {
    id: 1, source: wfh ? 'Web WFH (Friday)' : 'Web Time Clock',
    effective_time_in: '2026-11-22T00:30:00.000Z', actual_time_in: '2026-11-22T03:45:00.000Z',
    time_in: '08:30', time_out: null, status: 'CLOCKED_IN', duration_minutes: null,
  }
  api.post.mockResolvedValueOnce({ ...simulated, record: session, sessions: [session], canClockIn: false, canClockOut: true })
  fireEvent.click(screen.getByRole('button', { name: 'Time In', exact: true }))
  await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/attendance/simulation/clock-in', {
    mode: wfh ? 'wfh' : 'regular', effective_timestamp: '2026-11-22T08:30:00+08:00',
  }))
  await screen.findAllByText('CLOCKED_IN')
  fireEvent.change(screen.getByLabelText('Simulated Time Out (Asia/Manila)'), { target: { value: '2026-11-22T17:30' } })
  expect(screen.getByLabelText('Simulated Time In (Asia/Manila)').value).toBe('2026-11-22T08:30')
  api.post.mockResolvedValueOnce({ ...simulated, record: { ...session, time_out: '17:30' },
    sessions: [{ ...session, effective_time_out: '2026-11-22T09:30:00.000Z', actual_time_out: '2026-11-22T03:46:00.000Z',
      status: 'CLOCKED_OUT', duration_minutes: 540 }],
    canClockIn: true, canClockOut: false, durationMinutes: 540, formattedHours: '9.00 hours',
  })
  fireEvent.click(screen.getByRole('button', { name: 'Time Out', exact: true }))
  await screen.findByText(/Confirmed hours.*9.00 hours \(540 minutes\)/)
  expect(api.post).toHaveBeenLastCalledWith('/attendance/simulation/clock-out', {
    mode: wfh ? 'wfh' : 'regular', effective_timestamp: '2026-11-22T17:30:00+08:00',
  })
  fireEvent.click(screen.getByRole('checkbox', { name: /Enable Simulation Mode/ }))
  await waitFor(() => expect(screen.queryByLabelText('Simulated Time In (Asia/Manila)')).toBeNull())
  expect(screen.queryByLabelText('Simulated Time Out (Asia/Manila)')).toBeNull()
  await screen.findByRole('button', { name: 'Time In', exact: true })
  api.post.mockResolvedValueOnce(ready())
  fireEvent.click(screen.getByRole('button', { name: 'Time In', exact: true }))
  await waitFor(() => expect(api.post).toHaveBeenLastCalledWith(`${wfh ? '/attendance/wfh' : '/attendance/clock'}/clock-in`, {}))
})

test('ordinary employees cannot see the simulation controls', async () => {
  open(false)
  await screen.findByRole('button', { name: 'Time In', exact: true })
  expect(screen.queryByRole('checkbox', { name: /Enable Simulation Mode/ })).toBeNull()
})

test.each([false, true])('wfh=%s edits saved simulation log times and refreshes confirmed hours after Save', async wfh => {
  api.role = 'Super Administrator'
  const session = {
    id: 7, mode: wfh ? 'wfh' : 'regular', is_simulated: true, affects_attendance: true, status: 'CLOCKED_OUT', duration_minutes: 540,
    effective_time_in: '2026-11-22T00:00:00.000Z', effective_time_out: '2026-11-22T09:00:00.000Z',
    actual_time_in: '2026-11-22T03:45:00.000Z', actual_time_out: '2026-11-22T03:46:00.000Z',
  }
  const simulated = { ...ready(), record: session, sessions: [session], durationMinutes: 540, formattedHours: '9.00 hours' }
  api.get.mockImplementation(async path => path.includes('/simulation/') ? simulated : ready())
  open(wfh)
  fireEvent.click(await screen.findByRole('checkbox', { name: /Enable Simulation Mode/ }))
  const timeIn = await screen.findByLabelText('Time In for simulation session 7')
  const timeOut = screen.getByLabelText('Time Out for simulation session 7')
  expect(timeIn.value).toBe('2026-11-22T08:00')
  expect(timeOut.value).toBe('2026-11-22T17:00')
  fireEvent.change(timeIn, { target: { value: '2026-11-22T09:00' } })
  fireEvent.change(timeOut, { target: { value: '2026-11-22T18:30' } })
  expect(api.put).not.toHaveBeenCalled()
  const edited = { ...session, effective_time_in: '2026-11-22T01:00:00.000Z',
    effective_time_out: '2026-11-22T10:30:00.000Z', duration_minutes: 570 }
  api.put.mockResolvedValueOnce({ ...simulated, record: edited, sessions: [edited], durationMinutes: 570, formattedHours: '9.50 hours' })
  fireEvent.click(screen.getByRole('button', { name: 'Save simulation session 7' }))
  await screen.findByText(/Confirmed hours.*9.50 hours \(570 minutes\)/)
  expect(api.put).toHaveBeenCalledWith('/attendance/simulation/sessions/7', {
    mode: wfh ? 'wfh' : 'regular', effective_time_in: '2026-11-22T09:00:00+08:00',
    effective_time_out: '2026-11-22T18:30:00+08:00',
  })
  expect(screen.getByRole('button', { name: 'Save simulation session 7' }).disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Time In for simulation session 7'), { target: { value: '2026-11-22T20:00' } })
  api.put.mockRejectedValueOnce(new Error('Effective time out must be at or after effective time in.'))
  fireEvent.click(screen.getByRole('button', { name: 'Save simulation session 7' }))
  await screen.findByText('Effective time out must be at or after effective time in.')
  expect(screen.getByLabelText('Time In for simulation session 7').value).toBe('2026-11-22T20:00')
  expect(screen.getByText(/Confirmed hours.*9.50 hours \(570 minutes\)/)).toBeTruthy()
})

test.each([false, true])('wfh=%s confirms reset, clears old test logs and enables a fresh simulation', async wfh => {
  api.role = 'Super Administrator'
  const session = { id: 7, status: 'CLOCKED_IN', is_simulated: true, affects_attendance: true,
    effective_time_in: '2026-11-22T00:00:00.000Z', effective_time_out: null,
    actual_time_in: '2026-11-22T03:45:00.000Z', actual_time_out: null }
  api.get.mockImplementation(async path => path.includes('/simulation/') ?
    { ...ready(), record: session, sessions: [session], canClockIn: false, canClockOut: true } : ready())
  open(wfh)
  expect(screen.queryByRole('button', { name: 'Reset Simulation' })).toBeNull()
  fireEvent.click(await screen.findByRole('checkbox', { name: /Enable Simulation Mode/ }))
  await screen.findByLabelText('Time In for simulation session 7')
  fireEvent.click(screen.getByRole('button', { name: 'Reset Simulation' }))
  expect(api.post).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(api.post).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Time In for simulation session 7'), { target: { value: '2026-11-22T09:00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Reset Simulation' }))
  api.post.mockResolvedValueOnce({ ...ready(), sessions: [], resetCount: 1, durationMinutes: 0, formattedHours: '0.00 hours' })
  fireEvent.click(screen.getByRole('button', { name: 'Reset Test Logs' }))
  await screen.findByText(/Simulation reset: 1 test sessions archived/)
  expect(api.post).toHaveBeenCalledWith('/attendance/simulation/reset', { mode: wfh ? 'wfh' : 'regular', date: '2026-11-22' })
  expect(screen.queryByLabelText('Time In for simulation session 7')).toBeNull()
  expect(screen.getByRole('button', { name: 'Time In', exact: true }).disabled).toBe(false)
  api.post.mockResolvedValueOnce({ ...ready(), record: session, sessions: [session], canClockIn: false, canClockOut: true })
  fireEvent.click(screen.getByRole('button', { name: 'Time In', exact: true }))
  const freshTimeIn = await screen.findByLabelText('Time In for simulation session 7')
  expect(freshTimeIn.value).toBe('2026-11-22T08:00')
  expect(api.post).toHaveBeenLastCalledWith('/attendance/simulation/clock-in', {
    mode: wfh ? 'wfh' : 'regular', effective_timestamp: '2026-11-22T08:00:00+08:00',
  })
  api.post.mockRejectedValueOnce(new Error('Simulation reset failed.'))
  fireEvent.click(screen.getByRole('button', { name: 'Reset Simulation' }))
  fireEvent.click(screen.getByRole('button', { name: 'Reset Test Logs' }))
  await screen.findByText('Simulation reset failed.')
  expect(screen.getByLabelText('Time In for simulation session 7').value).toBe('2026-11-22T08:00')
})

test('old isolated logs can be saved unchanged to publish real attendance', async () => {
  api.role = 'Super Administrator'
  const session = { id: 7, status: 'CLOCKED_OUT', is_simulated: true, affects_attendance: false,
    date: '2026-11-22', effective_time_in: '2026-11-22T00:00:00.000Z',
    effective_time_out: '2026-11-22T09:00:00.000Z' }
  api.get.mockImplementation(async path => path.includes('/simulation/') ?
    { ...ready(), record: session, sessions: [session] } : ready())
  open(false)
  fireEvent.click(await screen.findByRole('checkbox', { name: /Enable Simulation Mode/ }))
  await screen.findByLabelText('Time In for simulation session 7')
  expect(screen.getByRole('link', { name: 'View Attendance Log' }).getAttribute('href'))
    .toBe('/attendance?month=2026-11&emp_id=SELF')
  expect(screen.getByText(/Admin simulation writes real attendance/)).toBeTruthy()
  api.put.mockResolvedValueOnce({ ...ready(), record: { ...session, affects_attendance: true },
    sessions: [{ ...session, affects_attendance: true }] })
  fireEvent.click(screen.getByRole('button', { name: 'Save simulation session 7' }))
  await screen.findByText('REAL ATTENDANCE')
  expect(api.put).toHaveBeenCalledWith('/attendance/simulation/sessions/7', {
    mode: 'regular', effective_time_in: session.effective_time_in, effective_time_out: session.effective_time_out,
  })
})

test.each([false, true])('wfh=%s Super Administrator clocks live immediately and edits completed times', async wfh => {
  api.role = 'Super Administrator'
  const live = { ...ready(), manilaTime: '00:20', clockInAvailableAt: '00:00',
    flexibleTiming: true, canEditTimes: false }
  api.get.mockResolvedValue(live)
  const record = { id: 7, emp_id: 'SELF', date: live.date, time_in: '00:20', time_out: null,
    source: wfh ? 'Web WFH (Friday)' : 'Web Time Clock', status: 'Present' }
  open(wfh)
  const clockIn = await screen.findByRole('button', { name: 'Time In', exact: true })
  expect(clockIn.disabled).toBe(false)
  expect(screen.getByText(/time in at any hour/)).toBeTruthy()
  api.post.mockResolvedValueOnce({ ...live, record, canClockIn: false, canClockOut: true })
  fireEvent.click(clockIn)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Time Out', exact: true }).disabled).toBe(false))
  expect(screen.queryByLabelText('Saved Time In (Asia/Manila)')).toBeNull()
  const closed = { ...record, time_out: '00:20' }
  api.post.mockResolvedValueOnce({ ...live, record: closed, canClockIn: false, canClockOut: false, canEditTimes: true })
  fireEvent.click(screen.getByRole('button', { name: 'Time Out', exact: true }))
  const timeIn = await screen.findByLabelText('Saved Time In (Asia/Manila)')
  const timeOut = screen.getByLabelText('Saved Time Out (Asia/Manila)')
  expect(timeIn.value).toBe('00:20')
  fireEvent.change(timeIn, { target: { value: '08:00' } })
  fireEvent.change(timeOut, { target: { value: '17:00' } })
  api.put.mockResolvedValueOnce({ record: { ...closed, time_in: '08:00', time_out: '17:00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Live Attendance Times' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save Live Attendance Times' }).disabled).toBe(false))
  expect(timeIn.value).toBe('08:00')
  expect(api.put).toHaveBeenCalledWith('/attendance/clock/records/7', {
    mode: wfh ? 'wfh' : 'regular', time_in: '08:00', time_out: '17:00',
  })
  fireEvent.change(timeIn, { target: { value: '18:00' } })
  api.put.mockRejectedValueOnce(new Error('Time out must be at or after time in on the recorded date.'))
  fireEvent.click(screen.getByRole('button', { name: 'Save Live Attendance Times' }))
  await screen.findByText('Time out must be at or after time in on the recorded date.')
  expect(timeIn.value).toBe('18:00')
  expect(screen.getByText('08:00')).toBeTruthy()
})

test.each(['HR Administrator', 'Regular Employee', 'Payroll Officer'])('%s cannot see testing controls or live time editing', async role => {
  api.role = role
  api.get.mockResolvedValue({ ...ready(), canClockIn: false, canClockOut: false, canEditTimes: true,
    record: { id: 7, source: 'Web Time Clock', time_in: '08:00', time_out: '17:00', status: 'Present' } })
  open(false)
  await screen.findByText('08:00')
  expect(screen.queryByRole('checkbox', { name: /Enable Simulation Mode/ })).toBeNull()
  expect(screen.queryByLabelText('Saved Time In (Asia/Manila)')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Save Live Attendance Times' })).toBeNull()
})
