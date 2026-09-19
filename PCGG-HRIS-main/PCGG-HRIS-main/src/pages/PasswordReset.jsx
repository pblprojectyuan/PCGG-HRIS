import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { API_BASE } from '../utils/api'

export default function PasswordReset() {
  const [searchParams] = useSearchParams()
  const tokenFromUrl = searchParams.get('token')
  const navigate = useNavigate()

  // If a token is in the URL (came from email link), go straight to reset step
  const [step, setStep] = useState(tokenFromUrl ? 'reset' : 'request')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  // Request form
  const [empId, setEmpId] = useState('')
  const [email, setEmail] = useState('')

  // Reset form — pre-fill token from URL if present
  const [resetToken, setResetToken] = useState(tokenFromUrl || '')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const handleRequestReset = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    setLoading(true)

    try {
      const response = await fetch(`${API_BASE}/auth/request-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emp_id: empId, email })
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Failed to request password reset')
      }

      setSuccess(data.message)
      // Don't auto-advance — user needs to check their email for the link
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleResetPassword = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.')
      return
    }

    setLoading(true)

    try {
      const response = await fetch(`${API_BASE}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, new_password: newPassword })
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Failed to reset password')
      }

      setSuccess('Password reset successfully! Redirecting to login...')
      setTimeout(() => navigate('/login'), 2500)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'linear-gradient(180deg, #0A1F33 0%, #0F2F4F 100%)',
      padding: 20,
      fontFamily: "'Inter', 'Segoe UI', sans-serif",
    }}>
      <div className="card" style={{ width: '100%', maxWidth: 440, boxShadow: '0 10px 40px rgba(0,0,0,0.3)' }}>

        {/* Header */}
        <div style={{ textAlign: 'center', padding: '32px 32px 20px' }}>
          <img src="/pcgg-logo.png" alt="PCGG Logo" style={{ height: 52, marginBottom: 14, borderRadius: '50%' }} />
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 6px', color: 'var(--primary)' }}>
            {step === 'request' ? 'Reset Your Password' : 'Set New Password'}
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: 0 }}>
            {step === 'request'
              ? 'Enter your Employee ID and email. We\'ll send a reset link.'
              : tokenFromUrl
                ? 'You arrived via email link. Enter your new password below.'
                : 'Paste the reset token from your email, then enter a new password.'}
          </p>
        </div>

        <div className="card-body" style={{ paddingTop: 8 }}>
          {error && (
            <div className="alert alert-danger" style={{ marginBottom: 16, fontSize: 13 }}>
              {error}
            </div>
          )}
          {success && (
            <div className="alert alert-success" style={{ marginBottom: 16, fontSize: 13 }}>
              {success}
            </div>
          )}

          {/* ── REQUEST STEP ── */}
          {step === 'request' && (
            <form onSubmit={handleRequestReset}>
              <div className="form-group">
                <label>Employee ID</label>
                <input
                  type="text"
                  value={empId}
                  onChange={e => setEmpId(e.target.value)}
                  placeholder="e.g. PCGG-2024-001"
                  required
                  autoFocus
                />
              </div>
              <div className="form-group">
                <label>Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="your.email@pcgg.gov.ph"
                  required
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={loading}
                style={{ width: '100%', marginTop: 4 }}
              >
                {loading ? 'Sending...' : 'Send Reset Link'}
              </button>

              <div style={{ textAlign: 'center', marginTop: 14 }}>
                <Link to="/login" style={{ fontSize: 13, color: 'var(--primary)' }}>
                  ← Back to Login
                </Link>
              </div>

              {/* Fallback: already have a token */}
              <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border)', textAlign: 'center' }}>
                <button
                  type="button"
                  onClick={() => setStep('reset')}
                  style={{ fontSize: 12, color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}
                >
                  I already have a reset token
                </button>
              </div>
            </form>
          )}

          {/* ── RESET STEP ── */}
          {step === 'reset' && (
            <form onSubmit={handleResetPassword}>
              {/* Only show token field if not coming from email link */}
              {!tokenFromUrl && (
                <div className="form-group">
                  <label>Reset Token</label>
                  <textarea
                    value={resetToken}
                    onChange={e => setResetToken(e.target.value)}
                    placeholder="Paste the token from your email here"
                    rows={3}
                    required
                    style={{ fontFamily: 'monospace', fontSize: 11 }}
                  />
                  <small style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                    Check your email for the reset link, or paste the token directly.
                  </small>
                </div>
              )}

              <div className="form-group">
                <label>New Password</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  required
                  minLength={8}
                  autoFocus={!!tokenFromUrl}
                />
              </div>

              <div className="form-group">
                <label>Confirm New Password</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  required
                  minLength={8}
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={loading}
                style={{ width: '100%', marginTop: 4 }}
              >
                {loading ? 'Resetting...' : 'Reset Password'}
              </button>

              <div style={{ textAlign: 'center', marginTop: 14 }}>
                <button
                  type="button"
                  onClick={() => {
                    setStep('request')
                    setResetToken('')
                    setNewPassword('')
                    setConfirmPassword('')
                    setError('')
                    setSuccess('')
                  }}
                  style={{ fontSize: 13, color: 'var(--primary)', background: 'none', border: 'none', cursor: 'pointer' }}
                >
                  ← Request a new link
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
