import { createContext, useContext, useEffect, useRef, useState } from 'react'

export const PAGE_FADE_MS = 250
const SHELL_FREE_PATHS = ['/login', '/password-reset', '/verify-email', '/change-password']
const PageTransitionContext = createContext('in')

const insideShell = pathname => !SHELL_FREE_PATHS.some(path => pathname === path || pathname.startsWith(`${path}/`))
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

/**
 * Holds the rendered location for one fade-out before showing the next page,
 * so a page change is a 250ms fade-out followed by a 250ms fade-in (500ms).
 * Every route reads the same delayed location, keeping params consistent.
 */
export function usePageTransition(location) {
  const [state, setState] = useState({ location, phase: 'in' })
  const timer = useRef(null)
  const shown = state.location

  useEffect(() => {
    if (location === shown) return
    clearTimeout(timer.current)
    const animate = location.pathname !== shown.pathname && insideShell(location.pathname)
      && insideShell(shown.pathname) && !reducedMotion()
    if (!animate) { setState({ location, phase: 'in' }); return }
    setState(current => ({ ...current, phase: 'out' }))
    timer.current = setTimeout(() => setState({ location, phase: 'in' }), PAGE_FADE_MS)
  }, [location, shown])

  useEffect(() => () => clearTimeout(timer.current), [])
  return state
}

export const PageTransitionProvider = PageTransitionContext.Provider
export const usePagePhase = () => useContext(PageTransitionContext)
