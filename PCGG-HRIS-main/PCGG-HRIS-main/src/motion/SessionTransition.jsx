import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import { prefersReducedMotion, recentPointerOrigin } from './tokens'
import './SessionTransition.css'

/**
 * Full-screen curtain played when signing in and out.
 *
 *   cover  — the curtain opens from the control that was pressed and covers the screen
 *   hold   — the session changes underneath (routes swap) while the seal and message show
 *   reveal — the curtain lifts off the next screen
 *
 * Without the provider, or with reduced motion, nothing animates and actions run at once.
 */
export const SESSION_TRANSITION_MS = { cover: 650, hold: 800, reveal: 700 }

const SessionTransitionContext = createContext(null)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

function originFrom(origin) {
  const point = origin || recentPointerOrigin()
  if (!point || typeof window === 'undefined') return { x: '50%', y: '50%' }
  return { x: `${Math.round(point.x)}px`, y: `${Math.round(point.y)}px` }
}

export function SessionTransitionProvider({ children }) {
  const [state, setState] = useState({ phase: 'idle' })
  const busy = useRef(false)

  // Resolves once the screen is covered (false when nothing was shown).
  const cover = useCallback(async (kind, { name, origin } = {}) => {
    if (busy.current || prefersReducedMotion()) return false
    busy.current = true
    setState({ phase: 'cover', kind, name: name || '', ...originFrom(origin) })
    await wait(SESSION_TRANSITION_MS.cover)
    setState(current => ({ ...current, phase: 'hold' }))
    return true
  }, [])

  // Holds briefly so the next screen can render, then lifts the curtain.
  const reveal = useCallback(async () => {
    if (!busy.current) return
    await wait(SESSION_TRANSITION_MS.hold)
    setState(current => ({ ...current, phase: 'reveal' }))
    await wait(SESSION_TRANSITION_MS.reveal)
    setState({ phase: 'idle' })
    busy.current = false
  }, [])

  // Cover, run the change, then lift without waiting (callers can navigate under the curtain).
  const run = useCallback(async (kind, action, options) => {
    const covered = await cover(kind, options)
    try {
      return await action()
    } finally {
      if (covered) reveal()
    }
  }, [cover, reveal])

  const value = useMemo(() => ({ cover, reveal, run }), [cover, reveal, run])
  const active = state.phase !== 'idle'
  const isLogin = state.kind === 'login'
  const title = isLogin ? `Welcome${state.name ? `, ${state.name}` : ''}` : 'Signing you out'
  const detail = isLogin ? 'Preparing your dashboard' : 'Your session is closed securely'

  return (
    <SessionTransitionContext.Provider value={value}>
      {children}
      <div
        className="session-transition"
        data-phase={state.phase}
        data-kind={state.kind || undefined}
        aria-hidden={!active}
        style={active ? { '--st-x': state.x, '--st-y': state.y } : undefined}
      >
        {active && (
          <>
            <div className="session-transition__curtain" />
            <div className="session-transition__content" role="status" aria-live="polite">
              <div className="session-transition__seal">
                <span className="session-transition__ring" aria-hidden="true" />
                <img src="/pcgg-logo.png" alt="" />
              </div>
              <p className="session-transition__title">{title}</p>
              <p className="session-transition__detail">{detail}</p>
              <span className="session-transition__progress" aria-hidden="true"><span /></span>
            </div>
          </>
        )}
      </div>
    </SessionTransitionContext.Provider>
  )
}

/** The transition controls, or null when no provider is mounted (tests, isolated pages). */
export function useSessionTransition() {
  return useContext(SessionTransitionContext)
}
