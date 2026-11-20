import { useState, useEffect } from 'react'
import { useNavigate, Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

const IconUser = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
    <circle cx="12" cy="7" r="4"/>
  </svg>
)

const IconLock = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
    <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
  </svg>
)

const IconEye = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
    <circle cx="12" cy="12" r="3"/>
  </svg>
)

const IconEyeOff = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
    <line x1="1" y1="1" x2="23" y2="23"/>
  </svg>
)

const quotes = [
  'Promoting good governance, accountability, and the restoration of public trust through excellence in human resource management.',
  'UPHOLDING ACCOUNTABILITY, LEARNING FROM THE PAST, SAFEGUARDING THE FUTURE.',
  'Achieving Results through Transparency and Accountability: Towards a More Productive Bagong Pilipinas',
]

const labelStyle = {
  color: '#E2E8F0',
  fontSize: 13,
  fontWeight: 600,
  display: 'block',
  marginBottom: 8,
}

const inputBase = {
  width: '100%',
  padding: '12px 14px 12px 44px',
  background: 'rgba(15, 47, 79, 0.85)',
  border: '1px solid rgba(148, 163, 184, 0.22)',
  borderRadius: 10,
  color: '#FFFFFF',
  fontSize: 14,
  outline: 'none',
  boxSizing: 'border-box',
  transition: 'border-color 0.2s, box-shadow 0.2s',
  fontFamily: 'inherit',
}

