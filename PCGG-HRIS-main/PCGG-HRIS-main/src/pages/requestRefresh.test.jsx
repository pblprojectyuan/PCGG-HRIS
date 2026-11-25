// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import PassSlipManager from './pass-slips/PassSlipManager'
import SALNManager from './saln/SALNManager'
import { apiGet } from '../utils/api'

vi.mock('../utils/api', () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn(), apiDelete: vi.fn() }))
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { emp_id: 'EMP-1', role: 'Regular Employee' }, isHR: () => false, isSupervisor: () => false }),
}))
vi.mock('../components/PageGuide', () => ({ default: () => null }))
vi.mock('../components/AppModals', () => ({
  useModal: () => ({ modal: null, showError: vi.fn(), showConfirm: vi.fn() }),
}))
vi.mock('../components/EmployeeTable', () => ({
  default: ({ rows, children }) => children(rows),
  RecordWarning: () => null,
}))

let refresh
beforeEach(() => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const original = window.setInterval
  vi.spyOn(window, 'setInterval').mockImplementation((callback, delay, ...args) => {
    if (delay === 10000) refresh = callback
    return original(callback, delay, ...args)
  })
  apiGet.mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

test('refreshes O.B. slip status and reports and recovers from refresh errors', async () => {
  const slip = { id: 1, pass_slip_id: 'PS-1', date: '2026-01-01', time_out: '08:00', status: 'Pending' }
  apiGet.mockResolvedValue([slip])
  render(<PassSlipManager />)
  await screen.findByText('PS-1')
  apiGet.mockRejectedValueOnce(new Error('Offline'))
  await act(async () => { await refresh() })
  expect(screen.getByRole('alert').textContent).toContain('Automatic refresh failed')
  apiGet.mockResolvedValue([{ ...slip, status: 'Approved' }])
  await act(async () => { await refresh() })
  await waitFor(() => expect(screen.getByText('Approved')).toBeTruthy())
  expect(screen.queryByRole('alert')).toBeNull()
})

test('refreshes SALN records using the current filters', async () => {
  render(<SALNManager />)
  await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))
  const originalQuery = apiGet.mock.calls[0][0]
  apiGet.mockResolvedValue([{
    id: 1, emp_id: 'EMP-1', first_name: 'Sample', last_name: 'Employee',
    year: new Date().getFullYear(), status: 'Approved',
  }])
  await act(async () => { await refresh() })
  expect(apiGet).toHaveBeenLastCalledWith(originalQuery)
  expect(within(screen.getByRole('table')).getByText('Approved')).toBeTruthy()
})
