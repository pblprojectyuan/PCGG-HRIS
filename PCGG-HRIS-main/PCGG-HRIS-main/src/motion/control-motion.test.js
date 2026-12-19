// @vitest-environment jsdom
import { beforeAll, expect, test } from 'vitest'
import { installControlMotion, rangeFill, rubberBand } from './control-motion'

beforeAll(() => {
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  installControlMotion(document)
})

test('slider fill follows the value within min and max', () => {
  const input = Object.assign(document.createElement('input'), { type: 'range', min: '1', max: '3', value: '2' })
  expect(rangeFill(input)).toBe('50%')
  input.value = '3'
  expect(rangeFill(input)).toBe('100%')
})

test('rubber banding resists more the further it is pulled, and never passes its limit', () => {
  const near = rubberBand(20)
  const far = rubberBand(400)
  expect(near).toBeGreaterThan(0)
  expect(far).toBeGreaterThan(near)
  expect(far).toBeLessThanOrEqual(10)
  expect(rubberBand(-400)).toBeGreaterThanOrEqual(-10)
  expect(rubberBand(0)).toBe(0)
})

test('typing in a slider updates its fill variable', () => {
  document.body.innerHTML = '<input type="range" min="0" max="10" value="0">'
  const input = document.querySelector('input')
  input.value = '4'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  expect(input.style.getPropertyValue('--range-fill')).toBe('40%')
})

test('pressing a button drops a ripple at the press point; disabled buttons get none', () => {
  document.body.innerHTML = '<button class="btn btn-primary">Save</button><button class="btn" disabled>Off</button>'
  const [button, disabled] = document.querySelectorAll('button')
  button.getBoundingClientRect = () => ({ left: 10, top: 10, width: 100, height: 40 })
  button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 30, clientY: 20 }))
  const wave = button.querySelector('.btn-ripple')
  expect(wave).toBeTruthy()
  expect(wave.style.getPropertyValue('--ripple-x')).toBe('20px')
  expect(button.classList.contains('has-ripple')).toBe(true)
  disabled.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  expect(disabled.querySelector('.btn-ripple')).toBeNull()
})
