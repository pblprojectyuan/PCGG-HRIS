// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Layout from './Layout'

const { logout } = vi.hoisted(() => ({ logout: vi.fn() }))
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { first_name: 'Sample', last_name: 'User', role: 'HR Administrator' }, logout }),
}))
vi.mock('./NotificationBell', () => ({ default: () => <button type="button">Notifications, none unread</button> }))
vi.mock('../context/ProfilePhotoContext', () => ({
  useProfilePhoto: () => ({ imageUrl: '', error: '', reload: vi.fn(), imageFailed: vi.fn() }),
}))
let media
let onChange
beforeEach(() => {
  media = { matches: true, addEventListener: vi.fn((event, callback) => { onChange = callback }), removeEventListener: vi.fn() }
  vi.stubGlobal('matchMedia', vi.fn(() => media))
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}])
})
afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function openLayout() {
  render(<MemoryRouter initialEntries={['/dashboard']}>
    <Routes>
      <Route element={<Layout />}>
        <Route path="dashboard" element={<p>Sample dashboard</p>} />
        <Route path="employees" element={<p>Sample employees</p>} />
        <Route path="settings" element={<p>Sample personal settings</p>} />
      </Route>
      <Route path="login" element={<p>Sample login</p>} />
    </Routes>
  </MemoryRouter>)
}

test('mobile navigation is hidden/inert until opened; escape restores focus', () => {
  openLayout()
  expect(screen.queryByRole('link', { name: /notifications/i })).toBeNull()
  expect(screen.queryByRole('region', { name: 'PDS deadline reminder' })).toBeNull()
  expect(screen.queryByText(/Welcome,/)).toBeNull()
  expect(screen.queryByText('PRESIDENTIAL COMMISSION ON GOOD GOVERNMENT')).toBeNull()
  expect(screen.queryByText(/ADMIN STATUS|EMPLOYEE STATUS/)).toBeNull()
  const sidebar = document.getElementById('primary-navigation')
  const trigger = screen.getByRole('button', { name: 'Open navigation' })
  expect(sidebar.hasAttribute('inert')).toBe(true)
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(trigger)
  expect(sidebar.hasAttribute('inert')).toBe(false)
  expect(screen.getByRole('dialog', { name: 'Primary navigation' })).toBeTruthy()
  expect(document.querySelector('.main-content').hasAttribute('inert')).toBe(true)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close navigation' }))
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(sidebar.hasAttribute('inert')).toBe(true)
  expect(document.querySelector('.main-content').hasAttribute('inert')).toBe(false)
  expect(document.activeElement).toBe(trigger)
  expect(document.body.style.overflow).toBe('')
})

test('mobile drawer traps tab focus and closes after selecting a route', () => {
  openLayout()
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
  const sidebar = screen.getByRole('dialog')
  const controls = [...sidebar.querySelectorAll('a[href], button')]
  controls.at(-1).focus()
  fireEvent.keyDown(document, { key: 'Tab' })
  expect(document.activeElement).toBe(controls[0])
  fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
  expect(document.activeElement).toBe(controls.at(-1))
  fireEvent.click(sidebar.querySelector('a[href="/employees"]'))
  expect(screen.getByText('Sample employees')).toBeTruthy()
  expect(sidebar.hasAttribute('inert')).toBe(true)
})

test('desktop collapse remains independent of mobile drawer and responds to resize', () => {
  media.matches = false
  openLayout()
  const sidebar = document.getElementById('primary-navigation')
  const trigger = screen.getByRole('button', { name: 'Collapse navigation' })
  expect(trigger.getAttribute('aria-controls')).toBe('primary-navigation')
  fireEvent.click(trigger)
  expect(sidebar.classList.contains('collapsed')).toBe(true)
  expect(trigger.getAttribute('aria-label')).toBe('Expand navigation')
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(window.localStorage.getItem('pcgg-hris.sidebar-collapsed')).toBe('true')
  expect(sidebar.hasAttribute('inert')).toBe(false)
  act(() => { media.matches = true; onChange() })
  expect(sidebar.hasAttribute('inert')).toBe(true)
  expect(sidebar.classList.contains('collapsed')).toBe(false)
})

test('desktop collapsed preference is restored on the next visit', () => {
  media.matches = false
  window.localStorage.setItem('pcgg-hris.sidebar-collapsed', 'true')
  openLayout()
  expect(document.getElementById('primary-navigation').classList.contains('collapsed')).toBe(true)
  expect(document.querySelector('.main-content').classList.contains('collapsed')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Expand navigation' }))
  expect(window.localStorage.getItem('pcgg-hris.sidebar-collapsed')).toBe('false')
})

test('profile menu in the header holds settings and logout instead of the sidebar', async () => {
  media.matches = false
  openLayout()
  const sidebar = document.getElementById('primary-navigation')
  for (const href of ['/settings', '/account/security', '/settings/appearance']) {
    expect(sidebar.querySelector(`a[href="${href}"]`)).toBeNull()
  }
  expect(sidebar.querySelector('.sidebar-footer')).toBeNull()
  expect(screen.queryByRole('menu')).toBeNull()

  const trigger = screen.getByRole('button', { name: 'Account menu for Sample User' })
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(trigger)
  const menu = screen.getByRole('menu', { name: 'Account' })
  const items = screen.getAllByRole('menuitem')
  expect(items.map(item => item.textContent)).toEqual(['Profile Management', 'Account Security', 'Appearance', 'Logout'])
  expect(items[0].getAttribute('href')).toBe('/settings')
  expect(items[1].getAttribute('href')).toBe('/account/security')
  expect(items[2].getAttribute('href')).toBe('/settings/appearance')
  expect(document.activeElement).toBe(items[0])
  fireEvent.keyDown(document, { key: 'ArrowUp' })
  expect(document.activeElement).toBe(items[3])

  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('menu')).toBeNull()
  expect(document.activeElement).toBe(trigger)

  fireEvent.click(trigger)
  fireEvent.mouseDown(document.body)
  expect(screen.queryByRole('menu')).toBeNull()

  fireEvent.click(trigger)
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Profile Management' }))
  expect(screen.getByText('Sample personal settings')).toBeTruthy()
  expect(screen.queryByRole('menu')).toBeNull()
  // The closed menu shrinks back into its trigger, then leaves the DOM.
  await waitFor(() => expect(menu.isConnected).toBe(false))
})

test('logout from the profile menu signs out and returns to login', () => {
  media.matches = false
  logout.mockClear()
  openLayout()
  fireEvent.click(screen.getByRole('button', { name: 'Account menu for Sample User' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Logout' }))
  expect(logout).toHaveBeenCalledTimes(1)
  return screen.findByText('Sample login')
})
