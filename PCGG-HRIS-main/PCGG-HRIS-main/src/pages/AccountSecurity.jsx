import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { apiGet, apiPost } from '../utils/api'
import PageGuide from '../components/PageGuide'
import PasswordChangeForm from '../components/PasswordChangeForm'

export default function AccountSecurity() {
  const { user, refreshUser, isHR } = useAuth()
  const [status, setStatus] = useState(null)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [manualKey, setManualKey] = useState('')
  const [setupCode, setSetupCode] = useState('')
  const [disablePassword, setDisablePassword] = useState('')
  const [disableCode, setDisableCode] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showRequests, setShowRequests] = useState(false)
  const [requests, setRequests] = useState(null)

  const loadRequests = async () => {
    setRequests(null)
    try { setRequests(await apiGet('/auth/password-reset-requests')) }
    catch (err) { setError(err.message); setShowRequests(false) }
  }
  const review = async (id, decision) => {
    setLoading(true); setError(''); setMessage('')
    try {
      const result = await apiPost(`/auth/password-reset-requests/${id}/review`, { decision })
      setMessage(result.message)
      await loadRequests()
    } catch (err) { setError(err.message) } finally { setLoading(false) }
  }

  const loadStatus = async () => {
    try {
      const data = await apiGet('/auth/mfa/status')
      setStatus(data)
    } catch (err) {
      setError(err.message)
    }
  }

  useEffect(() => { loadStatus() }, [])

  const startMfaSetup = async () => {
    setLoading(true)
    setError('')
    setMessage('')
    try {
      const data = await apiGet('/auth/mfa/setup')
      setQrDataUrl(data.qrDataUrl)
      setManualKey(data.manualEntryKey)
      setMessage('Scan the QR code with Google Authenticator or any TOTP app.')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const enableMfa = async () => {
    setLoading(true)
    setError('')
    try {
      await apiPost('/auth/mfa/enable', { code: setupCode })
      setMessage('Authenticator app enabled successfully.')
      setQrDataUrl('')
      setSetupCode('')
      await loadStatus()
      await refreshUser()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const disableMfa = async () => {
    setLoading(true)
    setError('')
    try {
      await apiPost('/auth/mfa/disable', { password: disablePassword, code: disableCode })
      setMessage('Authenticator app disabled.')
      setDisablePassword('')
      setDisableCode('')
      await loadStatus()
      await refreshUser()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <PageGuide pageId="account-security" />
      <div className="page-header">
        <div className="page-header-left">
          <h2>Account Security</h2>
          <p>Email verification and two-factor authentication (Google Authenticator)</p>
        </div>
        <Link to="/my-profile" className="btn btn-secondary">← My Profile</Link>
      </div>

      {message && <div className="alert alert-success" style={{ marginBottom: 16 }}>{message}</div>}
      {error && <div className="alert alert-danger" style={{ marginBottom: 16 }}>{error}</div>}

      {isHR() && <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-header"><h3>Password reset requests</h3></div>
        <div className="card-body">
          <button type="button" className="btn btn-secondary" onClick={() => { setShowRequests(!showRequests); if (!showRequests) loadRequests() }}>Password Reset Requests</button>
          {showRequests && (requests === null ? <p>Loading requests...</p> : requests.length ? <ul>{requests.map(request => <li key={request.id} style={{ marginTop: 12 }}>
            {request.first_name} {request.last_name} ({request.emp_id})
            {' '}<button type="button" disabled={loading} onClick={() => review(request.id, 'approve')}>Approve</button>
            {' '}<button type="button" disabled={loading} onClick={() => review(request.id, 'reject')}>Reject</button>
          </li>)}</ul> : <p>No pending requests.</p>)}
        </div>
      </div>}

      <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-header"><h3>Change password</h3></div>
        <div className="card-body"><PasswordChangeForm /></div>
      </div>

      <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-header"><h3>Email verification</h3></div>
        <div className="card-body">
          <p style={{ margin: '0 0 12px' }}>
            Status:{' '}
            <span className={`badge badge-${user?.email_verified === true ? 'success' : 'warning'}`}>
              {user?.email_verified === true ? 'Verified' : 'Not verified'}
            </span>
          </p>
          <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>Registered email: <strong>{user?.email}</strong></p>
          {user?.email_verified !== true && (
            <Link to="/verify-email" className="btn btn-primary" style={{ marginTop: 12 }}>Verify email now</Link>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header"><h3>Authenticator app (MFA)</h3></div>
        <div className="card-body">
          <p style={{ color: 'var(--text-muted)', fontSize: 14, marginTop: 0 }}>
            Use Google Authenticator or any compatible app. You will enter a 6-digit code each time you sign in.
          </p>
          <p style={{ marginBottom: 16 }}>
            Status:{' '}
            <span className={`badge badge-${status?.mfa_enabled ? 'success' : 'default'}`}>
              {status?.mfa_enabled ? 'Enabled' : 'Disabled'}
            </span>
          </p>

          {!status?.mfa_enabled && (
            <>
              {!qrDataUrl ? (
                <button type="button" className="btn btn-primary" disabled={loading} onClick={startMfaSetup}>
                  Set up authenticator app
                </button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 320 }}>
                  <img src={qrDataUrl} alt="MFA QR code" style={{ width: 220, height: 220 }} />
                  <p style={{ fontSize: 12, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                    Manual key: <code>{manualKey}</code>
                  </p>
                  <div className="form-group">
                    <label>6-digit code from app</label>
                    <input
                      value={setupCode}
                      onChange={e => setSetupCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      maxLength={6}
                    />
                  </div>
                  <button type="button" className="btn btn-primary" disabled={loading || setupCode.length !== 6} onClick={enableMfa}>
                    Confirm and enable MFA
                  </button>
                </div>
              )}
            </>
          )}

          {status?.mfa_enabled && (
            <div style={{ maxWidth: 360 }}>
              <div className="form-group">
                <label>Current password</label>
                <input type="password" value={disablePassword} onChange={e => setDisablePassword(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Authenticator code</label>
                <input
                  value={disableCode}
                  onChange={e => setDisableCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  maxLength={6}
                />
              </div>
              <button type="button" className="btn btn-danger" disabled={loading} onClick={disableMfa}>
                Disable authenticator app
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
