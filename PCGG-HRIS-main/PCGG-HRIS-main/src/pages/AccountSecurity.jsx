import { useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { apiGet, apiPost } from '../utils/api'
import PageGuide from '../components/PageGuide'
import PasswordChangeForm from '../components/PasswordChangeForm'
import BackButton from '../components/BackButton'
import useVisibleRefresh from '../hooks/useVisibleRefresh'

export default function AccountSecurity() {
  const { user, isHR } = useAuth()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showRequests, setShowRequests] = useState(false)
  const [requests, setRequests] = useState(null)
  const [refreshError, setRefreshError] = useState('')
  const requestSequence = useRef(0)

  const loadRequests = async (background = false) => {
    const sequence = ++requestSequence.current
    if (!background) setRequests(null)
    try {
      const data = await apiGet('/auth/password-reset-requests')
      if (sequence === requestSequence.current) {
        setRequests(data)
        setRefreshError('')
      }
    } catch (err) {
      if (sequence === requestSequence.current) {
        if (background) setRefreshError('Password reset requests could not be refreshed. Retrying shortly.')
        else { setError(err.message); setShowRequests(false) }
      }
    }
  }
  useVisibleRefresh(() => showRequests && isHR() ? loadRequests(true) : Promise.resolve(), 10000,
    ['password-resets'], Boolean(refreshError))
  const review = async (id, decision) => {
    setLoading(true); setError(''); setMessage('')
    try {
      const result = await apiPost(`/auth/password-reset-requests/${id}/review`, { decision })
      setMessage(result.message)
      await loadRequests()
    } catch (err) { setError(err.message) } finally { setLoading(false) }
  }

  return (
    <>
      <PageGuide pageId="account-security" />
      <BackButton fallback="/my-profile" />
      <div className="page-header">
        <div className="page-header-left">
          <h2>Account Security</h2>
          <p>Email verification and password management</p>
        </div>
      </div>

      {message && <div className="alert alert-success" style={{ marginBottom: 16 }}>{message}</div>}
      {error && <div className="alert alert-danger" style={{ marginBottom: 16 }}>{error}</div>}
      {refreshError && showRequests && <div role="alert" className="alert alert-warning">{refreshError}</div>}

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

    </>
  )
}
