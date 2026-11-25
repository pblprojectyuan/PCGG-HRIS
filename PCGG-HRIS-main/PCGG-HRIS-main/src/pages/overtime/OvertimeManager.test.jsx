// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import OvertimeManager from './OvertimeManager'

const mocks = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn(), showError: vi.fn(), role: 'HR' }))
vi.mock('../../utils/api', () => ({ apiGet: mocks.apiGet, apiPost: mocks.apiPost, apiPut: mocks.apiPut }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({
  user: { emp_id: 'EMP-1' }, isHR: () => mocks.role === 'HR', isSupervisor: () => false,
}) }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/AppModals', () => ({ useModal: () => ({ modal: null, showError: mocks.showError }) }))

beforeEach(() => {
  mocks.role = 'HR'
  mocks.apiGet.mockResolvedValue([
    { id: 1, overtime_id: 'OT-1', overtime_date: '2026-10-01', planned_hours: 2, status: 'Pending', can_review: true },
    { id: 2, overtime_id: 'OT-2', overtime_date: '2026-10-01', planned_hours: 2, status: 'Approved', actual_hours: null, is_paid: false },
  ])
  mocks.apiPost.mockResolvedValue({})
  mocks.apiPut.mockResolvedValue({})
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

test('HR enters actual hours when approving', async () => {
  render(<OvertimeManager />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  fireEvent.change(screen.getByLabelText('Actual Hours *'), { target: { value: '1.5' } })
  fireEvent.click(within(screen.getByLabelText('Actual Hours *').closest('form')).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(mocks.apiPut).toHaveBeenCalledWith('/overtime/1/approve', {
    status: 'Approved', remarks: null, actual_hours: 1.5,
  }))
})

test('employees cannot record actual hours on legacy approved requests', async () => {
  mocks.role = 'Employee'
  render(<OvertimeManager />)
  await screen.findByText('OT-2')
  expect(screen.queryByRole('button', { name: 'Record' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
})

test('the employee concerned can inspect an overtime decision', async () => {
  mocks.role = 'Employee'
  mocks.apiGet.mockResolvedValue([{ id: 2, overtime_id: 'OT-2', emp_id: 'EMP-1',
    overtime_date: '2026-10-01', planned_hours: 2, actual_hours: 1.5,
    status: 'Approved', remarks: 'Approved as adjusted', approved_by: 'HR-1' }])
  render(<OvertimeManager />)
  fireEvent.click(await screen.findByRole('button', { name: 'View result for OT-2' }))
  const dialog = screen.getByRole('dialog', { name: 'Overtime request result' })
  expect(dialog.textContent).toContain('Actual hours: 1.5')
  expect(dialog.textContent).toContain('Approved as adjusted')
})

test('planned overtime uses hours and minutes selectors and submits decimal hours', async () => {
  mocks.role = 'Employee'
  render(<OvertimeManager />)
  fireEvent.click(await screen.findByRole('button', { name: '+ File Overtime Request' }))
  const form = screen.getByText('File Overtime Request').closest('.modal').querySelector('form')
  fireEvent.change(form.querySelector('input[type="date"]'), { target: { value: '2999-01-01' } })
  fireEvent.change(within(form).getByPlaceholderText('Why is overtime needed?'), { target: { value: 'Work' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Submit Request' }))
  expect(mocks.showError).toHaveBeenCalledWith('Planned hours are required — select hours and minutes.')
  expect(mocks.apiPost).not.toHaveBeenCalled()

  fireEvent.click(within(form).getByRole('button', { name: 'Planned hours' }))
  fireEvent.click(screen.getByRole('option', { name: '00' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Submit Request' }))
  expect(mocks.showError).toHaveBeenCalledWith('Planned hours must be greater than zero.')
  expect(mocks.apiPost).not.toHaveBeenCalled()

  fireEvent.click(within(form).getByRole('button', { name: 'Planned hours' }))
  fireEvent.click(screen.getByRole('option', { name: '02' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Planned minutes' }))
  fireEvent.click(screen.getByRole('option', { name: '20' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Submit Request' }))
  await waitFor(() => expect(mocks.apiPost).toHaveBeenCalledWith('/overtime', expect.objectContaining({
    emp_id: 'EMP-1', overtime_date: '2999-01-01', planned_hours: 2.33, reason: 'Work',
  })))
})

test('planned overtime selector permits at most three hours including minutes', async () => {
  mocks.role = 'Employee'
  render(<OvertimeManager />)
  fireEvent.click(await screen.findByRole('button', { name: '+ File Overtime Request' }))
  const form = screen.getByText('File Overtime Request').closest('.modal').querySelector('form')
  fireEvent.change(form.querySelector('input[type="date"]'), { target: { value: '2999-01-01' } })
  fireEvent.change(within(form).getByPlaceholderText('Why is overtime needed?'), { target: { value: 'Work' } })

  fireEvent.click(within(form).getByRole('button', { name: 'Planned minutes' }))
  fireEvent.click(screen.getByRole('option', { name: '59' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Planned hours' }))
  expect(screen.queryByRole('option', { name: '04' })).toBeNull()
  fireEvent.click(screen.getByRole('option', { name: '03' }))
  expect(within(form).getByRole('button', { name: 'Planned minutes' }).textContent).toContain('00')
  fireEvent.click(within(form).getByRole('button', { name: 'Planned minutes' }))
  expect(within(screen.getByRole('listbox', { name: 'Planned minutes' })).getAllByRole('option').map(option => option.textContent)).toEqual(['00'])
  fireEvent.click(screen.getByRole('option', { name: '00' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Submit Request' }))
  await waitFor(() => expect(mocks.apiPost).toHaveBeenCalledWith('/overtime', expect.objectContaining({ planned_hours: 3 })))
})
