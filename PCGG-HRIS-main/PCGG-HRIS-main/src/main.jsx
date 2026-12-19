import React from 'react'
import ReactDOM from 'react-dom/client'
import { MotionConfig } from 'framer-motion'
import App from './App.jsx'
import { initializeTheme, ThemeProvider } from './context/ThemeContext'
import '@fontsource-variable/mulish'
import './index.css'
import { installSubmitMorph } from './motion/submit-morph'
import { installControlMotion } from './motion/control-motion'
import { installLabelLinker } from './a11y/label-linker'
import './motion/motion-controls.css'
// Spacing / surface / border rules; must load after the global styles.
import './styles/surfaces.css'

// Data is now served from PostgreSQL via the Express API.

// A tab opened before a deploy still references the previous build's chunk
// names. If one can no longer be fetched, reload once to pick up the new
// index.html (the session token lives in sessionStorage and survives).
window.addEventListener('vite:preloadError', (event) => {
  const key = 'hris_chunk_reload_at'
  const last = Number(sessionStorage.getItem(key) || 0)
  if (Date.now() - last > 60_000) {
    sessionStorage.setItem(key, String(Date.now()))
    event.preventDefault()
    window.location.reload()
  }
})

initializeTheme()
// Every form/action button morphs into a spinner while its request runs.
installSubmitMorph()
// Slider fill + rubber banding, and button ripples (motion-controls.css).
installControlMotion()
// Link stray <label>s to their fields in older forms (audit F-01).
installLabelLinker()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      <ThemeProvider><App /></ThemeProvider>
    </MotionConfig>
  </React.StrictMode>,
)
