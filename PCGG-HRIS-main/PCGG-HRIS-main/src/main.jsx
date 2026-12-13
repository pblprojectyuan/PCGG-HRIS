import React from 'react'
import ReactDOM from 'react-dom/client'
import { MotionConfig } from 'framer-motion'
import App from './App.jsx'
import { initializeTheme, ThemeProvider } from './context/ThemeContext'
import '@fontsource-variable/mulish'
import './index.css'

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

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      <ThemeProvider><App /></ThemeProvider>
    </MotionConfig>
  </React.StrictMode>,
)
