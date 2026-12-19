// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import SubmitButton from './SubmitButton'

afterEach(cleanup)

test('loading disables the button, marks it busy and shows the spinner state', () => {
  const { rerender } = render(<SubmitButton loading loadingLabel="Saving shift">Save shift</SubmitButton>)
  const button = screen.getByRole('button', { name: /Save shift/ })
  expect(button.disabled).toBe(true)
  expect(button.getAttribute('aria-busy')).toBe('true')
  expect(button.hasAttribute('data-submitting')).toBe(true)
  expect(screen.getByRole('status').textContent).toBe('Saving shift')

  rerender(<SubmitButton success>Save shift</SubmitButton>)
  expect(button.disabled).toBe(false)
  expect(button.hasAttribute('data-submitting')).toBe(false)
  expect(button.hasAttribute('data-submit-done')).toBe(true)
})
