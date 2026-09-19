import { useState, useEffect } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { apiPost, getToken } from '../utils/api'

export default function VerifyEmail() {
  const { user, logout, refreshUser, resendVerification } = useAuth()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [token, setToken] = useState(searchParams.get('token') || '')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const urlToken = searchParams.get('token')
    if (urlToken) handleVerify(urlToken)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleVerify = async (verifyToken) => {
    setLoading(true)
    setError('')
    setMessage('')
    try {
      await apiPost('/auth/verify-email', { token: verifyToken || token })
      if (getToken()) {
        await refreshUser()
        setMessage('Email verified! Redirecting to dashboard…')
        setTimeout(() => navigate('/dashboard'), 1500)
      } else {
        setMessage('Email verified! Sign in to continue.')
        setTimeout(() => navigate('/login', { state: { verified: true } }), 1500)
      }
    } catch (err) {
      setError(err.message || 'Verification failed.')
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async () => {
    setLoading(true)
    setError('')
    try {
      const result = await resendVerification()
      setMessage(result.message || 'Verification email sent.')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'linear-gradient(180deg, #0A1F33 0%, #0F2F4F 100%)', padding: 24,
    }}>
      <div className="card" style={{ maxWidth: 440, width: '100%', padding: 32, background: '#fff', borderRadius: 12 }}>
        <h2 style={{ marginTop: 0 }}>Verify your email</h2>
        <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>
          {user?.email ? (
            <>We sent a verification link to <strong>{user.email}</strong>. Check your inbox or paste the token below.</>
          ) : (
            'Enter the verification token from your email.'
          )}
        </p>

        {message && <div style={{ background: 'var(--success-bg)', color: 'var(--success)', padding: 12, borderRadius: 8, marginBottom: 16 }}>{message}</div>}
        {error && <div style={{ background: 'var(--danger-bg)', color: 'var(--danger)', padding: 12, borderRadius: 8, marginBottom: 16 }}>{error}</div>}

        <div className="form-group">
          <label>Verification token</label>
          <input
            value={token}
            onChange={e => setToken(e.target.value)}
            placeholder="Paste token from email"
            style={{ width: '100%' }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
          <button type="button" className="btn btn-primary" disabled={loading || !token} onClick={() => handleVerify()}>
            {loading ? 'Verifying…' : 'Verify email'}
          </button>
          <button type="button" className="btn btn-secondary" disabled={loading} onClick={handleResend}>
            Resend verification email
          </button>
          <button type="button" className="btn btn-secondary" onClick={logout}>Sign out</button>
          <Link to="/dashboard" style={{ fontSize: 13, textAlign: 'center', marginTop: 8 }}>Back to dashboard</Link>
        </div>
      </div>
    </div>
  )
}
