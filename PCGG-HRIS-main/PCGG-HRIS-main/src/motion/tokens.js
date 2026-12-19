/**
 * Shared motion language for the HRIS. Every animation in the app should pull
 * its curve, duration and stagger from here so the UI feels like one system.
 */

// Entrances decelerate into place; moves accelerate and decelerate.
export const EASE_OUT = [0.23, 1, 0.32, 1]
export const EASE_IN_OUT = [0.77, 0, 0.175, 1]
export const EASE_IN = [0.55, 0, 1, 0.45]

export const DURATION = {
  press: 0.1,
  dropdown: 0.2,
  enter: 0.25,
  move: 0.3,
  pulse: 0.45,
}

// Exits are 20% shorter than their matching entrance.
export const exitDuration = duration => +(duration * 0.8).toFixed(3)

export const STAGGER = 0.03
export const STAGGER_LIMIT = 15
export const PRESS_SCALE = 0.97
// Squash & stretch for a pressed button: a touch wider than tall while held.
export const PRESS_SQUASH = { scaleX: 0.985, scaleY: 0.93 }
// Release: spring back past rest and settle (follow-through), ~250 ms.
export const RELEASE_SPRING = { type: 'spring', stiffness: 520, damping: 17, mass: 0.6 }
export const POPOVER_SCALE = 0.95
export const KNOB_STRETCH = 1.12
export const RUBBER_BAND = 0.2

// Critically damped: settles without overshoot, so everyday UI never bounces.
export const NO_BOUNCE_SPRING = { type: 'spring', bounce: 0, duration: DURATION.move }

export const enter = (duration = DURATION.enter) => ({ duration, ease: EASE_OUT })
export const exit = (duration = DURATION.enter) => ({ duration: exitDuration(duration), ease: EASE_IN })
export const move = (duration = DURATION.move) => ({ duration, ease: EASE_IN_OUT })

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

let lastPointer = null

// Remembers where the user last pressed so overlays can grow out of, and
// shrink back into, the control that opened them.
export function trackPointerOrigin() {
  const remember = event => { lastPointer = { x: event.clientX, y: event.clientY, at: Date.now() } }
  document.addEventListener('pointerdown', remember, true)
  return () => document.removeEventListener('pointerdown', remember, true)
}

export function recentPointerOrigin(maxAgeMs = 1500) {
  return lastPointer && Date.now() - lastPointer.at <= maxAgeMs ? lastPointer : null
}

// Offset from an element's centre to a point, used to start/end motion "at the trigger".
export function offsetFromCenter(rect, point, factor = 0.35) {
  if (!point || !rect) return { x: 0, y: 0 }
  return {
    x: (point.x - (rect.left + rect.width / 2)) * factor,
    y: (point.y - (rect.top + rect.height / 2)) * factor,
  }
}