export default function Login() {
  const { login, completeMfaLogin } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [empId, setEmpId] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [currentQuoteIndex, setCurrentQuoteIndex] = useState(0)
  const [mfaToken, setMfaToken] = useState(null)
  const [mfaCode, setMfaCode] = useState('')

  useEffect(() => {
    if (location.state?.verified) {
      setSuccessMessage('Email verified. You can sign in now.')
      setError('')
    } else if (location.state?.emailChanged) {
      setSuccessMessage('Your email changed. Sign in and request a verification email for the new address.')
      setError('')
    }
  }, [location.state])

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentQuoteIndex((prev) => (prev + 1) % quotes.length)
    }, 6000)
    return () => clearInterval(interval)
  }, [])

  const afterLogin = (result) => {
    if (result.emailVerificationRequired) {
      navigate('/verify-email')
    } else {
      navigate('/dashboard')
    }
    setLoading(false)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    const result = await login(empId.trim(), password)
    if (result.mfaRequired) {
      setMfaToken(result.mfaToken)
      setLoading(false)
      return
    }
    if (result.success) {
      afterLogin(result)
    } else {
      setError(result.error || 'Invalid Employee ID or password.')
      setLoading(false)
    }
  }

  const handleMfaSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    const result = await completeMfaLogin(mfaToken, mfaCode)
    if (result.success) {
      afterLogin(result)
    } else {
      setError(result.error || 'Invalid authenticator code.')
      setLoading(false)
    }
  }

  return (
    <div className="login-page" style={{
      display: 'flex',
      alignItems: 'stretch',
      padding: 0,
      fontFamily: 'var(--font-family)',
      background: '#0A1F33',
    }}>

      {/* Left — login column (reference layout) */}
      <div className="login-panel" style={{
        background: 'linear-gradient(to right, #0A1F33 0%, #0F2F4F 100%)',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        overflowY: 'auto',
      }}>
        <div style={{ width: '100%', maxWidth: 400, flex: 1, display: 'flex', flexDirection: 'column' }}>

          {/* Brand */}
          <header style={{ marginBottom: 20 }}>
            <img
              src="/pcgg-logo.png"
              alt="PCGG Logo"
              style={{
                height: 80,
                width: 80,
                borderRadius: '50%',
                marginBottom: 16,
                border: '2px solid rgba(217, 177, 46, 0.4)',
                display: 'block',
                objectFit: 'cover',
              }}
            />
            <h1 style={{
              color: '#FFFFFF',
              fontSize: 28,
              fontWeight: 800,
              margin: '0 0 6px',
              letterSpacing: '-0.02em',
            }}>
              PCGG HRIS
            </h1>
            <p style={{ color: '#94A3B8', fontSize: 12.5, margin: 0, lineHeight: 1.55 }}>
              Presidential Commission on Good Government
              <br />
              Human Resources Information System
            </p>
            <div style={{ width: 48, height: 3, background: '#D9B12E', borderRadius: 2, marginTop: 14 }} />
          </header>

          {/* Welcome */}
          <div style={{ marginBottom: 20 }}>
            <h2 style={{ color: '#FFFFFF', fontSize: 24, fontWeight: 700, margin: '0 0 6px' }}>
              Welcome back,
            </h2>
            <p style={{ color: '#94A3B8', fontSize: 13, margin: 0, lineHeight: 1.5 }}>
              Please sign in to continue to your dashboard
            </p>
          </div>

          {successMessage && (
            <div style={{
              background: 'rgba(34, 197, 94, 0.12)',
              border: '1px solid rgba(34, 197, 94, 0.35)',
              borderRadius: 10,
              padding: '10px 14px',
              color: '#86EFAC',
              fontSize: 13,
              marginBottom: 14,
            }}>
              {successMessage}
            </div>
          )}

          {error && (
            <div style={{
              background: 'rgba(220, 38, 38, 0.12)',
              border: '1px solid rgba(220, 38, 38, 0.35)',
              borderRadius: 10,
              padding: '10px 14px',
              color: '#FCA5A5',
              fontSize: 13,
              marginBottom: 14,
            }}>
              {error}
            </div>
          )}

          {mfaToken ? (
            <form onSubmit={handleMfaSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ color: '#94A3B8', fontSize: 13, margin: 0 }}>
                Enter the 6-digit code from your authenticator app.
              </p>
              <div>
                <label style={labelStyle}>Authenticator code</label>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="000000"
                  value={mfaCode}
                  onChange={e => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                  maxLength={6}
                  className="login-input"
                  style={{ ...inputBase, paddingLeft: 14, letterSpacing: '0.2em' }}
                />
              </div>
              <button type="submit" disabled={loading || mfaCode.length !== 6} className="login-submit-btn" style={{
                width: '100%',
                padding: '13px',
                background: '#D9B12E',
                border: 'none',
                borderRadius: 10,
                color: '#0A1F33',
                fontWeight: 700,
                fontSize: 15,
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}>
                {loading ? 'Verifying…' : 'Verify code'}
              </button>
              <button
                type="button"
                onClick={() => { setMfaToken(null); setMfaCode(''); setError('') }}
                style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', fontSize: 13, textAlign: 'left', padding: 0 }}
              >
                ← Back to login
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <label style={labelStyle}>Employee ID</label>
                <div style={{ position: 'relative' }}>
                  <span style={{
                    position: 'absolute',
                    left: 14,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: '#64748B',
                    display: 'flex',
                    alignItems: 'center',
                  }}>
                    <IconUser />
                  </span>
                  <input
                    type="text"
                    placeholder="Enter your ID"
                    value={empId}
                    onChange={e => setEmpId(e.target.value)}
                    required
                    className="login-input"
                    style={inputBase}
                    onFocus={e => {
                      e.target.style.borderColor = '#D9B12E'
                      e.target.style.boxShadow = '0 0 0 3px rgba(217, 177, 46, 0.15)'
                    }}
                    onBlur={e => {
                      e.target.style.borderColor = 'rgba(148, 163, 184, 0.22)'
                      e.target.style.boxShadow = 'none'
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Password</label>
                <div style={{ position: 'relative' }}>
                  <span style={{
                    position: 'absolute',
                    left: 14,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: '#64748B',
                    display: 'flex',
                    alignItems: 'center',
                  }}>
                    <IconLock />
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="••••••••"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    required
                    className="login-input"
                    style={{ ...inputBase, paddingRight: 48 }}
                    onFocus={e => {
                      e.target.style.borderColor = '#D9B12E'
                      e.target.style.boxShadow = '0 0 0 3px rgba(217, 177, 46, 0.15)'
                    }}
                    onBlur={e => {
                      e.target.style.borderColor = 'rgba(148, 163, 184, 0.22)'
                      e.target.style.boxShadow = 'none'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    style={{
                      position: 'absolute',
                      right: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: '#64748B',
                      display: 'flex',
                      alignItems: 'center',
                      padding: 4,
                    }}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <IconEyeOff /> : <IconEye />}
                  </button>
                </div>
                <div style={{ textAlign: 'right', marginTop: 8 }}>
                  <Link to="/password-reset" style={{ color: '#94A3B8', fontSize: 13, textDecoration: 'none' }}>
                    Forgot Password?
                  </Link>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="login-submit-btn"
                style={{
                  width: '100%',
                  padding: '13px',
                  background: loading ? '#b8941f' : '#D9B12E',
                  border: 'none',
                  borderRadius: 10,
                  color: '#0A1F33',
                  fontSize: 15,
                  fontWeight: 700,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  transition: 'background 0.15s',
                  fontFamily: 'inherit',
                  marginTop: 4,
                }}
                onMouseEnter={e => { if (!loading) e.target.style.background = '#e8c040' }}
                onMouseLeave={e => { if (!loading) e.target.style.background = '#D9B12E' }}
              >
                {loading ? 'Signing in...' : 'Sign in'}
              </button>
            </form>
          )}

          <p style={{
            color: 'rgba(148, 163, 184, 0.45)',
            fontSize: 11,
            textAlign: 'center',
            marginTop: 'auto',
            paddingTop: 32,
          }}>
            © 2026 PCGG · Human Resources Information System
          </p>
        </div>
      </div>

      {/* Right — building */}
      <div className="login-art" style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <img
          src="/building.jpg"
          alt="PCGG Building"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center',
          }}
        />
        <div style={{
          position: 'absolute',
          inset: 0,
          background: 'linear-gradient(to right, #0A1F33 0%, rgba(10, 31, 51, 0.4) 8%, transparent 14%)',
          pointerEvents: 'none',
        }} />
        <div style={{ position: 'absolute', top: 36, right: 36, maxWidth: 300, textAlign: 'right' }}>
          <p style={{
            color: 'rgb(15, 47, 79)',
            fontSize: 14.5,
            fontStyle: 'italic',
            lineHeight: 1.75,
            margin: 0,
            fontWeight: 500,
            textShadow: '0 1px 3px rgba(255,255,255,0.6)',
          }}>
            &ldquo;{quotes[currentQuoteIndex]}&rdquo;
          </p>
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 14 }}>
            {quotes.map((_, index) => (
              <button
                key={index}
                type="button"
                onClick={() => setCurrentQuoteIndex(index)}
                aria-label={`Quote ${index + 1}`}
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  border: 'none',
                  padding: 0,
                  background: index === currentQuoteIndex ? '#D9B12E' : 'rgba(10, 31, 51, 0.35)',
                  cursor: 'pointer',
                }}
              />
            ))}
          </div>
        </div>
        <div style={{ position: 'absolute', bottom: 28, left: 36 }}>
          <p style={{
            color: 'rgba(255, 255, 255, 0.7)',
            fontSize: 11.5,
            margin: 0,
            letterSpacing: '0.05em',
            textShadow: '0 1px 2px rgba(255,255,255,0.4)',
          }}>
            Secure Government HR Platform
          </p>
        </div>
      </div>
    </div>
  )
}
