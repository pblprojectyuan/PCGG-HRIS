import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion'
import { DURATION, EASE_IN, EASE_IN_OUT, EASE_OUT, STAGGER, exitDuration } from '../motion/tokens'
import { NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useNotifications } from '../context/NotificationsContext'
import { rollupUnread, sidebarRoutes, unreadByModule, unreadLabel } from '../modules/notifications/sidebar-notifications'

const Icon = ({ name }) => {
  const icons = {
    palette: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1.5 1.5 0 0 1 1.1-2.5H17a4 4 0 0 0 4-4c0-4.4-4-8.2-9-8.2Z"/><circle cx="7.5" cy="10" r=".7"/><circle cx="11" cy="7" r=".7"/><circle cx="15.5" cy="8" r=".7"/></svg>,
    // Overview
    dashboard: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>,
    
    // Communications
    megaphone: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 11l18-5v12L3 13v-2z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>,
    
    // HR Management
    users: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
    user: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>,
    fingerprint: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 12C2 6.5 6.5 2 12 2a10 10 0 0 1 8 4"/><path d="M5 19.5C5.5 18 6 15 6 12c0-.7.12-1.37.34-2"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M8.65 22c.21-.66.45-1.32.57-2 .1-.5.15-1 .15-1.5 0-1 .1-2.51.26-4"/><path d="M16.8 17.98c.1-.7.8-5.98.8-5.98"/><path d="M20.2 15.5c.1-.7.8-5.98.8-5.98"/></svg>,
    calendarCheck: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M9 16l2 2 4-4"/></svg>,
    umbrella: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M23 12a11.05 11.05 0 0 0-22 0zm-5 7a3 3 0 0 1-6 0v-7"/></svg>,
    ticket: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/></svg>,
    clock: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
    clockPlus: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="10" y1="20" x2="14" y2="20"/></svg>,
    repeat: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>,
    edit: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>,
    
    // Personnel Information
    badge: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2a5 5 0 1 0 5 5 5 5 0 0 0-5-5z"/><path d="M12 12a7 7 0 0 0-7 7h14a7 7 0 0 0-7-7z"/><rect x="8" y="4" width="8" height="4" rx="1"/></svg>,
    alertTriangle: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
    fileText: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>,
    calendarX: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="10" y1="14" x2="14" y2="18"/><line x1="14" y1="14" x2="10" y2="18"/></svg>,
    clockRotate: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 6v6l4 2"/><path d="M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5"/></svg>,
    
    // Development
    graduation: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>,
    
    // Finance
    dollarSign: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>,
    calculator: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="16" y2="14"/><line x1="8" y1="18" x2="16" y2="18"/></svg>,
    receipt: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1-2-1z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17V7"/></svg>,
    minus: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/></svg>,
    plusCircle: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>,
    chartBar: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/></svg>,
    
    // Documents
    folderOpen: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><path d="M2 13h20"/></svg>,
    
    // System
    target: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>,
    building: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/></svg>,
    layers: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>,
    briefcase: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect width="20" height="14" x="2" y="7" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>,
    shield: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>,
    
    // Utility
    logout: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>,
    idCard: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5 16c.5-1.5 1.7-2 3-2s2.5.5 3 2"/><line x1="14" y1="10" x2="19" y2="10"/><line x1="14" y1="14" x2="19" y2="14"/></svg>,
  }
  return icons[name] || null
}

