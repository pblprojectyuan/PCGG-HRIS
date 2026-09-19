import { createContext, useContext, useState, useEffect } from 'react'
import { apiPost, apiGet, setToken, clearToken, getToken } from '../utils/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const restoreSession = async () => {
      const token = getToken()
      if (token) {
        try {
          const userData = await apiGet('/auth/me')
          setUser(userData)
          sessionStorage.setItem('hris_user', JSON.stringify(userData))
        } catch {
          clearToken()
          sessionStorage.removeItem('hris_user')
        }
      }
      setLoading(false)
    }
    restoreSession()
  }, [])

  const applySession = (data) => {
    setToken(data.token)
    setUser(data.user)
    sessionStorage.setItem('hris_user', JSON.stringify(data.user))
  }

  const login = async (empId, password) => {
    try {
      const data = await apiPost('/auth/login', { emp_id: empId, password })

      if (data.mfaRequired && data.mfaToken) {
        return {
          success: true,
          mfaRequired: true,
          mfaToken: data.mfaToken,
        }
      }

      if (data.success && data.token) {
        applySession(data)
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

  const completeMfaLogin = async (mfaToken, code) => {
    try {
      const data = await apiPost('/auth/login/mfa-verify', { mfaToken, code })
      if (data.success && data.token) {
        applySession(data)
        return {
          success: true,
          emailVerificationRequired: Boolean(data.emailVerificationRequired),
        }
      }
      return { success: false, error: data.error || 'MFA verification failed.' }
    } catch (err) {
      return { success: false, error: err.message || 'MFA verification failed.' }
    }
  }

  const refreshUser = async () => {
    const userData = await apiGet('/auth/me')
    setUser(userData)
    sessionStorage.setItem('hris_user', JSON.stringify(userData))
    return userData
  }

  const resendVerification = async () => {
    return apiPost('/auth/resend-verification', {})
  }

  const logout = () => {
    setUser(null)
    clearToken()
    sessionStorage.removeItem('hris_user')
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
        <p style={{ margin: 0, fontSize: 14 }}>Loading session…</p>
        <style>{`@keyframes hris-spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    )
  }

  return (
    <AuthContext.Provider value={{
      user,
      login,
      completeMfaLogin,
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
