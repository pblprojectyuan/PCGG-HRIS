// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import AdministrativeCases from './AdministrativeCases'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import { todayManila } from '../../utils/dates'

vi.mock('../../utils/api', () => ({ apiGet: vi.fn().mockResolvedValue([]), apiPost: vi.fn(), apiPut: vi.fn(), apiDelete: vi.fn() }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/ComplianceReviewRequests', () => ({ default: () => <div>Case review queue</div> }))
vi.mock('../../components/InternalReportReview', () => ({ default: () => <div>Internal report queue</div> }))
vi.mock('../../components/AppModals', () => ({
  useModal: () => ({ modal: null, showError: vi.fn(), showConfirm: vi.fn(), showSuccess: vi.fn() }),
}))

afterEach(cleanup)
beforeEach(() => {
  vi.clearAllMocks()
  apiGet.mockResolvedValue([])
  apiPost.mockResolvedValue({ status: 'Pending' })
  apiPut.mockResolvedValue({})
})

test('loads administrative cases alongside the review queue', async () => {
  render(<AdministrativeCases />)
  expect(screen.getByText('Case review queue')).toBeTruthy()
  expect(await screen.findByText(/No administrative cases found/)).toBeTruthy()
})

test('case records use the employee search without losing status filters', async () => {
  apiGet.mockImplementation(path => Promise.resolve(path.startsWith('/administrative-cases') ? [
    { id: 1, emp_id: 'EMP-1', first_name: 'Sample', last_name: 'One', case_number: 'CASE-1', case_type: 'Conduct' },
    { id: 2, emp_id: 'EMP-2', first_name: 'Sample', last_name: 'Two', case_number: 'CASE-2', case_type: 'Conduct' },
  ] : []))
  render(<AdministrativeCases />)
  await screen.findByText('CASE-1')
  fireEvent.click(screen.getByRole('button', { name: 'Search administrative cases' }))
  const search = screen.getByRole('combobox', { name: 'Search administrative cases by name or ID' })
  fireEvent.change(search, { target: { value: 'EMP-2' } })
  expect(screen.queryByText('CASE-1')).toBeNull()
  expect(screen.getByText('CASE-2')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'Resolved' } })
  await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/administrative-cases?status=Resolved'))
  fireEvent.change(screen.getByLabelText('Severity'), { target: { value: 'Minor' } })
  fireEvent.change(screen.getByLabelText('From Date'), { target: { value: '2025-01-01' } })
  fireEvent.change(screen.getByLabelText('To Date'), { target: { value: '2025-12-31' } })
  await waitFor(() => expect(apiGet).toHaveBeenCalledWith(
    '/administrative-cases?status=Resolved&severity=Minor&date_from=2025-01-01&date_to=2025-12-31'))
  expect(search.value).toBe('EMP-2')
})

test('new cases use the searchable employee selector and submit the selected ID', async () => {
  apiGet.mockImplementation(path => Promise.resolve(path === '/employees'
    ? [{ emp_id: 'EMP-2', first_name: 'Sample', last_name: 'Employee', status: 'Inactive' }] : []))
  render(<AdministrativeCases />)
  fireEvent.click(screen.getByRole('button', { name: '+ Add Case' }))
  const employee = await screen.findByRole('combobox', { name: 'Employee *' })
  fireEvent.focus(employee)
  fireEvent.change(employee, { target: { value: 'Sample' } })
  fireEvent.mouseDown(await screen.findByRole('option', { name: /Sample Employee/ }))
  const form = employee.closest('form')
  const caseType = within(form).getByLabelText('Case Type *')
  expect(Array.from(caseType.options, option => option.value)).toEqual(['', 'Disciplinary', 'Non-Disciplinary'])
  expect(caseType.required).toBe(true)
  fireEvent.change(caseType, { target: { value: 'Non-Disciplinary' } })
  const selects = form.querySelectorAll('select')
  fireEvent.change(selects[1], { target: { value: 'Minor' } })
  fireEvent.change(selects[2], { target: { value: 'Under Investigation' } })
  fireEvent.change(form.querySelector('input[type="date"]'), { target: { value: todayManila() } })
  fireEvent.change(within(form).getByPlaceholderText('Describe the nature of the case and relevant details'), { target: { value: 'Details' } })
  fireEvent.submit(form)
  await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/administrative-cases',
    expect.objectContaining({ emp_id: 'EMP-2', case_type: 'Non-Disciplinary' })))
})

test('editing a legacy case retains its existing type unless changed', async () => {
  const legacyCase = { id: 1, emp_id: 'EMP-1', first_name: 'Sample', last_name: 'One',
    case_number: 'CASE-1', case_type: 'Conduct', severity: 'Minor', status: 'Under Investigation',
    filed_date: '2025-01-01', description: 'Existing details' }
  apiGet.mockImplementation(path => Promise.resolve(path === '/administrative-cases' ? [legacyCase] : []))
  render(<AdministrativeCases />)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
  const caseType = screen.getByLabelText('Case Type *')
  expect(caseType.value).toBe('Conduct')
  expect(within(caseType).getByRole('option', { name: 'Conduct (existing)' })).toBeTruthy()
  fireEvent.submit(caseType.closest('form'))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/administrative-cases/1',
    expect.objectContaining({ case_type: 'Conduct' })))
})