const navConfig = [
  {
    label: 'Overview',
    links: [
      { to: '/dashboard', label: 'Updates', icon: 'dashboard', roles: 'all', end: true },
      { to: '/dashboard/analytics', label: 'Analytics', icon: 'chartBar', roles: ['Super Administrator', 'HR Administrator', 'Department Supervisor'] },
    ]
  },
  {
    label: 'Communications',
    links: [
      { to: '/announcements', label: 'Announcements', icon: 'megaphone', roles: 'all' },
      { to: '/internal-reports', label: 'Internal Reports', icon: 'alertTriangle', roles: 'all' },
    ]
  },
  {
    label: 'Organization',
    links: [
      {
        to: '/employees', label: 'Employees', icon: 'users',
        roles: ['Super Administrator', 'HR Administrator', 'Department Supervisor'],
        children: [
          { to: '/employment-types', label: 'Employment Types', icon: 'idCard', roles: ['Super Administrator', 'HR Administrator'] },
          {
            to: '/licenses', label: 'License Renewals', icon: 'badge',
            roles: ['Super Administrator', 'HR Administrator'],
            children: [
              { to: '/licenses/reference-data', label: 'Reference Data', icon: 'layers', roles: ['Super Administrator', 'HR Administrator'] },
            ]
          },
          { to: '/training', label: 'Training & Development', icon: 'graduation', roles: 'all' },
        ]
      },
      { to: '/employment-actions', label: 'Offboarding & Promotions', icon: 'briefcase', roles: ['Super Administrator', 'HR Administrator'] },
      {
        to: '/departments', label: 'Departments', icon: 'building',
        roles: ['Super Administrator', 'HR Administrator'],
        children: [
          { to: '/org-structure', label: 'Divisions', icon: 'layers', roles: ['Super Administrator', 'HR Administrator'] },
          { to: '/plantilla', label: 'Plantilla', icon: 'briefcase', roles: ['Super Administrator', 'HR Administrator'] },
        ]
      },
      { to: '/salary-grades', label: 'Salary Grades', icon: 'layers', roles: ['Super Administrator', 'HR Administrator'] },
    ]
  },
  {
    label: 'Documents',
    links: [
      { to: '/documents', label: 'Document Repository', icon: 'folderOpen', roles: ['Super Administrator', 'HR Administrator'] },
    ]
  },
  {
    label: 'Finance',
    links: [
      { to: '/my-payslips', label: 'My Payslips', icon: 'receipt', roles: 'all' },
      { to: '/payroll', label: 'Payroll', icon: 'dollarSign', roles: ['Super Administrator', 'HR Administrator', 'Payroll Officer', 'Finance / Auditor'] },
      { to: '/tax-distributions', label: 'Tax Distributions', icon: 'calculator', roles: ['Super Administrator', 'HR Administrator', 'Payroll Officer'] },
      { to: '/deduction-types', label: 'Deduction Types', icon: 'minus', roles: ['Super Administrator', 'HR Administrator'] },
      { to: '/employee-deductions', label: 'Employee Deductions', icon: 'receipt', roles: ['Super Administrator', 'HR Administrator', 'Payroll Officer'] },
      { to: '/earning-types', label: 'Earning Types', icon: 'plusCircle', roles: ['Super Administrator', 'HR Administrator'] },
      { to: '/employee-earnings', label: 'Employee Earnings', icon: 'receipt', roles: ['Super Administrator', 'HR Administrator', 'Payroll Officer'] },
      { to: '/reports', label: 'Reports', icon: 'chartBar', roles: ['Super Administrator', 'HR Administrator', 'Payroll Officer', 'Finance / Auditor', 'Department Supervisor'] },
    ]
  },
  {
    label: 'HR Management',
    links: [
      { to: '/my-profile', label: 'My Profile', icon: 'user', roles: 'all' },
      {
        to: '/attendance', label: 'Attendance', icon: 'fingerprint', roles: 'all',
        children: [
          { to: '/attendance/statuses', label: 'Attendance Statuses', icon: 'badge', roles: ['Super Administrator', 'HR Administrator'] },
        ]
      },
      { to: '/attendance/wfh-clock', label: 'WFH Time Clock', icon: 'clock', roles: 'all' },
      { to: '/pass-slips', label: 'O.B. Slips', icon: 'ticket', roles: 'all' },
      { to: '/leave', label: 'Leave', icon: 'umbrella', roles: 'all' },
      { to: '/overtime', label: 'Overtime Filing', icon: 'clockPlus', roles: 'all' },
      { to: '/dtr-corrections', label: 'DTR Corrections', icon: 'edit', roles: 'all' },
    ]
  },
  {
    label: 'Personnel Information',
    links: [
      { to: '/administrative-cases', label: 'Admin Cases', icon: 'alertTriangle', roles: ['Super Administrator', 'HR Administrator'] },
      { to: '/holidays', label: 'Holidays & Suspensions', icon: 'calendarX', roles: ['Super Administrator', 'HR Administrator'] },
      { to: '/shifts', label: 'Shift Management', icon: 'clockRotate', roles: ['Super Administrator', 'HR Administrator'] },
    ]
  },
  {
    label: 'Development',
    links: [
      { to: '/training', label: 'Training & Development', icon: 'graduation', roles: ['Regular Employee', 'Payroll Officer', 'Finance / Auditor'] },
    ]
  },
  {
    label: 'System',
    links: [
      { to: '/audit', label: 'Audit Trail', icon: 'shield', roles: ['Super Administrator', 'HR Administrator'] },
    ]
  },
]

