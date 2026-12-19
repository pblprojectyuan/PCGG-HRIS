import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, formatDate } from '../utils/api'
import EmployeeTable, { RecordWarning } from '../components/EmployeeTable'
import { BriefcaseIcon, ChevronRightIcon, ClockIcon, FileTextIcon } from '../components/Icons'
import { LIVE_REFRESH_EVENT } from '../utils/live-refresh-events'
import { formatComplianceDeadline } from '../modules/compliance-records/document-rules'

const QUEUES = [
  { key: 'pass-slips', title: 'O.B. slips', short: 'O.B. slip', Icon: BriefcaseIcon },
  { key: 'overtime', title: 'Overtime filings', short: 'Overtime', Icon: ClockIcon },
  { key: 'dtr-corrections', title: 'DTR corrections', short: 'DTR correction', Icon: FileTextIcon },
]

// "Eligibility: 1 missing; Learning and development: 2 missing" -> chips.
// Matches both the short labels and the official CS Form 212 section names.
const SECTION_SHORT = [
  [/eligib/i, 'Eligibility'],
  [/work experience/i, 'Work exp.'],
  [/learning|l&d|training/i, 'L&D'],
  [/voluntary/i, 'Voluntary'],
  [/educational|education/i, 'Education'],
  [/government id/i, 'IDs'],
]
const shortSection = name => SECTION_SHORT.find(([pattern]) => pattern.test(name))?.[1] || name
export function missingProofChips(detail) {
  return String(detail || '').split(';').map(part => part.trim()).filter(Boolean).map(part => {
    const match = part.match(/^(.*?):\s*(\d+)\s*missing$/i)
    if (!match) return { label: part, count: null, full: part }
    const name = match[1].trim()
    const count = Number(match[2])
    return { label: shortSection(name), count, full: `${name}: ${count} missing` }
  })
}

