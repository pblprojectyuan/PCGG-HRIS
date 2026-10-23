import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'

const LD_TYPES = ['Managerial', 'Supervisory', 'Technical', 'Foundation', 'Others']

const fullName = (r) => `${r.first_name} ${r.last_name}`

function formatPeriod(from, to) {
  if (from && to) return from === to ? to : `${from} – ${to}`
  return from || to || '—'
}

export default function TrainingList() {
  const { getTrainingRecords } = useData()
  const { user, isHR } = useAuth()
  const ownOnly = !['Super Administrator', 'HR Administrator', 'Payroll Officer'].includes(user?.role)

  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [empFilter, setEmpFilter] = useState('')
  const [deptFilter, setDeptFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [sortField, setSortField] = useState('to_date')
  const [sortOrder, setSortOrder] = useState('desc')

  useEffect(() => {
    if (!user?.emp_id) return
    const load = async () => {
      try {
        setRecords(await getTrainingRecords())
      } catch (err) {
        setError(err.message || 'Failed to load Learning & Development entries.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [user?.emp_id])

  const employeeOptions = useMemo(() => {
    const seen = new Map()
    records.forEach(r => { if (!seen.has(r.emp_id)) seen.set(r.emp_id, fullName(r)) })
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [records])

  const departmentOptions = useMemo(
    () => [...new Set(records.map(r => r.department).filter(Boolean))].sort(),
    [records]
  )

  const filtered = records.filter(r => {
    const q = search.trim().toLowerCase()
    if (q) {
      const haystack = [r.title, r.provider, r.certificate_no, fullName(r), r.emp_id]
        .filter(Boolean).join(' ').toLowerCase()
      if (!haystack.includes(q)) return false
    }
    if (empFilter && r.emp_id !== empFilter) return false
    if (deptFilter && r.department !== deptFilter) return false
    if (typeFilter && r.ld_type !== typeFilter) return false

    // An entry matches the date range when its period overlaps it.
    const start = r.from_date || r.to_date
    const end = r.to_date || r.from_date
    if (dateFrom && (!end || end < dateFrom)) return false
    if (dateTo && (!start || start > dateTo)) return false
    return true
  })

  const sortValue = (r) => {
    switch (sortField) {
      case 'employee': return `${r.last_name} ${r.first_name}`.toLowerCase()
      case 'title': return (r.title || '').toLowerCase()
      case 'provider': return (r.provider || '').toLowerCase()
      case 'ld_type': return r.ld_type || ''
      case 'hours': return r.hours ?? -1
      default: return r.to_date || r.from_date || ''
    }
  }

  const sorted = [...filtered].sort((a, b) => {
    const av = sortValue(a)
    const bv = sortValue(b)
    const cmp = typeof av === 'number' ? av - bv : String(av).localeCompare(String(bv))
    return sortOrder === 'asc' ? cmp : -cmp
  })

  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  const SortIcon = ({ field }) => {
    if (sortField !== field) return <span style={{ opacity: 0.3, marginLeft: 4 }}>↕</span>
    return <span style={{ marginLeft: 4 }}>{sortOrder === 'asc' ? '↑' : '↓'}</span>
  }

  const clearFilters = () => {
    setSearch(''); setEmpFilter(''); setDeptFilter(''); setTypeFilter(''); setDateFrom(''); setDateTo('')
  }
  const hasFilters = search || empFilter || deptFilter || typeFilter || dateFrom || dateTo

  const currentYear = String(new Date().getFullYear())
  const totalHours = records.reduce((sum, r) => sum + (r.hours || 0), 0)
  const uniqueEmployees = new Set(records.map(r => r.emp_id)).size
  const thisYear = records.filter(r => (r.to_date || r.from_date || '').startsWith(currentYear)).length

  const pdsLink = (r) => {
    if (isHR()) return `/employees/${r.emp_id}?tab=pds`
    if (r.emp_id === user?.emp_id) return '/my-profile?tab=pds'
    return null
  }

  const stat = (label, value, icon) => (
    <div className="stat-card">
      <div className="stat-card-header">
        <div className="stat-card-icon" style={icon.style}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">{icon.path}</svg>
        </div>
        <div className="stat-card-label">{label}</div>
      </div>
      <div className="stat-card-value">{value}</div>
    </div>
  )

  const sortableTh = (field, label) => (
    <th onClick={() => handleSort(field)} style={{ cursor: 'pointer', userSelect: 'none' }}>
      {label} <SortIcon field={field} />
    </th>
  )

  return (
    <>
      <PageGuide pageId="training-list" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Training & Development</h2>
          <p>{ownOnly ? 'Your learning and development record' : 'Learning and development entries across employee PDS records'}</p>
        </div>
      </div>

      <div className="alert alert-info" style={{ marginBottom: 20 }}>
        This is a read-only overview of the Learning and Development entries in each employee's PDS
        (CS Form 212, Section VI). To add or edit an entry, open the employee's PDS. Entries here are
        employee-declared and are not verified.
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        {stat('Total Entries', records.length, {
          style: { background: 'var(--info-bg)', color: 'var(--info)' },
          path: <><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></>,
        })}
        {stat('Total Training Hours', totalHours.toLocaleString(), {
          style: { background: 'var(--warning-bg)', color: 'var(--warning)' },
          path: <><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></>,
        })}
        {stat('Employees with Entries', uniqueEmployees, {
          style: { background: '#fce7f3', color: '#be185d' },
          path: <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></>,
        })}
        {stat(`Entries in ${currentYear}`, thisYear, {
          style: { background: 'var(--success-bg)', color: 'var(--success)' },
          path: <><rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></>,
        })}
      </div>

      <div className="card">
        <div className="card-body" style={{ paddingBottom: 8 }}>
          <div className="filter-bar" style={{ flexWrap: 'wrap' }}>
            <div className="search-input">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
              <input placeholder="Search by title, provider, employee, or cert number..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            {!ownOnly && (
              <>
                <select className="filter-select" value={empFilter} onChange={e => setEmpFilter(e.target.value)} style={{ width: 190, flexShrink: 0 }}>
                  <option value="">All Employees</option>
                  {employeeOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
                <select className="filter-select" value={deptFilter} onChange={e => setDeptFilter(e.target.value)} style={{ width: 210, flexShrink: 0 }}>
                  <option value="">All Departments</option>
                  {departmentOptions.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </>
            )}
            <select className="filter-select" value={typeFilter} onChange={e => setTypeFilter(e.target.value)} style={{ width: 160, flexShrink: 0 }}>
              <option value="">All Types</option>
              {LD_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)' }}>
              From
              <input type="date" value={dateFrom} max={dateTo || undefined} onChange={e => setDateFrom(e.target.value)} />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)' }}>
              To
              <input type="date" value={dateTo} min={dateFrom || undefined} onChange={e => setDateTo(e.target.value)} />
            </label>
            {hasFilters && <button className="btn btn-secondary btn-sm" onClick={clearFilters}>Clear</button>}
          </div>
        </div>

        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                {sortableTh('employee', 'Employee')}
                {sortableTh('title', 'Training / L&D Intervention')}
                {sortableTh('provider', 'Conducted / Sponsored By')}
                {sortableTh('ld_type', 'Type')}
                {sortableTh('hours', 'Hours')}
                {sortableTh('to_date', 'Period')}
                <th>PDS</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map(r => {
                const link = pdsLink(r)
                return (
                  <tr key={`${r.emp_id}-${r.entry_index}`}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{fullName(r)}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.position || r.emp_id}</div>
                      {r.department && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{r.department}</div>}
                    </td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{r.title || '—'}</div>
                      {r.certificate_no && <div style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'monospace' }}>{r.certificate_no}</div>}
                    </td>
                    <td>{r.provider || '—'}</td>
                    <td>{r.ld_type ? <span className="badge badge-default" style={{ borderRadius: 6 }}>{r.ld_type}</span> : '—'}</td>
                    <td style={{ fontWeight: 500 }}>{r.hours != null ? `${r.hours}h` : '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatPeriod(r.from_date, r.to_date)}</td>
                    <td>{link && <Link className="btn btn-secondary btn-sm" to={link}>View in PDS</Link>}</td>
                  </tr>
                )
              })}
              {!loading && sorted.length === 0 && (
                <tr><td colSpan="7" style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>
                  {records.length === 0 ? 'No Learning and Development entries found in PDS records.' : 'No entries match the current filters.'}
                </td></tr>
              )}
              {loading && (
                <tr><td colSpan="7" style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>Loading…</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
