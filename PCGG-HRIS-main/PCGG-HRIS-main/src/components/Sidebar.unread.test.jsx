// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import Sidebar from './Sidebar'
import { NotificationsProvider } from '../context/NotificationsContext'

const { apiGet } = vi.hoisted(() => ({ apiGet: vi.fn() }))
vi.mock('../utils/api', () => ({ apiGet, apiPut: vi.fn(), apiPost: vi.fn() }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { emp_id: 'HR-1', role: 'HR Administrator' } }) }))

afterEach(() => { cleanup(); vi.clearAllMocks() })
// Generous waits: these render the whole sidebar and stay stable under a full parallel run.
const WAIT = { timeout: 5000 }
vi.setConfig({ testTimeout: 20000 })

const reply = modules => ({ data: [], unread_count: modules.reduce((sum, item) => sum + item.count, 0), unread_modules: modules })

function open(path = '/announcements') {
  return render(<MemoryRouter initialEntries={[path]}><NotificationsProvider><Sidebar collapsed={false} /></NotificationsProvider></MemoryRouter>)
}

test('modules with unread notifications get a red dot and a spoken count; others do not', async () => {
  apiGet.mockResolvedValue(reply([{ category: 'leave', action_url: '/leave', count: 2 }]))
  const { container } = open()
  const leave = await screen.findByRole('link', { name: /Leave, 2 unread notifications/ }, WAIT)
  expect(leave.querySelector('.sidebar-node.has-unread')).toBeTruthy()
  expect(leave.getAttribute('data-tip')).toBe('Leave · 2 unread notifications')
  expect(screen.getByRole('link', { name: 'Overtime Filing' }).querySelector('.sidebar-node.has-unread')).toBeNull()
  expect(container.querySelectorAll('.sidebar-node.has-unread')).toHaveLength(1)
})

test('a closed group rolls its children up onto the parent; opening it moves the dot to the child', async () => {
  apiGet.mockResolvedValue(reply([{ category: 'system', action_url: '/licenses/9', count: 1 }]))
  open('/dashboard')
  const employees = await screen.findByRole('link', { name: /Employees, 1 unread notification/ }, WAIT)
  expect(employees.querySelector('.sidebar-node.has-unread')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Expand Employees submenu, 1 unread notification inside/ }))
  await waitFor(() => expect(screen.getByRole('link', { name: /License Renewals, 1 unread notification/ })).toBeTruthy(), WAIT)
  expect(screen.getByRole('link', { name: 'Employees' }).querySelector('.sidebar-node.has-unread')).toBeNull()
})

test('the active module keeps a small dot beside its label', async () => {
  apiGet.mockResolvedValue(reply([{ category: 'announcement', action_url: '/announcements', count: 1 }]))
  open('/announcements')
  const link = await screen.findByRole('link', { name: /Announcements, 1 unread notification/ }, WAIT)
  expect(link.querySelector('.sidebar-label-dot')).toBeTruthy()
  // Opening an unread module plays the red-into-gold merge on the pointer.
  expect(link.querySelector('.sidebar-pointer.is-merging .sidebar-pointer__merge')).toBeTruthy()
})

test('reading notifications elsewhere clears the dot through the shared state', async () => {
  apiGet.mockResolvedValueOnce(reply([{ category: 'overtime', action_url: '/overtime', count: 1 }]))
  open('/dashboard')
  await screen.findByRole('link', { name: /Overtime Filing, 1 unread notification/ }, WAIT)
  apiGet.mockResolvedValue(reply([]))
  window.dispatchEvent(new Event('hris:notifications-changed'))
  await waitFor(() => expect(screen.getByRole('link', { name: 'Overtime Filing' }).querySelector('.sidebar-node.has-unread')).toBeNull(), WAIT)
  expect(apiGet).toHaveBeenCalledTimes(2)
})

test('the first load sets a baseline (no pulse); a later new notification pulses that dot once', async () => {
  apiGet.mockResolvedValueOnce(reply([{ category: 'leave', action_url: '/leave', count: 1 }]))
  const { container } = open('/dashboard')
  const leave = await screen.findByRole('link', { name: /Leave, 1 unread notification/ }, WAIT)
  expect(container.querySelector('.sidebar-node__dot.is-new')).toBeNull()
  apiGet.mockResolvedValue(reply([{ category: 'leave', action_url: '/leave', count: 2 }]))
  window.dispatchEvent(new Event('hris:notifications-changed'))
  await screen.findByRole('link', { name: /Leave, 2 unread notifications/ }, WAIT)
  // The pulse is applied one render after the count rises.
  await waitFor(() => expect(screen.getByRole('link', { name: /Leave, 2 unread notifications/ }).querySelector('.sidebar-node__dot.is-new')).toBeTruthy(), WAIT)
})
