// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { AuthProvider, useAuth } from './AuthContext'
import { apiGet, apiPost } from '../utils/api'

vi.mock('../utils/api', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  getToken: () => sessionStorage.getItem('hris_token'),
  hasSession: () => Boolean(sessionStorage.getItem('hris_token')),
  setToken: value => sessionStorage.setItem('hris_token', value),
  clearToken: () => sessionStorage.removeItem('hris_token'),
}))

function Session() {
  const { user } = useAuth()
  return <div>{user ? user.emp_id : 'Signed out'}</div>
}

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.resetAllMocks()
  vi.useRealTimers()
})

test('keeps the session and retries temporary failures until restoration succeeds', async () => {
  vi.useFakeTimers()
  sessionStorage.setItem('hris_token', 'test-token')
  apiGet.mockRejectedValueOnce(new Error('Server unavailable'))
    .mockResolvedValueOnce({ emp_id: 'EMP-001', role: 'Regular Employee' })
  render(<AuthProvider><Session /></AuthProvider>)
  await act(async () => {})
  expect(screen.getByRole('status').textContent).toContain('Retrying automatically')
  expect(sessionStorage.getItem('hris_token')).toBe('test-token')
  await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
  expect(screen.getByText('EMP-001')).toBeTruthy()
  expect(sessionStorage.getItem('hris_token')).toBe('test-token')
})

test('ends restoration if the API clears an invalid session', async () => {
  sessionStorage.setItem('hris_token', 'test-token')
  apiGet.mockImplementation(async () => {
    sessionStorage.removeItem('hris_token')
    throw new Error('Session expired')
  })
  render(<AuthProvider><Session /></AuthProvider>)
  expect(await screen.findByText('Signed out')).toBeTruthy()
  expect(sessionStorage.getItem('hris_token')).toBeNull()
})

test('times out a stalled restoration and cancels retries on unmount', async () => {
  vi.useFakeTimers()
  sessionStorage.setItem('hris_token', 'test-token')
  apiGet.mockImplementation((endpoint, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
  }))
  const { unmount } = render(<AuthProvider><Session /></AuthProvider>)
  await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
  expect(screen.getByRole('status').textContent).toContain('Retrying automatically')
  expect(sessionStorage.getItem('hris_token')).toBe('test-token')
  unmount()
  await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
  expect(apiGet).toHaveBeenCalledTimes(1)
})

test('passes automatic resend options to the verification endpoint', async () => {
  function SendVerification() {
    const { resendVerification } = useAuth()
    return <button onClick={() => resendVerification({ reuse_existing: true })}>Send</button>
  }
  apiPost.mockResolvedValue({ success: true })
  render(<AuthProvider><SendVerification /></AuthProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Send' }))
  await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/auth/resend-verification', { reuse_existing: true }))
})
