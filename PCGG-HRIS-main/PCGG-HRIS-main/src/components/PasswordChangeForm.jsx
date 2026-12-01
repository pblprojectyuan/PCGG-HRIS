import { useState } from 'react'
import { apiPost } from '../utils/api'
import { useAuth } from '../context/AuthContext'

export default function PasswordChangeForm() {
  const { logout } = useAuth()
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [verificationToken, setVerificationToken] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const send = async () => {
    setVerificationToken(''); setCode(''); setPassword(''); setConfirm(''); setSent(false)
    setBusy(true); setError(''); setMessage('')
    try {
      const result = await apiPost('/auth/password-change-code', { current_password: current })
      setSent(true)
      setMessage(result.message)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const verify = async () => {
    setBusy(true); setError(''); setMessage('')
    try {
      const result = await apiPost('/auth/verify-password-change-code', { current_password: current, code })
      if (!/^[0-9a-f]{64}$/.test(result.verification_token || '')) throw new Error('Email verification could not be confirmed. Please try again.')
      setVerificationToken(result.verification_token)
      setMessage(result.message)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const submit = async event => {
    event.preventDefault()
    if (!verificationToken) { setError('Verify the code sent to your email before changing your password.'); return }
    if (password !== confirm) { setError('Passwords do not match.'); return }
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) { setError('Password must be at least 8 characters and at most 72 UTF-8 bytes.'); return }
    if (password === current) { setError('New password must be different from your current password.'); return }
    setBusy(true); setError('')
    try {
      await apiPost('/auth/change-password', { current_password: current, new_password: password, confirm_password: confirm, verification_token: verificationToken })
      logout()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} style={{ maxWidth: 420 }}>
      <p>Verify a code sent to your registered email before setting a new password. Codes expire after 15 minutes.</p>
      {message && <p role="status" className="alert alert-success">{message}</p>}
      {error && <p role="alert" className="alert alert-danger">{error}</p>}
      <div className="form-group">
        <label htmlFor="password-current">Current password</label>
        <input id="password-current" type={showPasswords ? 'text' : 'password'} autoComplete="current-password" value={current} disabled={busy} onChange={e => { setCurrent(e.target.value); setSent(false); setVerificationToken(''); setCode(''); setPassword(''); setConfirm(''); setMessage(''); setError('') }} required />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        <button type="button" className="btn btn-secondary" aria-pressed={showPasswords} onClick={() => setShowPasswords(value => !value)}>{showPasswords ? 'Hide passwords' : 'Show passwords'}</button>
        <button type="button" className="btn btn-secondary" disabled={busy || !current} onClick={send}>{sent ? 'Resend verification code' : 'Send verification code'}</button>
      </div>
      {sent && !verificationToken && <>
        <div className="form-group"><label htmlFor="password-code">Email verification code</label>
          <input id="password-code" inputMode="numeric" autoComplete="one-time-code" value={code} disabled={busy} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required /></div>
        <button type="button" className="btn btn-primary" disabled={busy || code.length !== 6} onClick={verify}>Verify email code</button>
      </>}
      {verificationToken && <>
        <div className="form-group"><label htmlFor="password-new">New password</label>
          <input id="password-new" type={showPasswords ? 'text' : 'password'} autoComplete="new-password" value={password} disabled={busy} onChange={e => setPassword(e.target.value)} minLength={8} required />
          <small>Use at least 8 characters, up to 72 UTF-8 bytes, and a password different from your current one.</small></div>
        <div className="form-group"><label htmlFor="password-confirm">Confirm new password</label>
          <input id="password-confirm" type={showPasswords ? 'text' : 'password'} autoComplete="new-password" value={confirm} disabled={busy} onChange={e => setConfirm(e.target.value)} aria-invalid={Boolean(confirm && password !== confirm)} aria-describedby={confirm && password !== confirm ? 'password-mismatch' : undefined} minLength={8} required />
          {confirm && password !== confirm && <small id="password-mismatch" role="alert">Passwords do not match.</small>}</div>
        <button type="submit" className="btn btn-primary" disabled={busy}>Change password</button>
      </>}
    </form>
  )
}