function containsPath(link, pathname) {
  return link.to === pathname || (link.children || []).some(child => containsPath(child, pathname))
}

// Rail node: a small circle on the navigation rail that morphs into a ">" pointer
// for the current page. Both shapes are four cubic segments so the path can morph
// point for point: top -> right -> bottom -> left of the circle become the arrow's
// top corner -> tip -> bottom corner -> inner notch. The circle is centred on x = 6,
// which sits on the rail (see --rail-x in index.css).
const NODE_CIRCLE = 'M6 4.5C7.93 4.5 9.5 6.07 9.5 8C9.5 9.93 7.93 11.5 6 11.5C4.07 11.5 2.5 9.93 2.5 8C2.5 6.07 4.07 4.5 6 4.5Z'
const NODE_ARROW = 'M3 3C3 3 15 8 15 8C15 8 3 13 3 13C3 13 6.5 8 6.5 8C6.5 8 3 3 3 3Z'
// Slight overshoot, so the pointer "lands" on the label.
const NODE_EASE = [0.3, 1.35, 0.5, 1]

// Pointer timing (seconds). Keep POINTER_SLIDE in step with --pointer-slide in index.css,
// which delays the label nudge until the arrow has landed.
const POINTER_SLIDE = 0.32
const POINTER_MORPH = 0.24

// Unread notification counts per sidebar route (from the shared notification
// state); empty outside the app shell.
const UnreadContext = createContext({ counts: {}, armed: { current: false } })

// Bumps once each time a module's unread count rises, to replay the dot's
// one-shot pulse (never an endless blink).
// `armed` turns on only after the first load, so opening a page never pulses.
function usePulseKey(count) {
  const { armed } = useContext(UnreadContext)
  const previous = useRef(count)
  const [key, setKey] = useState(0)
  useEffect(() => {
    if (armed.current && count > previous.current) setKey(value => value + 1)
    previous.current = count
  }, [count, armed])
  return key
}

// Hollow circle on the rail; an unread module shows a red dot inside it.
function RailNode({ unread = 0 }) {
  const pulse = usePulseKey(unread)
  return (
    <svg className={`sidebar-node${unread ? ' has-unread' : ''}`} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d={NODE_CIRCLE} />
      <circle key={pulse} className={`sidebar-node__dot${pulse ? ' is-new' : ''}`} cx="6" cy="8" r="2.6" />
    </svg>
  )
}

// One shared pointer: when the page changes it slides along the rail (as a dot) from the
// old item to the new one, then opens into a ">" pointing at the label.
// `merge`: the module has unread notifications. Once the pointer lands, the
// red dot pops up on it and is drawn into the arrow (the arrow flushes red,
// then settles back to gold); the label dot then stays as the indicator.
// Timing lives in CSS (--merge-delay / --merge-duration in index.css).
function RailPointer({ merge = false }) {
  const reduce = useReducedMotion()
  return (
    // Layout (slide) animations only run on HTML elements, so the SVG rides inside a span.
    <motion.span className={`sidebar-pointer${merge ? ' is-merging' : ''}`} layoutId="sidebar-pointer" aria-hidden="true"
      transition={{ layout: { duration: reduce ? 0 : POINTER_SLIDE, ease: EASE_IN_OUT } }}>
      <svg viewBox="0 0 16 16" focusable="false">
        <motion.path
          initial={{ d: reduce ? NODE_ARROW : NODE_CIRCLE }}
          animate={{ d: NODE_ARROW }}
          transition={{ duration: reduce ? 0 : POINTER_MORPH, delay: reduce ? 0 : POINTER_SLIDE, ease: NODE_EASE }}
        />
        {merge && <circle className="sidebar-pointer__merge" cx="6" cy="8" r="2.6" />}
      </svg>
    </motion.span>
  )
}

const linkContent = (link, unread = 0, label = link.label) => ({ isActive }) => <>
  <RailNode unread={unread} />
  {isActive && <RailPointer merge={unread > 0} />}
  <Icon name={link.icon} />
  {/* Collapsed (icon-only) sidebar: the dot sits on the icon's top-right corner. */}
  {unread > 0 && <span className="sidebar-icon-dot" aria-hidden="true" />}
  <span className="sidebar-link-text">
    {label}
    {/* Active module with unread items: a small dot beside the label, since the arrow covers the node. */}
    {unread > 0 && isActive && <span className="sidebar-label-dot" aria-hidden="true" />}
  </span>
  {unread > 0 && <span className="doc-sr-only">, {unreadLabel(unread)}</span>}
