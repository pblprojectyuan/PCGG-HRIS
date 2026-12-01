// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import PasswordChangeForm from './PasswordChangeForm'
import { apiPost } from '../utils/api'

const logout = vi.fn()
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ logout }) }))
vi.mock('../utils/api', () => ({ apiPost: vi.fn() }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

const verificationToken = 'a'.repeat(64)
async function verifyEmail() {
  apiPost.mockResolvedValue({ message: 'Code sent.', verification_token: verificationToken })
  render(<PasswordChangeForm />)
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }))
  const code = await screen.findByLabelText('Email verification code')
  expect(screen.queryByLabelText('New password')).toBeNull()
  fireEvent.change(code, { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify email code' }))
  await screen.findByLabelText('New password')
}

test('requires email verification before showing passwords and signs out after a verified change', async () => {
  await verifyEmail()
  expect(apiPost).toHaveBeenLastCalledWith('/auth/verify-password-change-code', { current_password: 'old-password', code: '123456' })
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password' } })
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'new-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
  await waitFor(() => expect(logout).toHaveBeenCalled())
  expect(apiPost).toHaveBeenLastCalledWith('/auth/change-password', {
    current_password: 'old-password', new_password: 'new-password', confirm_password: 'new-password', verification_token: verificationToken,
  })
})

test('shows and hides passwords and blocks mismatched confirmation', async () => {
  await verifyEmail()
  fireEvent.click(screen.getByRole('button', { name: 'Show passwords' }))
  expect(screen.getByLabelText('Current password').type).toBe('text')
  expect(screen.getByLabelText('New password').type).toBe('text')
  expect(screen.getByLabelText('Confirm new password').type).toBe('text')
  fireEvent.click(screen.getByRole('button', { name: 'Hide passwords' }))
  expect(screen.getByLabelText('New password').type).toBe('password')
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password' } })
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'different-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
  expect(apiPost).toHaveBeenCalledTimes(2)
  expect(logout).not.toHaveBeenCalled()
})

test('invalid codes keep password fields locked and changing current password clears verification', async () => {
  await verifyEmail()
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'other-password' } })
  expect(screen.queryByLabelText('New password')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }))
  const code = await screen.findByLabelText('Email verification code')
  apiPost.mockRejectedValueOnce(new Error('Verification code is invalid, expired or already used.'))
  fireEvent.change(code, { target: { value: '000000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify email code' }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Verification code is invalid, expired or already used.')
  expect(screen.queryByLabelText('New password')).toBeNull()
})
