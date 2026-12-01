import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

export const THEME_STORAGE_KEY = 'hris_appearance'
export const THEME_TRANSITION_MS = 1000
const THEME_TRANSITION_EASING = 'cubic-bezier(0.65, 0, 0.35, 1)'
export const THEMES = [
  { id: 'classic', name: 'Classic', description: 'The original light workspace with navy and gold accents.' },
  { id: 'soft', name: 'Soft Navy', description: 'A softer blue-tinted workspace with the same navy and gold identity.' },
  { id: 'deep', name: 'Deep Navy', description: 'A deeper navy navigation and crisp light workspace with stronger gold accents.' },
  { id: 'dark', name: 'Dark', description: 'A low-glare dark workspace with readable text and navy/gold accents.' },
]
const ThemeContext = createContext(null)
const isTheme = value => THEMES.some(theme => theme.id === value)

function readPreference() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    return { theme: isTheme(saved) ? saved : 'classic', error: '' }
  } catch (error) {
    console.error('Unable to read appearance preference:', error)
    return { theme: 'classic', error: 'Browser storage is unavailable. Theme changes will only last for this visit.' }
  }
}

export function initializeTheme() {
  document.documentElement.dataset.theme = readPreference().theme
}

const prefersReducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Ripple origin: the centre of the control that triggered the change, or the viewport centre. */
function rippleOrigin(origin) {
  const rect = origin?.getBoundingClientRect?.()
  const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
  const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
  return { x, y, radius }
}

export function ThemeProvider({ children }) {
  const [preference, setPreference] = useState(readPreference)
  const transitionTimer = useRef(null)

  /**
   * Applies the theme attribute and React state in one step. With the View
   * Transitions API, the new theme is revealed by a 1s circular ripple from
   * `origin`; otherwise all elements cross-fade together over the same 1s.
   */
  const applyTheme = (theme, next, animate, origin) => {
    const root = document.documentElement
    const commit = () => {
      root.dataset.theme = theme
      flushSync(() => setPreference(next))
    }
    clearTimeout(transitionTimer.current)
    root.classList.remove('theme-changing')
    if (!animate || prefersReducedMotion()) { commit(); return }

    if (typeof document.startViewTransition === 'function') {
      const { x, y, radius } = rippleOrigin(origin)
      try {
        const transition = document.startViewTransition(commit)
        transition.ready.then(() => {
          root.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
            { duration: THEME_TRANSITION_MS, easing: THEME_TRANSITION_EASING, pseudoElement: '::view-transition-new(root)' },
          )
        }).catch(() => {})
        transition.finished?.catch(() => {})
        return
      } catch (error) {
        console.error('Theme ripple unavailable; using color fade:', error)
      }
    }

    root.classList.add('theme-changing')
    commit()
    transitionTimer.current = setTimeout(() => root.classList.remove('theme-changing'), THEME_TRANSITION_MS + 50)
  }

  const setTheme = (theme, origin) => {
    if (!isTheme(theme)) throw new Error('Unsupported appearance theme.')
    let error = ''
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch (cause) {
      console.error('Unable to save appearance preference:', cause)
      error = 'Theme applied, but this browser could not save it. Allow local storage and select the theme again to retry.'
    }
    applyTheme(theme, { theme, error }, theme !== preference.theme, origin)
  }

  useEffect(() => {
    document.documentElement.dataset.theme = preference.theme
  }, [preference.theme])

  useEffect(() => {
    const onStorage = event => {
      if (event.key !== THEME_STORAGE_KEY && event.key !== null) return
      let storage
      try {
        storage = window.localStorage
      } catch (cause) {
        console.error('Unable to synchronize appearance preference:', cause)
        setPreference(current => ({ ...current, error: 'Browser storage is unavailable. Theme changes will only last for this visit.' }))
        return
      }
      if (event.storageArea !== storage) return
      const theme = isTheme(event.newValue) ? event.newValue : 'classic'
      applyTheme(theme, { theme, error: '' }, true)
    }
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('storage', onStorage)
      clearTimeout(transitionTimer.current)
      document.documentElement.classList.remove('theme-changing')
    }
  }, [])

  return <ThemeContext.Provider value={{ ...preference, setTheme }}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used within ThemeProvider.')
  return context
}
