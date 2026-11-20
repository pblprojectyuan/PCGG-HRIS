// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import PasswordReset from './PasswordReset'
import { apiPost } from '../utils/api'

vi.mock('../utils/api', () => ({ apiPost: vi.fn() }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

test('submits a request for administrator review and uses the approved email code', async () => {
  apiPost.mockResolvedValue({ message: 'Request received.' })
  render(<MemoryRouter><PasswordReset /></MemoryRouter>)
  fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: 'E1' } })
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'e@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Submit request' }))
  await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/auth/request-reset', { emp_id: 'E1', email: 'e@example.test' }))
  fireEvent.click(screen.getByRole('button', { name: 'I have an approved verification code' }))
  fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } })
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password' } })
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'new-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))
  await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/auth/reset-password', { emp_id: 'E1', code: '123456', new_password: 'new-password' }))
})
