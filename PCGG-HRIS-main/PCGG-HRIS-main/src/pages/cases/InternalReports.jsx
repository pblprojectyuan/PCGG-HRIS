import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { apiGet, apiPost, formatDate } from '../../utils/api'
import InternalReportReview from '../../components/InternalReportReview'
import EmployeeSelect from '../../components/EmployeeSelect'
import EmployeeTable from '../../components/EmployeeTable'
import useVisibleRefresh from '../../hooks/useVisibleRefresh'
import { publishLiveRefresh } from '../../utils/live-refresh-events'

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

  return <>
    <div className="page-header">
      <div className="page-header-left"><h2>Internal Reports</h2><p>Submit and track internal complaints or concerns.</p></div>
      <button className="btn btn-primary" type="button" onClick={() => { setNotice(''); setShowForm(true) }}>+ File report</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {['HR Administrator', 'Super Administrator'].includes(user.role) && <InternalReportReview />}
    <section className="card"><div className="card-body">
      <h3>My reports</h3>
      <p>Your identity is visible to eligible HR and Super Administrators. Only you can see your report here.</p>
      {reportError && <p role="alert">{reportError}</p>}
      {reports.some(report => report.filed_subject_emp_ids == null) &&
        <p>Employee search is unavailable for reports filed before employee selections were recorded separately.</p>}
    </div>
      <EmployeeTable rows={tableReports} label="my reports" dateKey="created_at" dateLabel="date submitted"
        searchPeople={reportSearchItems} searchText={reportSearchText} getSearchKey={reportSearchKey}
        suggestionDetail={reportSuggestionDetail} searchInputLabel="Search my reports by report details or employee"
        searchPlaceholder="Report details or employee name or ID..." suggestionLabel="Suggested reports and employees" loading={loading}>
        {rows => <table>
          <thead><tr><th>Report</th><th>Filed</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map(report => <tr key={report.id}>
              <td><strong>{report.title}</strong><div><small>Report #{report.id}</small></div></td>
              <td>{formatDate(report.created_at)}</td>
              <td><span className="badge badge-default">{report.status}</span></td>
              <td><button type="button" className="btn btn-secondary btn-sm"
                aria-label={`View report ${report.title} #${report.id}`} onClick={() => setDetailId(report.id)}>View</button></td>
            </tr>)}
            {!rows.length && <tr><td colSpan="4" style={{ textAlign: 'center', padding: 'var(--space-xxl)', color: 'var(--text-muted)' }}>
              {loading ? 'Loading reports...' : reportError ? 'Unable to load reports.' : reports.length ? 'No reports found.' : 'No reports submitted.'}
            </td></tr>}
          </tbody>
        </table>}
      </EmployeeTable>
    </section>
    {detailId !== null && <div className="modal-overlay" onClick={() => setDetailId(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="own-report-details-title"
        onClick={event => event.stopPropagation()}>
        <div className="modal-header"><h3 id="own-report-details-title">Report details</h3></div>
        <div className="modal-body">
          {reportError && <p role="alert">{reportError}</p>}
          {detail ? <>
            <strong>{detail.title}</strong> <span className="badge badge-default">{detail.status}</span>
            <div>Filed: {formatDate(detail.created_at)}</div>
            <div>Employees selected when filing: {detail.filed_subject_emp_ids == null
              ? 'Unavailable for this older report'
              : detail.filed_subject_emp_ids.length
                ? detail.filed_subject_emp_ids.map(id => (detail.filed_subject_names || []).find(name => name.endsWith(` (${id})`)) || id).join(', ')
                : 'None selected'}</div>
            <p style={{ whiteSpace: 'pre-wrap' }}>{detail.description}</p>
          </> : <p>This report is no longer available.</p>}
        </div>
        <div className="modal-footer"><button type="button" className="btn btn-secondary" onClick={() => setDetailId(null)}>Close</button></div>
      </div>
    </div>}
    {showForm && <div className="modal-overlay"><div className="modal">
      <div className="modal-header"><h3>File an internal report</h3></div>
      <form onSubmit={submit}>
        <div className="modal-body">
          <p>Reports are identified, not anonymous. Eligible HR and Super Administrators can read them.</p>
          {error && <p role="alert">{error}</p>}
          <label htmlFor="internal-title">Title *</label>
          <input id="internal-title" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
          <label htmlFor="internal-description">Description *</label>
          <textarea id="internal-description" required maxLength={10000} value={description} onChange={e => setDescription(e.target.value)} />
          <label htmlFor="internal-subject-search">Employees named in this report (if any)</label>
          <p>Select every employee named in the report. Only selected employees are excluded from reviewing or seeing it.</p>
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
          /> : <p>Maximum of 20 employees selected.</p>}
          {searchError && <p role="alert">{searchError}</p>}
          {subjects.map(person => <div key={person.emp_id}>
            {person.first_name} {person.last_name} ({person.emp_id}){' '}
            <button type="button" className="btn btn-secondary btn-sm"
              aria-label={`Remove ${person.first_name} ${person.last_name}`}
              onClick={() => setSubjects(current => current.filter(item => item.emp_id !== person.emp_id))}>Remove</button>
          </div>)}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { changeSearch(''); setShowForm(false) }}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Submitting...' : 'Submit report'}</button>
        </div>
      </form>
    </div></div>}
  </>
}
