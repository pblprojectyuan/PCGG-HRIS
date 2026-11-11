import { createContext, useContext, useEffect, useRef, useState } from 'react'

export const THEME_STORAGE_KEY = 'hris_appearance'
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

export function ThemeProvider({ children }) {
  const [preference, setPreference] = useState(readPreference)
  const transitionTimer = useRef(null)

  const applyTheme = (theme, animate) => {
    const root = document.documentElement
    clearTimeout(transitionTimer.current)
    root.classList.remove('theme-changing')
    if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.classList.add('theme-changing')
      transitionTimer.current = setTimeout(() => root.classList.remove('theme-changing'), 350)
    }
    root.dataset.theme = theme
  }

  const setTheme = theme => {
    if (!isTheme(theme)) throw new Error('Unsupported appearance theme.')
    let error = ''
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch (cause) {
      console.error('Unable to save appearance preference:', cause)
      error = 'Theme applied, but this browser could not save it. Allow local storage and select the theme again to retry.'
    }
    applyTheme(theme, theme !== preference.theme)
    setPreference({ theme, error })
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
      applyTheme(theme, true)
      setPreference({ theme, error: '' })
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
