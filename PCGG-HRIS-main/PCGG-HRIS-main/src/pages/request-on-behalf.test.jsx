// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import PassSlipManager from './pass-slips/PassSlipManager'
import OvertimeManager from './overtime/OvertimeManager'
import DTRCorrection from './attendance/DTRCorrection'
import { apiGet, apiPost } from '../utils/api'

vi.mock('../utils/api', () => { const apiPost = vi.fn(); return { apiGet: vi.fn(), apiPost, apiPut: vi.fn(), apiBlob: vi.fn(), apiUpload: (url, body) => apiPost(url, body) } })
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { emp_id: 'SUPER-1', role: 'Super Administrator' }, isHR: () => true, isSupervisor: () => false }),
}))
vi.mock('../components/PageGuide', () => ({ default: () => null }))
vi.mock('../components/AppModals', () => ({ useModal: () => ({ modal: null, showError: vi.fn() }) }))
vi.mock('../components/EmployeeTable', () => ({
  default: ({ rows, children }) => children(rows), RecordWarning: () => null,
}))
vi.mock('../components/TimePicker', () => ({
  default: ({ value, onChange }) => <input type="time" value={value} onChange={event => onChange(event.target.value)} />,
}))

beforeEach(() => {
  apiPost.mockResolvedValue({ id: 1 })
  apiGet.mockImplementation(path => {
    if (path === '/employees') return Promise.resolve([
      { emp_id: 'SUPER-1', first_name: 'Super', last_name: 'User', status: 'Active' },
      { emp_id: 'EMP-2', first_name: 'Sample', last_name: 'Employee', status: 'Active' },
    ])
    if (path.startsWith('/attendance?')) return Promise.resolve([{ id: 5, status: 'Late' }])
    return Promise.resolve([])
  })
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

async function selectEmployee(modal) {
  const input = within(modal).getByRole('combobox', { name: 'Employee *' })
  await waitFor(() => expect(input.value).toBe('Super User'))
  fireEvent.focus(input)
  fireEvent.mouseDown(screen.getByRole('option', { name: /Sample Employee/ }))
  expect(input.value).toBe('Sample Employee')
}

test('super administrator files overtime for a selected employee', async () => {
  render(<OvertimeManager />)
  fireEvent.click(await screen.findByRole('button', { name: '+ File Overtime Request' }))
  const modal = screen.getByText('File Overtime Request').closest('.modal')
  await selectEmployee(modal)
  fireEvent.change(modal.querySelector('input[type="date"]'), { target: { value: '2999-01-01' } })
  fireEvent.change(modal.querySelector('input[type="time"]'), { target: { value: '02:30' } })
  fireEvent.change(within(modal).getByPlaceholderText('Why is overtime needed?'), { target: { value: 'Work' } })
  fireEvent.change(within(modal).getByLabelText('Supporting Memo *'), {
    target: { files: [new File(['%PDF-1.4'], 'memo.pdf', { type: 'application/pdf' })] },
  })
  fireEvent.click(within(modal).getByRole('button', { name: 'Submit Request' }))
  await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/overtime', expect.any(FormData)))
  const body = apiPost.mock.calls.find(([path]) => path === '/overtime')[1]
  expect(body.get('emp_id')).toBe('EMP-2')
  expect(body.get('planned_hours')).toBe('2.5')
  expect(body.get('memo').name).toBe('memo.pdf')
})

test('super administrator files an O.B. slip for a selected employee', async () => {
  render(<PassSlipManager />)
  fireEvent.click(await screen.findByRole('button', { name: '+ File O.B. Slip' }))
  const modal = screen.getByText('File O.B. Slip').closest('.modal')
  await selectEmployee(modal)
  fireEvent.change(modal.querySelector('input[type="date"]'), { target: { value: '2999-01-01' } })
  const times = modal.querySelectorAll('input[type="time"]')
  fireEvent.change(times[0], { target: { value: '09:00' } })
  fireEvent.change(times[1], { target: { value: '10:00' } })
  fireEvent.change(within(modal).getByPlaceholderText('Describe the reason for leaving the office...'), { target: { value: 'Work' } })
  fireEvent.click(within(modal).getByRole('button', { name: 'Submit O.B. Slip' }))
  await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/pass-slips', expect.objectContaining({ emp_id: 'EMP-2' })))
})

test('super administrator looks up and files the selected employee’s DTR correction', async () => {
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: '+ File DTR Correction' }))
  const modal = screen.getByText('File DTR Correction').closest('.modal')
  await selectEmployee(modal)
  fireEvent.change(modal.querySelector('input[type="date"]'), { target: { value: '2026-01-05' } })
  await within(modal).findByText('Attendance Record Found', { exact: false })
  expect(apiGet).toHaveBeenCalledWith('/attendance?emp_id=EMP-2&date=2026-01-05')
  fireEvent.change(within(modal).getAllByRole('combobox')[1], { target: { value: 'status' } })
  fireEvent.change(within(modal).getByLabelText('Corrected Value *'), { target: { value: 'Present' } })
  fireEvent.change(within(modal).getByPlaceholderText('Explain why this correction is needed...'), { target: { value: 'Correction' } })
  fireEvent.click(within(modal).getByRole('button', { name: 'Submit Correction' }))
  await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/dtr-corrections',
    expect.objectContaining({ emp_id: 'EMP-2', attendance_id: 5 })))
})
