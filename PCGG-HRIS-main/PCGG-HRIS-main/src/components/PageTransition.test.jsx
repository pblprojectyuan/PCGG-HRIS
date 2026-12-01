// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import BackButton from './BackButton'
import { PageTransitionProvider, usePagePhase, usePageTransition } from './PageTransition'

let reducedMotion
beforeEach(() => {
  reducedMotion = false
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: reducedMotion })))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); window.history.replaceState(null, '') })

function Phase() { return <span data-testid="phase">{usePagePhase()}</span> }
function TransitionRoutes() {
  const transition = usePageTransition(useLocation())
  return <PageTransitionProvider value={transition.phase}>
    <Phase />
    <Routes location={transition.location}>
      <Route path="/employees" element={<Link to="/employees/E1">Open employee</Link>} />
      <Route path="/employees/:id" element={<p>Employee detail</p>} />
    </Routes>
  </PageTransitionProvider>
}

test('fades the old page out for 250ms before fading the new page in', () => {
  vi.useFakeTimers()
  render(<MemoryRouter initialEntries={['/employees']}><TransitionRoutes /></MemoryRouter>)
  fireEvent.click(screen.getByText('Open employee'))
  expect(screen.getByTestId('phase').textContent).toBe('out')
  expect(screen.getByText('Open employee')).toBeTruthy()
  act(() => vi.advanceTimersByTime(249))
  expect(screen.queryByText('Employee detail')).toBeNull()
  act(() => vi.advanceTimersByTime(1))
  expect(screen.getByText('Employee detail')).toBeTruthy()
  expect(screen.getByTestId('phase').textContent).toBe('in')
})

test('reduced motion swaps pages immediately', () => {
  reducedMotion = true
  render(<MemoryRouter initialEntries={['/employees']}><TransitionRoutes /></MemoryRouter>)
  fireEvent.click(screen.getByText('Open employee'))
  expect(screen.getByText('Employee detail')).toBeTruthy()
  expect(screen.getByTestId('phase').textContent).toBe('in')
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