</>

const sublinkReveal = {
  hidden: { height: 0, clipPath: 'inset(0 0 100% 0)', transition: { duration: exitDuration(DURATION.dropdown), ease: EASE_IN } },
  visible: {
    height: 'auto',
    clipPath: 'inset(0 0 0% 0)',
    transition: { duration: DURATION.dropdown, ease: EASE_OUT, staggerChildren: STAGGER },
  },
}
const sublinkItem = {
  hidden: { opacity: 0, x: -4 },
  visible: { opacity: 1, x: 0, transition: { duration: DURATION.dropdown, ease: EASE_OUT } },
}

function SidebarLink({ link, collapsed, nested = false }) {
  const location = useLocation()
  const { counts } = useContext(UnreadContext)
  // Keep the group open when the user is already somewhere inside it.
  const [expanded, setExpanded] = useState(() => (link.children || []).some(child => containsPath(child, location.pathname)))
  // A closed group (or the icon-only sidebar) rolls its children's unread up
  // onto the parent; an open group shows each child's own dot instead.
  const showsChildren = expanded && !collapsed
  const unread = link.children?.length && !showsChildren ? rollupUnread(link, counts) : (counts[link.to] || 0)
  const tip = unread ? `${link.label} · ${unreadLabel(unread)}` : link.label

  if (link.retired) {
    return <span className="sidebar-link sidebar-link-retired" aria-disabled="true" title={`${link.label} (temporarily retired)`}>
      <RailNode />
      <Icon name={link.icon} />
      <span className="sidebar-link-text">{link.label} (retired)</span>
    </span>
  }

  if (!link.children?.length) {
    return (
      <NavLink end={link.end} to={link.to} className={({ isActive }) => `sidebar-link ${nested ? 'sidebar-sublink' : ''} ${isActive ? 'active' : ''}`} data-tip={tip}>
        {linkContent(link, unread)}
      </NavLink>
    )
  }

  return (
    <>
      <div className="sidebar-link-row">
        {/* `end` so a child route (e.g. /licenses/reference-data) doesn't also light up the parent */}
        <NavLink end to={link.to} className={({ isActive }) => `sidebar-link ${nested ? 'sidebar-sublink' : ''} ${isActive ? 'active' : ''}`} data-tip={tip}>
          {linkContent(link, unread)}
        </NavLink>
        <button
          type="button"
          className={`sidebar-expand-btn ${expanded ? 'expanded' : ''}`}
          onClick={() => setExpanded(v => !v)}
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Collapse' : 'Expand'} ${link.label} submenu${!showsChildren && unread > (counts[link.to] || 0) ? `, ${unreadLabel(unread - (counts[link.to] || 0))} inside` : ''}`}
        >
          <motion.svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" initial={false}
            animate={{ rotate: expanded ? 90 : 0 }} transition={{ duration: DURATION.dropdown, ease: EASE_IN_OUT }}>
            <polyline points="9 18 15 12 9 6"/>
          </motion.svg>
        </button>
      </div>
      <AnimatePresence initial={false}>
        {expanded && !collapsed && (
          <motion.div className="sidebar-sublinks" key="sublinks" variants={sublinkReveal}
            initial="hidden" animate="visible" exit="hidden">
            {link.children.map(child => (
              <motion.div key={child.to} variants={sublinkItem}>
                <SidebarLink link={child} collapsed={collapsed} nested />
              </motion.div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

// Collapsed rail tooltip. Rendered in a portal at <body> level so the sidebar's
// overflow never clips it. Shown on hover and on keyboard focus; Escape hides it
// and moving the pointer onto it keeps it open (WCAG 1.4.13). Purely visual:
// each link still carries its full label text for screen readers.
function useRailTooltip(enabled) {
  const [tip, setTip] = useState(null)
  const hideTimer = useRef(null)
  const cancelHide = () => clearTimeout(hideTimer.current)
  const hide = (now = false) => {
    cancelHide()
    if (now) setTip(null)
    else hideTimer.current = setTimeout(() => setTip(null), 120)
  }
  const show = target => {
    // Portal events bubble through React to the sidebar; hovering the tooltip keeps it.
    if (target?.closest?.('.sidebar-tooltip')) return cancelHide()
    const link = enabled && target?.closest?.('[data-tip]')
    if (!link) return hide()
    cancelHide()
    const box = link.getBoundingClientRect()
    const rail = link.closest('.sidebar').getBoundingClientRect()
    setTip({ label: link.dataset.tip, top: box.top + box.height / 2, left: rail.right + 10 })
  }

  useEffect(() => { if (!enabled) setTip(null) }, [enabled])
  useEffect(() => {
    if (!tip) return
    const onKey = event => { if (event.key === 'Escape') setTip(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [tip])
  useEffect(() => () => clearTimeout(hideTimer.current), [])

  const handlers = enabled ? {
    onMouseOver: event => show(event.target),
    onMouseLeave: () => hide(),
    onFocus: event => { if (event.target.matches(':focus-visible')) show(event.target) },
    onBlur: () => hide(true),
    onScroll: () => hide(true),
  } : {}
  const node = tip && createPortal(
    <div className="sidebar-tooltip" style={{ top: tip.top, left: tip.left }} aria-hidden="true"
      onMouseEnter={cancelHide} onMouseLeave={() => hide()}>{tip.label}</div>,
    document.body,
  )
  return [handlers, node]
}

// True for one width transition after collapsing/expanding, so labels stay on one
// line while the sidebar is between sizes.
function useResizing(collapsed) {
  const [resizing, setResizing] = useState(false)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    setResizing(true)
    const timer = setTimeout(() => setResizing(false), 400)
    return () => clearTimeout(timer)
  }, [collapsed])
  return resizing
}

export default function Sidebar({ collapsed, mobile = false, open = false, onClose }) {
  const { user } = useAuth()
  const [tooltipHandlers, tooltip] = useRailTooltip(collapsed && !mobile)
  const resizing = useResizing(collapsed)

  const canSee = (roles) => {
    if (roles === 'all') return true
    return user && roles.includes(user.role)
  }

  const visibleLink = (link) => {
    if (!canSee(link.roles)) return null
    return link.children
      ? { ...link, children: link.children.map(visibleLink).filter(Boolean) }
      : link
  }

  // Map the shared unread groups onto the routes this role can see.
  const { state: notifications, status: notificationStatus } = useNotifications()
  // Parent effects run after children's: the first loaded counts become the
  // baseline, and only later increases pulse.
  const pulseArmed = useRef(false)
  useEffect(() => { if (notificationStatus === 'ready') pulseArmed.current = true }, [notificationStatus])
  const visibleSections = navConfig.map(section => ({ ...section, links: section.links.map(visibleLink).filter(Boolean) }))
  const routeKey = sidebarRoutes(visibleSections).join('|')
  const counts = useMemo(() => unreadByModule(notifications.modules, routeKey.split('|')),
    [notifications.modules, routeKey])
  const unreadValue = useMemo(() => ({ counts, armed: pulseArmed }), [counts])

  return (
    <motion.aside id="primary-navigation" layoutScroll
      className={`sidebar ${collapsed ? 'collapsed' : ''} ${resizing ? 'resizing' : ''} ${mobile && open ? 'mobile-open' : ''}`}
      {...tooltipHandlers}
      role={mobile && open ? 'dialog' : undefined}
      aria-modal={mobile && open ? 'true' : undefined}
      aria-label="Primary navigation"
      inert={mobile && !open ? '' : undefined}
      onClick={event => { if (mobile && event.target.closest('a')) onClose() }}>
      {mobile && <button className="sidebar-close-btn" onClick={onClose} aria-label="Close navigation">Close navigation</button>}
      <div className="sidebar-brand">
        <img src="/pcgg-logo.png" alt="PCGG Logo" className="sidebar-brand-logo-img" />
        <div className="sidebar-brand-text">
          <h2>PCGG HRIS</h2>
          <p>HR Information System</p>
        </div>
      </div>

      {/* The rail runs down the whole list; every link puts its node on it. */}
      <nav className="sidebar-nav" aria-label="Modules">
      <UnreadContext.Provider value={unreadValue}>
      <LayoutGroup id="sidebar">
      {navConfig.map(section => {
        const visibleLinks = section.links.map(visibleLink).filter(Boolean)
        if (!visibleLinks.length) return null
        return (
          <div className="sidebar-section" key={section.label}>
            <div className="sidebar-section-label">{section.label}</div>
            {visibleLinks.map(link => (
              <SidebarLink key={link.to} link={link} collapsed={collapsed} />
            ))}
          </div>
        )
      })}
      </LayoutGroup>
      </UnreadContext.Provider>
      </nav>
      {tooltip}
    </motion.aside>
  )
}
