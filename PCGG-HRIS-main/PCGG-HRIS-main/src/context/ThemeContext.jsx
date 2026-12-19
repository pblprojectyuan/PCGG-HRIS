import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

export const THEME_STORAGE_KEY = 'hris_appearance'
export const THEME_TRANSITION_MS = 700
const THEME_TRANSITION_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'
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
  return { x, y, radius, feather: Math.max(160, radius * 0.35) }
}

let softRippleSupport
/** A feathered ripple needs an animatable registered length and CSS masks. */
function supportsSoftRipple() {
  if (softRippleSupport !== undefined) return softRippleSupport
  const css = typeof window.CSS !== 'undefined' ? window.CSS : null
  if (!css?.registerProperty || !css.supports) return (softRippleSupport = false)
  const masks = css.supports('mask-image', 'radial-gradient(circle, #000, transparent)')
    || css.supports('-webkit-mask-image', 'radial-gradient(circle, #000, transparent)')
  try {
    css.registerProperty({ name: '--theme-ripple-r', syntax: '<length>', inherits: true, initialValue: '0px' })
    softRippleSupport = masks
  } catch (error) {
    softRippleSupport = masks && error?.name === 'InvalidModificationError'
  }
  return softRippleSupport
}

/** Runs the reveal on the new snapshot: a soft-edged ripple that also fades in. */
function animateRipple(root, { x, y, radius, feather }, soft) {
  // Keep the reveal fully open until the browser removes the snapshot.
  const timing = { duration: THEME_TRANSITION_MS, easing: THEME_TRANSITION_EASING, fill: 'both', pseudoElement: '::view-transition-new(root)' }
  if (soft) {
    return root.animate({ '--theme-ripple-r': ['0px', `${radius + feather}px`], opacity: [0.35, 1] }, timing)
  }
  return root.animate({
    clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`],
    opacity: [0.35, 1],
  }, timing)
}

export function ThemeProvider({ children }) {
  const [preference, setPreference] = useState(readPreference)
  const transitionTimer = useRef(null)
  const rippleSequence = useRef(0)

  /**
   * Applies the theme attribute and React state in one step. With the View
   * Transitions API, the new theme is revealed by a soft, feathered ripple
   * from `origin` that also fades in; otherwise all elements cross-fade
   * together with the same duration and easing.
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
      const ripple = rippleOrigin(origin)
      const soft = supportsSoftRipple()
      try {
        if (soft) {
          root.style.setProperty('--theme-ripple-x', `${ripple.x}px`)
          root.style.setProperty('--theme-ripple-y', `${ripple.y}px`)
          root.style.setProperty('--theme-ripple-feather', `${ripple.feather}px`)
          root.classList.add('theme-ripple-soft')
        }
        const transition = document.startViewTransition(commit)
        const sequence = ++rippleSequence.current
        let animation
        // A view transition is rejected when it is skipped or interrupted; the
        // theme has already changed, so there is nothing to recover.
        transition.ready.then(() => { animation = animateRipple(root, ripple, soft) }).catch(() => {})
        Promise.resolve(transition.finished).catch(() => {}).finally(() => {
          animation?.cancel()
          if (sequence === rippleSequence.current) root.classList.remove('theme-ripple-soft')
        })
        return
      } catch (error) {
        root.classList.remove('theme-ripple-soft')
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
      document.documentElement.classList.remove('theme-changing', 'theme-ripple-soft')
    }
  }, [])

  return <ThemeContext.Provider value={{ ...preference, setTheme }}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used within ThemeProvider.')
  return context
}
