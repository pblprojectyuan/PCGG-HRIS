import { createContext, useContext, useState, useEffect } from 'react'
import { apiPost, apiGet, setToken, clearToken, hasSession } from '../utils/api'
import { useSessionTransition } from '../motion/SessionTransition'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [restoreError, setRestoreError] = useState('')
  const transition = useSessionTransition()

  useEffect(() => {
    let active = true
    let finished = false
    let inFlight = false
    let retry
    let controller
    let delay = 5000
    const restoreSession = async () => {
      if (!active || finished || inFlight) return
      if (!hasSession()) {
        finished = true
        setLoading(false)
        return
      }
      inFlight = true
      controller = new AbortController()
      const timeout = window.setTimeout(() => controller.abort(), 15000)
      try {
        const userData = await apiGet('/auth/me', { signal: controller.signal })
        if (active) {
          finished = true
          setUser(userData)
          sessionStorage.setItem('hris_user', JSON.stringify(userData))
          setRestoreError('')
          setLoading(false)
        }
      } catch (error) {
        if (!active) return
        if (!hasSession()) {
          finished = true
          setLoading(false)
        } else {
          setRestoreError(`Unable to restore your session: ${error.message}. Retrying automatically.`)
          retry = window.setTimeout(restoreSession, delay)
          delay = Math.min(delay * 2, 30000)
        }
      } finally {
        window.clearTimeout(timeout)
        inFlight = false
      }
    }
    const retryNow = () => {
      if (finished || document.visibilityState !== 'visible') return
      window.clearTimeout(retry)
      restoreSession()
    }
    window.addEventListener('online', retryNow)
    document.addEventListener('visibilitychange', retryNow)
    restoreSession()
    return () => {
      active = false
      window.clearTimeout(retry)
      if (controller) controller.abort()
      window.removeEventListener('online', retryNow)
      document.removeEventListener('visibilitychange', retryNow)
    }
  }, [])

  const applySession = (data) => {
    setToken(data.token)
    setUser(data.user)
    sessionStorage.setItem('hris_user', JSON.stringify(data.user))
  }

  // options.origin: where the sign-in curtain opens from (the button that was pressed).
  const login = async (empId, password, options = {}) => {
    try {
      const data = await apiPost('/auth/login', { emp_id: empId, password })

      if (data.success && data.token) {
        // Cover the screen first, then switch the session underneath, then lift the curtain.
        const covered = transition
          ? await transition.cover('login', { name: data.user?.first_name, origin: options.origin }).catch(() => false)
          : false
        applySession(data)
        if (covered) transition.reveal()
        return {
          success: true,
          emailVerificationRequired: Boolean(data.emailVerificationRequired),
        }
      }

      return { success: false, error: data.error || 'Login failed.' }
    } catch (err) {
      return { success: false, error: err.message || 'Unable to connect to server.' }
    }
  }

  const refreshUser = async () => {
    const userData = await apiGet('/auth/me')
    setUser(userData)
    sessionStorage.setItem('hris_user', JSON.stringify(userData))
    return userData
  }

  const resendVerification = async (options = {}) => {
    return apiPost('/auth/resend-verification', options)
  }

  const clearSession = () => {
    setUser(null)
    clearToken()
    sessionStorage.removeItem('hris_user')
    // Expire the HttpOnly session cookie on the server (scripts cannot clear it).
    Promise.resolve().then(() => apiPost('/auth/logout', {}))
      .catch(() => { /* already signed out locally; the cookie expires within 8 h */ })
  }

  // Resolves once the session is cleared; with the transition mounted that happens under the
  // curtain, so callers that navigate afterwards do so while the screen is still covered.
  const logout = () => {
    if (!transition) {
      clearSession()
      return Promise.resolve()
    }
    return transition.run('logout', clearSession, { name: user?.first_name })
  }

  const hasRole = (...roles) => user && roles.includes(user.role)
  const isAdmin = () => hasRole('Super Administrator', 'HR Administrator')
  const isHR = () => hasRole('Super Administrator', 'HR Administrator')
  const isPayroll = () => hasRole('Super Administrator', 'HR Administrator', 'Payroll Officer')
  const isSupervisor = () => hasRole('Super Administrator', 'HR Administrator', 'Department Supervisor')
  const isFinance = () => hasRole('Super Administrator', 'Finance / Auditor', 'Payroll Officer')

  if (loading) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '100vh',
          gap: 12,
          color: 'var(--text-muted, #64748b)',
        }}
      >
        <div
          style={{
            width: 36,
            height: 36,
            border: '3px solid #e2e8f0',
            borderTopColor: '#0F2F4F',
            borderRadius: '50%',
            animation: 'hris-spin 0.8s linear infinite',
          }}
        />
        <p style={{ margin: 0, fontSize: 14 }} role="status">{restoreError || 'Loading session...'}</p>
        <style>{`@keyframes hris-spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    )
  }

  return (
    <AuthContext.Provider value={{
      user,
      login,
      logout,
      refreshUser,
      resendVerification,
      hasRole,
      isAdmin,
      isHR,
      isPayroll,
      isSupervisor,
      isFinance,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
