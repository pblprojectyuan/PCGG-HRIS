import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import useVisibleRefresh from '../../hooks/useVisibleRefresh'
import useNotificationActions from '../../hooks/useNotificationActions'
import NotificationItem from '../../components/NotificationItem'
import Pagination from '../../components/Pagination'
import {
  CATEGORY_LABELS, NOTIFICATIONS_CHANGED, PRIORITY_LABELS, safeInternalPath,
} from '../../modules/notifications/notification-rules'
import '../../components/Notifications.css'

const PER_PAGE = 10
const ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer', 'Finance / Auditor', 'Department Supervisor', 'Regular Employee']

export default function NotificationsPage() {
  const { isHR } = useAuth()
  const navigate = useNavigate()
  const [filters, setFilters] = useState({ status: 'all', category: '', priority: '' })
  const [page, setPage] = useState(1)
  const [state, setState] = useState({ items: [], unread: 0 })
  const [total, setTotal] = useState(0)
  const [status, setStatus] = useState('loading')
  const actions = useNotificationActions(state, setState)

  const load = useCallback(async () => {
    const query = new URLSearchParams({ page: String(page), per_page: String(PER_PAGE), status: filters.status })
    if (filters.category) query.set('category', filters.category)
    if (filters.priority) query.set('priority', filters.priority)
    try {
      const result = await apiGet(`/notifications?${query}`)
      if (result.data.length === 0 && page > 1) { setPage(page - 1); return }
      setState({ items: result.data, unread: result.unread_count })
      setTotal(result.total)
      setStatus('ready')
    } catch {
      setStatus(current => (current === 'ready' ? current : 'error'))
    }
  }, [page, filters])

  useEffect(() => { setStatus(current => (current === 'ready' ? current : 'loading')); load() }, [load])
  useVisibleRefresh(load, 60000, ['notifications'])
  useEffect(() => {
    window.addEventListener(NOTIFICATIONS_CHANGED, load)
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, load)
  }, [load])

  const setFilter = (key, value) => { setPage(1); setFilters(current => ({ ...current, [key]: value })) }

  const openItem = item => {
    const path = safeInternalPath(item.action_url)
    if (!item.is_read) {
      setState(current => ({ items: current.items.map(entry => entry.id === item.id ? { ...entry, is_read: true } : entry), unread: Math.max(0, current.unread - 1) }))
      apiPut(`/notifications/${item.id}/read`).then(() => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))).catch(() => load())
    }
    if (path) navigate(path)
  }

  const filtered = filters.status === 'unread' || filters.category || filters.priority

  return (
    <>
    <PageGuide pageId="notifications" />
    <div className="card notif-page">
      <div className="card-header">
        <h2 style={{ margin: 0 }}>Notifications</h2>
        <button type="button" className="btn btn-secondary btn-sm" onClick={actions.markAllRead} disabled={state.unread === 0}>
          Mark all as read{state.unread > 0 ? ` (${state.unread})` : ''}
        </button>
      </div>

      <div className="notif-filters" role="group" aria-label="Filter notifications">
        <div className="notif-tabs">
          {[['all', 'All'], ['unread', 'Unread']].map(([value, label]) => (
            <button key={value} type="button" className={`btn btn-sm ${filters.status === value ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={filters.status === value} onClick={() => setFilter('status', value)}>{label}</button>
          ))}
        </div>
        <label className="notif-filter">
          <span>Category</span>
          <select value={filters.category} onChange={event => setFilter('category', event.target.value)}>
            <option value="">All categories</option>
            {Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="notif-filter">
          <span>Priority</span>
          <select value={filters.priority} onChange={event => setFilter('priority', event.target.value)}>
            <option value="">All priorities</option>
            {Object.entries(PRIORITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>

      {actions.error && <p className="notif-error" role="alert">{actions.error}</p>}

      {status === 'loading' && (
        <div className="notif-skeletons" role="status" aria-label="Loading notifications">
          {[0, 1, 2, 3].map(n => <div key={n} className="notif-skeleton" />)}
        </div>
      )}
      {status === 'error' && (
        <div className="notif-empty" role="alert">
          <p>Your notifications could not be loaded. Check your connection and try again.</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={load}>Try again</button>
        </div>
      )}
      {status === 'ready' && state.items.length === 0 && (
        <div className="notif-empty">
          <p>{filtered ? 'No notifications match these filters.' : "You're all caught up. New notifications will appear here."}</p>
          {filtered && <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setPage(1); setFilters({ status: 'all', category: '', priority: '' }) }}>Clear filters</button>}
        </div>
      )}
      {status === 'ready' && state.items.length > 0 && (
        <ul className="notif-list notif-list--page">
          {state.items.map(item => (
            <NotificationItem key={item.id} item={item} onOpen={openItem} onToggleRead={actions.setRead} onDismiss={actions.dismiss} />
          ))}
        </ul>
      )}
      {status === 'ready' && <Pagination currentPage={page} totalItems={total} itemsPerPage={PER_PAGE} onPageChange={setPage} />}

      {isHR() && <BroadcastForm />}
    </div>
    </>
  )
}

function BroadcastForm() {
  const empty = { title: '', message: '', priority: 'normal', audience: 'all', roles: [], department: '', action_url: '' }
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }))

  const submit = async event => {
    event.preventDefault()
    setBusy(true)
    setResult(null)
    try {
      const body = { title: form.title, message: form.message, priority: form.priority, audience: form.audience }
      if (form.audience === 'roles') body.roles = form.roles
      if (form.audience === 'department') body.department = form.department
      if (form.action_url.trim()) body.action_url = form.action_url.trim()
      const sent = await apiPost('/notifications/broadcast', body)
      setResult({ ok: true, text: `Sent to ${sent.sent} ${sent.sent === 1 ? 'person' : 'people'}.` })
      setForm(empty)
    } catch (err) {
      setResult({ ok: false, text: err.message || 'The notification could not be sent.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="notif-broadcast" aria-labelledby="notif-broadcast-title">
      <h3 id="notif-broadcast-title">Send a notification</h3>
      {!open ? (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>Write a notification</button>
      ) : (
        <form onSubmit={submit} noValidate>
          <div className="form-group">
            <label htmlFor="bc-title">Title *</label>
            <input id="bc-title" value={form.title} maxLength={160} onChange={e => set('title', e.target.value)} required />
          </div>
          <div className="form-group">
            <label htmlFor="bc-message">Message *</label>
            <textarea id="bc-message" rows={3} value={form.message} maxLength={600} onChange={e => set('message', e.target.value)} required />
          </div>
          <div className="notif-filters">
            <label className="notif-filter"><span>Priority</span>
              <select value={form.priority} onChange={e => set('priority', e.target.value)}>
                {Object.entries(PRIORITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="notif-filter"><span>Send to</span>
              <select value={form.audience} onChange={e => set('audience', e.target.value)}>
                <option value="all">Everyone</option>
                <option value="roles">Selected roles</option>
                <option value="department">One department</option>
              </select>
            </label>
          </div>
          {form.audience === 'roles' && (
            <fieldset className="notif-roles">
              <legend>Roles</legend>
              {ROLES.map(role => (
                <label key={role}><input type="checkbox" checked={form.roles.includes(role)}
                  onChange={e => set('roles', e.target.checked ? [...form.roles, role] : form.roles.filter(item => item !== role))} /> {role}</label>
              ))}
            </fieldset>
          )}
          {form.audience === 'department' && (
            <div className="form-group">
              <label htmlFor="bc-dept">Department *</label>
              <input id="bc-dept" value={form.department} onChange={e => set('department', e.target.value)} />
            </div>
          )}
          <div className="form-group">
            <label htmlFor="bc-url">Link (optional)</label>
            <input id="bc-url" value={form.action_url} placeholder="/announcements" onChange={e => set('action_url', e.target.value)} />
          </div>
          {result && <p role={result.ok ? 'status' : 'alert'} className={result.ok ? 'notif-ok' : 'notif-error'}>{result.text}</p>}
          <div className="notif-broadcast__buttons">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setOpen(false); setResult(null) }}>Close</button>
          </div>
        </form>
      )}
    </section>
  )
}
