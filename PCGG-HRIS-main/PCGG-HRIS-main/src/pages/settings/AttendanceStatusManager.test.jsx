// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import AttendanceStatusManager from './AttendanceStatusManager'

const mocks = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn(), showError: vi.fn(), showConfirm: vi.fn() }))
vi.mock('../../utils/api', () => ({ apiGet: mocks.apiGet, apiPost: mocks.apiPost, apiPut: mocks.apiPut }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../hooks/useReconnectVersion', () => ({ default: () => 0 }))
vi.mock('../../components/AppModals', () => ({
  useModal: () => ({ modal: null, showError: mocks.showError, showConfirm: mocks.showConfirm }),
}))

const statuses = [
  { id: 1, code: 'PRESENT', name: 'Present', description: 'Reported for work.', sort_order: 1, is_system: true, is_active: true, record_count: 120 },
  { id: 2, code: 'ABSENT', name: 'Absent', description: null, sort_order: 2, is_system: true, is_active: true, record_count: 4 },
  { id: 9, code: 'TRAINING', name: 'Training', description: 'Seminar or training', sort_order: 106, is_system: false, is_active: true, record_count: 3 },
  { id: 10, code: 'REST_DAY', name: 'Rest Day', description: null, sort_order: 107, is_system: false, is_active: false, record_count: 0 },
]

beforeEach(() => { mocks.apiGet.mockResolvedValue(statuses) })
afterEach(() => { cleanup(); vi.clearAllMocks() })

const rowOf = name => screen.getByRole('cell', { name: new RegExp(`^${name}`) }).closest('tr')

test('lists every status, including inactive ones, in the same layout as Employment Types', async () => {
  render(<AttendanceStatusManager />)
  await screen.findByText('TRAINING')
  expect(mocks.apiGet).toHaveBeenCalledWith('/attendance-statuses?include_inactive=true')
  expect(screen.getAllByRole('columnheader').map(header => header.textContent))
    .toEqual(['Code', 'Name', 'Description', 'Records', 'Status', 'Actions'])
  const training = within(rowOf('Training')).getAllByRole('cell').map(cell => cell.textContent)
  expect(training).toEqual(['TRAINING', 'Training', 'Seminar or training', '3', 'Active', 'EditDeactivate'])
  expect(within(rowOf('Present')).getByText('Standard')).toBeTruthy()
  expect(within(rowOf('Absent')).getAllByRole('cell')[2].textContent).toBe('—')
  expect(within(rowOf('Rest Day')).getByText('Inactive')).toBeTruthy()
})

test('standard statuses cannot be deactivated; HR-added ones can be edited, deactivated or activated', async () => {
  render(<AttendanceStatusManager />)
  await screen.findByText('TRAINING')
  expect(screen.getByRole('button', { name: 'Deactivate Present' }).disabled).toBe(true)
  expect(screen.getByRole('button', { name: 'Deactivate Training' }).disabled).toBe(false)
  expect(screen.getByRole('button', { name: 'Activate Rest Day' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull()
})

test('deactivating asks for confirmation naming the status and how many records keep it', async () => {
  mocks.apiPut.mockResolvedValue({})
  render(<AttendanceStatusManager />)
  await screen.findByText('TRAINING')
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Training' }))
  const options = mocks.showConfirm.mock.calls[0][0]
  expect(options.title).toBe('Deactivate Attendance Status')
  expect(options.message).toContain('"Training"')
  expect(options.message).toContain('3 attendance record(s)')
  expect(mocks.apiPut).not.toHaveBeenCalled()
  await options.onConfirm()
  expect(mocks.apiPut).toHaveBeenCalledWith('/attendance-statuses/9', { is_active: false })
  await waitFor(() => expect(mocks.apiGet).toHaveBeenCalledTimes(2))
})

test('activating needs no confirmation', async () => {
  mocks.apiPut.mockResolvedValue({})
  render(<AttendanceStatusManager />)
  await screen.findByText('TRAINING')
  fireEvent.click(screen.getByRole('button', { name: 'Activate Rest Day' }))
  await waitFor(() => expect(mocks.apiPut).toHaveBeenCalledWith('/attendance-statuses/10', { is_active: true }))
  expect(mocks.showConfirm).not.toHaveBeenCalled()
})

test('adds a status with a name, description and sort order, then reloads the list', async () => {
  mocks.apiPost.mockResolvedValue({ id: 11 })
  render(<AttendanceStatusManager />)
  await screen.findByText('TRAINING')
  fireEvent.click(screen.getByRole('button', { name: '+ Add Attendance Status' }))
  const dialog = screen.getByRole('dialog', { name: 'Add attendance status' })
  expect(within(dialog).queryByLabelText('Code')).toBeNull()
  fireEvent.change(within(dialog).getByLabelText('Name *'), { target: { value: '  Field Work ' } })
  fireEvent.change(within(dialog).getByLabelText('Description'), { target: { value: 'Outside the office' } })
  fireEvent.change(within(dialog).getByLabelText('Sort Order'), { target: { value: '12' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Create Attendance Status' }))
  await waitFor(() => expect(mocks.apiPost).toHaveBeenCalledWith('/attendance-statuses', { name: 'Field Work', description: 'Outside the office', sort_order: 12 }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(mocks.apiGet).toHaveBeenCalledTimes(2)
})

test('an empty sort order is left to the server', async () => {
  mocks.apiPost.mockResolvedValue({ id: 11 })
  render(<AttendanceStatusManager />)
  await screen.findByText('TRAINING')
  fireEvent.click(screen.getByRole('button', { name: '+ Add Attendance Status' }))
  const dialog = screen.getByRole('dialog', { name: 'Add attendance status' })
  fireEvent.change(within(dialog).getByLabelText('Name *'), { target: { value: 'Field Work' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Create Attendance Status' }))
  await waitFor(() => expect(mocks.apiPost).toHaveBeenCalledWith('/attendance-statuses', { name: 'Field Work', description: '' }))
})

test('the name is checked next to the field before anything is sent', async () => {
  render(<AttendanceStatusManager />)
  await screen.findByText('TRAINING')
  fireEvent.click(screen.getByRole('button', { name: '+ Add Attendance Status' }))
  const dialog = screen.getByRole('dialog', { name: 'Add attendance status' })
  fireEvent.change(within(dialog).getByLabelText('Name *'), { target: { value: 'A' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Create Attendance Status' }))
  expect(within(dialog).getByRole('alert').textContent).toBe('Enter a name of 2 to 20 characters.')
  expect(within(dialog).getByLabelText('Name *').getAttribute('aria-invalid')).toBe('true')
  expect(mocks.apiPost).not.toHaveBeenCalled()
})

test('a server error is shown and the form keeps what was typed', async () => {
  mocks.apiPost.mockRejectedValue(new Error('A status named "Field Work" already exists.'))
  render(<AttendanceStatusManager />)
  await screen.findByText('TRAINING')
  fireEvent.click(screen.getByRole('button', { name: '+ Add Attendance Status' }))
  const dialog = screen.getByRole('dialog', { name: 'Add attendance status' })
  fireEvent.change(within(dialog).getByLabelText('Name *'), { target: { value: 'Field Work' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Create Attendance Status' }))
  await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('A status named "Field Work" already exists.', 'Error Creating Attendance Status'))
  expect(within(dialog).getByLabelText('Name *').value).toBe('Field Work')
})

test('editing an HR-added status shows its fixed code and saves the changes', async () => {
  mocks.apiPut.mockResolvedValue({})
  render(<AttendanceStatusManager />)
  await screen.findByText('TRAINING')
  fireEvent.click(screen.getByRole('button', { name: 'Edit Training' }))
  const dialog = screen.getByRole('dialog', { name: 'Edit attendance status' })
  expect(within(dialog).getByLabelText('Code').value).toBe('TRAINING')
  expect(within(dialog).getByLabelText('Code').disabled).toBe(true)
  fireEvent.change(within(dialog).getByLabelText('Name *'), { target: { value: 'Seminar' } })
  fireEvent.click(within(dialog).getByLabelText('Active'))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Update Attendance Status' }))
  await waitFor(() => expect(mocks.apiPut).toHaveBeenCalledWith('/attendance-statuses/9', {
    name: 'Seminar', description: 'Seminar or training', sort_order: 106, is_active: false,
  }))
})

test('a standard status keeps its name and active state locked but can be reworded and reordered', async () => {
  mocks.apiPut.mockResolvedValue({})
  render(<AttendanceStatusManager />)
  await screen.findByText('TRAINING')
  fireEvent.click(screen.getByRole('button', { name: 'Edit Present' }))
  const dialog = screen.getByRole('dialog', { name: 'Edit attendance status' })
  expect(within(dialog).getByLabelText('Name *').disabled).toBe(true)
  expect(within(dialog).getByLabelText('Active').disabled).toBe(true)
  fireEvent.change(within(dialog).getByLabelText('Description'), { target: { value: 'Reworded' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Update Attendance Status' }))
  await waitFor(() => expect(mocks.apiPut).toHaveBeenCalledWith('/attendance-statuses/1', { name: 'Present', description: 'Reworded', sort_order: 1 }))
})

test('an empty list explains what to do, and a failed load reports the reason', async () => {
  mocks.apiGet.mockResolvedValueOnce([])
  render(<AttendanceStatusManager />)
  expect(await screen.findByText('No attendance statuses found. Add your first one to get started.')).toBeTruthy()
  cleanup()
  mocks.apiGet.mockRejectedValueOnce(new Error('offline'))
  render(<AttendanceStatusManager />)
  await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith('offline', 'Error Loading Attendance Statuses'))
})
