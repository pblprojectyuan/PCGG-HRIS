import { useEffect, useRef, useState } from 'react'
import { apiGet, apiPut } from '../utils/api'
import EmployeeSelect from './EmployeeSelect'
import EmployeeTable from './EmployeeTable'
import CaseTypeSelect from './CaseTypeSelect'
import useVisibleRefresh from '../hooks/useVisibleRefresh'
import { publishLiveRefresh } from '../utils/live-refresh-events'

function reportPeople(report) {
  const people = [{ emp_id: report.filed_by, employee_name: report.reporter_name }]
  for (const id of report.subject_emp_ids) {
    const suffix = ` (${id})`
    const name = report.subject_names.find(value => value.endsWith(suffix))
    people.push({ emp_id: id, employee_name: name ? name.slice(0, -suffix.length) : id })
  }
  return people
}

function ReportDetails({ report, openReview }) {
  return <>
    <strong>{report.title}</strong> <span className="badge badge-default">{report.status}</span>
    <div>Reporter: {report.reporter_name} ({report.filed_by})</div>
    <div>Named employees: {report.subject_names.join(', ') || 'None selected'}</div>
    <p style={{ whiteSpace: 'pre-wrap' }}>{report.description}</p>
    {report.review_remarks && <div>Review remarks: {report.review_remarks}</div>}
    {report.reviewed_by && <div>Reviewed by: {report.reviewed_by}</div>}
    {report.reviewed_at && <div>Reviewed at (UTC): {String(report.reviewed_at).replace('T', ' ').slice(0, 16)}</div>}
    {report.status === 'Pending' && <div style={{ display: 'flex', gap: 8 }}>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => openReview(report, 'Open Case')}>Open case</button>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openReview(report, 'Close')}>Close report</button>
    </div>}
  </>
}

