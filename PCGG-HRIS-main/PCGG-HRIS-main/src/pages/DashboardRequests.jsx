import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, formatDate } from '../utils/api'
import EmployeeTable, { RecordWarning } from '../components/EmployeeTable'
import { BriefcaseIcon, ChevronRightIcon, ClockIcon, FileTextIcon } from '../components/Icons'
import { LIVE_REFRESH_EVENT } from '../utils/live-refresh-events'
import { formatComplianceDeadline } from '../modules/compliance-records/document-rules'

const QUEUES = [
  { key: 'pass-slips', title: 'O.B. slips', className: 'dashboard-queue-ob', Icon: BriefcaseIcon },
  { key: 'overtime', title: 'Overtime filings', className: 'dashboard-queue-ot', Icon: ClockIcon },
  { key: 'dtr-corrections', title: 'DTR corrections', className: 'dashboard-queue-dtr', Icon: FileTextIcon },
  { key: 'internal-reports', title: 'Internal reports', className: 'dashboard-queue-ob', Icon: FileTextIcon },
  { key: 'administrative-cases', title: 'Administrative cases', className: 'dashboard-queue-ob', Icon: BriefcaseIcon },
  { key: 'licenses', title: 'License renewals', className: 'dashboard-queue-dtr', Icon: FileTextIcon },
]

