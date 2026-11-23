import { useEffect, useRef } from 'react'
import { LIVE_REFRESH_EVENT, isLiveRefreshConnected } from '../utils/live-refresh-events'

export default function useVisibleRefresh(refresh, interval = 10000, topics = [], retryWhileConnected = false) {
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  const topicsRef = useRef(topics)
  topicsRef.current = topics
  const retryRef = useRef(retryWhileConnected)
  retryRef.current = retryWhileConnected

  useEffect(() => {
    let active = true
    let inFlight = false
    let pending = false
    const run = async (queue = false) => {
      if (!active || document.visibilityState !== 'visible') return
      if (inFlight) {
        if (queue === true) pending = true
        return
      }
      inFlight = true
      try {
        await refreshRef.current()
      } catch (error) {
        console.error('Automatic refresh failed:', error)
      } finally {
        inFlight = false
        if (pending) {
          pending = false
          run()
        }
      }
    }
    const onLiveUpdate = event => {
      if (event.detail === '*' || topicsRef.current.includes(event.detail)) run(true)
    }
    const timer = window.setInterval(() => { if (!isLiveRefreshConnected() || retryRef.current) run() }, interval)
    document.addEventListener('visibilitychange', run)
    window.addEventListener(LIVE_REFRESH_EVENT, onLiveUpdate)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', run)
      window.removeEventListener(LIVE_REFRESH_EVENT, onLiveUpdate)
    }
  }, [interval])
}