export default function DashboardRequests() {
  const [data, setData] = useState(null)
  const [reload, setReload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [proofStatus, setProofStatus] = useState('all')
  const [queueTab, setQueueTab] = useState('all')
  const approvalsRef = useRef(null)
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
  const queueTotal = key => data?.queues.find(item => item.key === key)?.total ?? 0
  const pendingTotal = data ? QUEUES.reduce((total, queue) => total + queueTotal(queue.key), 0) : 0
  const activeQueue = QUEUES.find(queue => queue.key === queueTab) || null
  const approvalRows = useMemo(() => {
    if (!data) return []
    return QUEUES.filter(queue => queueTab === 'all' || queue.key === queueTab).flatMap(queue =>
      (data.queues.find(item => item.key === queue.key)?.rows || []).map(row => ({ ...row, queue, rowKey: `${queue.key}-${row.id}` })))
  }, [data, queueTab])
  const openQueue = key => {
    setQueueTab(key)
    const target = approvalsRef.current
    if (!target) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    target.querySelector(`[data-tab="${key}"]`)?.focus({ preventScroll: true })
  }
  const tabs = [{ key: 'all', title: 'All', total: pendingTotal }, ...QUEUES.map(queue => ({ key: queue.key, title: queue.title, total: queueTotal(queue.key) }))]
  const onTabKey = event => {
    const index = tabs.findIndex(tab => tab.key === queueTab)
    const next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1
      : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null
    if (next === null) return
    event.preventDefault()
    const tab = tabs[(next + tabs.length) % tabs.length]
    setQueueTab(tab.key)
    approvalsRef.current?.querySelector(`[data-tab="${tab.key}"]`)?.focus()
  }

  return (
    <>
      <aside className="dashboard-pending-summary" aria-labelledby="pending-summary-title" aria-busy={loading}>
        <p className="dashboard-section-eyebrow">APPROVAL QUEUE</p>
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
                const total = queueTotal(queue.key)
                return (
                <li key={queue.key} className={total ? 'has-pending' : ''}>
                  <button type="button" onClick={() => openQueue(queue.key)} aria-label={`Show pending ${queue.title} (${total})`}>
                    <span className="dashboard-summary-icon" aria-hidden="true"><queue.Icon /></span>
                    <span>{queue.title}</span>
                    <strong>{total}</strong>
                    <span className="dashboard-summary-chevron" aria-hidden="true"><ChevronRightIcon /></span>
                  </button>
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
              <Link to="/documents" className="dashboard-link">Document Repository</Link>
            </div>
            <EmployeeTable rows={proofRows} label="incomplete PDS employees" searchVariant="inline"
              searchPlaceholder="Search employee, ID, or department..."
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
              <table aria-label="Employees missing PDS certification proof" className="dashboard-proof-table">
                <colgroup><col className="col-employee" /><col className="col-status" /><col /><col className="col-action" /></colgroup>
                <thead><tr><th scope="col">Employee</th><th scope="col">Status</th><th scope="col">Missing proof</th><th scope="col" className="col-action-head">Action</th></tr></thead>
                <tbody>
                  {rows.map(employee => {
                    const overdue = employee.status === 'overdue'
                    return (
                    <tr key={employee.emp_id}>
                      <td><strong>{employee.employee_name}</strong><small>{employee.emp_id} | {employee.department || 'No office'}</small></td>
                      <td>{overdue
                        ? <><span className="badge badge-danger">Overdue</span>{employee.due_at && <small>Due {formatComplianceDeadline(employee.due_at)}</small>}</>
                        : <span className="badge badge-warning">Incomplete</span>}</td>
                      <td>
                        <div className="dashboard-proof-chips">
                          <RecordWarning overdue={overdue} label={overdue ? 'Overdue PDS supporting documents' : 'Missing PDS certification proof'} />
                          {missingProofChips(employee.detail).map(chip => (
                            <span key={chip.full} className={`dashboard-proof-chip${overdue ? ' is-overdue' : ''}`} title={chip.full}>
                              <span aria-hidden="true">{chip.label}{chip.count !== null && <>: <b>{chip.count}</b></>}</span>
                              <span className="doc-sr-only">{chip.full}</span>
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="col-action-cell"><Link className="dashboard-link" to={`/employees/${encodeURIComponent(employee.emp_id)}?tab=documents`} aria-label={`View proof for ${employee.employee_name}`}>View proof</Link></td>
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

          <section ref={approvalsRef} className="card dashboard-request-card dashboard-approvals" id="dashboard-approvals" aria-labelledby="approvals-title">
            <div className="dashboard-request-heading">
              <div>
                <p className="dashboard-section-eyebrow">PENDING APPROVAL</p>
                <h2 id="approvals-title">Pending approvals <span className="badge badge-warning">{pendingTotal}</span></h2>
                <p>Search and sort pending requests without reloading.</p>
              </div>
              <div className="dashboard-viewall">
                {(activeQueue ? [activeQueue] : QUEUES).map(queue => (
                  <Link key={queue.key} className="dashboard-link" to={`/${queue.key}`} aria-label={`View all ${queue.title}`}>
                    {activeQueue ? 'View all' : queue.short}
                  </Link>
                ))}
              </div>
            </div>
            <div className="dashboard-tabs" role="tablist" aria-label="Pending approval type" onKeyDown={onTabKey}>
              {tabs.map(tab => (
                <button key={tab.key} type="button" role="tab" data-tab={tab.key} id={`approvals-tab-${tab.key}`}
                  aria-selected={queueTab === tab.key} aria-controls="approvals-panel" tabIndex={queueTab === tab.key ? 0 : -1}
                  className={`dashboard-tab${queueTab === tab.key ? ' is-active' : ''}`} onClick={() => setQueueTab(tab.key)}>
                  {tab.title} <span className="dashboard-tab-count">{tab.total}</span>
                </button>
              ))}
            </div>
            <div id="approvals-panel" role="tabpanel" aria-labelledby={`approvals-tab-${queueTab}`}>
              <EmployeeTable key={queueTab} rows={approvalRows} label={activeQueue ? activeQueue.title : 'pending approvals'}
                searchVariant="inline" searchPlaceholder="Search employee, ID, or department..."
                getSearchKey={row => row.rowKey} dateKey="created_at" dateLabel="request filed" defaultSort="oldest" loading={loading}>
                {rows => (
                <table aria-label={activeQueue ? `Pending ${activeQueue.title}` : 'Pending approvals'} className="dashboard-approvals-table">
                  <colgroup><col /><col className="col-type" /><col className="col-date" /><col className="col-action" /></colgroup>
                  <thead><tr><th scope="col">Employee / request</th><th scope="col">Type</th><th scope="col">Request date</th><th scope="col" className="col-action-head">Action</th></tr></thead>
                  <tbody>
                    {rows.map(request => (
                      <tr key={request.rowKey}>
                        <td><strong>{request.employee_name}</strong><small>{request.emp_id} | {request.department || 'No office'}</small><span className="dashboard-request-detail">{request.detail}</span></td>
                        <td><span className={`dashboard-type-pill is-${request.queue.key}`}>{request.queue.short}</span></td>
                        <td>{formatDate(request.request_date)}</td>
                        <td className="col-action-cell"><Link className="dashboard-link" to={`/${request.queue.key}`} aria-label={`Review ${request.queue.title} for ${request.employee_name}`}>Review</Link></td>
                      </tr>
                    ))}
                    {!rows.length && <tr><td colSpan={4} className="dashboard-request-empty">
                      {approvalRows.length ? 'No pending requests match this search.' : activeQueue ? `No pending ${activeQueue.title}.` : 'No pending requests.'}
                    </td></tr>}
                  </tbody>
                </table>
                )}
              </EmployeeTable>
            </div>
          </section>
        </>
      )}
    </>
  )
}
