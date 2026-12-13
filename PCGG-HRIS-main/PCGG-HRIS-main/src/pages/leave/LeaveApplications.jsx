import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiBlob, apiGet, apiPost, apiPut } from '../../utils/api'
import { saveBlob } from '../../utils/download'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import EmployeeTable from '../../components/EmployeeTable'
import RequestEmployeeSelect from '../../components/RequestEmployeeSelect'
import useVisibleRefresh from '../../hooks/useVisibleRefresh'
import { formatInclusiveDates, generateLeaveApplicationForm } from '../../utils/leaveForm'
import { previewApproval } from '../../modules/leave/leave-review'

const STATUS_BADGE = { Pending: 'badge-warning', Approved: 'badge-success', Rejected: 'badge-danger', Cancelled: 'badge-default' }
const FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png'

const number = value => Number(value ?? 0).toLocaleString('en-PH', { maximumFractionDigits: 3 })

function daysLabel(app, policy) {
  if (app.leave_code === 'TERMINAL') return 'All credits'
  if (app.days === null || app.days === undefined) return '—'
  const unit = policy?.types.find(type => type.code === app.leave_code)?.unit
  return `${number(app.days)} ${unit === 'calendar' ? 'calendar' : 'working'} day(s)`
}

async function downloadDocument(app, document, showError) {
  try {
    saveBlob(await apiBlob(`/leave/${app.id}/documents/${document.id}`), document.original_name)
  } catch (error) {
    showError(error.message)
  }
}

function SummaryCards({ summary }) {
  if (!summary) return null
  const usage = Object.fromEntries(summary.usage.map(item => [item.code, item]))
  const cards = [
    ['Vacation Leave credits', number(summary.balances.vacation_leave)],
    ['Sick Leave credits', number(summary.balances.sick_leave)],
    [`Forced leave taken (${summary.year})`, `${number(summary.forced_leave.taken)} / ${summary.forced_leave.required}`],
    ['Special Privilege Leave used', `${number((usage.SPL?.approved || 0) + (usage.SPL?.pending || 0))} / ${usage.SPL?.cap ?? 3}`],
  ]
  return (
    <div className="stat-grid" style={{ marginBottom: 'var(--space-md)' }}>
      {cards.map(([label, value]) => (
        <div className="stat-card" key={label}>
          <div className="stat-card-header"><div className="stat-card-label">{label}</div></div>
          <div className="stat-card-value">{value}</div>
        </div>
      ))}
    </div>
  )
}

