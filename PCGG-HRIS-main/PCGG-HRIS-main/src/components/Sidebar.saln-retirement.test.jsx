// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import Sidebar from './Sidebar'

const auth = vi.hoisted(() => ({ role: 'Regular Employee' }))
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { role: auth.role }, logout: vi.fn() }),
}))
vi.mock('../context/ProfilePhotoContext', () => ({
  useProfilePhoto: () => ({ imageUrl: null }),
}))

afterEach(cleanup)

test.each([
  'Regular Employee', 'Department Supervisor', 'Payroll Officer',
  'Finance / Auditor', 'HR Administrator', 'Super Administrator',
])('does not show SALN to %s', role => {
  auth.role = role
  render(<MemoryRouter><Sidebar collapsed={false} /></MemoryRouter>)
  expect(screen.queryByText(/SALN/i)).toBeNull()
  expect(screen.queryByText(/Shift Changes/i)).toBeNull()
  expect(screen.getByRole('link', { name: /Announcements/i })).toBeTruthy()
})

// Profile Management, Account Security and Appearance live in the header profile menu.
const common = [
  '/dashboard', '/announcements', '/internal-reports', '/my-profile', '/attendance',
  '/attendance/wfh-clock', '/pass-slips', '/overtime', '/dtr-corrections', '/training',
  '/my-payslips',
]
const hr = [
  '/dashboard/analytics', '/employees', '/employment-types', '/employment-actions',
  '/licenses', '/licenses/reference-data', '/administrative-cases', '/holidays', '/shifts',
  '/payroll', '/tax-distributions', '/deduction-types', '/employee-deductions', '/earning-types',
  '/employee-earnings', '/reports', '/documents', '/departments', '/plantilla',
  '/org-structure', '/salary-grades', '/audit',
]
test.each([
  ['Regular Employee', []],
  ['Department Supervisor', ['/dashboard/analytics', '/employees', '/reports']],
  ['Payroll Officer', ['/payroll', '/tax-distributions', '/employee-deductions', '/employee-earnings', '/reports']],
  ['Finance / Auditor', ['/payroll', '/reports']],
  ['HR Administrator', hr],
  ['Super Administrator', hr],
])('%s sees the intended role-specific sidebar links', (role, extra) => {
  auth.role = role
  render(<MemoryRouter><Sidebar collapsed={false} /></MemoryRouter>)
  for (const button of screen.queryAllByRole('button', { name: /^Expand .* submenu$/ })) fireEvent.click(button)
  const links = screen.getAllByRole('link').map(link => link.getAttribute('href'))
  expect(links.sort()).toEqual([...common, ...extra].sort())
})
