// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Layout from './Layout'

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { first_name: 'Sample', last_name: 'User', role: 'HR Administrator' }, logout: vi.fn() }),
}))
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
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function openLayout() {
  render(<MemoryRouter initialEntries={['/dashboard']}>
    <Routes><Route element={<Layout />}>
      <Route path="dashboard" element={<p>Sample dashboard</p>} />
      <Route path="employees" element={<p>Sample employees</p>} />
      <Route path="settings" element={<p>Sample personal settings</p>} />
    </Route></Routes>
  </MemoryRouter>)
}

test('mobile navigation is hidden/inert until opened; escape restores focus', () => {
  openLayout()
  expect(screen.queryByRole('link', { name: /notifications/i })).toBeNull()
  expect(screen.queryByRole('region', { name: 'PDS deadline reminder' })).toBeNull()
  expect(screen.queryByText(/Welcome,/)).toBeNull()
  expect(screen.getByText('PRESIDENTIAL COMMISSION ON GOOD GOVERNMENT')).toBeTruthy()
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
  const trigger = screen.getByRole('button', { name: 'Toggle navigation' })
  fireEvent.click(trigger)
  expect(sidebar.classList.contains('collapsed')).toBe(true)
  expect(sidebar.hasAttribute('inert')).toBe(false)
  act(() => { media.matches = true; onChange() })
  expect(sidebar.hasAttribute('inert')).toBe(true)
  expect(sidebar.classList.contains('collapsed')).toBe(false)
})

test('Settings links to personal profile management, security and appearance', () => {
  media.matches = false
  openLayout()
  const sidebar = document.getElementById('primary-navigation')
  const sections = [...sidebar.querySelectorAll('.sidebar-section')]
  const settings = sections.at(-1)
  expect(settings.querySelector('.sidebar-section-label').textContent).toBe('Settings')
  const profile = settings.querySelector('a[href="/settings"]')
  expect(profile.textContent).toBe('Profile Management')
  expect(settings.querySelector('a[href="/account/security"]').textContent).toBe('Account Security')
  expect(settings.querySelector('a[href="/settings/appearance"]').textContent).toBe('Appearance')
  expect(sidebar.querySelectorAll('a[href="/account/security"]')).toHaveLength(1)
  expect(settings.nextElementSibling.classList.contains('sidebar-footer')).toBe(true)
  fireEvent.click(profile)
  expect(screen.getByText('Sample personal settings')).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'PDS deadline reminder' })).toBeNull()
})
