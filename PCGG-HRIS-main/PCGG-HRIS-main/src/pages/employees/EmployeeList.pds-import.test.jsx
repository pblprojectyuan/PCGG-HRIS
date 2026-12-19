// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, configure } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// These render the full import modal (large workbook preview); under a full
// parallel run they need more than the default 1 s / 5 s budgets.
configure({ asyncUtilTimeout: 5000 })
vi.setConfig({ testTimeout: 30000 })
import { MemoryRouter } from 'react-router-dom'
import EmployeeList from './EmployeeList'

const mocks = vi.hoisted(() => ({
  getEmployees: vi.fn(), addEmployee: vi.fn(), deleteEmployee: vi.fn(),
  apiGet: vi.fn(), apiPost: vi.fn(), showConfirm: vi.fn(), showError: vi.fn(),
}))

vi.mock('../../context/DataContext', () => ({
  useData: () => ({
    getEmployees: mocks.getEmployees,
    addEmployee: mocks.addEmployee,
    deleteEmployee: mocks.deleteEmployee,
  }),
}))
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ isHR: () => true }),
}))
vi.mock('../../utils/api', () => ({ apiGet: mocks.apiGet, apiPost: mocks.apiPost, apiUpload: (url, body) => mocks.apiPost(url, body) }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/EmployeeTable', () => ({
  default: ({ rows, children }) => children(rows),
}))
vi.mock('../../components/AppModals', () => ({
  useModal: () => ({ modal: null, showAlert: vi.fn(), showError: mocks.showError, showConfirm: mocks.showConfirm }),
}))

beforeEach(() => {
  vi.resetAllMocks()
  mocks.getEmployees.mockResolvedValue([
    { emp_id: 'PCGG-2024-000', first_name: 'Admin', last_name: 'User', email: 'admin@example.gov.ph', status: 'Active' },
  ])
  mocks.apiGet.mockImplementation(async url => {
    if (url === '/departments') return [{ id: 2, name: 'Research', is_active: true }]
    if (url === '/divisions') return [{ id: 3, department_id: 2, name: 'Policy Office' }]
    if (url === '/sub-units') return [{ id: 4, department_id: 2, division_id: 3, name: 'Planning Unit' }]
    if (url === '/plantilla') return [{
      id: 5, item_number: 'RND-001', position_title: 'Research Analyst I',
      appointment_status: 'Permanent', salary_grade: 11, is_active: true,
      occupancy_status: 'VACANT', plantilla_department_id: 2,
      plantilla_division_id: 3, plantilla_sub_unit_id: 4,
      department_name: 'Research', division_name: 'Policy Office',
    }]
    if (url === '/positions') return []
    if (url === '/employment-types?is_active=true') return [{ id: 1, name: 'Permanent' }]
    if (url === '/salary-grades') return [
      { id: 1, grade: 11, step: 1, monthly_salary: '50000' },
      { id: 2, grade: 11, step: 2, monthly_salary: '50500' },
      { id: 3, grade: 12, step: 1, monthly_salary: '55000' },
    ]
    if (url === '/employees/next-id') return { emp_id: 'PCGG-2026-001', biometric_id: 1001 }
    return []
  })
  mocks.apiPost.mockImplementation(async url => {
    if (url === '/employees/pds-import/preview') {
      return { files: [{
        file_name: 'new-hire.xlsx',
        employee: { first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.gov.ph' },
        pds: { middle_name: 'Augusta' },
        warnings: [],
      }] }
    }
    if (url === '/pds-records/import') return { dry_run: false, record: { id: '42' } }
    return { emp_id: 'PCGG-2026-001' }
  })
})

afterEach(cleanup)

test('offers only active plantilla titles for manual creation without forcing an item assignment', async () => {
  render(<MemoryRouter><EmployeeList /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: /Add Employee/ }))
  await waitFor(() => expect(screen.getByRole('option', { name: 'Research Analyst I' })).toBeTruthy())
  const select = screen.getByRole('option', { name: 'Research Analyst I' }).parentElement
  expect(select.tagName).toBe('SELECT')
  expect(Array.from(select.options).map(option => option.value)).toEqual(['', 'Research Analyst I'])
  expect(mocks.apiGet).not.toHaveBeenCalledWith('/positions')
})

test('shows the server error when the last administrator cannot be deactivated', async () => {
  mocks.deleteEmployee.mockRejectedValue(new Error('At least one active Super Administrator must remain.'))
  render(<MemoryRouter><EmployeeList /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: /Deactivate/i }))
  const confirmation = mocks.showConfirm.mock.calls[0][0]
  await confirmation.onConfirm()
  expect(mocks.showError).toHaveBeenCalledWith('At least one active Super Administrator must remain.')
})

