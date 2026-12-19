import { useCallback, useState } from 'react'
import { apiPut } from '../utils/api'
import { NOTIFICATIONS_CHANGED } from '../modules/notifications/notification-rules'
import { adjustUnreadModules } from '../modules/notifications/sidebar-notifications'

/**
 * Optimistic read / unread / dismiss / mark-all-read for a list held by the
 * caller. Each action updates the screen at once and puts the previous state
 * back if the server refuses.
 *
 * state: { items, unread, modules? }  setState: (updater) => void
 * Other keys in state are kept; per-module unread counts (sidebar dots) are
 * adjusted with the same optimistic change.
 */
export default function useNotificationActions(state, setState) {
  const [error, setError] = useState('')

  const run = useCallback(async (optimistic, request, failure) => {
    const before = state
    setError('')
    setState(optimistic)
    try {
      const result = await request()
      if (typeof result?.unread_count === 'number') setState(current => ({ ...current, unread: result.unread_count }))
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))
      return result
    } catch (err) {
      setState(before)
      setError(err.message || failure)
      return null
    }
  }, [state, setState])

  const setRead = useCallback((item, read) => run(
    current => {
      const delta = item.is_read === read ? 0 : read ? -1 : 1
      return {
        ...current,
        items: current.items.map(entry => entry.id === item.id ? { ...entry, is_read: read } : entry),
        unread: Math.max(0, current.unread + delta),
        modules: adjustUnreadModules(current.modules, item, delta),
      }
    },
    () => apiPut(`/notifications/${item.id}/${read ? 'read' : 'unread'}`),
    'The notification could not be updated.',
  ), [run])

  const dismiss = useCallback(item => run(
    current => ({
      ...current,
      items: current.items.filter(entry => entry.id !== item.id),
      unread: Math.max(0, current.unread - (item.is_read ? 0 : 1)),
      modules: adjustUnreadModules(current.modules, item, item.is_read ? 0 : -1),
    }),
    () => apiPut(`/notifications/${item.id}/dismiss`),
    'The notification could not be dismissed.',
  ), [run])

  const markAllRead = useCallback(() => run(
    current => ({ ...current, items: current.items.map(entry => ({ ...entry, is_read: true })), unread: 0, modules: current.modules ? [] : current.modules }),
    () => apiPut('/notifications/read-all', {}),
    'The notifications could not be marked as read.',
  ), [run])

  return { error, clearError: () => setError(''), setRead, dismiss, markAllRead }
}
