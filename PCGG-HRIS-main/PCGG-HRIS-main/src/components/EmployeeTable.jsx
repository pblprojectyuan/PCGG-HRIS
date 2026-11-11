import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { buildEmployeeSearchTree, employeeName, searchEmployeeTree, sortEmployeeRows } from '../modules/core-hr/employee-search-tree'
import './EmployeeTable.css'

const NO_FIELDS = []

export function RecordWarning({ overdue = false, label = 'Missing supporting document' }) {
  return <span className={`record-warning ${overdue ? 'is-overdue' : 'is-missing'}`}
    role="img" aria-label={label} title={label}>{overdue ? '!' : '?'}</span>
}

export default function EmployeeTable({
  rows, children, label = 'Employees', dateKey = 'created_at',
  dateLabel = 'record date', defaultSort = 'name', extraFields = NO_FIELDS,
  className = '', loading = false,
}) {
  const [query, setQuery] = useState('')
  const [selectedEmployee, setSelectedEmployee] = useState(null)
  const [expanded, setExpanded] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [active, setActive] = useState(-1)
  const [sort, setSort] = useState(defaultSort)
  const inputRef = useRef(null)
  const buttonRef = useRef(null)
  const scrollRef = useRef(null)
  const id = useId()
  useEffect(() => { if (expanded) inputRef.current?.focus() }, [expanded])
  const tree = useMemo(() => buildEmployeeSearchTree(rows, extraFields), [rows, extraFields])
  const matches = useMemo(() => searchEmployeeTree(tree, query), [tree, query])
  const filtered = useMemo(() => rows.filter((row, index) => selectedEmployee !== null
    ? (row.emp_id || employeeName(row)) === selectedEmployee
    : matches === null || matches.has(index)), [rows, matches, selectedEmployee])
  const sorted = useMemo(() => sortEmployeeRows(filtered, sort, dateKey), [filtered, sort, dateKey])
  const suggestions = useMemo(() => {
    const seen = new Set()
    return sorted.filter(row => {
      const key = row.emp_id || employeeName(row)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }).slice(0, 6)
  }, [sorted])
  const showSuggestions = expanded && suggesting && query.trim() && suggestions.length > 0
  const updateQuery = value => {
    setQuery(value)
    setSelectedEmployee(null)
    setActive(-1)
    setSuggesting(true)
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }
  const choose = row => {
    setQuery(row.emp_id || employeeName(row))
    setSelectedEmployee(row.emp_id || employeeName(row))
    setSuggesting(false)
    setActive(-1)
  }

  return (
    <div className={`employee-table ${className}`} aria-busy={loading}>
      <div className="employee-table-toolbar">
        <div className={`employee-table-search ${expanded ? 'is-expanded' : ''}`}
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setSuggesting(false)
          }}>
          <button ref={buttonRef} type="button" className="btn btn-secondary employee-search-toggle"
            aria-label={`Search ${label}`} aria-expanded={expanded} aria-controls={`${id}-search`}
            onClick={() => {
              setExpanded(!expanded)
            }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="7.5" /><path d="m16 16 5 5" />
            </svg>
          </button>
          <div className="employee-search-reveal" id={`${id}-search`} aria-hidden={!expanded}>
            <div className="employee-search-input-wrap">
              <input ref={inputRef} role="combobox" aria-label={`Search ${label} by name or ID`}
                aria-autocomplete="list" aria-expanded={Boolean(showSuggestions)} aria-controls={`${id}-suggestions`}
                aria-activedescendant={showSuggestions && suggestions[active] ? `${id}-option-${active}` : undefined}
                tabIndex={expanded ? 0 : -1} maxLength={100} autoComplete="off"
                placeholder="Employee name or ID..." value={query}
                onChange={event => updateQuery(event.target.value)} onFocus={() => setSuggesting(true)}
                onKeyDown={event => {
                  if (event.key === 'Escape') {
                    setSuggesting(false)
                    setExpanded(false)
                    buttonRef.current?.focus()
                  }
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    setSuggesting(true)
                    setActive(previous => event.key === 'ArrowDown'
                      ? Math.min(previous + 1, suggestions.length - 1) : Math.max(previous - 1, 0))
                  }
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    if (showSuggestions && suggestions[active]) choose(suggestions[active])
                    else setSuggesting(false)
                  }
                }} />
            </div>
          </div>
          {showSuggestions && (
            <ul id={`${id}-suggestions`} className="employee-search-suggestions" role="listbox" aria-label="Suggested employees">
              {suggestions.map((row, index) => (
                <li id={`${id}-option-${index}`} key={row.emp_id || employeeName(row)} role="option"
                  aria-selected={active === index} onMouseDown={event => event.preventDefault()}
                  onClick={() => choose(row)}>
                  <strong>{employeeName(row)}</strong><small>{row.emp_id}</small>
                </li>
              ))}
            </ul>
          )}
        </div>
        {query && <button type="button" className="btn btn-secondary btn-sm" onClick={() => updateQuery('')}>Clear search</button>}
        <label className="employee-table-sort">
          <span>Sort by</span>
          <select aria-label={`Sort ${label}`} value={sort} onChange={event => {
            setSort(event.target.value)
            if (scrollRef.current) scrollRef.current.scrollTop = 0
          }}>
            {defaultSort === 'original' && <option value="original">Column order</option>}
            <option value="name">A-Z</option>
            <option value="oldest">Oldest to newest</option>
            <option value="newest">Newest to oldest</option>
          </select>
        </label>
        <span className="employee-table-count" role="status">{loading ? 'Updating results...' : `${sorted.length} ${query ? 'matching' : 'total'} records`}</span>
        <small className="employee-table-date-note">Date order: {dateLabel}; undated records last.</small>
      </div>
      <div ref={scrollRef} className="table-wrapper employee-table-scroll" tabIndex={0} role="region" aria-label={`Scrollable ${label}`}>
        {children(sorted)}
      </div>
    </div>
  )
}
