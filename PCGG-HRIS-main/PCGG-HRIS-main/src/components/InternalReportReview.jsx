import { useEffect, useRef, useState } from 'react'
import { apiGet, apiPut } from '../utils/api'
import EmployeeSelect from './EmployeeSelect'
import EmployeeTable from './EmployeeTable'
import CaseTypeSelect from './CaseTypeSelect'
import useVisibleRefresh from '../hooks/useVisibleRefresh'
import { publishLiveRefresh } from '../utils/live-refresh-events'
import SubmitButton from './SubmitButton'
import '../pages/cases/InternalReports.css'

const STATUS_BADGE = { Pending: 'badge-warning', 'Case Opened': 'badge-info', Closed: 'badge-success' }
const statusBadge = status => STATUS_BADGE[status] || 'badge-default'
const submittedOn = value => (value ? String(value).slice(0, 10) : '—')

function reportPeople(report) {
  const people = [{ emp_id: report.filed_by, employee_name: report.reporter_name }]
  for (const id of report.subject_emp_ids) {
    const suffix = ` (${id})`
    const name = report.subject_names.find(value => value.endsWith(suffix))
    people.push({ emp_id: id, employee_name: name ? name.slice(0, -suffix.length) : id })
  }
  return people
}

function ReviewActions({ report, openReview }) {
  if (report.status !== 'Pending') return null
  return <div className="ir-review-item__actions">
    <button type="button" className="btn btn-primary btn-sm" onClick={() => openReview(report, 'Open Case')}>Open case</button>
    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openReview(report, 'Close')}>Close report</button>
  </div>
}