export default function InternalReportReview({ onChanged, tableView = false }) {
  const [reports, setReports] = useState([])
  const [employees, setEmployees] = useState([])
  const [error, setError] = useState('')
  const [review, setReview] = useState(null)
  const [detailId, setDetailId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const sequence = useRef(0)

  const load = async () => {
    const current = ++sequence.current
    try {
      const data = await apiGet('/internal-reports/review')
      if (current === sequence.current) { setReports(data); setError('') }
    } catch (err) {
      if (current === sequence.current) setError(`Unable to load reports: ${err.message}`)
    } finally {
      if (current === sequence.current) setLoading(false)
    }
  }
  useEffect(() => { load() }, [])
  useVisibleRefresh(load, 10000, ['internal-reports'], Boolean(error))

  const openReview = async (report, action) => {
    setError('')
    if (action === 'Open Case') {
      try { setEmployees(await apiGet('/employees')) } catch (err) {
        setError(`Unable to load employees: ${err.message}`)
        return
      }
    }
    setDetailId(null)
    setReview({ report, action, emp_id: report.subject_emp_ids[0] || '', case_type: '', severity: '', remarks: '' })
  }
  const submit = async event => {
    event.preventDefault()
    if (!reports.some(report => report.id === review.report.id && report.status === 'Pending')) return
    setBusy(true)
    setError('')
    try {
      await apiPut(`/internal-reports/${review.report.id}/review`, {
        action: review.action, emp_id: review.emp_id, case_type: review.case_type,
        severity: review.severity, remarks: review.remarks,
      })
      setReview(null)
      publishLiveRefresh('internal-reports')
      publishLiveRefresh('compliance-review')
      await load()
      if (onChanged) await onChanged()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const change = (key, value) => setReview(current => ({ ...current, [key]: value }))
  const detail = reports.find(report => report.id === detailId)

  return <section className="card" style={{ marginBottom: 16 }}>
    <div className="card-body">
      <h3>Internal reports for review</h3>
      <p>Reports you filed or that name you are excluded. Reporters cannot see case details.</p>
      {error && <p role="alert">{error}</p>}
      {!tableView && !reports.length && !error && !loading && <p>No reports available for review.</p>}
      {!tableView && reports.map(report => <div key={report.id} style={{ borderTop: '1px solid var(--border)', padding: '12px 0' }}>
        {report.status === 'Pending' ? <ReportDetails report={report} openReview={openReview} /> : <>
          <strong>{report.title}</strong> <span>{report.status}</span>{' '}
          <button type="button" className="btn btn-secondary btn-sm"
            aria-label={`View report ${report.title}`} onClick={() => setDetailId(report.id)}>View</button>
        </>}
      </div>)}
    </div>
    {tableView && <EmployeeTable rows={reports} label="internal reports" dateKey="created_at"
      dateLabel="date submitted" searchPeople={reportPeople} loading={loading}>
      {rows => <table>
        <thead><tr><th>Report</th><th>Reporter</th><th>Named employees</th><th>Submitted</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          {rows.map(report => <tr key={report.id}>
            <td><strong>{report.title}</strong></td>
            <td><div>{report.reporter_name}</div><small>{report.filed_by}</small></td>
            <td>{report.subject_names.join(', ') || 'None selected'}</td>
            <td>{report.created_at ? String(report.created_at).slice(0, 10) : '—'}</td>
            <td><span className="badge badge-default">{report.status}</span></td>
            <td><button type="button" className="btn btn-secondary btn-sm"
              aria-label={`View report ${report.title}`} onClick={() => setDetailId(report.id)}>View</button></td>
          </tr>)}
          {!rows.length && <tr><td colSpan="6" style={{ textAlign: 'center', padding: 'var(--space-xxl)', color: 'var(--text-muted)' }}>
            {loading ? 'Loading reports...' : error ? 'Unable to load reports.' : 'No reports found.'}
          </td></tr>}
        </tbody>
      </table>}
    </EmployeeTable>}
    {detailId !== null && <div className="modal-overlay" onClick={() => setDetailId(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="internal-report-details-title"
        onClick={event => event.stopPropagation()}>
        <div className="modal-header"><h3 id="internal-report-details-title">Report details</h3></div>
        <div className="modal-body">
          {error && <p role="alert">{error}</p>}
          {detail ? <ReportDetails report={detail} openReview={openReview} /> : <p>This report is no longer available.</p>}
        </div>
        <div className="modal-footer"><button type="button" className="btn btn-secondary" onClick={() => setDetailId(null)}>Close</button></div>
      </div>
    </div>}
    {review && <div className="modal-overlay">
      <div className="modal">
        <div className="modal-header"><h3>{review.action === 'Close' ? 'Close report' : 'Open administrative case'}</h3></div>
        <form onSubmit={submit}>
          <div className="modal-body">
            <p>{review.report.title}</p>
            {error && <p role="alert">{error}</p>}
            {!reports.some(report => report.id === review.report.id && report.status === 'Pending') &&
              <p role="alert">This report is no longer available for review.</p>}
            {review.action === 'Open Case' && <>
              <label htmlFor="report-case-employee">Employee concerned *</label>
              <EmployeeSelect id="report-case-employee" employees={employees} value={review.emp_id}
                onChange={value => change('emp_id', value)} showAll={false} required filterActive={false} />
              <label htmlFor="report-case-type">Case type *</label>
              <CaseTypeSelect id="report-case-type" value={review.case_type} onChange={value => change('case_type', value)} />
              <label htmlFor="report-case-severity">Severity *</label>
              <select id="report-case-severity" required value={review.severity} onChange={e => change('severity', e.target.value)}>
                <option value="">Select severity</option>
                {['Minor', 'Moderate', 'Serious', 'Grave'].map(value => <option key={value}>{value}</option>)}
              </select>
            </>}
            <label htmlFor="report-review-remarks">Remarks {review.action === 'Close' ? '*' : '(optional)'}</label>
            <textarea id="report-review-remarks" required={review.action === 'Close'} maxLength={2000}
              value={review.remarks} onChange={e => change('remarks', e.target.value)} />
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setReview(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy ||
              !reports.some(report => report.id === review.report.id && report.status === 'Pending')}>
              {busy ? 'Saving...' : review.action}
            </button>
          </div>
        </form>
      </div>
    </div>}
  </section>
}
