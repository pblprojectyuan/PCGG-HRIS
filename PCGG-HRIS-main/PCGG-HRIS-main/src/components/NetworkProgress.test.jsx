// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import NetworkProgress from './NetworkProgress'

vi.mock('../utils/api', () => ({ REQUEST_ACTIVITY: 'hris:request-activity' }))
const emit = (id, phase) => act(() => { window.dispatchEvent(new CustomEvent('hris:request-activity', { detail: { id, phase } })) })
const phase = container => container.querySelector('.net-progress').dataset.phase

beforeEach(() => vi.useFakeTimers())
afterEach(() => { cleanup(); vi.useRealTimers() })

test('a slow request the user started shows the bar, then finishes and hides it', () => {
  const { container } = render(<NetworkProgress />)
  window.dispatchEvent(new Event('pointerdown'))
  emit(1, 'start')
  expect(phase(container)).toBe('idle')
  act(() => { vi.advanceTimersByTime(450) })
  expect(phase(container)).toBe('active')
  emit(1, 'end')
  expect(phase(container)).toBe('done')
  act(() => { vi.advanceTimersByTime(500) })
  expect(phase(container)).toBe('idle')
})

test('fast requests and background refreshes never show it', () => {
  const { container } = render(<NetworkProgress />)
  window.dispatchEvent(new Event('pointerdown'))
  emit(1, 'start')
  act(() => { vi.advanceTimersByTime(200) })
  emit(1, 'end')
  act(() => { vi.advanceTimersByTime(600) })
  expect(phase(container)).toBe('idle')

  act(() => { vi.advanceTimersByTime(5000) }) // no recent interaction
  emit(2, 'start')
  act(() => { vi.advanceTimersByTime(1000) })
  expect(phase(container)).toBe('idle')
})
