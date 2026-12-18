// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import AttendanceStatusManager from './AttendanceStatusManager'

const mocks = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn() }))
vi.mock('../../utils/api', () => ({ apiGet: mocks.apiGet, apiPost: mocks.apiPost, apiPut: mocks.apiPut }))

const list = [
  { id: 1, name: 'Present', is_system: true, is_active: true },
  { id: 2, name: 'Absent', is_system: true, is_active: true },
  { id: 9, name: 'Training', description: 'Seminar', is_system: false, is_active: true },
]

beforeEach(() => { mocks.apiGet.mockResolvedValue(list) })
afterEach(() => { cleanup(); vi.clearAllMocks() })

test('lists statuses; only HR-added ones can be deactivated', async () => {
  render(<AttendanceStatusManager onClose={() => {}} />)
  await screen.findByText('Training')
  expect(mocks.apiGet).toHaveBeenCalledWith('/attendance-statuses?include_inactive=true')
  expect(screen.getByRole('button', { name: 'Deactivate Training' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Deactivate Present' })).toBeNull()
})

test('adds a status and confirms it', async () => {
  mocks.apiPost.mockResolvedValue({ id: 10, name: 'Rest Day', is_system: false, is_active: true })
  render(<AttendanceStatusManager onClose={() => {}} />)
  await screen.findByText('Training')
  fireEvent.change(screen.getByLabelText('New status name *'), { target: { value: ' Rest Day ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add status' }))
  await waitFor(() => expect(mocks.apiPost).toHaveBeenCalledWith('/attendance-statuses', { name: 'Rest Day', description: '' }))
  expect((await screen.findByRole('status')).textContent).toContain('"Rest Day" was added')
  expect(screen.getByText('Rest Day')).toBeTruthy()
  expect(screen.getByLabelText('New status name *').value).toBe('')
})

test('validates the name before sending and shows server errors next to the form', async () => {
  render(<AttendanceStatusManager onClose={() => {}} />)
  await screen.findByText('Training')
  fireEvent.click(screen.getByRole('button', { name: 'Add status' }))
  expect(screen.getByRole('alert').textContent).toBe('Enter a status name of 2 to 20 characters.')
  expect(mocks.apiPost).not.toHaveBeenCalled()

  mocks.apiPost.mockRejectedValue(new Error('A status named "Training" already exists.'))
  fireEvent.change(screen.getByLabelText('New status name *'), { target: { value: 'Training' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add status' }))
  expect((await screen.findByRole('alert')).textContent).toBe('A status named "Training" already exists.')
  expect(screen.getByLabelText('New status name *').value).toBe('Training')
})

test('deactivates and reactivates a status', async () => {
  mocks.apiPut.mockResolvedValueOnce({ id: 9, name: 'Training', is_system: false, is_active: false })
  render(<AttendanceStatusManager onClose={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Deactivate Training' }))
  await waitFor(() => expect(mocks.apiPut).toHaveBeenCalledWith('/attendance-statuses/9/active', { is_active: false }))
  const row = (await screen.findByText('Inactive')).closest('tr')
  expect(within(row).getByRole('button', { name: 'Activate Training' })).toBeTruthy()
})

test('shows a retry when the list cannot be loaded, and closes with Escape', async () => {
  const onClose = vi.fn()
  mocks.apiGet.mockRejectedValueOnce(new Error('offline'))
  render(<AttendanceStatusManager onClose={onClose} />)
  expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded: offline')
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await screen.findByText('Training')
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(onClose).toHaveBeenCalled()
})
