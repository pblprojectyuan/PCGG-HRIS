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
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const send = async () => {
    setBusy(true); setError(''); setMessage('')
    try {
      const result = await apiPost('/auth/password-change-code', { current_password: current })
      setSent(true)
      setMessage(result.message)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const submit = async event => {
    event.preventDefault()
    if (password !== confirm) { setError('Passwords do not match.'); return }
    setBusy(true); setError('')
    try {
      await apiPost('/auth/change-password', { current_password: current, new_password: password, code })
      logout()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} style={{ maxWidth: 420 }}>
      {message && <p className="alert alert-success">{message}</p>}
      {error && <p role="alert" className="alert alert-danger">{error}</p>}
      <div className="form-group">
        <label htmlFor="password-current">Current password</label>
        <input id="password-current" type="password" autoComplete="current-password" value={current} onChange={e => { setCurrent(e.target.value); setSent(false) }} required />
      </div>
      <button type="button" className="btn btn-secondary" disabled={busy || !current} onClick={send}>Send verification code</button>
      {sent && <>
        <div className="form-group"><label htmlFor="password-code">Email verification code</label>
          <input id="password-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required /></div>
        <div className="form-group"><label htmlFor="password-new">New password</label>
          <input id="password-new" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} minLength={8} required /></div>
        <div className="form-group"><label htmlFor="password-confirm">Confirm new password</label>
          <input id="password-confirm" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} minLength={8} required /></div>
        <button type="submit" className="btn btn-primary" disabled={busy || code.length !== 6}>Change password</button>
      </>}
    </form>
  )
}
