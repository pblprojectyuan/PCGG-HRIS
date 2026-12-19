// @vitest-environment jsdom
import { StrictMode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import VerifyEmail from './VerifyEmail'
import Login from './Login'

const mocks = vi.hoisted(() => ({
  apiPost: vi.fn(), getToken: vi.fn(), refreshUser: vi.fn(), logout: vi.fn(), resendVerification: vi.fn(), login: vi.fn(), user: null,
}))
vi.mock('../utils/api', () => ({ apiPost: mocks.apiPost, hasSession: () => Boolean(mocks.getToken()) }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks }))

function open() {
  return render(<StrictMode><BrowserRouter><Routes>
    <Route path="/verify-email" element={<VerifyEmail />} />
    <Route path="/login" element={<div>Login destination</div>} />
    <Route path="/dashboard" element={<div>Dashboard destination</div>} />
  </Routes></BrowserRouter></StrictMode>)
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.user = null
  mocks.apiPost.mockResolvedValue({ success: true })
  mocks.resendVerification.mockResolvedValue({ message: 'Verification email sent.' })
})
afterEach(cleanup)

test.each(['/verify-email#token=secret', '/verify-email?token=secret'])(
  'removes link token before posting and redirects without displaying it: %s', async url => {
    window.history.replaceState({}, '', url)
    mocks.apiPost.mockImplementation(async () => {
      expect(window.location.href).not.toContain('secret')
      return { success: true }
    })
    open()
    expect(await screen.findByText('Login destination')).toBeTruthy()
    expect(mocks.apiPost).toHaveBeenCalledTimes(1)
    expect(mocks.apiPost).toHaveBeenCalledWith('/auth/verify-email', { token: 'secret' })
    expect(window.location.href).not.toContain('secret')
  }
)

test('automatically sends once after unverified sign-in and offers retry on failure', async () => {
  mocks.user = { email: 'user@example.test' }
  mocks.resendVerification.mockRejectedValueOnce(new Error('Mail service unavailable'))
  window.history.replaceState({ usr: { sendOnArrival: true }, key: 'test', idx: 0 }, '', '/verify-email')
  open()
  expect((await screen.findByRole('alert')).textContent).toContain('Mail service unavailable')
  expect(mocks.resendVerification).toHaveBeenCalledTimes(1)
  expect(mocks.resendVerification).toHaveBeenNthCalledWith(1, { reuse_existing: true })
  fireEvent.click(screen.getByRole('button', { name: 'Resend verification email' }))
  await waitFor(() => expect(mocks.resendVerification).toHaveBeenCalledTimes(2))
  expect(mocks.resendVerification).toHaveBeenNthCalledWith(2)
  expect((await screen.findByRole('status')).textContent).toContain('Verification email sent.')
})

test('signed-in user is refreshed and sent to the dashboard after verification', async () => {
  mocks.user = { email: 'user@example.test' }
  mocks.getToken.mockReturnValue('session')
  mocks.refreshUser.mockResolvedValue({ email_verified: true })
  window.history.replaceState({}, '', '/verify-email#token=secret')
  open()
  expect(await screen.findByText('Dashboard destination')).toBeTruthy()
  expect(mocks.refreshUser).toHaveBeenCalledTimes(1)
})

test('invalid link displays an error without leaving the token in the URL or page', async () => {
  mocks.apiPost.mockRejectedValue(new Error('Invalid or expired verification token.'))
  window.history.replaceState({}, '', '/verify-email?token=secret')
  open()
  expect((await screen.findByRole('alert')).textContent).toContain('Invalid or expired')
  expect(window.location.href).not.toContain('secret')
  expect(document.body.textContent).not.toContain('secret')
})

test('unverified sign-in automatically triggers email delivery', async () => {
  mocks.login.mockImplementation(async () => {
    mocks.user = { email: 'user@example.test' }
    return { success: true, emailVerificationRequired: true }
  })
  window.history.replaceState({}, '', '/login')
  render(<BrowserRouter><Routes>
    <Route path="/login" element={<Login />} />
    <Route path="/verify-email" element={<VerifyEmail />} />
  </Routes></BrowserRouter>)
  fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: 'EMP-1' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('status')).toBeTruthy()
  expect(mocks.resendVerification).toHaveBeenCalledTimes(1)
  expect(mocks.resendVerification).toHaveBeenCalledWith({ reuse_existing: true })
})
