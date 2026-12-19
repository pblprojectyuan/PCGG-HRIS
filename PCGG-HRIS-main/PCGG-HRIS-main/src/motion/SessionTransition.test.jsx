// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SESSION_TRANSITION_MS, SessionTransitionProvider, useSessionTransition } from './SessionTransition'
import { AuthProvider, useAuth } from '../context/AuthContext'

const api = vi.hoisted(() => ({
  apiPost: vi.fn(), apiGet: vi.fn(), setToken: vi.fn(), clearToken: vi.fn(), getToken: vi.fn(() => null), hasSession: vi.fn(() => false),
}))
vi.mock('../utils/api', () => api)

const media = { matches: false }
beforeEach(() => {
  vi.useFakeTimers()
  media.matches = false
  window.matchMedia = vi.fn(() => ({ matches: media.matches, addEventListener() {}, removeEventListener() {} }))
  sessionStorage.clear()
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks() })

let controls
function Grab() { controls = useSessionTransition(); return null }
const overlay = () => document.querySelector('.session-transition')

test('without the provider there is no transition', () => {
  render(<Grab />)
  expect(controls).toBeNull()
})

test('run covers the screen, changes state underneath, then lifts the curtain', async () => {
  render(<SessionTransitionProvider><Grab /></SessionTransitionProvider>)
  const action = vi.fn()
  let finished = false
  act(() => { controls.run('logout', action, { name: 'Juan', origin: { x: 40, y: 60 } }).then(() => { finished = true }) })

  expect(overlay().dataset.phase).toBe('cover')
  expect(overlay().getAttribute('aria-hidden')).toBe('false')
  expect(overlay().style.getPropertyValue('--st-x')).toBe('40px')
  expect(screen.getByRole('status').textContent).toContain('Signing you out')
  expect(action).not.toHaveBeenCalled()

  await act(async () => { await vi.advanceTimersByTimeAsync(SESSION_TRANSITION_MS.cover) })
  expect(action).toHaveBeenCalledTimes(1)
  expect(finished).toBe(true) // resolves as soon as the session changed, while still covered
  expect(overlay().dataset.phase).toBe('hold')

  await act(async () => { await vi.advanceTimersByTimeAsync(SESSION_TRANSITION_MS.hold) })
  expect(overlay().dataset.phase).toBe('reveal')
  await act(async () => { await vi.advanceTimersByTimeAsync(SESSION_TRANSITION_MS.reveal) })
  expect(overlay().dataset.phase).toBe('idle')
  expect(overlay().getAttribute('aria-hidden')).toBe('true')
  expect(screen.queryByRole('status')).toBeNull()
})

test('with reduced motion the action runs at once and nothing is shown', async () => {
  media.matches = true
  render(<SessionTransitionProvider><Grab /></SessionTransitionProvider>)
  const action = vi.fn(() => 'done')
  let result
  await act(async () => { result = await controls.run('logout', action) })
  expect(result).toBe('done')
  expect(action).toHaveBeenCalledTimes(1)
  expect(overlay().dataset.phase).toBe('idle')
})

test('a second transition while one is playing does not stack', async () => {
  render(<SessionTransitionProvider><Grab /></SessionTransitionProvider>)
  act(() => { controls.run('logout', vi.fn()) })
  const second = vi.fn()
  await act(async () => { await controls.run('logout', second) })
  expect(second).toHaveBeenCalledTimes(1)
  expect(overlay().dataset.phase).toBe('cover')
})

function Session() {
  const auth = useAuth()
  controls = auth
  return <p data-testid="who">{auth.user ? auth.user.first_name : 'nobody'}</p>
}

const renderAuth = () => render(
  <SessionTransitionProvider><AuthProvider><Session /></AuthProvider></SessionTransitionProvider>
)

test('signing in covers the screen with a welcome before the session switches', async () => {
  api.apiPost.mockResolvedValue({ success: true, token: 't', user: { emp_id: 'E1', first_name: 'Juan' } })
  renderAuth()
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  let result
  act(() => { controls.login('E1', 'pw', { origin: { x: 10, y: 20 } }).then(value => { result = value }) })
  await act(async () => { await vi.advanceTimersByTimeAsync(10) })
  expect(screen.getByRole('status').textContent).toContain('Welcome, Juan')
  expect(screen.getByTestId('who').textContent).toBe('nobody')

  await act(async () => { await vi.advanceTimersByTimeAsync(SESSION_TRANSITION_MS.cover) })
  expect(screen.getByTestId('who').textContent).toBe('Juan')
  expect(result).toEqual({ success: true, emailVerificationRequired: false })
  expect(overlay().dataset.phase).toBe('hold')
  await act(async () => { await vi.advanceTimersByTimeAsync(SESSION_TRANSITION_MS.hold + SESSION_TRANSITION_MS.reveal) })
  expect(overlay().dataset.phase).toBe('idle')
})

test('a failed sign-in shows no transition', async () => {
  api.apiPost.mockResolvedValue({ success: false, error: 'Invalid Employee ID or password.' })
  renderAuth()
  let result
  await act(async () => { result = await controls.login('E1', 'bad') })
  expect(result).toEqual({ success: false, error: 'Invalid Employee ID or password.' })
  expect(overlay().dataset.phase).toBe('idle')
})

test('signing out plays the curtain and clears the session underneath it', async () => {
  sessionStorage.setItem('hris_user', JSON.stringify({ first_name: 'Juan' }))
  api.apiPost.mockResolvedValue({ success: true, token: 't', user: { emp_id: 'E1', first_name: 'Juan' } })
  renderAuth()
  await act(async () => { controls.login('E1', 'pw'); await vi.advanceTimersByTimeAsync(3000) })
  expect(screen.getByTestId('who').textContent).toBe('Juan')

  let cleared = false
  act(() => { controls.logout().then(() => { cleared = true }) })
  expect(screen.getByRole('status').textContent).toContain('Signing you out')
  expect(screen.getByTestId('who').textContent).toBe('Juan')
  await act(async () => { await vi.advanceTimersByTimeAsync(SESSION_TRANSITION_MS.cover) })
  expect(cleared).toBe(true)
  expect(screen.getByTestId('who').textContent).toBe('nobody')
  expect(api.clearToken).toHaveBeenCalled()
  expect(sessionStorage.getItem('hris_user')).toBeNull()
})