test('previews PDS workbooks and creates employees only after HR confirms required fields', async () => {
  render(<MemoryRouter><EmployeeList /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: 'Import PDS XLSX' }))

  const file = new File(['workbook'], 'new-hire.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  fireEvent.change(screen.getByLabelText('PDS workbooks'), { target: { files: [file] } })
  fireEvent.click(screen.getByRole('button', { name: 'Review PDS files' }))
  await screen.findByText('new-hire.xlsx')

  expect(mocks.apiPost).toHaveBeenCalledTimes(1)
  expect(screen.getByText('Review all PDS fields (CS Form 212)')).toBeTruthy()
  for (const section of [
    'I. Personal Information',
    'II. Family Background',
    'III. Educational Background',
    'IV. Civil Service Eligibility',
    'V. Work Experience',
    'VI. Learning and Development (L&D) Interventions / Training Programs',
    'VII. Voluntary Work or Involvement in Civic / Non-Government Organizations',
    'VIII. Other Information',
    'Questions 34 – 40',
    '41. References',
    '42. Government Issued ID',
  ]) expect(screen.getByText(section, { exact: false })).toBeTruthy()
  fireEvent.change(screen.getByText('14. TIN No.').parentElement.querySelector('input'), { target: { value: '123456789000' } })
  fireEvent.change(screen.getByLabelText('Hire date'), { target: { value: '2026-11-15' } })
  fireEvent.change(screen.getByLabelText('Department'), { target: { value: '2' } })
  fireEvent.change(screen.getByLabelText('Division / Office'), { target: { value: '3' } })
  fireEvent.change(screen.getByLabelText('Sub Unit (Optional)'), { target: { value: '4' } })
  fireEvent.change(screen.getByLabelText('Plantilla Item (Optional)'), { target: { value: '5' } })
  expect(screen.getByLabelText('Position title').value).toBe('Research Analyst I')
  expect(screen.getByLabelText('Biometric ID').value).toBe('1001')
  expect(screen.getByLabelText('Monthly salary').value).toBe('₱50,000')
  fireEvent.change(screen.getByLabelText('Initial password'), { target: { value: 'unique-temp-password' } })
  fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'HR Administrator' } })
  const pcn = screen.getByText('PhilSys Card Number (PCN)').parentElement.querySelector('input')
  fireEvent.change(pcn, { target: { value: '1234' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create 1 employee' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/PhilSys Card Number/)
  expect(mocks.apiPost).toHaveBeenCalledTimes(1)
  fireEvent.change(pcn, { target: { value: '1234567890123456' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create 1 employee' }))

  await screen.findByText('PCGG-2026-001', { exact: false })
  await waitFor(() => expect(mocks.apiPost).toHaveBeenCalledTimes(3))
  expect(mocks.apiPost.mock.calls[1][0]).toBe('/pds-records/import')
  expect(mocks.apiPost).toHaveBeenLastCalledWith('/employees', expect.objectContaining({
    creation_source: 'pds_xlsx_import',
    pds_record_id: '42',
    first_name: 'Ada',
    last_name: 'Lovelace',
    pds: { middle_name: 'Augusta', tin_no: '123-456-789-000', philsys_no: '1234-5678-9012-3456' },
    deployed_department_id: 2,
    deployed_division_id: 3,
    deployed_sub_unit_id: 4,
    plantilla_id: 5,
    biometric_id: 1001,
    position: 'Research Analyst I',
    password: 'unique-temp-password',
    role: 'HR Administrator',
  }))
})

test('manual employee entry copies and synchronizes the permanent address', async () => {
  render(<MemoryRouter><EmployeeList /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: '+ Add Employee' }))
  const [residential, permanent] = screen.getAllByLabelText('Street')
  fireEvent.change(residential, { target: { value: 'First Street' } })
  expect(screen.getByText('Review all PDS fields (CS Form 212)')).toBeTruthy()
  expect(screen.getByText('II. Family Background')).toBeTruthy()
  const same = screen.getByRole('checkbox', { name: 'Same as residential address' })
  fireEvent.click(same)
  expect(permanent.value).toBe('First Street')
  expect(permanent.disabled).toBe(true)
  fireEvent.change(residential, { target: { value: 'Second Street' } })
  expect(permanent.value).toBe('Second Street')
  fireEvent.click(same)
  fireEvent.change(residential, { target: { value: 'Third Street' } })
  expect(permanent.value).toBe('Second Street')
  expect(permanent.disabled).toBe(false)
  const field = (label, selector = 'input') => screen.getByText(label, { selector: 'label' }).parentElement.querySelector(selector)
  await waitFor(() => expect(field('Employee ID').value).toBe('PCGG-2026-001'))
  await waitFor(() => expect(field('Employment Type', 'select').options.length).toBeGreaterThan(1))
  fireEvent.change(field('Position Title', 'select'), { target: { value: 'Research Analyst I' } })
  fireEvent.change(field('Employment Type', 'select'), { target: { value: 'Permanent' } })
  fireEvent.change(field('Salary Grade', 'select'), { target: { value: '11' } })
  fireEvent.change(screen.getByLabelText('Initial password'), { target: { value: 'unique-temp-password' } })
  fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'Payroll Officer' } })
  fireEvent.change(screen.getByText('14. TIN No.').parentElement.querySelector('input'), { target: { value: '123456789000' } })
  fireEvent.submit(screen.getByRole('button', { name: 'Save Employee' }).closest('form'))
  await waitFor(() => expect(mocks.addEmployee).toHaveBeenCalledWith(expect.objectContaining({
    role: 'Payroll Officer',
    pds: expect.objectContaining({ tin_no: '123-456-789-000',
      residential_address: expect.objectContaining({ street: 'Third Street' }),
      permanent_address: expect.objectContaining({ street: 'Second Street' }) }),
  })))
})

