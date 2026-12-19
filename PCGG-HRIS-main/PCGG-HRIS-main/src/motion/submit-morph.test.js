// @vitest-environment jsdom
import { afterEach, beforeAll, expect, test } from 'vitest'
import { installSubmitMorph } from './submit-morph'

beforeAll(() => installSubmitMorph(document))
afterEach(() => { document.body.innerHTML = '' })

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

function form(label = 'Save') {
  document.body.innerHTML = `<form><button type="submit" class="btn btn-primary">${label}</button></form>`
  const element = document.querySelector('form')
  element.addEventListener('submit', event => event.preventDefault())
  return [element, element.querySelector('button')]
}

test('a submit button that disables and shows a busy label morphs, then restores', async () => {
  const [element, button] = form()
  element.requestSubmit(button)
  button.disabled = true
  button.textContent = 'Saving...'
  await flush()
  expect(button.hasAttribute('data-submitting')).toBe(true)
  expect(button.getAttribute('aria-busy')).toBe('true')

  button.disabled = false
  button.textContent = 'Save'
  await flush()
  expect(button.hasAttribute('data-submitting')).toBe(false)
  expect(button.hasAttribute('aria-busy')).toBe(false)
})

test('a button that only becomes disabled (same label) never spins', async () => {
  document.body.innerHTML = '<button type="button" class="btn btn-secondary">Mark all read</button>'
  const button = document.querySelector('button')
  button.click()
  button.disabled = true
  await flush()
  expect(button.hasAttribute('data-submitting')).toBe(false)
})

test('buttons that opt out are left alone', async () => {
  const [element, button] = form()
  button.dataset.submitMorph = 'off'
  element.requestSubmit(button)
  button.disabled = true
  button.textContent = 'Saving...'
  await flush()
  expect(button.hasAttribute('data-submitting')).toBe(false)
})
