// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest'
import { linkLabels } from './label-linker'

afterEach(() => { document.body.innerHTML = '' })

test('links an unlinked label to the single field in its form group', () => {
  document.body.innerHTML = '<div class="form-group"><label>Shift Name *</label><input /></div>'
  expect(linkLabels(document.body)).toBe(1)
  const input = document.querySelector('input')
  expect(document.querySelector('label').htmlFor).toBe(input.id)
  expect(input.labels[0].textContent).toBe('Shift Name *')
})

test('leaves already-correct and ambiguous groups alone', () => {
  document.body.innerHTML = `
    <div class="form-group" id="ok"><label for="x">X</label><input id="x" /></div>
    <div class="form-group" id="two"><label>Dates</label><input /><input /></div>
    <div class="form-group" id="aria"><label>Search</label><input aria-label="Search employees" /></div>
    <div class="form-group" id="wrap"><label>Active <input type="checkbox" /></label></div>`
  expect(linkLabels(document.body)).toBe(0)
  expect(document.querySelectorAll('#two input')[0].id).toBe('')
})

test('keeps an existing field id', () => {
  document.body.innerHTML = '<div class="form-group"><label>Code</label><select id="code"></select></div>'
  linkLabels(document.body)
  expect(document.querySelector('label').htmlFor).toBe('code')
})
