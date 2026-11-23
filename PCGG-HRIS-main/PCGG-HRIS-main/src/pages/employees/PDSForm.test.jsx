// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import PDSForm, { AddressBlock, EMPTY_PDS } from './PDSForm'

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

test('agency employee number accepts up to 20 letters, digits or hyphens', () => {
  render(<Form isHR />)
  const input = screen.getByText('15. Agency Employee No.').parentElement.querySelector('input')
  expect(input.maxLength).toBe(20)
  fireEvent.change(input, { target: { value: 'ABC-1234' } })
  expect(input.value).toBe('ABC-1234')
})

test('question answers remain selectable and show details only for Yes', () => {
  render(<Form isHR />)
  const question = screen.getByText('Have you ever been found guilty of any administrative offense?').parentElement
  const yes = within(question).getByRole('radio', { name: 'Yes' })
  const no = within(question).getByRole('radio', { name: 'No' })
  fireEvent.click(yes)
  expect(yes.checked).toBe(true)
  expect(question.querySelector('textarea')).toBeTruthy()
  fireEvent.click(no)
  expect(no.checked).toBe(true)
  expect(yes.checked).toBe(false)
  expect(question.querySelector('textarea')).toBeNull()
})

test('copies and synchronizes addresses until the checkbox is unchecked', () => {
  render(<Form isHR />)
  const [residential, permanent] = screen.getAllByLabelText('Street')
  fireEvent.change(residential, { target: { value: 'First Street' } })
  const same = screen.getByRole('checkbox', { name: 'Same as residential address' })
  fireEvent.click(same)
  expect(permanent.value).toBe('First Street')
  expect(permanent.disabled).toBe(true)
  fireEvent.change(residential, { target: { value: 'Second Street' } })
  expect(permanent.value).toBe('Second Street')
  fireEvent.click(same)
  fireEvent.change(residential, { target: { value: 'Third Street' } })
  expect(permanent.value).toBe('Second Street')
  expect(permanent.disabled).toBe(false)
  expect(screen.getByText('Place of Issuance')).toBeTruthy()
})

test('formats PCN input and backspacing across a separator removes the preceding digit', () => {
  render(<Form isHR />)
  const input = screen.getByText('PhilSys Card Number (PCN)').parentElement.querySelector('input')
  fireEvent.change(input, { target: { value: '12345' } })
  expect(input.value).toBe('1234-5')
  input.focus()
  fireEvent.input(input, { target: { value: '12345', selectionStart: 4, selectionEnd: 4 }, inputType: 'deleteContentBackward' })
  expect(input.value).toBe('1235')
})

test('displays a partially entered address without undefined fields', () => {
  render(<AddressBlock addr={{ street: 'First Street' }} editing={false} />)
  expect(screen.getByText('First Street')).toBeTruthy()
})
