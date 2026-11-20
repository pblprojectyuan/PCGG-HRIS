import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiPost } from '../utils/api'

export default function PasswordReset() {
  const [step, setStep] = useState('request')
  const [empId, setEmpId] = useState('')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async event => {
    event.preventDefault()
    setError(''); setMessage('')
    if (step === 'reset' && password !== confirm) { setError('Passwords do not match.'); return }
    setBusy(true)
    try {
      const result = step === 'request'
        ? await apiPost('/auth/request-reset', { emp_id: empId.trim(), email: email.trim() })
        : await apiPost('/auth/reset-password', { emp_id: empId.trim(), code, new_password: password })
      setMessage(result.message)
      if (step === 'reset') { setPassword(''); setConfirm(''); setCode('') }
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0A1F33', padding: 20 }}>
      <div className="card" style={{ width: '100%', maxWidth: 440, padding: 32 }}>
        <h2>Password reset</h2>
        <p>{step === 'request' ? 'Submit a request for HR review. If approved, a verification code will be emailed to you.' : 'Enter the verification code emailed after HR approved your request.'}</p>
        {error && <p className="alert alert-danger" role="alert">{error}</p>}
        {message && <p className="alert alert-success">{message}</p>}
        <form onSubmit={submit}>
          <div className="form-group"><label htmlFor="reset-emp">Employee ID</label>
            <input id="reset-emp" value={empId} onChange={e => setEmpId(e.target.value)} required /></div>
          {step === 'request' ? <div className="form-group"><label htmlFor="reset-email">Email</label>
            <input id="reset-email" type="email" value={email} onChange={e => setEmail(e.target.value)} required /></div> : <>
            <div className="form-group"><label htmlFor="reset-code">Verification code</label>
              <input id="reset-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required /></div>
            <div className="form-group"><label htmlFor="reset-password">New password</label>
              <input id="reset-password" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} minLength={8} required /></div>
            <div className="form-group"><label htmlFor="reset-confirm">Confirm password</label>
              <input id="reset-confirm" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} minLength={8} required /></div>
          </>}
          <button className="btn btn-primary" type="submit" disabled={busy}>{step === 'request' ? 'Submit request' : 'Reset password'}</button>
        </form>
        <button type="button" className="btn btn-secondary" style={{ marginTop: 16 }} onClick={() => { setStep(step === 'request' ? 'reset' : 'request'); setError(''); setMessage('') }}>
          {step === 'request' ? 'I have an approved verification code' : 'Request a reset'}
        </button>
        <p><Link to="/login">Back to login</Link></p>
      </div>
    </div>
  )
}