test('shows validation feedback immediately when Create is clicked with missing assignment fields', async () => {
  render(<MemoryRouter><EmployeeList /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: 'Import PDS XLSX' }))
  const file = new File(['workbook'], 'new-hire.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  fireEvent.change(screen.getByLabelText('PDS workbooks'), { target: { files: [file] } })
  fireEvent.click(screen.getByRole('button', { name: 'Review PDS files' }))
  await screen.findByText('new-hire.xlsx')

  const modalBody = screen.getByRole('button', { name: 'Create 1 employee' }).closest('.modal').querySelector('.modal-body')
  modalBody.scrollTop = 1000
  fireEvent.click(screen.getByRole('button', { name: 'Create 1 employee' }))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toMatch(/Complete required fields for new-hire\.xlsx/)
  expect(alert.textContent).toMatch(/Hire date, Department, Position title, Employment type, Salary grade, Initial password/)
  expect(modalBody.scrollTop).toBe(0)
  modalBody.scrollTop = 1000
  fireEvent.click(screen.getByRole('button', { name: 'Create 1 employee' }))
  expect(modalBody.scrollTop).toBe(0)
  expect(mocks.apiPost).toHaveBeenCalledTimes(1)
})

test('shows employee creation API errors at the top of the import modal', async () => {
  mocks.apiPost.mockImplementation(async url => {
    if (url === '/employees/pds-import/preview') {
      return { files: [{
        file_name: 'new-hire.xlsx',
        employee: { first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.gov.ph' },
        pds: { middle_name: 'Augusta' },
        warnings: [],
      }] }
    }
    if (url === '/pds-records/import') return { record: { id: '42' } }
    throw new Error('Department assignment is invalid.')
  })
  render(<MemoryRouter><EmployeeList /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: 'Import PDS XLSX' }))
  const file = new File(['workbook'], 'new-hire.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  fireEvent.change(screen.getByLabelText('PDS workbooks'), { target: { files: [file] } })
  fireEvent.click(screen.getByRole('button', { name: 'Review PDS files' }))
  await screen.findByText('new-hire.xlsx')
  fireEvent.change(screen.getByLabelText('Hire date'), { target: { value: '2026-11-15' } })
  fireEvent.change(screen.getByLabelText('Department'), { target: { value: '2' } })
  fireEvent.change(screen.getByLabelText('Position title'), { target: { value: 'Research Analyst I' } })
  fireEvent.change(screen.getByLabelText('Employment type'), { target: { value: 'Permanent' } })
  fireEvent.change(screen.getByLabelText('Biometric ID'), { target: { value: '1002' } })
  fireEvent.change(screen.getByLabelText('Salary grade'), { target: { value: '12' } })
  expect(screen.getByLabelText('Monthly salary').value).toBe('₱55,000')
  fireEvent.change(screen.getByLabelText('Initial password'), { target: { value: 'unique-temp-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create 1 employee' }))

  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toMatch(/new-hire\.xlsx: Department assignment is invalid/)
})