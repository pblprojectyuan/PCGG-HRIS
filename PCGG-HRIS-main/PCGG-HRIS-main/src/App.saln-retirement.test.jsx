// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { Outlet } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'

const auth = vi.hoisted(() => ({ role: 'Regular Employee' }))
vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({ user: { role: auth.role } }),
}))
vi.mock('./context/ProfilePhotoContext', () => ({ ProfilePhotoProvider: ({ children }) => children }))
vi.mock('./context/PdsComplianceContext', () => ({ PdsComplianceProvider: ({ children }) => children }))
vi.mock('./context/DataContext', () => ({ DataProvider: ({ children }) => children }))
vi.mock('./components/Layout', () => ({ default: () => <Outlet /> }))
vi.mock('./pages/Dashboard', () => ({ default: () => <p>Dashboard available</p> }))

afterEach(() => {
  cleanup()
  window.history.replaceState({}, '', '/')
})

test.each(['Regular Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor', 'HR Administrator', 'Super Administrator'])(
  'redirects direct SALN links for %s', async role => {
    auth.role = role
    window.history.replaceState({}, '', '/saln')
    render(<App />)
    expect(await screen.findByText('Dashboard available')).toBeTruthy()
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'))
  }
)
