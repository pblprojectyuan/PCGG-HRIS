import { useEffect, useRef, useState } from 'react'
import { apiGet, apiPut } from '../utils/api'
import useVisibleRefresh from '../hooks/useVisibleRefresh'
import { useModal } from './AppModals'
import EmployeeTable from './EmployeeTable'

const LABELS = {
  case_type: 'Case type', severity: 'Severity', filed_date: 'Filed date', filed_by: 'Case filed by',
  description: 'Description', status: 'Record status', resolution: 'Resolution',
  resolution_date: 'Resolution date', resolved_by: 'Resolved by', penalty: 'Penalty', documents: 'Documents',
  pds_eligibility_id: 'PDS eligibility ID', issuing_authority: 'Issuing authority',
  issue_date: 'Issue date', notes: 'Notes', document_path: 'Document path',
}

function SubmissionDetails({ request, openReview }) {
  return <>
    <strong>{request.employee_name} ({request.emp_id})</strong>
    <div>Filed by: {request.filed_by} | Review: {request.status}</div>
    {Object.entries(request.payload).filter(([key, value]) => key !== 'emp_id' && value != null && value !== '')
      .map(([key, value]) => <div key={key}><strong>{LABELS[key] || key}:</strong>{' '}
        {typeof value === 'object' ? JSON.stringify(value) : String(value)}</div>)}
    {request.eligibility_snapshot && <div>
      <strong>Submitted PDS eligibility:</strong> {request.eligibility_snapshot.license_type}
      {' | '}{request.eligibility_snapshot.license_number || 'No license number'}
      {' | '}{request.eligibility_snapshot.expiration_date || 'No expiry date'}
    </div>}
    {request.review_remarks && <div>Review remarks: {request.review_remarks}</div>}
    {request.reviewed_by && <div>Reviewed by: {request.reviewed_by}</div>}
    {request.reviewed_at && <div>Reviewed at (UTC): {String(request.reviewed_at).replace('T', ' ').slice(0, 16)}</div>}
    {request.can_review && <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
      {['Approved', 'Rejected'].map(action => <button key={action} type="button"
        className={`btn btn-sm ${action === 'Approved' ? 'btn-success' : 'btn-danger'}`}
        onClick={() => openReview(request, action)}>
        {action === 'Approved' ? 'Approve' : 'Reject'}
      </button>)}
    </div>}
  </>
}

