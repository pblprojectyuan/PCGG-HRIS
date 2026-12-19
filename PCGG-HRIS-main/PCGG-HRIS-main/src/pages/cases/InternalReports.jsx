import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { apiGet, apiPost, formatDate } from '../../utils/api'
import InternalReportReview from '../../components/InternalReportReview'
import EmployeeSelect from '../../components/EmployeeSelect'
import EmployeeTable from '../../components/EmployeeTable'
import useVisibleRefresh from '../../hooks/useVisibleRefresh'
import { publishLiveRefresh } from '../../utils/live-refresh-events'
import SubmitButton from '../../components/SubmitButton'
import './InternalReports.css'

// One status colour everywhere on this page (and in the HR review panel).
export const REPORT_STATUS_BADGE = { Pending: 'badge-warning', 'Case Opened': 'badge-info', Closed: 'badge-success' }
export const reportStatusBadge = status => REPORT_STATUS_BADGE[status] || 'badge-default'

function namedEmployees(report) {
  if (report.filed_subject_emp_ids == null) return 'Unavailable for this older report'
  if (!report.filed_subject_emp_ids.length) return 'None selected'
  return report.filed_subject_emp_ids
    .map(id => (report.filed_subject_names || []).find(name => name.endsWith(` (${id})`)) || id).join(', ')
}

function reportSearchItems(report) {
  const items = [{ employee_name: report.title, emp_id: '', searchKind: 'report' }]
  for (const id of report.filed_subject_emp_ids || []) {
    const suffix = ` (${id})`
    const name = (report.filed_subject_names || []).find(value => value.endsWith(suffix))
    items.push({ employee_name: name ? name.slice(0, -suffix.length) : id, emp_id: id, searchKind: 'employee' })
  }
  return items
}

function reportSearchText(row) {
  return row.searchKind === 'report'
    ? `${row.title} ${row.description} ${row.status} ${row.id} #${row.id}`
    : `${row.employee_name} ${row.emp_id}`
}

const reportSearchKey = row => row.searchKind === 'report' ? `report:${row.id}` : `employee:${row.emp_id}`
const reportSuggestionDetail = row => row.searchKind === 'report' ? `Report #${row.id}` : row.emp_id

