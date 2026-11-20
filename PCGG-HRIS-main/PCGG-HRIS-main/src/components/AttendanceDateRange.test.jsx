// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import AttendanceDateRange from './AttendanceDateRange'

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
})
afterEach(cleanup)
const open = () => {
  const change = vi.fn()
  render(<AttendanceDateRange from="2026-11-04" to="2026-11-10" onChange={change} />)
  const trigger = screen.getByRole('button', { name: /^Attendance date range:/ })
  trigger.focus()
  fireEvent.click(trigger)
  return { change, trigger, picker: screen.getByRole('dialog') }
}

test('matches reference range format and opens calendar with selected span and Philippine timezone', () => {
  const { picker } = open()
  expect(screen.getByRole('button', { name: 'Attendance date range: Nov 04, 2026 to Nov 10, 2026' })).toBeTruthy()
  expect(within(picker).getByText('Philippine time · UTC+08:00')).toBeTruthy()
  expect(within(picker).getByRole('button', { name: 'Nov 04, 2026' }).classList.contains('is-endpoint')).toBe(true)
  expect(within(picker).getByRole('button', { name: 'Nov 06, 2026' }).classList.contains('is-in-range')).toBe(true)
  expect(within(picker).queryByText('AM')).toBeNull()
})

test('reversed clicks normalize the range, Done applies it and Escape cancels with focus restored', () => {
  const { change, picker, trigger } = open()
  fireEvent.click(within(picker).getByRole('button', { name: 'Nov 20, 2026' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Nov 16, 2026' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Done' }))
  expect(change).toHaveBeenCalledWith({ from: '2026-11-16', to: '2026-11-20' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(trigger)
  fireEvent.click(trigger)
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(change).toHaveBeenCalledTimes(1)
})

test('calendar navigates leap years and rejects oversized custom ranges explicitly', () => {
  const { picker, change } = open()
  fireEvent.click(within(picker).getByRole('button', { name: 'Nov 01, 2026' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Next year' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Next year' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Nov 02, 2028' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Done' }))
  expect(within(picker).getByRole('alert').textContent).toContain('366 days')
  expect(change).not.toHaveBeenCalled()
})
