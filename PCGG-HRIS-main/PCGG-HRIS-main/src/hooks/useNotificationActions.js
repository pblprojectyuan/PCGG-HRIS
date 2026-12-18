import { useCallback, useState } from 'react'
import { apiPut } from '../utils/api'
import { NOTIFICATIONS_CHANGED } from '../modules/notifications/notification-rules'

/**
 * Optimistic read / unread / dismiss / mark-all-read for a list held by the
 * caller. Each action updates the screen at once and puts the previous state
 * back if the server refuses.
 *
 * state: { items, unread }  setState: (updater) => void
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
    current => ({
      items: current.items.map(entry => entry.id === item.id ? { ...entry, is_read: read } : entry),
      unread: Math.max(0, current.unread + (item.is_read === read ? 0 : read ? -1 : 1)),
    }),
    () => apiPut(`/notifications/${item.id}/${read ? 'read' : 'unread'}`),
    'The notification could not be updated.',
  ), [run])

  const dismiss = useCallback(item => run(
    current => ({
      items: current.items.filter(entry => entry.id !== item.id),
      unread: Math.max(0, current.unread - (item.is_read ? 0 : 1)),
    }),
    () => apiPut(`/notifications/${item.id}/dismiss`),
    'The notification could not be dismissed.',
  ), [run])

  const markAllRead = useCallback(() => run(
    current => ({ items: current.items.map(entry => ({ ...entry, is_read: true })), unread: 0 }),
    () => apiPut('/notifications/read-all', {}),
    'The notifications could not be marked as read.',
  ), [run])

  return { error, clearError: () => setError(''), setRead, dismiss, markAllRead }
}
