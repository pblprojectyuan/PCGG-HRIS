// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { MemoryRouter, Route, Routes, Link } from 'react-router-dom'
import EmployeeDetail from './EmployeeDetail'

vi.mock('../../context/DataContext', () => ({
  useData: () => ({
    getEmployee: vi.fn().mockResolvedValue({
      emp_id: 'EMP-001', first_name: 'Sample', last_name: 'Employee',
      status: 'Active', pds: {}, leave_balances: {}, grade: 11, step: 2, monthly_salary: 50500,
    }),
    updateEmployee: vi.fn(),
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
  default: ({ employeeId }) => <div data-testid="documents-content">
    <Link to={`/employees/${employeeId}?tab=pds`}>View PDS profile</Link>
  </div>,
}))

afterEach(cleanup)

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
