// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
  '/attendance/wfh-clock', '/pass-slips', '/leave', '/overtime', '/dtr-corrections', '/training',
  '/my-payslips',
]
const hr = [
  '/dashboard/analytics', '/employees', '/employment-types', '/employment-actions',
  '/licenses', '/licenses/reference-data', '/administrative-cases', '/holidays', '/shifts',
  '/payroll', '/tax-distributions', '/deduction-types', '/employee-deductions', '/earning-types',
  '/employee-earnings', '/reports', '/documents', '/departments', '/plantilla',
  '/org-structure', '/salary-grades', '/audit', '/attendance/statuses',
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
  const licenseMenu = screen.queryByRole('button', { name: 'Expand License Renewals submenu' })
  if (licenseMenu) fireEvent.click(licenseMenu)
  const links = screen.getAllByRole('link').map(link => link.getAttribute('href'))
  expect(links.sort()).toEqual([...common, ...extra].sort())
})

test('organizes HR navigation and retains the nested license reference link', () => {
  auth.role = 'HR Administrator'
  const { container } = render(<MemoryRouter><Sidebar collapsed={false} /></MemoryRouter>)
  const sections = [...container.querySelectorAll('.sidebar-section')]
  expect(sections.slice(0, 5).map(section => section.querySelector('.sidebar-section-label').textContent))
    .toEqual(['Overview', 'Communications', 'Organization', 'Documents', 'Finance'])
  const organization = sections[2]
  fireEvent.click(within(organization).getByRole('button', { name: 'Expand Employees submenu' }))
  expect(within(organization).getByRole('link', { name: 'License Renewals' }).getAttribute('href')).toBe('/licenses')
  expect(within(organization).getByRole('link', { name: 'Training & Development' }).getAttribute('href')).toBe('/training')
  fireEvent.click(within(organization).getByRole('button', { name: 'Expand License Renewals submenu' }))
  expect(within(organization).getByRole('link', { name: 'Reference Data' }).getAttribute('href')).toBe('/licenses/reference-data')
  expect(within(sections[3]).getByRole('link', { name: 'Document Repository' }).getAttribute('href')).toBe('/documents')
})

test('opens both employee and license menus when visiting license reference data directly', () => {
  auth.role = 'HR Administrator'
  render(<MemoryRouter initialEntries={['/licenses/reference-data']}><Sidebar collapsed={false} /></MemoryRouter>)
  expect(screen.getByRole('button', { name: 'Collapse Employees submenu' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Collapse License Renewals submenu' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Reference Data' }).getAttribute('aria-current')).toBe('page')
})

test('Attendance Statuses is a submenu of Attendance, for HR only', () => {
  auth.role = 'HR Administrator'
  const { container } = render(<MemoryRouter><Sidebar collapsed={false} /></MemoryRouter>)
  const hrSection = [...container.querySelectorAll('.sidebar-section')].find(section => section.textContent.includes('Attendance'))
  fireEvent.click(within(hrSection).getByRole('button', { name: 'Expand Attendance submenu' }))
  expect(within(hrSection).getByRole('link', { name: 'Attendance Statuses' }).getAttribute('href')).toBe('/attendance/statuses')
  cleanup()

  auth.role = 'Regular Employee'
  render(<MemoryRouter><Sidebar collapsed={false} /></MemoryRouter>)
  expect(screen.queryByRole('button', { name: 'Expand Attendance submenu' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Attendance Statuses' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Attendance' }).getAttribute('href')).toBe('/attendance')
})

test('opens the Attendance menu when visiting the statuses page directly', () => {
  auth.role = 'HR Administrator'
  render(<MemoryRouter initialEntries={['/attendance/statuses']}><Sidebar collapsed={false} /></MemoryRouter>)
  expect(screen.getByRole('button', { name: 'Collapse Attendance submenu' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Attendance Statuses' }).getAttribute('aria-current')).toBe('page')
  expect(screen.getByRole('link', { name: 'Attendance' }).getAttribute('aria-current')).toBeNull()
})
