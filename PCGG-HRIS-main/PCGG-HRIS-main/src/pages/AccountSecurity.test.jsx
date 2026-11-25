// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import AccountSecurity from './AccountSecurity'
import { apiGet } from '../utils/api'
import { publishLiveRefresh } from '../utils/live-refresh-events'

vi.mock('../utils/api', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }))
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { email_verified: true }, isHR: () => true }),
}))
vi.mock('../components/PageGuide', () => ({ default: () => null }))
vi.mock('../components/PasswordChangeForm', () => ({ default: () => null }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

test('updates the password reset review queue after a push', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  apiGet.mockResolvedValue([{ id: 1, emp_id: 'EMP-1', first_name: 'Sample', last_name: 'Employee' }])
  render(<MemoryRouter><AccountSecurity /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'Password Reset Requests' }))
  await screen.findByText(/Sample Employee/)
  apiGet.mockResolvedValue([])
  await act(async () => { publishLiveRefresh('password-resets') })
  expect(screen.getByText('No pending requests.')).toBeTruthy()
})
