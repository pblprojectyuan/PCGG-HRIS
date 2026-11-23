import { useEffect, useState } from 'react'
import { RECONNECTED_EVENT } from '../utils/live-refresh-events'

export default function useReconnectVersion() {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const refresh = () => setVersion(current => current + 1)
    window.addEventListener(RECONNECTED_EVENT, refresh)
    return () => window.removeEventListener(RECONNECTED_EVENT, refresh)
  }, [])
  return version
}
