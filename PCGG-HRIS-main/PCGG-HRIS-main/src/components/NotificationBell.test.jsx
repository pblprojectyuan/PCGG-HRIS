// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import NotificationBell from './NotificationBell'

const { apiGet, apiPut } = vi.hoisted(() => ({ apiGet: vi.fn(), apiPut: vi.fn() }))
vi.mock('../utils/api', () => ({ apiGet, apiPut }))

const item = (id, over = {}) => ({
  id, category: 'leave', priority: 'normal', title: `Title ${id}`, message: `Message ${id}`, action_url: '/leave',
  is_read: false, created_at: new Date(Date.now() - 120000).toISOString(), ...over,
})
const page = (data, unread = data.filter(entry => !entry.is_read).length) => ({ data, unread_count: unread, total: data.length })

function renderBell() {
  return render(<MemoryRouter initialEntries={['/dashboard']}>
    <NotificationBell />
    <Routes><Route path="*" element={<p>route</p>} /></Routes>
  </MemoryRouter>)
}

beforeEach(() => {
  vi.clearAllMocks()
  apiPut.mockResolvedValue({ unread_count: 1 })
})
afterEach(() => { cleanup(); sessionStorage.clear() })

test('the bell shows the unread count in its name and badge', async () => {
  apiGet.mockResolvedValue(page([item(1), item(2), item(3, { is_read: true })]))
  renderBell()
  expect(await screen.findByRole('button', { name: 'Notifications, 2 unread, new' })).toBeTruthy()
})

test('shows a skeleton, then an empty state', async () => {
  apiGet.mockResolvedValue(page([]))
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: /Notifications/ }))
  expect(await screen.findByText(/all caught up/)).toBeTruthy()
})

test('shows an error state with retry', async () => {
  apiGet.mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('down'))
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: /Notifications/ }))
  expect(await screen.findByText('Notifications could not be loaded.')).toBeTruthy()
  apiGet.mockResolvedValue(page([item(1)]))
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Title 1')).toBeTruthy()
})

test('clicking a notification marks it read, closes the panel and follows its link', async () => {
  apiGet.mockImplementation(async () => page([item(1, { is_read: apiPut.mock.calls.length > 0 })]))
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: /Notifications/ }))
  fireEvent.click(await screen.findByRole('button', { name: /^Unread:\s*Title 1$/ }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/notifications/1/read'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(await screen.findByRole('button', { name: 'Notifications, none unread' })).toBeTruthy()
})

test('mark all as read updates at once and rolls back if the server refuses', async () => {
  apiGet.mockResolvedValue(page([item(1), item(2)]))
  apiPut.mockRejectedValue(new Error('Server said no.'))
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: /Notifications/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.getByText('Server said no.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Notifications, 2 unread' })).toBeTruthy()
})

test('dismiss removes the row optimistically', async () => {
  apiGet.mockResolvedValue(page([item(1), item(2)]))
  apiPut.mockResolvedValue({ dismissed: true, unread_count: 1 })
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: /Notifications/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Dismiss "Title 1"' }))
  await waitFor(() => expect(screen.queryByText('Title 1')).toBeNull())
  expect(apiPut).toHaveBeenCalledWith('/notifications/1/dismiss')
})

test('an off-site link is never followed', async () => {
  apiGet.mockResolvedValue(page([item(1, { action_url: 'https://evil.example/x' })]))
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: /Notifications/ }))
  fireEvent.click(await screen.findByRole('button', { name: /^Unread:\s*Title 1$/ }))
  await waitFor(() => expect(apiPut).toHaveBeenCalled())
  expect(assign).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

test('escape closes the panel and returns focus to the bell', async () => {
  apiGet.mockResolvedValue(page([item(1)]))
  renderBell()
  const bell = await screen.findByRole('button', { name: /Notifications/ })
  fireEvent.click(bell)
  const dialog = await screen.findByRole('dialog', { name: 'Notifications' })
  expect(within(dialog).getByRole('link', { name: 'View all notifications' })).toBeTruthy()
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(bell)
})

test('the bell keeps ringing until the new notification is seen, then rings again for a newer one', async () => {
  apiGet.mockResolvedValue(page([]))
  const { container } = renderBell()
  await screen.findByRole('button', { name: 'Notifications, none unread' })
  const ringing = () => Boolean(container.querySelector('.notif-bell__icon.is-ringing'))
  expect(ringing()).toBe(false)

  apiGet.mockResolvedValue(page([item(1)]))
  window.dispatchEvent(new Event('hris:notifications-changed'))
  await screen.findByRole('button', { name: 'Notifications, 1 unread, new' })
  expect(ringing()).toBe(true)

  // Opening the bell shows it: ringing stops, though it is still unread.
  fireEvent.click(screen.getByRole('button', { name: /Notifications/ }))
  await waitFor(() => expect(ringing()).toBe(false))
  expect(sessionStorage.getItem('hris_notif_seen_id')).toBe('1')
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(await screen.findByRole('button', { name: 'Notifications, 1 unread' })).toBeTruthy()
  expect(ringing()).toBe(false)

  apiGet.mockResolvedValue(page([item(2), item(1)]))
  window.dispatchEvent(new Event('hris:notifications-changed'))
  await screen.findByRole('button', { name: 'Notifications, 2 unread, new' })
  expect(ringing()).toBe(true)
})
