import { useEffect, useId, useRef, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useAuth } from '../context/AuthContext'
import ProfileAvatar from './ProfileAvatar'
import { MotionPopover, popoverItemVariants } from '../motion/MotionPopover'

const MotionNavLink = motion.create(NavLink)

const ITEMS = [
  { to: '/settings', label: 'Profile Management', end: true,
    icon: <><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></> },
  { to: '/account/security', label: 'Account Security',
    icon: <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /> },
  { to: '/settings/appearance', label: 'Appearance',
    icon: <><path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1.5 1.5 0 0 1 1.1-2.5H17a4 4 0 0 0 4-4c0-4.4-4-8.2-9-8.2Z" /><circle cx="7.5" cy="10" r=".7" /><circle cx="11" cy="7" r=".7" /><circle cx="15.5" cy="8" r=".7" /></> },
]

const MenuIcon = ({ children }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">{children}</svg>

export default function ProfileMenu() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const button = useRef(null)
  const menu = useRef(null)
  const id = useId()

  useEffect(() => { setOpen(false) }, [location.pathname])

  useEffect(() => {
    if (!open) return
    menu.current?.querySelector('[role="menuitem"]')?.focus()
    const onPointer = event => { if (!root.current?.contains(event.target)) setOpen(false) }
    const onKey = event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        button.current?.focus()
        return
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return
      const items = [...menu.current.querySelectorAll('[role="menuitem"]')]
      if (!items.length) return
      event.preventDefault()
      const index = items.indexOf(document.activeElement)
      const next = event.key === 'Home' ? 0
        : event.key === 'End' ? items.length - 1
          : event.key === 'ArrowDown' ? (index + 1) % items.length
            : (index - 1 + items.length) % items.length
      items[next].focus()
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const handleLogout = () => {
    setOpen(false)
    Promise.resolve(logout()).then(() => navigate('/login'))
  }

  return (
    <div className="header-user" ref={root}>
      <button ref={button} type="button" className="header-user-trigger"
        aria-haspopup="menu" aria-expanded={open} aria-controls={`${id}-menu`}
        aria-label={`Account menu for ${user?.first_name || ''} ${user?.last_name || ''}`.replace(/\s+/g, ' ').trim()}
        onClick={() => setOpen(value => !value)}>
        <div className="header-user-info">
          <p>{user?.first_name} {user?.last_name}</p>
          <span>{user?.role}</span>
        </div>
        <ProfileAvatar className="sidebar-avatar header-avatar" />
      </button>
      <MotionPopover open={open} triggerRef={button} ref={menu} id={`${id}-menu`} className="header-user-menu" role="menu" aria-label="Account">
          <motion.div variants={popoverItemVariants} className="header-user-menu-identity" aria-hidden="true">
            <strong>{user?.first_name} {user?.last_name}</strong>
            <span>{user?.role}</span>
          </motion.div>
          {ITEMS.map(item => (
            <MotionNavLink key={item.to} to={item.to} end={item.end} role="menuitem" variants={popoverItemVariants}
              className={({ isActive }) => `header-user-menu-item ${isActive ? 'active' : ''}`}>
              <MenuIcon>{item.icon}</MenuIcon>
              <span>{item.label}</span>
            </MotionNavLink>
          ))}
          <div className="header-user-menu-divider" role="separator" />
          <motion.button type="button" role="menuitem" variants={popoverItemVariants} className="header-user-menu-item header-user-menu-logout" onClick={handleLogout}>
            <MenuIcon><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></MenuIcon>
            <span>Logout</span>
          </motion.button>
      </MotionPopover>
    </div>
  )
}
