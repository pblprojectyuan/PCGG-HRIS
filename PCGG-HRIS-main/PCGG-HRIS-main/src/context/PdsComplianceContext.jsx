import { createContext, useContext, useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from './AuthContext'
import { apiGet, PDS_COMPLIANCE_CHANGED } from '../utils/api'
import { isPdsComplianceResponse } from '../modules/compliance-records/document-rules'

const PdsComplianceContext = createContext(null)

export function PdsComplianceProvider({ children }) {
  const { user } = useAuth()
  const { pathname, search } = useLocation()
  const account = user?.email_verified === false ? null : user?.emp_id
  const shouldLoad = Boolean(account && pathname === '/dashboard' && user?.role === 'Regular Employee')
  const [version, setVersion] = useState(0)
  const [state, setState] = useState({ account: null, status: 'loading', data: null })
  const reload = () => setVersion(value => value + 1)

  useEffect(() => {
    const refresh = () => setVersion(value => value + 1)
    window.addEventListener('focus', refresh)
    window.addEventListener(PDS_COMPLIANCE_CHANGED, refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener(PDS_COMPLIANCE_CHANGED, refresh)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setState({ account: shouldLoad ? account : null, status: shouldLoad ? 'loading' : 'idle', data: null })
    if (!shouldLoad) return () => { cancelled = true }
    apiGet('/documents/compliance').then(data => {
      if (!isPdsComplianceResponse(data) || data.emp_id !== account) {
        throw new Error('Unexpected PDS compliance response.')
      }
      if (!cancelled) setState({ account, status: 'ready', data })
    }).catch(error => {
      console.error('PDS dashboard reminder load failed:', error)
      if (!cancelled) setState({ account, status: 'error', data: null, error: error.message })
    })
    return () => { cancelled = true }
  }, [account, pathname, search, user?.role, version])

  useEffect(() => {
    if (state.account !== account || state.data?.status !== 'pending') return undefined
    const delay = Math.max(0, new Date(state.data.due_at).getTime() - new Date(state.data.server_now).getTime()) + 100
    const timer = setTimeout(() => setVersion(value => value + 1), Math.min(delay, 2147483647))
    return () => clearTimeout(timer)
  }, [account, state])

  return <PdsComplianceContext.Provider value={{
    ...(shouldLoad
      ? state.account === account ? state : { status: 'loading', data: null }
      : { account: null, status: 'idle', data: null }),
    reload, version,
  }}>{children}</PdsComplianceContext.Provider>
}

export const usePdsCompliance = () => useContext(PdsComplianceContext)
