import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { apiGet } from '../utils/api'
import useVisibleRefresh from '../hooks/useVisibleRefresh'
import { NOTIFICATIONS_CHANGED } from '../modules/notifications/notification-rules'

export const NOTIFICATION_PREVIEW = 6

const EMPTY = { items: [], unread: 0, modules: [] }
const noop = () => {}

const NotificationsContext = createContext({
  state: EMPTY, setState: noop, status: 'idle', load: noop,
})

/**
 * The one place the signed-in user's notifications are loaded. The bell and
 * the sidebar both read from it, so there is a single fetch / live-refresh
 * loop. state: { items (newest few), unread (total), modules (unread grouped
 * by category + link, for the sidebar dots) }.
 */
export function NotificationsProvider({ children }) {
  const [state, setState] = useState(EMPTY)
  const [status, setStatus] = useState('loading')

  const load = useCallback(async () => {
    try {
      const result = await apiGet(`/notifications?per_page=${NOTIFICATION_PREVIEW}`)
      setState({ items: result.data || [], unread: result.unread_count || 0, modules: result.unread_modules || [] })
      setStatus('ready')
    } catch {
      setStatus(current => (current === 'ready' ? current : 'error'))
    }
  }, [])

  // Live push when connected (server trigger on every insert/update of the
  // user's notifications); otherwise a slow poll that pauses while hidden.
  useVisibleRefresh(load, 60000, ['notifications'])
  useEffect(() => {
    load()
    window.addEventListener(NOTIFICATIONS_CHANGED, load)
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, load)
  }, [load])

  const value = useMemo(() => ({ state, setState, status, load }), [state, status, load])
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
}

export const useNotifications = () => useContext(NotificationsContext)
