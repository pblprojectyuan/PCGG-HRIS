import { useEffect } from 'react'
import { animate, stagger } from 'framer-motion'
import {
  DURATION, EASE_IN_OUT, EASE_OUT, POPOVER_SCALE, PRESS_SCALE, PRESS_SQUASH, RELEASE_SPRING, STAGGER, STAGGER_LIMIT,
  offsetFromCenter, prefersReducedMotion, recentPointerOrigin, trackPointerOrigin,
} from './tokens'

const PRESSABLE = '.btn, .close-btn, .hamburger-btn, .header-user-trigger, .sidebar-expand-btn, .tp-trigger, .attendance-range-trigger'
const DETAIL = '.page-header, .card, .stat-card, .alert'
const SUCCESS = '.alert-success'
// Opt-out hooks: printable documents, and components that animate themselves.
const SKIP = '[data-motion="off"], [data-motion-managed], .dtr-print, .payslip-print'

const isSkipped = element => Boolean(element.closest(SKIP))

// Keep only the outermost matches so nested cards settle as one unit.
function outermost(elements) {
  const set = new Set(elements)
  return elements.filter(element => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (set.has(parent)) return false
    }
    return true
  })
}

function collect(nodes, selector) {
  const found = []
  for (const node of nodes) {
    if (!(node instanceof Element)) continue
    if (node.matches(selector)) found.push(node)
    found.push(...node.querySelectorAll(selector))
  }
  return outermost([...new Set(found)].filter(element => !isSkipped(element)))
}

// Hide synchronously (before paint), then settle in with a 30ms stagger.
function settle(elements, { y = 6, duration = DURATION.enter } = {}) {
  const batch = elements.slice(0, STAGGER_LIMIT)
  if (!batch.length) return
  batch.forEach(element => { element.style.opacity = '0' })
  animate(batch, { opacity: [0, 1], y: [y, 0] }, { duration, ease: EASE_OUT, delay: stagger(STAGGER) })
    .then(() => batch.forEach(element => { element.style.removeProperty('transform') }))
}

// Raw page modals enter from the control that opened them along a gentle arc:
// x and y use different curves, so the path bends instead of travelling straight.
function enterModal(overlay) {
  const dialog = overlay.querySelector('.modal')
  animate(overlay, { opacity: [0, 1] }, { duration: DURATION.dropdown * 0.75, ease: EASE_OUT })
  if (!dialog) return
  const from = offsetFromCenter(dialog.getBoundingClientRect(), recentPointerOrigin())
  animate(dialog, { opacity: [0, 1], scale: [POPOVER_SCALE, 1], x: [from.x, 0], y: [from.y, 0] }, {
    duration: DURATION.enter,
    ease: EASE_OUT,
    x: { duration: DURATION.enter, ease: EASE_OUT },
    y: { duration: DURATION.enter, ease: EASE_IN_OUT },
  })
}

function pulse(element) {
  animate(element, {
    scale: [1, 1.015, 1],
    boxShadow: ['0 0 0 0 rgba(22,163,74,0.35)', '0 0 0 6px rgba(22,163,74,0)', '0 0 0 0 rgba(22,163,74,0)'],
  }, { duration: DURATION.pulse, ease: EASE_OUT })
}

// Small, frequently used controls get a plain, quick press (frequency of use);
// regular buttons squash while held and spring back with a little overshoot.
const SUBTLE_PRESS = '.btn-sm, .close-btn, .hamburger-btn, .sidebar-expand-btn, .action-menu__trigger'

function pressFeedback(root) {
  let pressed = null
  const release = () => {
    if (!pressed) return
    // A new press on the same element interrupts this tween mid-flight.
    if (pressed.matches(SUBTLE_PRESS)) animate(pressed, { scale: 1 }, { duration: DURATION.dropdown, ease: EASE_OUT })
    else animate(pressed, { scaleX: 1, scaleY: 1 }, RELEASE_SPRING)
    pressed = null
  }
  const onDown = event => {
    if (event.button !== 0) return
    const target = event.target.closest?.(PRESSABLE)
    if (!target || target.disabled || target.getAttribute('aria-disabled') === 'true' || isSkipped(target)) return
    pressed = target
    // Snap to the pressed pose and hold it; nothing tweens while the pointer is down.
    if (target.matches(SUBTLE_PRESS)) animate(target, { scale: PRESS_SCALE }, { duration: DURATION.press, ease: EASE_OUT })
    else animate(target, PRESS_SQUASH, { duration: DURATION.press, ease: EASE_OUT })
  }
  root.addEventListener('pointerdown', onDown)
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)
  window.addEventListener('blur', release)
  return () => {
    root.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointerup', release)
    window.removeEventListener('pointercancel', release)
    window.removeEventListener('blur', release)
  }
}

/**
 * Applies the shared motion rules to markup rendered by every page, so the
 * ~100 existing screens get consistent entrances without per-page wiring.
 */
export default function MotionEnhancer({ rootSelector = '.app-layout' }) {
  useEffect(() => {
    const stopTracking = trackPointerOrigin()
    if (prefersReducedMotion() || typeof MutationObserver === 'undefined') return stopTracking
    const root = document.querySelector(rootSelector) || document.body
    const stopPress = pressFeedback(document.body)

    // Observer callbacks run as microtasks before paint, so newcomers are
    // hidden and animated without a visible flash.
    const observer = new MutationObserver(records => {
      const added = []
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element) || !node.isConnected) continue
          if (node.matches('.modal-overlay') && !isSkipped(node)) enterModal(node)
          added.push(node)
        }
      }
      if (!added.length) return
      settle(collect(added, DETAIL))
      settle(collect(added, 'tbody > tr'), { y: 4, duration: DURATION.dropdown })
      collect(added, SUCCESS).forEach(pulse)
    })
    observer.observe(root, { childList: true, subtree: true })
    // Modals are often portalled straight into <body>.
    const portalObserver = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && node.matches('.modal-overlay') && !isSkipped(node)) enterModal(node)
        }
      }
    })
    if (root !== document.body) portalObserver.observe(document.body, { childList: true })

    return () => {
      observer.disconnect()
      portalObserver.disconnect()
      stopPress()
      stopTracking()
    }
  }, [rootSelector])
  return null
}