export default function DashboardRequests() {
  const [data, setData] = useState(null)
  const [reload, setReload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [proofStatus, setProofStatus] = useState('all')
  const proofRows = useMemo(() => {
    const rows = data?.incomplete_proofs.rows || []
    return proofStatus === 'all' ? rows : rows.filter(row => (row.status || 'incomplete') === proofStatus)
  }, [data, proofStatus])
  useEffect(() => {
    let cancelled = false
    let inFlight = false
    let pending = false
    setLoading(true)
    const load = async (queue = false) => {
      if (cancelled) return
      if (inFlight) {
        if (queue === true) pending = true
        return
      }
      inFlight = true
      try {
        const result = await apiGet('/dashboard/updates?all_rows=true')
        if (!cancelled) {
          setData(result)
          setError('')
        }
      } catch (err) {
        console.error('Dashboard requests load error:', err)
        if (!cancelled) setError(err.message || 'Unable to load workforce requests.')
      } finally {
        inFlight = false
        if (!cancelled) setLoading(false)
        if (pending && !cancelled) {
          pending = false
          load()
        }
      }
    }
    const loadVisible = () => { if (document.visibilityState === 'visible') load() }
    const onLiveUpdate = event => {
      if (['*', 'dtr', 'overtime', 'pass-slips', 'compliance-review', 'internal-reports'].includes(event.detail) && document.visibilityState === 'visible') load(true)
    }
    load()
    const interval = setInterval(loadVisible, 15000)
    document.addEventListener('visibilitychange', loadVisible)
    window.addEventListener(LIVE_REFRESH_EVENT, onLiveUpdate)
    return () => {
      cancelled = true
      clearInterval(interval)
      document.removeEventListener('visibilitychange', loadVisible)
      window.removeEventListener(LIVE_REFRESH_EVENT, onLiveUpdate)
    }
  }, [reload])

  const ready = Boolean(data)
  const pendingTotal = data
    ? QUEUES.reduce((total, queue) => total + data.queues.find(item => item.key === queue.key).total, 0)
    : 0

  return (
    <>
      <aside className="dashboard-pending-summary" aria-labelledby="pending-summary-title" aria-busy={loading}>
        <p className="dashboard-section-eyebrow">QUICK SETUP</p>
        <h2 id="pending-summary-title">Pending Requests</h2>
        {loading && <p role="status">Loading requests...</p>}
        {error && (
          <div role="alert">
            <p>{error}</p>
            {data
              ? <p>Showing last loaded information. Automatic updates will retry.</p>
              : <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReload(value => value + 1)}>Retry requests</button>}
          </div>
        )}
        {ready && (
          <>
            <div className="dashboard-pending-overview">
              <strong className="dashboard-pending-total">{pendingTotal}</strong>
              <p>{pendingTotal === 1 ? 'Request' : 'Requests'} awaiting<br />HR / admin approval</p>
            </div>
            <ul className="dashboard-summary-list">
              {QUEUES.map(queue => {
                const total = data.queues.find(item => item.key === queue.key).total
                return (
                <li key={queue.key} className={total ? 'has-pending' : ''}>
                  <Link to={`/${queue.key}`}>
                    <span className="dashboard-summary-icon" aria-hidden="true"><queue.Icon /></span>
                    <span>{queue.title}</span>
                    <strong>{total}</strong>
                    <span className="dashboard-summary-chevron" aria-hidden="true"><ChevronRightIcon /></span>
                  </Link>
                </li>
                )
              })}
            </ul>
            <div className="dashboard-proof-followup">
              <span>Documentation follow-up</span>
              <div className="dashboard-proof-review">
                <strong>{data.incomplete_proofs.overall_total ?? data.incomplete_proofs.total}</strong>
                <span>employees missing<br />PDS proof</span>
                <a href="#dashboard-missing-proofs" aria-label={`${data.incomplete_proofs.overall_total ?? data.incomplete_proofs.total} employees missing PDS proof`}>Review</a>
              </div>
              <p>Separate from approval requests.</p>
            </div>
            {!error && <p className="dashboard-live-status">Updates automatically every 15 seconds</p>}
          </>
        )}
      </aside>

      {data && (
        <>
          <section className="card dashboard-request-card dashboard-missing-proofs" id="dashboard-missing-proofs" aria-labelledby="missing-proofs-title" aria-busy={loading}>
            <div className="dashboard-request-heading">
              <div>
                <p className="dashboard-section-eyebrow">DOCUMENTATION FOLLOW-UP</p>
                <h2 id="missing-proofs-title">Incomplete PDS certification proof <span className="badge badge-warning">{data.incomplete_proofs.total}</span></h2>
                <p>Eligibility and learning / development entries without matching documents, including empty sections. Overdue employees missed the 3-working-day deadline for any PDS supporting document; late uploads remain allowed.</p>
              </div>
              <Link to="/documents">Document Repository</Link>
            </div>
            <EmployeeTable rows={proofRows} label="incomplete PDS employees"
              dateKey="updated_at" dateLabel="employee record last updated (not PDS-specific)" loading={loading}
              toolbarExtra={<label className="employee-table-sort">
                <span>Status</span>
                <select aria-label="Filter incomplete PDS employees by status" value={proofStatus} onChange={event => setProofStatus(event.target.value)}>
                  <option value="all">All</option>
                  <option value="incomplete">Incomplete</option>
                  <option value="overdue">Overdue{data.incomplete_proofs.overdue_total ? ` (${data.incomplete_proofs.overdue_total})` : ''}</option>
                </select>
              </label>}>
              {rows => (
              <table aria-label="Employees missing PDS certification proof">
                <thead><tr><th>Employee</th><th>Status</th><th>Missing proof</th><th>Action</th></tr></thead>
                <tbody>
                  {rows.map(employee => {
                    const overdue = employee.status === 'overdue'
                    return (
                    <tr key={employee.emp_id}>
                      <td><strong>{employee.employee_name}</strong><small>{employee.emp_id} | {employee.department || 'No office'}</small></td>
                      <td>{overdue
                        ? <><span className="badge badge-danger">Overdue</span>{employee.due_at && <small>Due {formatComplianceDeadline(employee.due_at)}</small>}</>
                        : <span className="badge badge-warning">Incomplete</span>}</td>
                      <td><RecordWarning overdue={overdue} label={overdue ? 'Overdue PDS supporting documents' : 'Missing PDS certification proof'} />{employee.detail}</td>
                      <td><Link to={`/employees/${encodeURIComponent(employee.emp_id)}?tab=documents`} aria-label={`View proof for ${employee.employee_name}`}>View proof</Link></td>
                    </tr>
                    )
                  })}
                  {!rows.length && <tr><td colSpan={4} className="dashboard-request-empty">
                    {proofRows.length ? 'No incomplete employees match this name or ID.'
                      : proofStatus === 'overdue' ? 'No employees with overdue supporting documents.'
                      : proofStatus === 'incomplete' ? 'No employees with incomplete certification proof.'
                      : data.incomplete_proofs.total ? 'No incomplete employees match this name or ID.' : 'No employees with missing certification proof.'}
                  </td></tr>}
                </tbody>
              </table>
              )}
            </EmployeeTable>
          </section>

          {QUEUES.map(queue => {
            const requests = data.queues.find(item => item.key === queue.key)
            return (
              <section key={queue.key} className={`card dashboard-request-card ${queue.className}`} aria-labelledby={`queue-${queue.key}`}>
                <div className="dashboard-request-heading">
                  <div>
                    <p className="dashboard-section-eyebrow">PENDING APPROVAL</p>
                    <h2 id={`queue-${queue.key}`}>{queue.title} <span className="badge badge-warning">{requests.total}</span></h2>
                    <p>Search and sort pending requests without reloading.</p>
                  </div>
                  <Link to={`/${queue.key}`} aria-label={`View all ${queue.title}`}>View all</Link>
                </div>
                <EmployeeTable rows={requests.rows} label={queue.title} dateKey="created_at" dateLabel="request filed"
                  defaultSort="oldest" loading={loading}>
                  {rows => (
                  <table aria-label={`Pending ${queue.title}`}>
                    <thead><tr><th>Employee / request</th><th>Request date</th><th>Action</th></tr></thead>
                    <tbody>
                      {rows.map(request => (
                        <tr key={request.id}>
                          <td><strong>{request.employee_name}</strong><small>{request.emp_id} | {request.department || 'No office'}</small><span className="dashboard-request-detail">{request.detail}</span></td>
                          <td>{formatDate(request.request_date)}</td>
                          <td><Link to={`/${queue.key}`} aria-label={`Review ${queue.title} for ${request.employee_name}`}>Review</Link></td>
                        </tr>
                      ))}
                      {!rows.length && <tr><td colSpan={3} className="dashboard-request-empty">No pending requests.</td></tr>}
                    </tbody>
                  </table>
                  )}
                </EmployeeTable>
              </section>
            )
          })}
        </>
      )}
    </>
  )
}
