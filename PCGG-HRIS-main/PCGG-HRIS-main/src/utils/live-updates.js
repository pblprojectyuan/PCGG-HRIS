import { apiStream, getToken } from './api'
import { publishLiveRefresh, publishReconnected, setLiveRefreshConnected } from './live-refresh-events'

const TOPICS = new Set(['dtr', 'overtime', 'pass-slips', 'leave', 'compliance-review', 'internal-reports', 'announcements', 'password-resets', 'notifications'])

export function startLiveUpdates(onStatus) {
  let stopped = false
  let controller
  let retry
  let delay = 5000
  let needsRecovery = false

  const disconnect = () => {
    setLiveRefreshConnected(false)
    if (controller) controller.abort()
    controller = null
    clearTimeout(retry)
  }

  const connect = async () => {
    if (stopped || document.visibilityState !== 'visible') return
    const token = getToken()
    if (!token) return
    const current = new AbortController()
    controller = current
    const started = Date.now()
    let stalled = false
    let watchdog
    const resetWatchdog = () => {
      clearTimeout(watchdog)
      watchdog = setTimeout(() => {
        stalled = true
        current.abort()
      }, 30000)
    }
    resetWatchdog()
    try {
      const response = await apiStream('/live-updates', {
        signal: current.signal,
      })
      if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
        throw new Error(`Live update connection failed (${response.status}).`)
      }
      if (stopped || current.signal.aborted) return
      setLiveRefreshConnected(true)
      onStatus('connected')
      publishLiveRefresh('*')
      if (needsRecovery) {
        needsRecovery = false
        publishReconnected()
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (!stopped && !current.signal.aborted) {
        const { value, done } = await reader.read()
        if (done) break
        resetWatchdog()
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
        if (buffer.length > 8192) throw new Error('Invalid live update response.')
        let boundary
        while ((boundary = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          for (const line of frame.split('\n')) {
            if (!line.startsWith('data: ')) continue
            const topic = line.slice(6)
            if (TOPICS.has(topic)) publishLiveRefresh(topic)
          }
        }
      }
      if (stopped || (current.signal.aborted && !stalled)) return
      if (stalled) throw new Error('Live update connection timed out.')
      if (Date.now() - started < 40000) throw new Error('Live update connection ended unexpectedly.')
      delay = 5000
      setLiveRefreshConnected(false)
      needsRecovery = true
      retry = setTimeout(connect, 100)
    } catch (error) {
      if (stopped || (current.signal.aborted && !stalled)) return
      console.error('Live updates unavailable:', error.message)
      setLiveRefreshConnected(false)
      needsRecovery = true
      onStatus('disconnected')
      retry = setTimeout(connect, delay)
      delay = Math.min(delay * 2, 30000)
    } finally {
      clearTimeout(watchdog)
    }
  }

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      disconnect()
      connect()
    } else {
      disconnect()
      needsRecovery = true
      onStatus('hidden')
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  connect()
  return () => {
    stopped = true
    disconnect()
    document.removeEventListener('visibilitychange', onVisibilityChange)
  }
}
