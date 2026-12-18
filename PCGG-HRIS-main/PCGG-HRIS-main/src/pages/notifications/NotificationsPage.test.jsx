// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import NotificationsPage from './NotificationsPage'

const { apiGet, apiPut, apiPost, auth } = vi.hoisted(() => ({ apiGet: vi.fn(), apiPut: vi.fn(), apiPost: vi.fn(), auth: { hr: false } }))
vi.mock('../../utils/api', () => ({ apiGet, apiPut, apiPost }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ isHR: () => auth.hr }) }))

const row = (id, over = {}) => ({
  id, category: 'overtime', priority: 'high', title: `Row ${id}`, message: 'm', action_url: '/overtime',
  is_read: false, created_at: new Date().toISOString(), ...over,
})
const reply = (data, extra = {}) => ({ data, unread_count: data.length, total: data.length, ...extra })
const renderPage = () => render(<MemoryRouter><NotificationsPage /></MemoryRouter>)

beforeEach(() => {
  vi.clearAllMocks()
  auth.hr = false
  apiGet.mockResolvedValue(reply([row(1), row(2, { priority: 'urgent' })]))
  apiPut.mockResolvedValue({ unread_count: 0 })
})
afterEach(cleanup)

test('lists notifications with priority badges and unread state', async () => {
  renderPage()
  expect(await screen.findByText('Row 1')).toBeTruthy()
  expect(document.querySelector('.badge-warning').textContent).toBe('High')
  expect(document.querySelector('.badge-danger').textContent).toBe('Urgent')
  expect(screen.getByRole('button', { name: 'Mark all as read (2)' })).toBeTruthy()
})

test('filters are sent to the server and reset to page 1', async () => {
  renderPage()
  await screen.findByText('Row 1')
  fireEvent.click(screen.getByRole('button', { name: 'Unread' }))
  fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'leave' } })
  fireEvent.change(screen.getByLabelText('Priority'), { target: { value: 'urgent' } })
  await waitFor(() => {
    const url = apiGet.mock.calls.at(-1)[0]
    expect(url).toContain('status=unread')
    expect(url).toContain('category=leave')
    expect(url).toContain('priority=urgent')
    expect(url).toContain('page=1')
  })
})

test('shows a filtered empty state with a way back', async () => {
  apiGet.mockResolvedValue(reply([], { total: 0, unread_count: 0 }))
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Unread' }))
  expect(await screen.findByText('No notifications match these filters.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Clear filters' })).toBeTruthy()
})

test('toggling read is optimistic and rolls back on failure', async () => {
  apiPut.mockRejectedValue(new Error('Could not save.'))
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Mark "Row 1" as read' }))
  expect(await screen.findByText('Could not save.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Mark "Row 1" as read' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Mark all as read (2)' })).toBeTruthy()
})

test('only HR sees the broadcast form, and it sends the chosen audience', async () => {
  renderPage()
  await screen.findByText('Row 1')
  expect(screen.queryByText('Send a notification')).toBeNull()
  cleanup()
  auth.hr = true
  apiPost.mockResolvedValue({ sent: 3 })
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Write a notification' }))
  fireEvent.change(screen.getByLabelText('Title *'), { target: { value: 'Fire drill' } })
  fireEvent.change(screen.getByLabelText('Message *'), { target: { value: 'Friday 10am' } })
  fireEvent.change(screen.getByLabelText('Send to'), { target: { value: 'roles' } })
  fireEvent.click(screen.getByLabelText('Payroll Officer'))
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(await screen.findByText('Sent to 3 people.')).toBeTruthy()
  expect(apiPost).toHaveBeenCalledWith('/notifications/broadcast', expect.objectContaining({ audience: 'roles', roles: ['Payroll Officer'], title: 'Fire drill' }))
})
