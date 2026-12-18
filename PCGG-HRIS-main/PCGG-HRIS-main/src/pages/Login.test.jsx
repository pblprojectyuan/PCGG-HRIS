// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Login, { QUOTES, QUOTE_MS, greetingFor } from './Login'

const auth = vi.hoisted(() => ({ login: vi.fn() }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))

const media = { matches: false }
beforeEach(() => {
  media.matches = false
  window.matchMedia = vi.fn(() => ({ matches: media.matches, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks() })

const open = (state) => render(
  <MemoryRouter initialEntries={[{ pathname: '/login', state }]}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/dashboard" element={<p>Dashboard page</p>} />
      <Route path="/verify-email" element={<p>Verify page</p>} />
    </Routes>
  </MemoryRouter>
)
const quoteText = () => document.querySelector('.login-quote__text.is-entering').textContent

test('greets by Philippine time of day', () => {
  expect(greetingFor(6)).toBe('Good morning')
  expect(greetingFor(12)).toBe('Good afternoon')
  expect(greetingFor(19)).toBe('Good evening')
})

test('fields are labelled, and the page shows a greeting and the Philippine date and time', () => {
  open()
  expect(screen.getByLabelText('Employee ID').getAttribute('autocomplete')).toBe('username')
  expect(screen.getByLabelText('Password').getAttribute('autocomplete')).toBe('current-password')
  expect(screen.getByRole('heading', { level: 2 }).textContent).toMatch(/^Good (morning|afternoon|evening)$/)
  expect(document.querySelector('.login-clock').textContent).toMatch(/PHT/)
})

test('signing in passes the button position for the transition and opens the dashboard', async () => {
  auth.login.mockResolvedValue({ success: true, emailVerificationRequired: false })
  open()
  fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: ' PCGG-2024-001 ' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Demo@1234' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByText('Dashboard page')).toBeTruthy()
  expect(auth.login).toHaveBeenCalledWith('PCGG-2024-001', 'Demo@1234', { origin: expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }) })
})

test('an account that still needs email verification goes to the verification page', async () => {
  auth.login.mockResolvedValue({ success: true, emailVerificationRequired: true })
  open()
  fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: 'E1' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByText('Verify page')).toBeTruthy()
})

test('empty fields are refused on the page without calling the server', () => {
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(screen.getByRole('alert').textContent).toBe('Enter your Employee ID and password.')
  expect(auth.login).not.toHaveBeenCalled()
})

test('a rejected sign-in shows why, marks the fields and lets the user try again', async () => {
  auth.login.mockResolvedValue({ success: false, error: 'Invalid Employee ID or password.' })
  open()
  fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: 'E1' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'bad' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Invalid Employee ID or password.')
  expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).toBe('true')
  expect(screen.getByRole('button', { name: 'Sign in' }).disabled).toBe(false)
  expect(screen.getByLabelText('Password').value).toBe('bad')
})

test('the button shows progress while signing in', async () => {
  let finish
  auth.login.mockReturnValue(new Promise(resolve => { finish = resolve }))
  open()
  fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: 'E1' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  const busy = await screen.findByRole('button', { name: 'Signing in…' })
  expect(busy.disabled).toBe(true)
  expect(busy.getAttribute('aria-busy')).toBe('true')
  await act(async () => finish({ success: false, error: 'No' }))
})

test('the password can be shown and hidden', () => {
  open()
  const input = screen.getByLabelText('Password')
  fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
  expect(input.type).toBe('text')
  fireEvent.click(screen.getByRole('button', { name: 'Hide password' }))
  expect(input.type).toBe('password')
})

test('success messages from other pages are shown', () => {
  open({ verified: true })
  expect(screen.getByRole('status').textContent).toBe('Email verified. You can sign in now.')
})

test('the quote in the top right moves on by itself, and can be paused', () => {
  vi.useFakeTimers()
  open()
  expect(quoteText()).toContain(QUOTES[0].split(' ')[0])
  act(() => { vi.advanceTimersByTime(QUOTE_MS) })
  expect(quoteText()).toContain(QUOTES[1].split(' ')[0])
  // The outgoing quote stays briefly to fade out.
  expect(document.querySelector('.login-quote__text.is-leaving')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Pause animations' }))
  expect(screen.getByRole('button', { name: 'Play animations' }).getAttribute('aria-pressed')).toBe('true')
  expect(document.querySelector('.login-page').classList.contains('is-paused')).toBe(true)
  act(() => { vi.advanceTimersByTime(QUOTE_MS * 3) })
  expect(quoteText()).toContain(QUOTES[1].split(' ')[0])

  fireEvent.click(screen.getByRole('button', { name: 'Play animations' }))
  act(() => { vi.advanceTimersByTime(QUOTE_MS) })
  expect(quoteText()).toContain(QUOTES[2].split(' ')[0])
})

test('hovering the quote holds it; the dots jump to a quote', () => {
  vi.useFakeTimers()
  open()
  const quote = document.querySelector('.login-quote')
  fireEvent.mouseEnter(quote)
  act(() => { vi.advanceTimersByTime(QUOTE_MS * 2) })
  expect(quoteText()).toContain(QUOTES[0].split(' ')[0])
  fireEvent.mouseLeave(quote)

  fireEvent.click(screen.getByRole('button', { name: `Show quote 3 of ${QUOTES.length}` }))
  expect(quoteText()).toContain(QUOTES[2].split(' ')[0])
  expect(screen.getByRole('button', { name: `Show quote 3 of ${QUOTES.length}` }).getAttribute('aria-current')).toBe('true')
})

test('the flag waves: the photo is drawn with an animated ripple on the flag only', () => {
  open()
  const scene = screen.getByRole('img', { name: /Philippine flag/ })
  expect(scene.querySelector('clipPath#login-flag-clip polygon')).toBeTruthy()
  expect(scene.querySelector('filter#login-flag-wave feTurbulence animate')).toBeTruthy()
  expect(scene.querySelector('[clip-path="url(#login-flag-clip)"] image[filter="url(#login-flag-wave)"]')).toBeTruthy()
  expect(scene.querySelectorAll('image')).toHaveLength(2)
})

test('with reduced motion the flag is still, motion starts paused, and the quote does not rotate', () => {
  vi.useFakeTimers()
  media.matches = true
  open()
  const scene = screen.getByRole('img', { name: /Philippine flag/ })
  expect(scene.querySelector('filter')).toBeNull()
  expect(scene.querySelectorAll('image')).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Play animations' })).toBeTruthy()
  act(() => { vi.advanceTimersByTime(QUOTE_MS * 2) })
  expect(quoteText()).toContain(QUOTES[0].split(' ')[0])
})

test('the reset link is kept', () => {
  open()
  expect(within(document.querySelector('.login-form')).getByRole('link', { name: 'Forgot password?' }).getAttribute('href')).toBe('/password-reset')
})
