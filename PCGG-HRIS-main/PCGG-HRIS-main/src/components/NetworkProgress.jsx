import { useEffect, useRef, useState } from 'react'
import { REQUEST_ACTIVITY } from '../utils/api'

// A request counts as "started by the user" if it begins this soon after a
// click or key press; background refreshes never show the bar.
const USER_WINDOW_MS = 1500
// Doherty threshold: anything faster already feels instant, so no bar at all.
const SHOW_AFTER_MS = 400
const FINISH_MS = 420

/**
 * Thin accent bar at the very top of the window for slow, user-started
 * requests (styles: .net-progress in motion/motion-controls.css).
 * Anticipation: it waits, then creeps forward with a decelerating curve while
 * the request runs; peak-end: it completes in a quick sweep and fades.
 */
export default function NetworkProgress() {
  const [phase, setPhase] = useState('idle') // idle | active | done
  const counted = useRef(new Set())
  const lastInteraction = useRef(0)
  const showTimer = useRef(null)
  const finishTimer = useRef(null)
  const visible = useRef(false)

  useEffect(() => {
    const touch = () => { lastInteraction.current = Date.now() }
    const onActivity = event => {
      const { id, phase: step } = event.detail || {}
      if (step === 'start') {
        if (Date.now() - lastInteraction.current > USER_WINDOW_MS) return
        counted.current.add(id)
        if (counted.current.size === 1 && !visible.current) {
          clearTimeout(finishTimer.current)
          showTimer.current = setTimeout(() => { visible.current = true; setPhase('active') }, SHOW_AFTER_MS)
        }
        return
      }
      if (!counted.current.delete(id) || counted.current.size) return
      clearTimeout(showTimer.current)
      if (!visible.current) return
      setPhase('done')
      finishTimer.current = setTimeout(() => { visible.current = false; setPhase('idle') }, FINISH_MS)
    }
    window.addEventListener('pointerdown', touch, true)
    window.addEventListener('keydown', touch, true)
    window.addEventListener(REQUEST_ACTIVITY, onActivity)
    return () => {
      window.removeEventListener('pointerdown', touch, true)
      window.removeEventListener('keydown', touch, true)
      window.removeEventListener(REQUEST_ACTIVITY, onActivity)
      clearTimeout(showTimer.current)
      clearTimeout(finishTimer.current)
    }
  }, [])

  return (
    <div className={`net-progress${phase === 'active' ? ' is-active' : ''}${phase === 'done' ? ' is-active is-done' : ''}`}
      aria-hidden="true" data-phase={phase}>
      <div className="net-progress__bar" />
    </div>
  )
}
