import { Outlet, useLocation } from 'react-router-dom'
import { Suspense, useEffect, useRef, useState } from 'react'
import Sidebar from './Sidebar'
import { useAuth } from '../context/AuthContext'
import { useProfilePhoto } from '../context/ProfilePhotoContext'
import ProfileAvatar from './ProfileAvatar'
import { MenuIcon } from './Icons'
import { startLiveUpdates } from '../utils/live-updates'

export default function Layout() {
  const { user } = useAuth()
  const { error: photoError, reload: reloadPhoto } = useProfilePhoto()
  const location = useLocation()
  const [collapsed, setCollapsed] = useState(false)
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
  
  const statusLabel = (user?.role === 'HR Administrator' || user?.role === 'Super Administrator')
    ? 'ADMIN STATUS'
    : 'EMPLOYEE STATUS'

  return (
    <div className="app-layout">
      <Sidebar collapsed={!mobile && collapsed} mobile={mobile} open={menuOpen} onClose={closeMenu} />
      {mobile && menuOpen && <div className="sidebar-backdrop" onClick={closeMenu} aria-hidden="true" />}
      <div className={`main-content ${collapsed ? 'collapsed' : ''}`} inert={mobile && menuOpen ? '' : undefined}>
        <header className={`header ${collapsed ? 'collapsed' : ''}`}>
          <button ref={menuButton} className="hamburger-btn" aria-label={mobile ? 'Open navigation' : 'Toggle navigation'}
            aria-controls="primary-navigation" aria-expanded={mobile ? menuOpen : !collapsed}
            onClick={() => mobile ? setMenuOpen(true) : setCollapsed(!collapsed)}>
            <MenuIcon />
          </button>
          
          <div className="header-content">
            <div className="header-logo-section">
              <img src="/pcgg-logo.png" alt="PCGG Logo" className="header-logo" />
              <div>
                <div className="header-top-title">PRESIDENTIAL COMMISSION ON GOOD GOVERNMENT</div>
                <div className="header-subtitle">
                  PCGG Information and Service Request System — <span className="header-subtitle-status">{statusLabel}</span>
                </div>
              </div>
            </div>
          </div>
          
          <div className="header-user">
            <div className="header-user-info">
              <p>{user?.first_name} {user?.last_name}</p>
              <span>{user?.role}</span>
            </div>
            <ProfileAvatar className="sidebar-avatar" style={{ width: 44, height: 44, fontSize: 16 }} />
          </div>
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
          <Suspense fallback={<div className="page-loading" role="status" aria-live="polite">Loading…</div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
