import { useEffect, useRef, useState } from 'react'
import { useNavigate, Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { prefersReducedMotion } from '../motion/tokens'
import InteractiveFlag from './login/InteractiveFlag'
import './Login.css'

const IconUser = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>
)

const IconLock = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
)

const IconEye = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

const IconEyeOff = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </svg>
)

export const QUOTES = [
  'Promoting good governance, accountability, and the restoration of public trust through excellence in human resource management.',
  'Upholding accountability, learning from the past, safeguarding the future.',
  'Achieving results through transparency and accountability: towards a more productive Bagong Pilipinas.',
]
export const QUOTE_MS = 7000

// ── Philippine time ──────────────────────────────────────────────────────────
function manilaNow(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila', hour: 'numeric', hourCycle: 'h23',
  }).formatToParts(date).map(part => [part.type, part.value]))
  return {
    hour: Number(parts.hour),
    date: new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date),
    time: new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }).format(date),
  }
}

export function greetingFor(hour) {
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function useManilaClock() {
  const [now, setNow] = useState(() => manilaNow())
  useEffect(() => {
    const timer = setInterval(() => setNow(manilaNow()), 15000)
    return () => clearInterval(timer)
  }, [])
  return now
}

// ── The photograph, with the flag as cloth you can grab ───────────────────────
// The canvas draws the flag over a copy of the photo with the flag removed
// (building-flagless.jpg), so dragging never uncovers a frozen flag. If the canvas is not
// available, the original photo (with its flag) is shown instead.
function canvasSupported() {
  try {
    return typeof document !== 'undefined' && Boolean(document.createElement('canvas').getContext?.('2d'))
  } catch {
    return false
  }
}

function FlagScene({ paused, reducedMotion }) {
  // Decided before the first render, so only one of the two photos is ever downloaded.
  const [interactive, setInteractive] = useState(canvasSupported)
  return (
    <div className="login-scene" role="img" aria-label="The Philippine flag flying in front of the PCGG building" data-testid="login-scene">
      <div className="login-scene__drift">
        {interactive
          ? <img className="login-scene__photo" src="/building-flagless.jpg" alt="" data-testid="login-flagless" />
          : <img className="login-scene__photo" src="/building.jpg" alt="" data-testid="login-photo" />}
        {interactive && <InteractiveFlag paused={paused} reducedMotion={reducedMotion} onSupport={setInteractive} />}
      </div>
    </div>
  )
}

// ── Quotes in the top right: they rotate on their own and rise in word by word ─
function QuoteRotator({ paused }) {
  const [index, setIndex] = useState(0)
  const [leaving, setLeaving] = useState(null)
  const [held, setHeld] = useState(false)
  const running = !paused && !held

  const show = next => {
    if (next === index) return
    setLeaving(index)
    setIndex(next)
  }

  useEffect(() => {
    if (!running) return undefined
    const timer = setTimeout(() => show((index + 1) % QUOTES.length), QUOTE_MS)
    return () => clearTimeout(timer)
  }, [index, running])

  useEffect(() => {
    if (leaving === null) return undefined
    const timer = setTimeout(() => setLeaving(null), 600)
    return () => clearTimeout(timer)
  }, [leaving])

  return (
    <section
      className={`login-quote${running ? '' : ' is-held'}`}
      aria-roledescription="carousel"
      aria-label="PCGG commitments"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false) }}
    >
      <div className="login-quote__stage">
        {leaving !== null && (
          <blockquote className="login-quote__text is-leaving" aria-hidden="true">
            &ldquo;{QUOTES[leaving]}&rdquo;
          </blockquote>
        )}
        <blockquote key={index} className="login-quote__text is-entering" aria-live="off">
          <span className="sr-only-login">{`Quote ${index + 1} of ${QUOTES.length}: `}</span>
          &ldquo;{QUOTES[index].split(' ').map((word, position, words) => (
            <span key={position} className="login-quote__word" style={{ '--i': position }}>
              {position < words.length - 1 ? `${word} ` : word}
            </span>
          ))}&rdquo;
        </blockquote>
      </div>
      <div className="login-quote__dots">
        {QUOTES.map((_, position) => (
          <button
            key={position}
            type="button"
            className={`login-quote__dot${position === index ? ' is-active' : ''}`}
            aria-label={`Show quote ${position + 1} of ${QUOTES.length}`}
            aria-current={position === index ? 'true' : undefined}
            onClick={() => show(position)}
          >
            {position === index && <span key={`${index}-${running}`} className="login-quote__progress" style={{ '--quote-ms': `${QUOTE_MS}ms` }} />}
          </button>
        ))}
      </div>
    </section>
  )
}

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const clock = useManilaClock()
  const submitButton = useRef(null)
  const [reducedMotion] = useState(() => prefersReducedMotion())
  const [paused, setPaused] = useState(() => prefersReducedMotion())
  const [empId, setEmpId] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [errorKey, setErrorKey] = useState(0)
  const [successMessage, setSuccessMessage] = useState('')
  const [loading, setLoading] = useState(false)

  // The app reserves a scrollbar gutter on every page; this page never scrolls as a whole
  // (the form column scrolls by itself), so the gutter would only show as an empty strip.
  useEffect(() => {
    const root = document.documentElement
    const previous = root.style.scrollbarGutter
    root.style.scrollbarGutter = 'auto'
    return () => { root.style.scrollbarGutter = previous }
  }, [])

  useEffect(() => {
    if (location.state?.verified) {
      setSuccessMessage('Email verified. You can sign in now.')
      setError('')
    } else if (location.state?.emailChanged) {
      setSuccessMessage(location.state.verificationWarning || 'Your email changed. Check your new address for a verification link.')
      setError('')
    }
  }, [location.state])

  const handleSubmit = async event => {
    event.preventDefault()
    if (!empId.trim() || !password) {
      setError('Enter your Employee ID and password.')
      setErrorKey(key => key + 1)
      return
    }
    setLoading(true)
    setError('')
    const rect = submitButton.current?.getBoundingClientRect()
    const origin = rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : undefined
    const result = await login(empId.trim(), password, { origin })
    if (result.success) {
      navigate(result.emailVerificationRequired ? '/verify-email' : '/dashboard',
        result.emailVerificationRequired ? { state: { sendOnArrival: true } } : undefined)
    } else {
      setError(result.error || 'Invalid Employee ID or password.')
      setErrorKey(key => key + 1)
      setLoading(false)
    }
  }

  return (
    <div className={`login-page login-v2${paused ? ' is-paused' : ''}`}>
      <div className="login-panel">
        <div className="login-panel__inner">
          <header className="login-brand login-rise" style={{ '--d': 0 }}>
            <span className="login-brand__seal">
              <img src="/pcgg-logo.png" alt="PCGG seal" />
            </span>
            <h1>PCGG HRIS</h1>
            <p>Presidential Commission on Good Government<br />Human Resources Information System</p>
            <span className="login-brand__rule" aria-hidden="true" />
          </header>

          <div className="login-welcome login-rise" style={{ '--d': 1 }}>
            <h2>{greetingFor(clock.hour)}</h2>
            <p className="login-clock">
              <span>{clock.date}</span>
              <span className="login-clock__time" aria-label={`Philippine time ${clock.time}`}>
                <span className="login-clock__pulse" aria-hidden="true" /> {clock.time} PHT
              </span>
            </p>
            <p className="login-welcome__lead">Sign in to continue to your dashboard.</p>
          </div>

          {successMessage && <div className="login-message is-success login-rise" role="status" style={{ '--d': 2 }}>{successMessage}</div>}
          {error && <div key={errorKey} className="login-message is-error" role="alert" id="login-error">{error}</div>}

          <form className="login-form" onSubmit={handleSubmit} noValidate aria-describedby={error ? 'login-error' : undefined}>
            <div className="login-field login-rise" style={{ '--d': 2 }}>
              <label htmlFor="login-emp-id">Employee ID</label>
              <div className="login-field__control">
                <span className="login-field__icon"><IconUser /></span>
                <input
                  id="login-emp-id"
                  type="text"
                  placeholder="Enter your Employee ID"
                  value={empId}
                  onChange={event => setEmpId(event.target.value)}
                  autoComplete="username"
                  required
                  aria-invalid={error ? 'true' : undefined}
                  className="login-input"
                />
              </div>
            </div>

            <div className="login-field login-rise" style={{ '--d': 3 }}>
              <label htmlFor="login-password">Password</label>
              <div className="login-field__control">
                <span className="login-field__icon"><IconLock /></span>
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                  aria-invalid={error ? 'true' : undefined}
                  className="login-input has-toggle"
                />
                <button
                  type="button"
                  className="login-field__toggle"
                  onClick={() => setShowPassword(value => !value)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <IconEyeOff /> : <IconEye />}
                </button>
              </div>
              <div className="login-field__aside">
                <Link to="/password-reset">Forgot password?</Link>
              </div>
            </div>

            <button ref={submitButton} type="submit" disabled={loading} className="login-submit-btn login-rise" style={{ '--d': 4 }} aria-busy={loading}>
              {loading && <span className="login-submit-btn__spinner" aria-hidden="true" />}
              <span>{loading ? 'Signing in…' : 'Sign in'}</span>
            </button>
          </form>

          <footer className="login-footer">© 2026 PCGG · Human Resources Information System</footer>
        </div>
      </div>

      <div className="login-art">
        <FlagScene reducedMotion={reducedMotion} paused={paused} />
        <div className="login-art__shade" aria-hidden="true" />
        <QuoteRotator paused={paused} />
        <div className="login-art__footer">
          <span>Secure Government HR Platform</span>
          <button
            type="button"
            className="login-motion-toggle"
            onClick={() => setPaused(value => !value)}
            aria-pressed={paused}
          >
            {paused ? 'Play animations' : 'Pause animations'}
          </button>
        </div>
      </div>
    </div>
  )
}
