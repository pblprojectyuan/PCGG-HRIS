// @vitest-environment jsdom
import { act, cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { MemoryRouter, Route, Routes, Link } from 'react-router-dom'
import EmployeeDetail from './EmployeeDetail'
import { apiGet } from '../../utils/api'
import { publishReconnected } from '../../utils/live-refresh-events'

const mocks = vi.hoisted(() => ({ updateEmployee: vi.fn() }))

vi.mock('../../context/DataContext', () => ({
  useData: () => ({
    getEmployee: vi.fn().mockResolvedValue({
      emp_id: 'EMP-001', first_name: 'Sample', last_name: 'Employee',
      status: 'Active', role: 'Employee', pds: {}, leave_balances: {}, grade: 11, step: 2, monthly_salary: 50500,
    }),
    updateEmployee: mocks.updateEmployee,
    getAttendance: vi.fn().mockResolvedValue([]),
    getPayrollRecords: vi.fn().mockResolvedValue([]),
  }),
}))
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ isHR: () => true, user: { emp_id: 'HR-001' } }),
}))
vi.mock('../../utils/api', () => ({
  apiGet: vi.fn(async url => url.includes('/folders') ? { folders: [], total_documents: 0 } : []),
  apiPost: vi.fn(),
  apiBlob: vi.fn(),
}))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/AppModals', () => ({
  useModal: () => ({ modal: null, showAlert: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(), showConfirm: vi.fn() }),
}))
vi.mock('./PDSForm', () => ({
  default: () => <div data-testid="pds-form">PDS Profile Content</div>,
  EMPTY_PDS: {},
  AddressBlock: () => null,
}))
vi.mock('../documents/EmployeeDocumentFolders', () => ({
  default: ({ employeeId, requestedFolder }) => <div data-testid="documents-content">
    <Link to={`/employees/${employeeId}?tab=pds`}>View PDS profile</Link>
    <span data-testid="requested-folder">{requestedFolder || 'none'}</span>
  </div>,
}))

afterEach(cleanup)

test('HR can choose and save a supported role for an existing employee', async () => {
  mocks.updateEmployee.mockResolvedValue({})
  render(<MemoryRouter initialEntries={['/employees/EMP-001']}><Routes>
    <Route path="/employees/:id" element={<EmployeeDetail />} />
  </Routes></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Profile' }))
  const role = screen.getByLabelText('Role')
  expect(role.value).toBe('Employee')
  expect(Array.from(role.options, option => option.value)).toEqual([
    'Employee', 'Super Administrator', 'HR Administrator', 'Payroll Officer',
    'Department Supervisor', 'Finance / Auditor', 'Regular Employee',
  ])
  fireEvent.change(role, { target: { value: 'HR Administrator' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(mocks.updateEmployee).toHaveBeenCalledWith(
    'EMP-001', expect.objectContaining({ role: 'HR Administrator' })))
})

test('keeps unsaved profile edits when data refreshes after reconnection', async () => {
  render(<MemoryRouter initialEntries={['/employees/EMP-001']}><Routes>
    <Route path="/employees/:id" element={<EmployeeDetail />} />
  </Routes></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Profile' }))
  const role = screen.getByLabelText('Role')
  fireEvent.change(role, { target: { value: 'HR Administrator' } })
  const previousLoads = apiGet.mock.calls.filter(([url]) => url === '/departments').length
  await act(async () => publishReconnected())
  await waitFor(() => expect(apiGet.mock.calls.filter(([url]) => url === '/departments').length).toBe(previousLoads + 1))
  await waitFor(() => expect(screen.getByLabelText('Role').value).toBe('HR Administrator'))
})

test('shows the salary from the employee profile without access to the HR salary schedule', async () => {
  render(<MemoryRouter initialEntries={['/my-profile']}><Routes>
    <Route path="/my-profile" element={<EmployeeDetail />} />
  </Routes></MemoryRouter>)
  expect(await screen.findByText('₱50,500')).toBeTruthy()
})

test('View PDS profile link switches the already-mounted employee page to the PDS tab', async () => {
  render(
    <MemoryRouter initialEntries={['/employees/EMP-001?tab=documents']}>
      <Routes>
        <Route path="/employees/:id" element={<EmployeeDetail />} />
      </Routes>
    </MemoryRouter>
  )

  fireEvent.click(await screen.findByRole('link', { name: 'View PDS profile' }))

  await waitFor(() => expect(screen.getByTestId('pds-form')).toBeTruthy())

  fireEvent.click(screen.getByRole('button', { name: /Documents/ }))

  await waitFor(() => expect(screen.queryByTestId('pds-form')).toBeNull())
  expect(screen.getByTestId('documents-content')).toBeTruthy()
})

test('passes the requested document folder and clears it when switching tabs', async () => {
  render(<MemoryRouter initialEntries={['/employees/EMP-001?tab=documents&folder=2']}><Routes>
    <Route path="/employees/:id" element={<EmployeeDetail />} />
  </Routes></MemoryRouter>)
  expect((await screen.findByTestId('requested-folder')).textContent).toBe('2')
  fireEvent.click(screen.getByRole('button', { name: /Basic Information/ }))
  fireEvent.click(screen.getByRole('button', { name: /Documents/ }))
  expect(screen.getByTestId('requested-folder').textContent).toBe('none')
})
