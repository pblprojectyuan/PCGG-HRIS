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

test('requires a sent code and signs out after a verified change', async () => {
  apiPost.mockResolvedValue({ message: 'Code sent.' })
  render(<PasswordChangeForm />)
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }))
  const code = await screen.findByLabelText('Email verification code')
  fireEvent.change(code, { target: { value: '123456' } })
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password' } })
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'new-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
  await waitFor(() => expect(logout).toHaveBeenCalled())
  expect(apiPost).toHaveBeenLastCalledWith('/auth/change-password', {
    current_password: 'old-password', new_password: 'new-password', code: '123456',
  })
})