function ReportDetails({ report, openReview }) {
  return <>
    <div className="ir-detail-head">
      <h4 className="ir-detail-title">{report.title}</h4>
      <span className={`badge ${statusBadge(report.status)}`}>{report.status}</span>
    </div>
    <dl className="ir-facts">
      <div><dt>Reporter</dt><dd>{report.reporter_name} ({report.filed_by})</dd></div>
      <div><dt>Submitted</dt><dd>{submittedOn(report.created_at)}</dd></div>
      <div className="ir-facts__wide"><dt>Named employees</dt><dd>{report.subject_names.join(', ') || 'None selected'}</dd></div>
      {report.review_remarks && <div className="ir-facts__wide"><dt>Review remarks</dt><dd>{report.review_remarks}</dd></div>}
      {report.reviewed_by && <div><dt>Reviewed by</dt><dd>{report.reviewed_by}</dd></div>}
      {report.reviewed_at && <div><dt>Reviewed at (UTC)</dt><dd>{String(report.reviewed_at).replace('T', ' ').slice(0, 16)}</dd></div>}
    </dl>
    <div className="ir-description">{report.description}</div>
    {report.status === 'Pending' && <div style={{ marginTop: 16 }}><ReviewActions report={report} openReview={openReview} /></div>}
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

  const pendingCount = reports.filter(report => report.status === 'Pending').length

  return <section className="card ir-card" style={{ marginBottom: tableView ? 16 : 0 }}>
    <div className="ir-card__head">
      <div>
        <h3>Internal reports for review</h3>
        <p className="ir-muted">Reports you filed or that name you are excluded. Reporters cannot see case details.</p>
      </div>
      {!loading && <span className={`badge ${pendingCount ? 'badge-warning' : 'badge-default'}`}>
        {pendingCount ? `${pendingCount} awaiting review` : 'Nothing awaiting review'}
      </span>}
    </div>
    {error && <p className="alert alert-danger ir-card__alert" role="alert">{error}</p>}
    {!tableView && !reports.length && !error && !loading && <p className="ir-muted ir-review-empty">No reports available for review.</p>}
    {!tableView && reports.length > 0 && <ul className="ir-review-list">
      {reports.map(report => <li key={report.id} className={`ir-review-item${report.status === 'Pending' ? ' ir-review-item--pending' : ''}`}>
        <div>
          <span className="ir-title">{report.title}</span>
          <div className="ir-review-item__meta">
            {report.reporter_name} ({report.filed_by}) · submitted {submittedOn(report.created_at)}
            {' · '}named: {report.subject_names.join(', ') || 'none'}
          </div>
        </div>
        <div className="ir-review-item__actions">
          <span className={`badge ${statusBadge(report.status)}`}>{report.status}</span>
          <button type="button" className="btn btn-secondary btn-sm"
            aria-label={`View report ${report.title}`} onClick={() => setDetailId(report.id)}>View</button>
          {report.status === 'Pending' && <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openReview(report, 'Open Case')}>Open case</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openReview(report, 'Close')}>Close report</button>
          </>}
        </div>
      </li>)}
    </ul>}
    {tableView && <EmployeeTable rows={reports} label="internal reports" dateKey="created_at"
      dateLabel="date submitted" searchPeople={reportPeople} loading={loading}>
      {rows => <table className="ir-table">
        <colgroup><col /><col className="ir-col-person" /><col className="ir-col-person" /><col className="ir-col-date" /><col className="ir-col-status" /><col className="ir-col-action" /></colgroup>
        <thead><tr><th scope="col">Report</th><th scope="col">Reporter</th><th scope="col">Named employees</th><th scope="col">Submitted</th><th scope="col">Status</th><th scope="col" className="ir-th-action">Actions</th></tr></thead>
        <tbody>
          {rows.map(report => <tr key={report.id}>
            <td><span className="ir-title">{report.title}</span></td>
            <td><span className="ir-title">{report.reporter_name}</span><span className="ir-ref">{report.filed_by}</span></td>
            <td>{report.subject_names.join(', ') || 'None selected'}</td>
            <td className="ir-date">{submittedOn(report.created_at)}</td>
            <td><span className={`badge ${statusBadge(report.status)}`}>{report.status}</span></td>
            <td className="ir-td-action"><button type="button" className="btn btn-secondary btn-sm"
              aria-label={`View report ${report.title}`} onClick={() => setDetailId(report.id)}>View</button></td>
          </tr>)}
          {!rows.length && <tr><td colSpan="6" className="ir-empty">
            {loading ? 'Loading reports...' : error ? 'Unable to load reports.' : 'No reports found.'}
          </td></tr>}
        </tbody>
      </table>}
    </EmployeeTable>}
    {detailId !== null && <div className="modal-overlay" onClick={() => setDetailId(null)}>
      <div className="modal ir-modal" role="dialog" aria-modal="true" aria-labelledby="internal-report-details-title"
        onClick={event => event.stopPropagation()}>
        <div className="modal-header"><h3 id="internal-report-details-title">Report details</h3></div>
        <div className="modal-body">
          {error && <p className="alert alert-danger" role="alert">{error}</p>}
          {detail ? <ReportDetails report={detail} openReview={openReview} /> : <p>This report is no longer available.</p>}
        </div>
        <div className="modal-footer"><button type="button" className="btn btn-secondary" onClick={() => setDetailId(null)}>Close</button></div>
      </div>
    </div>}
    {review && <div className="modal-overlay">
      <div className="modal ir-modal" role="dialog" aria-modal="true" aria-label={review.action === 'Close' ? 'Close report' : 'Open administrative case'}>
        <div className="modal-header"><h3>{review.action === 'Close' ? 'Close report' : 'Open administrative case'}</h3></div>
        <form onSubmit={submit}>
          <div className="modal-body">
            <p className="ir-title" style={{ marginBottom: 12 }}>{review.report.title}</p>
            {error && <p className="alert alert-danger" role="alert">{error}</p>}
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
            <SubmitButton loading={busy} loadingLabel="Saving review"
              disabled={!reports.some(report => report.id === review.report.id && report.status === 'Pending')}>
              {review.action}
            </SubmitButton>
          </div>
        </form>
      </div>
    </div>}
  </section>
}
