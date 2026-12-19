/**
 * Page-wide control motion that CSS alone cannot do (styles: motion-controls.css).
 *
 * - Range sliders: keep --range-fill in sync so the filled part of the track
 *   follows the thumb; rubber banding when the pointer is dragged past either
 *   end (the track follows with elastic resistance, then springs back).
 * - Buttons: a ripple that grows from the exact point that was pressed
 *   (origin awareness + secondary action).
 *
 * All listeners are delegated on the document, so every current and future
 * page gets the behaviour. Opt out per element with data-motion="off".
 */
import { RUBBER_BAND, prefersReducedMotion } from './tokens'

const MAX_STRETCH_PX = 10
const RIPPLE_SELECTOR = '.btn:not(.btn-link):not([data-motion="off"])'

export function rangeFill(input) {
  const min = Number(input.min || 0)
  const max = Number(input.max || 100)
  const value = Number(input.value)
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0
  return `${Math.min(100, Math.max(0, pct))}%`
}

const isRange = target => target instanceof HTMLInputElement && target.type === 'range' && target.dataset.motion !== 'off'

function syncRange(input) {
  input.style.setProperty('--range-fill', rangeFill(input))
}

// Elastic resistance: the further past the end, the less extra movement.
export function rubberBand(overflowPx, factor = RUBBER_BAND, limit = MAX_STRETCH_PX) {
  const sign = Math.sign(overflowPx)
  const distance = Math.abs(overflowPx)
  return sign * Math.min(limit, limit * (1 - 1 / ((distance * factor) / limit + 1)))
}

function trackRubberBand(input, pointerDown) {
  if (prefersReducedMotion()) return
  const pointerId = pointerDown.pointerId
  const onMove = event => {
    if (event.pointerId !== pointerId) return
    const rect = input.getBoundingClientRect()
    const overflow = event.clientX < rect.left ? event.clientX - rect.left
      : event.clientX > rect.right ? event.clientX - rect.right : 0
    if (overflow) {
      input.classList.add('is-rubber-banding')
      input.style.transform = `translateX(${rubberBand(overflow).toFixed(2)}px)`
    } else if (input.classList.contains('is-rubber-banding')) {
      input.classList.remove('is-rubber-banding')
      input.style.removeProperty('transform')
    }
  }
  const onUp = event => {
    if (event.pointerId !== pointerId) return
    // Removing the class restores the overshoot transition, so it springs home.
    input.classList.remove('is-rubber-banding')
    input.style.removeProperty('transform')
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}

function ripple(button, event) {
  if (prefersReducedMotion() || button.disabled || button.hasAttribute('data-submitting')) return
  const rect = button.getBoundingClientRect()
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  // Big enough to reach the farthest corner from the press point.
  const size = 2 * Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y))
  const wave = document.createElement('span')
  wave.className = 'btn-ripple'
  wave.setAttribute('aria-hidden', 'true')
  wave.style.setProperty('--ripple-x', `${x}px`)
  wave.style.setProperty('--ripple-y', `${y}px`)
  wave.style.setProperty('--ripple-size', `${size}px`)
  button.classList.add('has-ripple')
  button.appendChild(wave)
  wave.addEventListener('animationend', () => {
    wave.remove()
    if (!button.querySelector('.btn-ripple')) button.classList.remove('has-ripple')
  })
}

let installed = false

export function installControlMotion(doc = document) {
  if (installed || !doc) return
  installed = true

  doc.addEventListener('input', event => { if (isRange(event.target)) syncRange(event.target) }, true)
  // Ranges set by React (no input event) are synced when first touched or focused.
  doc.addEventListener('focusin', event => { if (isRange(event.target)) syncRange(event.target) }, true)
  doc.addEventListener('pointerover', event => { if (isRange(event.target)) syncRange(event.target) }, true)

  doc.addEventListener('pointerdown', event => {
    if (event.button !== 0) return
    if (isRange(event.target)) { syncRange(event.target); trackRubberBand(event.target, event); return }
    const button = event.target.closest?.(RIPPLE_SELECTOR)
    if (button) ripple(button, event)
  }, true)

  // Initial fill for sliders already on screen and any added later.
  const syncAll = root => root.querySelectorAll?.('input[type="range"]').forEach(input => { if (isRange(input)) syncRange(input) })
  syncAll(doc)
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue
          if (isRange(node)) syncRange(node)
          else syncAll(node)
        }
        if (record.type === 'attributes' && isRange(record.target)) syncRange(record.target)
      }
    }).observe(doc.body || doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['value', 'min', 'max'] })
  }
}