export default function LeaveApplications() {
  const { user, isHR, hasRole } = useAuth()
  const [policy, setPolicy] = useState(null)
  const [applications, setApplications] = useState([])
  const [summary, setSummary] = useState(null)
  const [filters, setFilters] = useState({ status: '', year: '' })
  const [loading, setLoading] = useState(true)
  const [refreshError, setRefreshError] = useState('')
  const [dialog, setDialog] = useState(null) // { kind: 'file'|'review'|'documents'|'cancel'|'print', app? }
  const sequence = useRef(0)
  const { modal, showError, showSuccess } = useModal()
  const seesOthers = hasRole('Super Administrator', 'HR Administrator', 'Payroll Officer', 'Department Supervisor')

  const load = useCallback(async (background = false) => {
    const current = ++sequence.current
    if (!background) setLoading(true)
    const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value))
    try {
      const [policyData, list, own] = await Promise.all([
        apiGet('/leave/policy'), apiGet(`/leave${params.size ? `?${params}` : ''}`), apiGet('/leave/summary'),
      ])
      if (current !== sequence.current) return
      setPolicy(policyData)
      setApplications(list)
      setSummary(own)
      setRefreshError('')
    } catch (error) {
      if (current !== sequence.current) return
      if (background) setRefreshError('Automatic refresh failed. Retrying shortly.')
      else showError(error.message)
    } finally {
      if (current === sequence.current) setLoading(false)
    }
  }, [filters])

  useEffect(() => { load() }, [load])
  useVisibleRefresh(() => load(true), 15000, ['leave'], Boolean(refreshError))

  const finish = message => {
    setDialog(null)
    if (message) showSuccess(message)
    load(true)
  }

  if (loading && !policy) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      {refreshError && <p role="alert">{refreshError}</p>}
      <PageGuide pageId="leave-applications" />
      <div className="page-header">
        <div className="page-header-left">
          <h2>Leave</h2>
          <p>Apply for leave on CS Form No. 6 (Revised 2020) and track HR action on your applications</p>
        </div>
        <button className="btn btn-primary" onClick={() => setDialog({ kind: 'file' })}>+ File Leave Application</button>
      </div>

      <SummaryCards summary={summary} />

      <div className="card">
        <div className="filter-bar" style={{ display: 'flex', gap: 12, padding: '12px 16px', flexWrap: 'wrap' }}>
          <label>Status{' '}
            <select value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value })}>
              <option value="">All</option>
              {Object.keys(STATUS_BADGE).map(status => <option key={status}>{status}</option>)}
            </select>
          </label>
          <label>Year{' '}
            <input type="number" min="2000" max="2100" placeholder="Any" value={filters.year} style={{ width: 96 }}
              onChange={event => setFilters({ ...filters, year: event.target.value.length === 4 || !event.target.value ? event.target.value : filters.year })} />
          </label>
        </div>
        <EmployeeTable rows={applications} label="leave applications" dateKey="created_at" dateLabel="application filed" defaultSort="newest">
          {rows => (
            <table>
              <thead>
                <tr>
                  <th>Leave ID</th>
                  {seesOthers && <th>Employee</th>}
                  <th>Type of Leave</th>
                  <th>Inclusive Dates</th>
                  <th>Days</th>
                  <th style={{ textAlign: 'center' }}>Status</th>
                  <th>Pay</th>
                  <th style={{ textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(app => (
                  <tr key={app.id}>
                    <td style={{ fontSize: 13 }}>{app.leave_id}<div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Filed {app.date_filed || '—'}</div></td>
                    {seesOthers && (
                      <td>
                        <div style={{ fontWeight: 500 }}>{app.employee_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{app.emp_id}</div>
                      </td>
                    )}
                    <td style={{ fontSize: 13 }}>{app.leave_type}</td>
                    <td style={{ fontSize: 13 }}>{formatInclusiveDates(app.start_date, app.end_date) || '—'}</td>
                    <td style={{ fontSize: 13 }}>{daysLabel(app, policy)}</td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={`badge ${STATUS_BADGE[app.status] || 'badge-default'}`}>{app.status}</span>
                      {app.missing_documents?.length > 0 && (
                        <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 4 }}>
                          {app.missing_documents.length} required document(s) missing
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {app.status === 'Approved' && app.hr_action
                        ? <>{number(app.hr_action.approved_days_with_pay)} with pay
                          {Number(app.hr_action.approved_days_without_pay) > 0 && <div style={{ color: 'var(--danger)' }}>{number(app.hr_action.approved_days_without_pay)} without pay</div>}</>
                        : app.status === 'Rejected' ? <span style={{ color: 'var(--text-muted)' }}>{app.hr_action?.disapproval_reason || '—'}</span> : '—'}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-secondary btn-sm" aria-label={`Print CS Form 6 for ${app.leave_id}`}
                          onClick={() => setDialog({ kind: 'print', app })}>Print form</button>
                        {(app.can_upload || (app.can_view_documents && app.attachments?.length > 0)) && (
                          <button type="button" className="btn btn-secondary btn-sm" aria-label={`Documents for ${app.leave_id}`}
                            onClick={() => setDialog({ kind: 'documents', app })}>Documents ({app.attachments?.length || 0})</button>
                        )}
                        {app.can_review && (
                          <button type="button" className="btn btn-primary btn-sm" aria-label={`Review ${app.leave_id}`}
                            onClick={() => setDialog({ kind: 'review', app })}>Review</button>
                        )}
                        {app.can_cancel && (
                          <button type="button" className="btn btn-danger btn-sm" aria-label={`Cancel ${app.leave_id}`}
                            onClick={() => setDialog({ kind: 'cancel', app })}>Cancel</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={seesOthers ? 8 : 7} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No leave applications found.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </EmployeeTable>
      </div>

      {dialog?.kind === 'file' && policy && (
        <FileLeaveModal policy={policy} user={user} canFileForOthers={isHR()} onClose={() => setDialog(null)} onFiled={finish} />
      )}
      {dialog?.kind === 'review' && (
        <ReviewModal app={dialog.app} policy={policy} onClose={() => setDialog(null)} onDone={finish} />
      )}
      {dialog?.kind === 'documents' && (
        <DocumentsModal app={dialog.app} onClose={() => setDialog(null)}
          onChanged={updated => { setDialog({ kind: 'documents', app: updated }); load(true) }} />
      )}
      {dialog?.kind === 'cancel' && (
        <CancelModal app={dialog.app} onClose={() => setDialog(null)} onDone={finish} />
      )}
      {dialog?.kind === 'print' && (
        <PrintModal app={dialog.app} user={user} onClose={() => setDialog(null)} />
      )}
    </>
  )
}

function DetailField({ field, value, onChange }) {
  const id = `leave-detail-${field.key}`
  if (field.type === 'choice') {
    return (
      <fieldset className="form-group" style={{ border: 0, padding: 0 }}>
        <legend style={{ fontSize: 13, fontWeight: 500 }}>{field.label}{field.required ? ' *' : ''}</legend>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          {field.options.map(option => (
            <label key={option.value} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="radio" name={id} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>
    )
  }
  if (field.type === 'boolean') {
    return (
      <label className="form-group" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input type="checkbox" checked={value === true} onChange={event => onChange(event.target.checked)} />
        {field.label}
      </label>
    )
  }
  return (
    <div className="form-group">
      <label htmlFor={id}>{field.label}{field.required ? ' *' : ''}</label>
      <input id={id} type={field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : 'text'}
        min={field.type === 'number' ? 0 : undefined} step={field.type === 'number' ? 1 : undefined}
        maxLength={field.type === 'text' ? 500 : undefined}
        value={value ?? ''} onChange={event => onChange(event.target.value)} />
    </div>
  )
}

function FileLeaveModal({ policy, user, canFileForOthers, onClose, onFiled }) {
  const [empId, setEmpId] = useState(user.emp_id)
  const [code, setCode] = useState('')
  const [details, setDetails] = useState({})
  const [dates, setDates] = useState({ start_date: '', end_date: '' })
  const [commutation, setCommutation] = useState('Not Requested')
  const [files, setFiles] = useState({})
  const [preview, setPreview] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const check = useRef(0)
  const { modal, showError } = useModal()
  const type = policy.types.find(item => item.code === code) || null

  const payload = useMemo(() => {
    const body = { leave_code: code, details, commutation }
    if (empId && empId !== user.emp_id) body.emp_id = empId
    if (type && type.unit !== 'none') Object.assign(body, dates)
    if (code === 'MONETIZATION') body.details = { vl_days: Number(details.vl_days) || 0, sl_days: Number(details.sl_days) || 0 }
    return body
  }, [code, details, commutation, dates, empId, user.emp_id, type])

  useEffect(() => {
    if (!code) { setPreview(null); return undefined }
    const current = ++check.current
    const timer = setTimeout(() => {
      apiPost('/leave/validate', payload)
        .then(result => { if (current === check.current) setPreview(result) })
        .catch(error => { if (current === check.current) setPreview({ errors: [error.message], flags: [], documents: [] }) })
    }, 250)
    return () => clearTimeout(timer)
  }, [payload, code])

  const visibleFields = (type?.fields || []).filter(field =>
    field.key !== 'emergency_reason' || details.emergency === true)
  const missingFiles = (preview?.documents || []).filter(document => document.required && !files[document.kind])
  const blocked = !code || !preview || preview.errors?.length > 0 || missingFiles.length > 0

  const submit = async event => {
    event.preventDefault()
    if (blocked) return
    setSubmitting(true)
    try {
      const filed = await apiPost('/leave', payload)
      const failures = []
      for (const [kind, file] of Object.entries(files)) {
        const form = new FormData()
        form.append('kind', kind)
        form.append('file', file)
        try {
          await apiPost(`/leave/${filed.id}/documents`, form)
        } catch (error) {
          failures.push(`${file.name}: ${error.message}`)
        }
      }
      onFiled(failures.length
        ? `Leave application ${filed.leave_id} was filed, but some documents did not upload. Add them from "Documents".\n${failures.join('\n')}`
        : `Leave application ${filed.leave_id} was filed and is pending HR action.`)
    } catch (error) {
      showError(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" role="dialog" aria-label="File leave application" style={{ maxWidth: 680 }} onClick={event => event.stopPropagation()}>
        <div className="modal-header">
          <h3>Application for Leave (CS Form No. 6)</h3>
          <button className="close-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={submit}>
          <div className="modal-body">
            {canFileForOthers && <RequestEmployeeSelect value={empId} onChange={value => setEmpId(value || user.emp_id)} showError={showError} />}

            <div className="form-group">
              <label htmlFor="leave-type">6.A Type of leave *</label>
              <select id="leave-type" value={code} required onChange={event => {
                setCode(event.target.value); setDetails({}); setFiles({}); setPreview(null)
              }}>
                <option value="">Select type of leave…</option>
                {policy.types.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
              </select>
              {type && (
                <p className="text-muted" style={{ fontSize: 12, margin: '6px 0 0' }}>
                  {type.basis && <><em>{type.basis}</em><br /></>}{type.rule}
                </p>
              )}
            </div>

            {visibleFields.length > 0 && <h4 style={{ margin: '12px 0 4px', fontSize: 14 }}>6.B Details of leave</h4>}
            {visibleFields.map(field => (
              <DetailField key={field.key} field={field} value={details[field.key]}
                onChange={value => setDetails(current => ({ ...current, [field.key]: value }))} />
            ))}

            {type && type.unit !== 'none' && (
              <>
                <h4 style={{ margin: '12px 0 4px', fontSize: 14 }}>6.C Inclusive dates</h4>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <div className="form-group" style={{ flex: 1, minWidth: 180 }}>
                    <label htmlFor="leave-start">From *</label>
                    <input id="leave-start" type="date" required value={dates.start_date}
                      onChange={event => setDates(current => ({ start_date: event.target.value, end_date: current.end_date || event.target.value }))} />
                  </div>
                  <div className="form-group" style={{ flex: 1, minWidth: 180 }}>
                    <label htmlFor="leave-end">To *</label>
                    <input id="leave-end" type="date" required min={dates.start_date || undefined} value={dates.end_date}
                      onChange={event => setDates(current => ({ ...current, end_date: event.target.value }))} />
                  </div>
                </div>
              </>
            )}

            {type && (
              <fieldset className="form-group" style={{ border: 0, padding: 0 }}>
                <legend style={{ fontSize: 14, fontWeight: 600 }}>6.D Commutation</legend>
                {['Not Requested', 'Requested'].map(value => (
                  <label key={value} style={{ marginRight: 16 }}>
                    <input type="radio" name="leave-commutation" checked={commutation === value} onChange={() => setCommutation(value)} /> {value}
                  </label>
                ))}
              </fieldset>
            )}

            {preview && (
              <div aria-live="polite" style={{ background: 'var(--surface2)', borderRadius: 8, padding: '10px 14px', fontSize: 13 }}>
                {preview.days > 0 && (
                  <div><strong>{number(preview.days)}</strong> {type?.unit === 'calendar' ? 'calendar' : type?.unit === 'none' ? '' : 'working'} day(s)
                    {type?.credit && <> · <strong>{number(preview.days_with_pay)}</strong> with pay
                      {preview.days_without_pay > 0 && <span style={{ color: 'var(--danger)' }}> · {number(preview.days_without_pay)} without pay (insufficient {type.credit} credits)</span>}</>}
                    {preview.balances && <span className="text-muted"> · Credits: VL {number(preview.balances.vacation_leave)}, SL {number(preview.balances.sick_leave)}</span>}
                  </div>
                )}
                {preview.errors?.length > 0 && (
                  <ul role="alert" style={{ color: 'var(--danger)', margin: '6px 0 0', paddingLeft: 18 }}>
                    {preview.errors.map(message => <li key={message}>{message}</li>)}
                  </ul>
                )}
                {preview.flags?.length > 0 && (
                  <ul style={{ color: 'var(--warning, #b45309)', margin: '6px 0 0', paddingLeft: 18 }}>
                    {preview.flags.map(flag => <li key={flag.code}>{flag.message}</li>)}
                  </ul>
                )}
              </div>
            )}

            {preview?.documents?.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <h4 style={{ margin: '0 0 6px', fontSize: 14 }}>Supporting documents</h4>
                {preview.documents.map(document => (
                  <div className="form-group" key={document.kind}>
                    <label htmlFor={`leave-file-${document.kind}`}>{document.label}{document.required ? ' *' : ' (optional)'}</label>
                    <input id={`leave-file-${document.kind}`} type="file" accept={FILE_ACCEPT}
                      onChange={event => {
                        const file = event.target.files?.[0]
                        setFiles(current => {
                          const next = { ...current }
                          if (file) next[document.kind] = file
                          else delete next[document.kind]
                          return next
                        })
                      }} />
                  </div>
                ))}
                <p className="text-muted" style={{ fontSize: 12, margin: 0 }}>PDF, JPG or PNG, up to 10 MB each.</p>
              </div>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={blocked || submitting}>
              {submitting ? 'Submitting…' : 'Submit Application'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function ReviewModal({ app, policy, onClose, onDone }) {
  const [balances, setBalances] = useState(null)
  const [decision, setDecision] = useState('Approved')
  const [daysWithPay, setDaysWithPay] = useState('')
  const [othersSpecify, setOthersSpecify] = useState('')
  const [reason, setReason] = useState('')
  const [remarks, setRemarks] = useState('')
  const [saving, setSaving] = useState(false)
  const { modal, showError } = useModal()
  const type = policy?.types.find(item => item.code === app.leave_code) || null

  useEffect(() => {
    let active = true
    apiGet(`/leave/summary?emp_id=${encodeURIComponent(app.emp_id)}`)
      .then(data => { if (active) setBalances(data.balances) })
      .catch(error => { if (active) showError(error.message) })
    return () => { active = false }
  }, [app.emp_id])

  const preview = balances ? previewApproval(app, type, balances, daysWithPay) : null
  const missing = app.missing_documents || []

  const submit = async event => {
    event.preventDefault()
    setSaving(true)
    try {
      const body = decision === 'Approved'
        ? { decision, remarks, others_specify: othersSpecify, ...(preview?.adjustable && daysWithPay !== '' ? { days_with_pay: Number(daysWithPay) } : {}) }
        : { decision, disapproval_reason: reason, remarks }
      const result = await apiPut(`/leave/${app.id}/review`, body)
      onDone(`Leave application ${result.leave_id} was ${decision === 'Approved' ? 'approved' : 'disapproved'}.`)
    } catch (error) {
      showError(error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" role="dialog" aria-label="Review leave application" style={{ maxWidth: 640 }} onClick={event => event.stopPropagation()}>
        <div className="modal-header">
          <h3>Act on Leave Application</h3>
          <button className="close-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={submit}>
          <div className="modal-body">
            <div style={{ background: 'var(--surface2)', borderRadius: 6, padding: '10px 14px', marginBottom: 12, fontSize: 13 }}>
              <div><strong>{app.leave_id}</strong> · {app.employee_name} ({app.emp_id})</div>
              <div>{app.leave_type} · {formatInclusiveDates(app.start_date, app.end_date) || 'No inclusive dates'} · {daysLabel(app, policy)}</div>
              <div>Filed {app.date_filed} · Commutation: {app.commutation || 'Not Requested'}</div>
              {(app.filing_flags || []).map(flag => <div key={flag.code} style={{ color: 'var(--warning, #b45309)' }}>⚠ {flag.message}</div>)}
            </div>

            {missing.length > 0 && (
              <div role="alert" className="alert alert-warning" style={{ fontSize: 13 }}>
                Missing required documents — approval is blocked until they are attached:
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{missing.map(item => <li key={item.kind}>{item.label}</li>)}</ul>
              </div>
            )}

            {app.attachments?.length > 0 && (
              <div style={{ marginBottom: 12, fontSize: 13 }}>
                <strong>Supporting documents</strong>
                {app.attachments.map(document => (
                  <div key={document.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>
                    <span>{document.original_name} <span className="text-muted">({document.kind.replaceAll('_', ' ')})</span></span>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => downloadDocument(app, document, showError)}>Download</button>
                  </div>
                ))}
              </div>
            )}

            <fieldset className="form-group" style={{ border: 0, padding: 0 }}>
              <legend style={{ fontWeight: 600, fontSize: 14 }}>7.B Recommendation</legend>
              <label style={{ marginRight: 16 }}><input type="radio" name="leave-decision" checked={decision === 'Approved'} onChange={() => setDecision('Approved')} /> For approval</label>
              <label><input type="radio" name="leave-decision" checked={decision === 'Rejected'} onChange={() => setDecision('Rejected')} /> For disapproval</label>
            </fieldset>

            {decision === 'Approved' && preview && (
              <>
                <h4 style={{ margin: '8px 0 4px', fontSize: 14 }}>7.A Certification of leave credits (as of today)</h4>
                <table style={{ fontSize: 13, marginBottom: 12 }}>
                  <thead><tr><th></th><th>Vacation Leave</th><th>Sick Leave</th></tr></thead>
                  <tbody>
                    <tr><td>Total Earned</td><td>{number(preview.certification.vl.earned)}</td><td>{number(preview.certification.sl.earned)}</td></tr>
                    <tr><td>Less this application</td><td>{number(preview.certification.vl.less)}</td><td>{number(preview.certification.sl.less)}</td></tr>
                    <tr><td>Balance</td><td>{number(preview.certification.vl.balance)}</td><td>{number(preview.certification.sl.balance)}</td></tr>
                  </tbody>
                </table>
                <h4 style={{ margin: '8px 0 4px', fontSize: 14 }}>7.C Approved for</h4>
                {preview.adjustable ? (
                  <div className="form-group">
                    <label htmlFor="leave-with-pay">Days with pay (0–{preview.maxWithPay})</label>
                    <input id="leave-with-pay" type="number" min="0" max={preview.maxWithPay} step="1"
                      placeholder={String(preview.maxWithPay)} value={daysWithPay} onChange={event => setDaysWithPay(event.target.value)} />
                  </div>
                ) : null}
                <p style={{ fontSize: 13, margin: '0 0 8px' }}>
                  <strong>{number(preview.withPay)}</strong> day(s) with pay · <strong>{number(preview.withoutPay)}</strong> day(s) without pay
                </p>
                <div className="form-group">
                  <label htmlFor="leave-others">Others (specify, optional)</label>
                  <input id="leave-others" maxLength={200} value={othersSpecify} onChange={event => setOthersSpecify(event.target.value)} />
                </div>
              </>
            )}

            {decision === 'Rejected' && (
              <div className="form-group">
                <label htmlFor="leave-disapproval">7.D Disapproved due to *</label>
                <textarea id="leave-disapproval" rows="3" maxLength={500} required value={reason} onChange={event => setReason(event.target.value)} />
              </div>
            )}

            <div className="form-group">
              <label htmlFor="leave-remarks">Internal remarks (optional)</label>
              <textarea id="leave-remarks" rows="2" maxLength={1000} value={remarks} onChange={event => setRemarks(event.target.value)} />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className={`btn ${decision === 'Approved' ? 'btn-success' : 'btn-danger'}`}
              disabled={saving || !balances || (decision === 'Approved' && missing.length > 0)}>
              {saving ? 'Saving…' : decision === 'Approved' ? 'Approve' : 'Disapprove'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function DocumentsModal({ app, onClose, onChanged }) {
  const kinds = [...(app.required_documents || []), { kind: 'other', label: 'Other supporting document' }]
  const [kind, setKind] = useState(app.missing_documents?.[0]?.kind || kinds[0].kind)
  const [file, setFile] = useState(null)
  const [uploading, setUploading] = useState(false)
  const { modal, showError } = useModal()

  const upload = async event => {
    event.preventDefault()
    if (!file) return
    setUploading(true)
    try {
      const form = new FormData()
      form.append('kind', kind)
      form.append('file', file)
      const updated = await apiPost(`/leave/${app.id}/documents`, form)
      setFile(null)
      onChanged(updated)
    } catch (error) {
      showError(error.message)
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" role="dialog" aria-label="Leave documents" style={{ maxWidth: 560 }} onClick={event => event.stopPropagation()}>
        <div className="modal-header">
          <h3>Supporting Documents — {app.leave_id}</h3>
          <button className="close-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-body">
          {app.missing_documents?.length > 0 && (
            <div className="alert alert-warning" style={{ fontSize: 13 }}>
              Still required:<ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{app.missing_documents.map(item => <li key={item.kind}>{item.label}</li>)}</ul>
            </div>
          )}
          {(app.attachments || []).length === 0 && <p className="text-muted">No documents attached yet.</p>}
          {(app.attachments || []).map(document => (
            <div key={document.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
              <span>{document.original_name}<div className="text-muted" style={{ fontSize: 11 }}>{document.kind.replaceAll('_', ' ')}</div></span>
              {app.can_view_documents && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => downloadDocument(app, document, showError)}>Download</button>
              )}
            </div>
          ))}
          {app.can_upload && (
            <form onSubmit={upload} style={{ marginTop: 16 }}>
              <div className="form-group">
                <label htmlFor="leave-doc-kind">Requirement</label>
                <select id="leave-doc-kind" value={kind} onChange={event => setKind(event.target.value)}>
                  {kinds.map(item => <option key={item.kind} value={item.kind}>{item.label}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="leave-doc-file">File (PDF, JPG or PNG, up to 10 MB)</label>
                <input id="leave-doc-file" type="file" accept={FILE_ACCEPT} onChange={event => setFile(event.target.files?.[0] || null)} />
              </div>
              <button type="submit" className="btn btn-primary" disabled={!file || uploading}>{uploading ? 'Uploading…' : 'Upload document'}</button>
            </form>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}

function CancelModal({ app, onClose, onDone }) {
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const { modal, showError } = useModal()
  const approved = app.status === 'Approved'

  const submit = async event => {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await apiPut(`/leave/${app.id}/cancel`, { reason })
      onDone(`Leave application ${result.leave_id} was cancelled.${approved ? ' Deducted leave credits were restored.' : ''}`)
    } catch (error) {
      showError(error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" role="dialog" aria-label="Cancel leave application" style={{ maxWidth: 460 }} onClick={event => event.stopPropagation()}>
        <div className="modal-header">
          <h3>Cancel {app.leave_id}</h3>
          <button className="close-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={submit}>
          <div className="modal-body">
            <p style={{ fontSize: 13, marginTop: 0 }}>
              {approved
                ? 'This leave is already approved. Cancelling it (e.g. recalled in the exigency of the service) restores the VL/SL credits HRIS deducted.'
                : 'This withdraws the pending application.'}
            </p>
            <div className="form-group">
              <label htmlFor="leave-cancel-reason">Reason{approved ? ' *' : ' (optional)'}</label>
              <textarea id="leave-cancel-reason" rows="3" maxLength={500} required={approved} value={reason} onChange={event => setReason(event.target.value)} />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Keep application</button>
            <button type="submit" className="btn btn-danger" disabled={saving}>{saving ? 'Cancelling…' : 'Cancel application'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function PrintModal({ app, user, onClose }) {
  const frame = useRef(null)
  const html = useMemo(() => generateLeaveApplicationForm(app, {
    generatedAt: new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }),
    generatedBy: [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.emp_id,
  }), [app, user])
  const print = () => {
    frame.current?.contentWindow?.focus()
    frame.current?.contentWindow?.print()
  }
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Leave application form" style={{ maxWidth: 940 }} onClick={event => event.stopPropagation()}>
        <div className="modal-header">
          <h3>CS Form No. 6 — {app.leave_id}</h3>
          <button className="close-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-body">
          <p className="text-muted" style={{ marginTop: 0, fontSize: 13 }}>
            Application for Leave (A4, 2 pages: form and instructions). Print at 100% scale for signing, or choose "Save as PDF" in the print dialog.
          </p>
          <iframe ref={frame} title="Leave application form preview" srcDoc={html} sandbox="allow-same-origin allow-modals"
            style={{ width: '100%', height: '65vh', border: '1px solid var(--border)', borderRadius: 6, background: '#e5e7eb' }} />
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
          <button type="button" className="btn btn-primary" onClick={print}>Print / Save as PDF</button>
        </div>
      </div>
    </div>
  )
}
