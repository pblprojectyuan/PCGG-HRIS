// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { initializeTheme, THEME_STORAGE_KEY, ThemeProvider } from '../../context/ThemeContext'
import Appearance from './Appearance'

vi.mock('../../components/PageGuide', () => ({ default: () => null }))
let reducedMotion
beforeEach(() => {
  localStorage.clear()
  reducedMotion = false
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: reducedMotion })))
  vi.useFakeTimers()
  delete document.documentElement.dataset.theme
})
afterEach(() => {
  cleanup()
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete document.documentElement.dataset.theme
})

const open = () => render(<ThemeProvider><Appearance /></ThemeProvider>)

test('defaults to Classic, switches palettes, persists and restores on remount', () => {
  open()
  expect(screen.getByRole('radio', { name: 'Classic' }).checked).toBe(true)
  fireEvent.click(screen.getByRole('radio', { name: 'Soft Navy' }))
  expect(document.documentElement.dataset.theme).toBe('soft')
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('soft')
  expect(screen.getByRole('status').textContent).toBe('Soft Navy theme is active.')
  expect(document.documentElement.classList.contains('theme-changing')).toBe(true)
  act(() => vi.advanceTimersByTime(749))
  expect(document.documentElement.classList.contains('theme-changing')).toBe(true)
  act(() => vi.advanceTimersByTime(1))
  expect(document.documentElement.classList.contains('theme-changing')).toBe(false)
  cleanup()
  open()
  expect(screen.getByRole('radio', { name: 'Soft Navy' }).checked).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Restore Classic theme' }))
  expect(document.documentElement.dataset.theme).toBe('classic')
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('classic')
})

test('reduced motion applies colors immediately without fade', () => {
  reducedMotion = true
  open()
  const timer = vi.spyOn(window, 'setTimeout')
  fireEvent.click(screen.getByRole('radio', { name: 'Deep Navy' }))
  expect(document.documentElement.dataset.theme).toBe('deep')
  expect(document.documentElement.classList.contains('theme-changing')).toBe(false)
  expect(timer.mock.calls.some(([, delay]) => delay === 750)).toBe(false)
})

test('View Transitions reveal the new theme with a soft 700ms ripple from the selected control', async () => {
  vi.useRealTimers()
  const root = document.documentElement
  const cancel = vi.fn()
  const animate = vi.fn(() => ({ cancel }))
  let finishTransition
  const finished = new Promise(resolve => { finishTransition = resolve })
  root.animate = animate
  document.startViewTransition = vi.fn(update => { update(); return { ready: Promise.resolve(), finished } })
  try {
    open()
    const dark = screen.getByRole('radio', { name: 'Dark' })
    dark.getBoundingClientRect = () => ({ left: 100, top: 200, width: 20, height: 20 })
    fireEvent.click(dark)
    expect(document.startViewTransition).toHaveBeenCalledTimes(1)
    expect(root.dataset.theme).toBe('dark')
    expect(screen.getByRole('status').textContent).toBe('Dark theme is active.')
    expect(root.classList.contains('theme-changing')).toBe(false)
    await act(async () => {})
    const [keyframes, options] = animate.mock.calls[0]
    expect(keyframes.clipPath[0]).toBe('circle(0px at 110px 210px)')
    expect(keyframes.clipPath[1]).toMatch(/^circle\([\d.]+px at 110px 210px\)$/)
    expect(keyframes.opacity).toEqual([0.35, 1])
    expect(options).toMatchObject({ duration: 700, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both', pseudoElement: '::view-transition-new(root)' })
    expect(cancel).not.toHaveBeenCalled()
    await act(async () => { finishTransition() })
    expect(cancel).toHaveBeenCalledTimes(1)
  } finally {
    delete document.startViewTransition
    delete root.animate
    vi.useFakeTimers()
  }
})

test('initializes the saved palette before React renders and ignores invalid stored options', () => {
  localStorage.setItem(THEME_STORAGE_KEY, 'dark')
  initializeTheme()
  expect(document.documentElement.dataset.theme).toBe('dark')
  localStorage.setItem(THEME_STORAGE_KEY, 'deep')
  initializeTheme()
  expect(document.documentElement.dataset.theme).toBe('deep')
  localStorage.setItem(THEME_STORAGE_KEY, 'unsupported')
  initializeTheme()
  expect(document.documentElement.dataset.theme).toBe('classic')
})

test('selects and persists Dark and restores the Classic palette', () => {
  open()
  fireEvent.click(screen.getByRole('radio', { name: 'Dark' }))
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
  expect(screen.getByRole('status').textContent).toBe('Dark theme is active.')

  fireEvent.click(screen.getByRole('button', { name: 'Restore Classic theme' }))
  expect(document.documentElement.dataset.theme).toBe('classic')
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('classic')
})

test('blocked storage applies a temporary theme with an explicit error and supports retry', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const save = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage blocked') })
  open()
  fireEvent.click(screen.getByRole('radio', { name: 'Soft Navy' }))
  expect(document.documentElement.dataset.theme).toBe('soft')
  expect(screen.getByRole('alert').textContent).toContain('could not save')
  expect(screen.getByRole('status').textContent).toContain('for this visit')
  expect(log).toHaveBeenCalled()
  save.mockRestore()
  fireEvent.click(screen.getByRole('radio', { name: 'Soft Navy' }))
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('soft')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('blocked reads report the limitation without crashing', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Storage blocked') })
  open()
  expect(screen.getByRole('alert').textContent).toContain('storage is unavailable')
  expect(document.documentElement.dataset.theme).toBe('classic')
})

test('another tab updates appearance and clearing storage restores Classic', () => {
  open()
  act(() => window.dispatchEvent(new StorageEvent('storage', {
    key: THEME_STORAGE_KEY, newValue: 'deep', storageArea: localStorage,
  })))
  expect(document.documentElement.dataset.theme).toBe('deep')
  expect(screen.getByRole('radio', { name: 'Deep Navy' }).checked).toBe(true)
  act(() => window.dispatchEvent(new StorageEvent('storage', {
    key: null, newValue: null, storageArea: localStorage,
  })))
  expect(document.documentElement.dataset.theme).toBe('classic')
})

test('unmount removes the pending transition', () => {
  const view = open()
  const timer = vi.spyOn(window, 'setTimeout')
  const clear = vi.spyOn(window, 'clearTimeout')
  fireEvent.click(screen.getByRole('radio', { name: 'Deep Navy' }))
  const index = timer.mock.calls.findIndex(([, delay]) => delay === 750)
  expect(index).toBeGreaterThanOrEqual(0)
  const transitionId = timer.mock.results[index].value
  view.unmount()
  expect(clear).toHaveBeenCalledWith(transitionId)
  expect(document.documentElement.classList.contains('theme-changing')).toBe(false)
})