export default function InternalReports() {
  const { user } = useAuth()
  const [reports, setReports] = useState([])
  const [error, setError] = useState('')
  const [reportError, setReportError] = useState('')
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')
  const [detailId, setDetailId] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [subjects, setSubjects] = useState([])
  const [search, setSearch] = useState('')
  const [matches, setMatches] = useState([])
  const [searchError, setSearchError] = useState('')
  const [searchLoading, setSearchLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const sequence = useRef(0)

  const load = async () => {
    const current = ++sequence.current
    try {
      const data = await apiGet('/internal-reports')
      if (current === sequence.current) { setReports(data); setReportError('') }
    } catch (err) {
      if (current === sequence.current) setReportError(`Unable to load your reports: ${err.message}`)
    } finally {
      if (current === sequence.current) setLoading(false)
    }
  }
  useEffect(() => { load() }, [])
  useVisibleRefresh(load, 10000, ['internal-reports'], Boolean(reportError))

  const changeSearch = useCallback(value => {
    setSearch(value)
    setMatches([])
    setSearchError('')
    setSearchLoading(value.trim().length >= 2)
  }, [])
  useEffect(() => {
    if (!showForm || search.trim().length < 2) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const data = await apiGet(`/internal-reports/subjects?search=${encodeURIComponent(search.trim())}`)
        if (!cancelled) setMatches(data)
      } catch (err) {
        if (!cancelled) setSearchError(`Unable to search employees: ${err.message}`)
      } finally {
        if (!cancelled) setSearchLoading(false)
      }
    }, 250)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [search, showForm])
  const submit = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await apiPost('/internal-reports', { title, description, subject_emp_ids: subjects.map(item => item.emp_id) })
      setTitle(''); setDescription(''); setSubjects([]); changeSearch(''); setShowForm(false)
      setNotice('Your report was submitted for review.')
      publishLiveRefresh('internal-reports')
      await load()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const tableReports = useMemo(() => reports.map(report => ({ ...report, employee_name: report.title })), [reports])
  const detail = reports.find(report => report.id === detailId)

  const counts = useMemo(() => ({
    total: reports.length,
    pending: reports.filter(report => report.status === 'Pending').length,
    opened: reports.filter(report => report.status === 'Case Opened').length,
    closed: reports.filter(report => report.status === 'Closed').length,
  }), [reports])
  const closeForm = () => { changeSearch(''); setShowForm(false) }

  return <div className="ir-page">
    <div className="page-header">
      <div className="page-header-left"><h2>Internal Reports</h2><p>Submit and track internal complaints or concerns.</p></div>
      <button className="btn btn-primary" type="button" onClick={() => { setNotice(''); setShowForm(true) }}>+ File report</button>
    </div>
    {error && !showForm && <p className="alert alert-danger" role="alert">{error}</p>}
    {notice && <p className="alert alert-success" role="status">{notice}</p>}

    <ul className="ir-summary" aria-label="My reports at a glance">
      <li className="ir-summary__item"><span className="ir-summary__value">{loading ? '–' : counts.total}</span><span className="ir-summary__label">Filed by me</span></li>
      <li className="ir-summary__item ir-summary__item--pending"><span className="ir-summary__value">{loading ? '–' : counts.pending}</span><span className="ir-summary__label">Awaiting review</span></li>
      <li className="ir-summary__item ir-summary__item--opened"><span className="ir-summary__value">{loading ? '–' : counts.opened}</span><span className="ir-summary__label">Case opened</span></li>
      <li className="ir-summary__item ir-summary__item--closed"><span className="ir-summary__value">{loading ? '–' : counts.closed}</span><span className="ir-summary__label">Resolved</span></li>
    </ul>

    {['HR Administrator', 'Super Administrator'].includes(user.role) && <InternalReportReview />}

    <section className="card ir-card">
      <div className="ir-card__head">
        <div>
          <h3>My reports</h3>
          <p className="ir-muted">Your identity is visible to eligible HR and Super Administrators. Only you can see your report here.</p>
        </div>
      </div>
      {reportError && <p className="alert alert-danger ir-card__alert" role="alert">{reportError}</p>}
      {reports.some(report => report.filed_subject_emp_ids == null) &&
        <p className="ir-muted ir-card__note">Employee search is unavailable for reports filed before employee selections were recorded separately.</p>}
      <EmployeeTable rows={tableReports} label="my reports" dateKey="created_at" dateLabel="date submitted"
        searchPeople={reportSearchItems} searchText={reportSearchText} getSearchKey={reportSearchKey}
        suggestionDetail={reportSuggestionDetail} searchInputLabel="Search my reports by report details or employee"
        searchPlaceholder="Report details or employee name or ID..." suggestionLabel="Suggested reports and employees" loading={loading}>
        {rows => <table className="ir-table">
          <colgroup><col /><col className="ir-col-date" /><col className="ir-col-status" /><col className="ir-col-action" /></colgroup>
          <thead><tr><th scope="col">Report</th><th scope="col">Filed</th><th scope="col">Status</th><th scope="col" className="ir-th-action">Actions</th></tr></thead>
          <tbody>
            {rows.map(report => <tr key={report.id}>
              <td><span className="ir-title">{report.title}</span><span className="ir-ref">Report #{report.id}</span></td>
              <td className="ir-date">{formatDate(report.created_at)}</td>
              <td><span className={`badge ${reportStatusBadge(report.status)}`}>{report.status}</span></td>
              <td className="ir-td-action"><button type="button" className="btn btn-secondary btn-sm"
                aria-label={`View report ${report.title} #${report.id}`} onClick={() => setDetailId(report.id)}>View</button></td>
            </tr>)}
            {!rows.length && <tr><td colSpan="4" className="ir-empty">
              {loading ? 'Loading reports...' : reportError ? 'Unable to load reports.' : reports.length ? 'No reports found.' : 'No reports submitted.'}
            </td></tr>}
          </tbody>
        </table>}
      </EmployeeTable>
    </section>

    {detailId !== null && <div className="modal-overlay" onClick={() => setDetailId(null)}>
      <div className="modal ir-modal" role="dialog" aria-modal="true" aria-labelledby="own-report-details-title"
        onClick={event => event.stopPropagation()}>
        <div className="modal-header"><h3 id="own-report-details-title">Report details</h3>
          <button type="button" className="close-btn" aria-label="Close report details" onClick={() => setDetailId(null)}>×</button></div>
        <div className="modal-body">
          {reportError && <p className="alert alert-danger" role="alert">{reportError}</p>}
          {detail ? <>
            <div className="ir-detail-head">
              <h4 className="ir-detail-title">{detail.title}</h4>
              <span className={`badge ${reportStatusBadge(detail.status)}`}>{detail.status}</span>
            </div>
            <dl className="ir-facts">
              <div><dt>Report</dt><dd>#{detail.id}</dd></div>
              <div><dt>Filed</dt><dd>{formatDate(detail.created_at)}</dd></div>
              <div className="ir-facts__wide"><dt>Employees selected when filing</dt><dd>{namedEmployees(detail)}</dd></div>
            </dl>
            <div className="ir-description">{detail.description}</div>
          </> : <p>This report is no longer available.</p>}
        </div>
        <div className="modal-footer"><button type="button" className="btn btn-secondary" onClick={() => setDetailId(null)}>Close</button></div>
      </div>
    </div>}

    {showForm && <div className="modal-overlay"><div className="modal ir-modal" role="dialog" aria-modal="true" aria-labelledby="ir-form-title">
      <div className="modal-header"><h3 id="ir-form-title">File an internal report</h3>
        <button type="button" className="close-btn" aria-label="Close" disabled={busy} onClick={closeForm}>×</button></div>
      <form onSubmit={submit}>
        <div className="modal-body">
          <p className="alert alert-info ir-form-note">Reports are identified, not anonymous. Eligible HR and Super Administrators can read them.</p>
          {error && <p className="alert alert-danger" role="alert">{error}</p>}
          <div className="form-group">
            <label htmlFor="internal-title">Title *</label>
            <input id="internal-title" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="internal-description">Description *</label>
            <textarea id="internal-description" rows={6} required maxLength={10000} value={description} onChange={e => setDescription(e.target.value)} />
            <small className="ir-muted ir-count">{description.length.toLocaleString()} / 10,000</small>
          </div>
          <div className="form-group">
            <label htmlFor="internal-subject-search">Employees named in this report (if any)</label>
            <small className="ir-muted ir-help">Select every employee named in the report. Only selected employees are excluded from reviewing or seeing it.</small>
            {subjects.length < 20 ? <EmployeeSelect id="internal-subject-search" value=""
              employees={matches.filter(person => !subjects.some(item => item.emp_id === person.emp_id))}
              onChange={id => {
                const person = matches.find(item => item.emp_id === id)
                if (person) setSubjects(current => current.some(item => item.emp_id === id) ? current : [...current, person])
              }}
              onSearchChange={changeSearch} maxLength={100} showAll={false} filterActive={false}
              placeholder="Search employee by name or ID..."
              emptyMessage={search.trim().length < 2 ? 'Enter at least two characters.' :
                searchLoading ? 'Searching employees...' : searchError ? 'Search failed.' : 'No employees found'}
            /> : <p className="ir-muted">Maximum of 20 employees selected.</p>}
            {searchError && <p className="alert alert-danger" role="alert">{searchError}</p>}
            {subjects.length > 0 && <ul className="ir-chips" aria-label="Selected employees">
              {subjects.map(person => <li key={person.emp_id} className="ir-chip">
                <span>{person.first_name} {person.last_name} <span className="ir-chip__id">{person.emp_id}</span></span>
                <button type="button" className="ir-chip__remove"
                  aria-label={`Remove ${person.first_name} ${person.last_name}`}
                  onClick={() => setSubjects(current => current.filter(item => item.emp_id !== person.emp_id))}>×</button>
              </li>)}
            </ul>}
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={closeForm}>Cancel</button>
          <SubmitButton loading={busy} loadingLabel="Submitting report">Submit report</SubmitButton>
        </div>
      </form>
    </div></div>}
  </div>
}
