import { useLocation } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import Sidebar from './Sidebar'
import { useAuth } from '../context/AuthContext'
import { useProfilePhoto } from '../context/ProfilePhotoContext'
import ProfileMenu from './ProfileMenu'
import NotificationBell from './NotificationBell'
import { NotificationsProvider } from '../context/NotificationsContext'
import { MenuIcon } from './Icons'
import { startLiveUpdates } from '../utils/live-updates'
import { AnimatedOutlet } from './PageTransition'
import MotionEnhancer from '../motion/MotionEnhancer'
import NetworkProgress from './NetworkProgress'
import { CrossfadeIcon } from '../motion/primitives'

// Panel icon whose chevron turns 180° to show which way the sidebar will move.
const CollapseIcon = ({ collapsed }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" />
    <path className={`collapse-chevron ${collapsed ? 'is-collapsed' : ''}`} d="m16 10-2 2 2 2" />
  </svg>
)

// The desktop collapsed/expanded choice survives reloads. Read synchronously so the
// first paint already has the right width (no flash, no transition on load).
const COLLAPSE_KEY = 'pcgg-hris.sidebar-collapsed'
const readCollapsed = () => {
  try { return window.localStorage.getItem(COLLAPSE_KEY) === 'true' } catch { return false }
}

export default function Layout() {
  const { user } = useAuth()
  const { error: photoError, reload: reloadPhoto } = useProfilePhoto()
  const location = useLocation()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 1023px)').matches)
  const [menuOpen, setMenuOpen] = useState(false)
  const [liveStatus, setLiveStatus] = useState('connecting')
  const menuButton = useRef(null)
  const closeMenu = () => setMenuOpen(false)

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)')
    const update = () => { setMobile(media.matches); setMenuOpen(false) }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => { setMenuOpen(false) }, [location.pathname])

  useEffect(() => {
    try { window.localStorage.setItem(COLLAPSE_KEY, String(collapsed)) } catch { /* private mode: keep it for this visit only */ }
  }, [collapsed])

  useEffect(() => startLiveUpdates(setLiveStatus), [user?.emp_id])

  useEffect(() => {
    if (!mobile || !menuOpen) return
    const sidebar = document.getElementById('primary-navigation')
    const focusable = () => [...sidebar.querySelectorAll('a[href], button:not([disabled])')]
      .filter(el => el.getClientRects().length > 0)
    focusable()[0]?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); setMenuOpen(false) }
      if (event.key === 'Tab') {
        const items = focusable()
        const first = items[0]
        const last = items[items.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault(); last?.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault(); first?.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
      menuButton.current?.focus()
    }
  }, [mobile, menuOpen])

  return (
    <NotificationsProvider>
    <div className="app-layout">
      <Sidebar collapsed={!mobile && collapsed} mobile={mobile} open={menuOpen} onClose={closeMenu} />
      {/* Always rendered on mobile so it can fade out as well as in. */}
      {mobile && <div className={`sidebar-backdrop ${menuOpen ? 'open' : ''}`} onClick={closeMenu} aria-hidden="true" />}
      <div className={`main-content ${!mobile && collapsed ? 'collapsed' : ''}`} inert={mobile && menuOpen ? '' : undefined}>
        <header className={`header ${!mobile && collapsed ? 'collapsed' : ''}`}>
          <button ref={menuButton} className="hamburger-btn" aria-label={mobile ? 'Open navigation' : collapsed ? 'Expand navigation' : 'Collapse navigation'}
            aria-controls="primary-navigation" aria-expanded={mobile ? menuOpen : !collapsed}
            onClick={() => mobile ? setMenuOpen(true) : setCollapsed(!collapsed)}>
            <CrossfadeIcon iconKey={mobile ? 'menu' : 'collapse'}>
              {mobile ? <MenuIcon /> : <CollapseIcon collapsed={collapsed} />}
            </CrossfadeIcon>
          </button>

          <div className="header-content" />

          <NotificationBell />
          <ProfileMenu />
        </header>
        <main className="page-content" id="main-content">
          {liveStatus === 'disconnected' && <div className="alert alert-warning" role="status">
            Live updates are unavailable. Reconnecting automatically; your current page stays open.
          </div>}
          {photoError && <div className="alert alert-warning" role="alert" style={{ marginBottom: 20 }}>
            <p>{photoError}</p>
            <button type="button" className="btn btn-secondary" onClick={reloadPhoto}>Retry profile photo</button>
          </div>}
          {/* Pages are lazy chunks (App.jsx); the shell stays rendered while one loads. */}
          <AnimatedOutlet />
        </main>
      </div>
      <NetworkProgress />
      <MotionEnhancer />
    </div>
    </NotificationsProvider>
  )
}
