import { Outlet, useLocation } from 'react-router-dom'
import { useState } from 'react'
import Sidebar from './Sidebar'
import { useAuth } from '../context/AuthContext'
import { MenuIcon } from './Icons'
import WhatsNewNotification from './WhatsNewNotification'

export default function Layout() {
  const { user } = useAuth()
  const location = useLocation()
  const [collapsed, setCollapsed] = useState(false)
  const path = '/' + location.pathname.split('/')[1]
  const initials = user ? `${user.first_name[0]}${user.last_name[0]}` : '?'
  
  const statusLabel = (user?.role === 'HR Administrator' || user?.role === 'Super Administrator')
    ? 'ADMIN STATUS'
    : 'EMPLOYEE STATUS'

  return (
    <div className="app-layout">
      <WhatsNewNotification />
      <Sidebar collapsed={collapsed} />
      <div className={`main-content ${collapsed ? 'collapsed' : ''}`}>
        <header className={`header ${collapsed ? 'collapsed' : ''}`}>
          <button className="hamburger-btn" onClick={() => setCollapsed(!collapsed)}>
            <MenuIcon />
          </button>
          
          <div className="header-content">
            <div className="header-logo-section">
              <img src="/pcgg-logo.png" alt="PCGG Logo" className="header-logo" />
              <div>
                <div className="header-top-title">PRESIDENTIAL COMMISSION ON GOOD GOVERNMENT</div>
                <div className="header-main-title">
                  Welcome, {user?.first_name} {user?.last_name}
                </div>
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
            <div className="sidebar-avatar" style={{ width: 44, height: 44, fontSize: 16 }}>{initials}</div>
          </div>
        </header>
        <div className="page-content">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