export default function ComplianceReviewRequests({ endpoint, onChanged, tableView = false }) {
  const [requests, setRequests] = useState([])
  const [error, setError] = useState('')
  const [review, setReview] = useState(null)
  const [remarks, setRemarks] = useState('')
  const [saving, setSaving] = useState(false)
  const [detailId, setDetailId] = useState(null)
  const [loading, setLoading] = useState(true)
  const sequence = useRef(0)
  const { modal, showError } = useModal()

  const load = async () => {
    const current = ++sequence.current
    try {
      const data = await apiGet(`${endpoint}/review-requests`)
      if (current === sequence.current) {
        setRequests(data)
        setError('')
      }
    } catch (err) {
      if (current === sequence.current) setError(`Unable to load review requests: ${err.message}`)
    } finally {
      if (current === sequence.current) setLoading(false)
    }
  }
  useEffect(() => { load() }, [endpoint])
  useVisibleRefresh(load, 10000, ['compliance-review'], Boolean(error))

  const submit = async event => {
    event.preventDefault()
    if (!requests.some(item => item.id === review.request.id && item.can_review)) return
    setSaving(true)
    try {
      await apiPut(`${endpoint}/review-requests/${review.request.id}`, {
        status: review.action, remarks: remarks.trim() || null,
      })
      setReview(null)
      setRemarks('')
      await Promise.all([load(), onChanged()])
    } catch (err) {
      showError(err.message)
    } finally {
      setSaving(false)
    }
  }
  const openReview = (request, action) => {
    setDetailId(null)
    setRemarks('')
    setReview({ request, action })
  }
  const detail = requests.find(request => request.id === detailId)

  return <section className="card" style={{ marginBottom: 16 }}>
    {modal}
    <div className="card-body">
      <h3>Super Administrator submissions</h3>
      <p>New records require review by a different HR Administrator before they take effect.</p>
      {error && <p role="alert">{error}</p>}
      {!tableView && !requests.length && !error && !loading && <p>No submissions.</p>}
      {!tableView && requests.map(request => <div key={request.id} style={{ borderTop: '1px solid var(--border)', padding: '12px 0' }}>
        {request.status === 'Pending' ? <SubmissionDetails request={request} openReview={openReview} /> : <>
          <strong>{request.employee_name} ({request.emp_id})</strong> <span>{request.status}</span>{' '}
          <button type="button" className="btn btn-secondary btn-sm"
            aria-label={`View submission for ${request.employee_name}`} onClick={() => setDetailId(request.id)}>View</button>
        </>}
      </div>)}
    </div>
    {tableView && <EmployeeTable rows={requests} label="case submissions" dateKey="created_at"
      dateLabel="date submitted" loading={loading}>
      {rows => <table>
        <thead><tr><th>Employee</th><th>Case type</th><th>Filed by</th><th>Submitted</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          {rows.map(request => <tr key={request.id}>
            <td><div>{request.employee_name}</div><small>{request.emp_id}</small></td>
            <td>{request.payload.case_type || '—'}</td>
            <td>{request.filed_by}</td>
            <td>{request.created_at ? String(request.created_at).slice(0, 10) : '—'}</td>
            <td><span className="badge badge-default">{request.status}</span></td>
            <td><button type="button" className="btn btn-secondary btn-sm"
              aria-label={`View submission for ${request.employee_name}`} onClick={() => setDetailId(request.id)}>View</button></td>
          </tr>)}
          {!rows.length && <tr><td colSpan="6" style={{ textAlign: 'center', padding: 'var(--space-xxl)', color: 'var(--text-muted)' }}>
            {loading ? 'Loading submissions...' : error ? 'Unable to load submissions.' : 'No submissions found.'}
          </td></tr>}
        </tbody>
      </table>}
    </EmployeeTable>}
    {detailId !== null && <div className="modal-overlay" onClick={() => setDetailId(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="case-submission-details-title"
        onClick={event => event.stopPropagation()}>
        <div className="modal-header"><h3 id="case-submission-details-title">Submission details</h3></div>
        <div className="modal-body">
          {detail ? <SubmissionDetails request={detail} openReview={openReview} /> : <p>This submission is no longer available.</p>}
        </div>
        <div className="modal-footer"><button type="button" className="btn btn-secondary" onClick={() => setDetailId(null)}>Close</button></div>
      </div>
    </div>}
    {review && <div className="modal-overlay" onClick={() => setReview(null)}>
      <div className="modal" onClick={event => event.stopPropagation()}>
        <div className="modal-header"><h3>{review.action === 'Approved' ? 'Approve' : 'Reject'} submission</h3></div>
        <form onSubmit={submit}>
          <div className="modal-body">
            <p>{review.request.employee_name} ({review.request.emp_id})</p>
            {!requests.some(item => item.id === review.request.id && item.can_review) &&
              <p role="alert">This request is no longer available for review.</p>}
            <label htmlFor="compliance-review-remarks">Remarks {review.action === 'Rejected' ? '*' : '(optional)'}</label>
            <textarea id="compliance-review-remarks" value={remarks} onChange={event => setRemarks(event.target.value)}
              required={review.action === 'Rejected'} maxLength={2000} />
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={() => setReview(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving ||
              !requests.some(item => item.id === review.request.id && item.can_review)}>
              {saving ? 'Saving...' : review.action === 'Approved' ? 'Approve' : 'Reject'}
            </button>
          </div>
        </form>
      </div>
    </div>}
  </section>
}
