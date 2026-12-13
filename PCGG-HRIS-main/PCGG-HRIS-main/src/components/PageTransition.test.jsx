// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import BackButton from './BackButton'
import { AnimatedOutlet, PAGE_EXIT_MS } from './PageTransition'

let reducedMotion
beforeEach(() => {
  reducedMotion = false
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: reducedMotion })))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); window.history.replaceState(null, '') })

function Shell() {
  return <AnimatedOutlet />
}
const transitionRoutes = <Routes>
  <Route element={<Shell />}>
    <Route path="/employees" element={<Link to="/employees/E1">Open employee</Link>} />
    <Route path="/employees/:id" element={<p>Employee detail</p>} />
  </Route>
</Routes>

test('old and new pages overlap: the new page mounts at once while the old one exits', async () => {
  render(<MemoryRouter initialEntries={['/employees']}>{transitionRoutes}</MemoryRouter>)
  fireEvent.click(screen.getByText('Open employee'))
  expect(screen.getByText('Employee detail')).toBeTruthy()
  const outgoing = screen.getByText('Open employee').closest('.page-transition')
  expect(outgoing.getAttribute('data-phase')).toBe('out')
  expect(outgoing.getAttribute('aria-hidden')).toBe('true')
  expect(outgoing.hasAttribute('inert')).toBe(true)
  await waitFor(() => expect(screen.queryByText('Open employee')).toBeNull(), { timeout: PAGE_EXIT_MS + 1000 })
  expect(screen.getByText('Employee detail').closest('.page-transition').getAttribute('data-phase')).toBe('in')
})

const backRoutes = <Routes>
  <Route path="/employees" element={<p>Employee list</p>} />
  <Route path="/dashboard" element={<p>Dashboard</p>} />
  <Route path="/employees/:id" element={<BackButton fallback="/employees" />} />
</Routes>

test('Back returns to the previous in-app page', () => {
  window.history.replaceState({ idx: 1 }, '')
  render(<MemoryRouter initialEntries={['/dashboard', '/employees/E1']} initialIndex={1}>{backRoutes}</MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.getByText('Dashboard')).toBeTruthy()
})

test('Back falls back to the parent module when opened directly', () => {
  window.history.replaceState({ idx: 0 }, '')
  render(<MemoryRouter initialEntries={['/employees/E1']}>{backRoutes}</MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.getByText('Employee list')).toBeTruthy()
})
