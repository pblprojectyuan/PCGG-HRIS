// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import PDSForm, { EMPTY_PDS } from './PDSForm'

vi.mock('../documents/PDSProofPanel', () => ({ default: () => null }))

afterEach(cleanup)

function Form({ isHR }) {
  const [form, setForm] = useState({ email: 'old@example.test', pds: EMPTY_PDS })
  return <PDSForm emp={{ email: 'old@example.test' }} form={form} setForm={setForm} editing isHR={isHR} importMode />
}

test('HR can edit the account email and address headings appear once', () => {
  render(<Form isHR />)
  const email = screen.getByText('21. E-mail Address').parentElement.querySelector('input')
  fireEvent.change(email, { target: { value: 'new@example.test' } })
  expect(email.value).toBe('new@example.test')
  expect(screen.getAllByText('17. Residential Address')).toHaveLength(1)
  expect(screen.getAllByText('18. Permanent Address')).toHaveLength(1)
  expect(screen.getByText('13. SSS No.')).toBeTruthy()
})

test('a non-HR editor cannot change the account email in the PDS', () => {
  render(<Form isHR={false} />)
  expect(screen.getByText('21. E-mail Address').parentElement.querySelector('input')).toBeNull()
  expect(screen.getByText('old@example.test')).toBeTruthy()
})
