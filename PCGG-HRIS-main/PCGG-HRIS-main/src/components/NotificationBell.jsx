import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { apiGet, apiPut } from '../utils/api'
import useVisibleRefresh from '../hooks/useVisibleRefresh'
import useNotificationActions from '../hooks/useNotificationActions'
import NotificationItem from './NotificationItem'
import { NOTIFICATIONS_CHANGED, badgeText, safeInternalPath } from '../modules/notifications/notification-rules'
import './Notifications.css'

const PREVIEW = 6
const SEEN_KEY = 'hris_notif_seen_id'
const readSeenId = () => {
  try { return Number(sessionStorage.getItem(SEEN_KEY)) || 0 } catch { return 0 }
}

export default function NotificationBell() {
  const navigate = useNavigate()
  const id = useId()
  const root = useRef(null)
  const button = useRef(null)
  const [open, setOpen] = useState(false)
  const [state, setState] = useState({ items: [], unread: 0 })
  const [status, setStatus] = useState('loading')
  const actions = useNotificationActions(state, setState)
  // The bell keeps ringing (a short burst every few seconds) until the user has
  // seen the newest unread notification, by opening this panel or the
  // Notifications page. "Seen" is the newest id shown to them, kept for this
  // sign-in session; a newer notification starts the ringing again.
  const location = useLocation()
  const [seenId, setSeenId] = useState(readSeenId)
  const newestUnread = state.items.reduce((max, item) => (!item.is_read && Number(item.id) > max ? Number(item.id) : max), 0)
  const ringing = newestUnread > seenId
  const viewing = open || location.pathname.startsWith('/notifications')
  useEffect(() => {
    if (!viewing) return
    const newest = state.items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0)
    if (newest > seenId) {
      setSeenId(newest)
      try { sessionStorage.setItem(SEEN_KEY, String(newest)) } catch { /* keep for this page only */ }
    }
  }, [viewing, state.items, seenId])
  // The badge pops each time the unread count goes up.
  const [pop, setPop] = useState(0)
  const lastUnread = useRef(0)
  useEffect(() => {
    if (state.unread > lastUnread.current) setPop(value => value + 1)
    lastUnread.current = state.unread
  }, [state.unread])

  const load = useCallback(async () => {
    try {
      const result = await apiGet(`/notifications?per_page=${PREVIEW}`)
      setState({ items: result.data, unread: result.unread_count })
      setStatus('ready')
    } catch {
      setStatus(current => (current === 'ready' ? current : 'error'))
    }
  }, [])

  // Live push when connected; otherwise a slow poll that pauses while the tab is hidden.
  useVisibleRefresh(load, 60000, ['notifications'])
  useEffect(() => {
    load()
    window.addEventListener(NOTIFICATIONS_CHANGED, load)
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, load)
  }, [load])

  useEffect(() => {
    if (!open) return undefined
    load()
    const onPointer = event => { if (!root.current?.contains(event.target)) setOpen(false) }
    const onKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); button.current?.focus() }
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, load])

  const openItem = async item => {
    const path = safeInternalPath(item.action_url)
    setOpen(false)
    if (!item.is_read) {
      setState(current => ({ items: current.items.map(entry => entry.id === item.id ? { ...entry, is_read: true } : entry), unread: Math.max(0, current.unread - 1) }))
      apiPut(`/notifications/${item.id}/read`).then(() => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))).catch(() => load())
    }
    if (path) navigate(path)
  }

  const label = state.unread > 0 ? `Notifications, ${state.unread} unread${ringing ? ', new' : ''}` : 'Notifications, none unread'

  return (
    <div className="notif-bell" ref={root}>
      <button ref={button} type="button" className="notif-bell__button" aria-haspopup="dialog"
        aria-expanded={open} aria-controls={`${id}-panel`} aria-label={label} onClick={() => setOpen(value => !value)}>
        <svg className={ringing ? 'notif-bell__icon is-ringing' : 'notif-bell__icon'} viewBox="0 0 24 24"
          fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path className="notif-bell__shell" d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path className="notif-bell__clapper" d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {state.unread > 0 && <span key={`badge-${pop}`} className={`notif-bell__badge${pop ? ' is-new' : ''}`} aria-hidden="true">{badgeText(state.unread)}</span>}
      </button>
      <span className="notif-sr" role="status" aria-live="polite">{status === 'ready' ? label : ''}</span>

      {open && (
        <div className="notif-panel" id={`${id}-panel`} role="dialog" aria-label="Notifications">
          <div className="notif-panel__head">
            <strong>Notifications</strong>
            <button type="button" className="doc-link" onClick={actions.markAllRead} disabled={state.unread === 0}>Mark all as read</button>
          </div>
          {actions.error && <p className="notif-error" role="alert">{actions.error}</p>}
          {status === 'loading' && (
            <div className="notif-skeletons" aria-hidden="true">{[0, 1, 2].map(n => <div key={n} className="notif-skeleton" />)}</div>
          )}
          {status === 'error' && (
            <div className="notif-empty" role="alert">
              <p>Notifications could not be loaded.</p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={load}>Try again</button>
            </div>
          )}
          {status === 'ready' && state.items.length === 0 && (
            <div className="notif-empty"><p>You're all caught up. New notifications will appear here.</p></div>
          )}
          {status === 'ready' && state.items.length > 0 && (
            <ul className="notif-list">
              {state.items.map(item => (
                <NotificationItem key={item.id} item={item} compact onOpen={openItem}
                  onToggleRead={actions.setRead} onDismiss={actions.dismiss} />
              ))}
            </ul>
          )}
          <div className="notif-panel__foot">
            <Link to="/notifications" onClick={() => setOpen(false)}>View all notifications</Link>
          </div>
        </div>
      )}
    </div>
  )
}
