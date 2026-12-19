import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { apiPost, hasSession } from '../utils/api'
import './VerifyEmail.css'

export default function VerifyEmail() {
  const { user, logout, refreshUser, resendVerification } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const started = useRef(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState('')

  useEffect(() => {
    if (started.current) return
    started.current = true
    const query = new URLSearchParams(location.search)
    const fragment = new URLSearchParams(location.hash.slice(1))
    const token = fragment.get('token') || query.get('token')

    if (token) {
      query.delete('token')
      fragment.delete('token')
      const search = query.toString()
      const hash = fragment.toString()
      navigate({ pathname: location.pathname, search: search ? `?${search}` : '', hash: hash ? `#${hash}` : '' }, { replace: true, state: null })
      setLoading('verify')
      apiPost('/auth/verify-email', { token }).then(async () => {
        if (hasSession()) {
          try {
            await refreshUser()
            navigate('/dashboard', { replace: true })
            return
          } catch (refreshError) {
            console.error('Could not refresh the verified session:', refreshError)
            await logout()
          }
        }
        navigate('/login', { replace: true, state: { verified: true } })
      }).catch(err => {
        setError(err.message || 'Verification failed. Please request a new email.')
        setLoading('')
      })
    } else if (location.state?.sendOnArrival && user) {
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state: null })
      setLoading('send')
      resendVerification({ reuse_existing: true }).then(result => {
        setMessage(result.message || 'Verification email sent.')
      }).catch(err => {
        setError(err.message || 'Could not send the verification email. Please try again.')
      }).finally(() => setLoading(''))
    }
  }, [location, navigate, user, logout, refreshUser, resendVerification])

  const handleResend = async () => {
    setLoading('send')
    setError('')
    setMessage('')
    try {
      const result = await resendVerification()
      setMessage(result.message || 'Verification email sent.')
    } catch (err) {
      setError(err.message || 'Could not send the verification email. Please try again.')
    } finally {
      setLoading('')
    }
  }

  return (
    <main className="verify-page">
      <section className="verify-card" aria-labelledby="verify-heading">
        <div className="verify-icon" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="m3 7 9 6 9-6" />
          </svg>
        </div>
        <span className="verify-eyebrow">PCGG HRIS &middot; ACCOUNT SECURITY</span>
        <h1 id="verify-heading">{loading === 'verify' ? 'Verifying your email' : 'Check your inbox'}</h1>
        <p className="verify-description">
          {loading === 'verify' ? 'Please wait while we confirm your email address.' : user?.email
            ? <>Check <strong>{user.email}</strong> for a verification link. Open the link to continue.</>
            : 'Open the verification link in your email to confirm your address. If you need a new link, sign in first.'}
        </p>
        {loading === 'send' && <p className="verify-notice" role="status">Sending your verification email...</p>}
        {message && <p className="verify-notice verify-notice--success" role="status">{message}</p>}
        {error && <p className="verify-notice verify-notice--error" role="alert">{error}</p>}
        {user && <button type="button" className="btn btn-primary verify-action" disabled={Boolean(loading)} onClick={handleResend}>
          Resend verification email
        </button>}
        {user
          ? <button type="button" className="verify-link" disabled={Boolean(loading)} onClick={logout}>Sign out</button>
          : <Link className="verify-link" to="/login">Back to sign in</Link>}
        <p className="verify-help">The link expires 24 hours after it was first issued. Check your spam folder if it does not arrive.</p>
      </section>
    </main>
  )
}
