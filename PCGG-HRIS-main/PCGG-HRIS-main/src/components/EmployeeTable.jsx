import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { buildEmployeeSearchTree, employeeName, normalizeEmployeeSearch, searchEmployeeTree, sortEmployeeRows } from '../modules/core-hr/employee-search-tree'
import './EmployeeTable.css'

const NO_FIELDS = []
const defaultSearchKey = row => row.emp_id || employeeName(row)
const defaultSuggestionDetail = row => row.emp_id

export function RecordWarning({ overdue = false, label = 'Missing supporting document' }) {
  return <span className={`record-warning ${overdue ? 'is-overdue' : 'is-missing'}`}
    role="img" aria-label={label} title={label}>{overdue ? '!' : '?'}</span>
}

export default function EmployeeTable({
  rows, children, label = 'Employees', dateKey = 'created_at',
  dateLabel = 'record date', defaultSort = 'name', extraFields = NO_FIELDS,
  className = '', loading = false, searchPeople, searchText,
  searchInputLabel, searchPlaceholder = 'Employee name or ID...', suggestionLabel = 'Suggested employees',
  getSearchKey = defaultSearchKey, suggestionDetail = defaultSuggestionDetail, toolbarExtra = null,
  // 'toggle' (default): magnifier button that reveals the field.
  // 'inline': the field is always shown, with the icon inside it (dashboards).
  searchVariant = 'toggle', tableLabel,
}) {
  const inline = searchVariant === 'inline'
  const [query, setQuery] = useState('')
  const [selectedEmployee, setSelectedEmployee] = useState(null)
  const [expandedState, setExpanded] = useState(false)
  const expanded = inline || expandedState
  const [suggesting, setSuggesting] = useState(false)
  const [active, setActive] = useState(-1)
  const [sort, setSort] = useState(defaultSort)
  const inputRef = useRef(null)
  const buttonRef = useRef(null)
  const scrollRef = useRef(null)
  const id = useId()
  useEffect(() => { if (expandedState && !inline) inputRef.current?.focus() }, [expandedState, inline])
  const searchRows = useMemo(() => searchPeople
    ? rows.flatMap((row, index) => searchPeople(row).map(person => ({ ...row, ...person, sourceIndex: index })))
    : rows, [rows, searchPeople])
  const tree = useMemo(() => searchText ? null : buildEmployeeSearchTree(searchRows, extraFields), [searchRows, extraFields, searchText])
  const matches = useMemo(() => {
    if (!searchText) return searchEmployeeTree(tree, query)
    const words = normalizeEmployeeSearch(query).split(/\s+/).filter(Boolean)
    if (!words.length) return null
    const indexes = new Set()
    searchRows.forEach((row, index) => {
      const text = normalizeEmployeeSearch(searchText(row))
      if (words.every(word => text.includes(word))) indexes.add(index)
    })
    return indexes
  }, [tree, query, searchRows, searchText])
  const matchingRows = useMemo(() => {
    if (!searchPeople) return matches
    const indexes = new Set()
    searchRows.forEach((row, index) => {
      if (selectedEmployee !== null
        ? getSearchKey(row) === selectedEmployee
        : matches === null || matches.has(index)) indexes.add(row.sourceIndex)
    })
    return indexes
  }, [searchPeople, searchRows, matches, selectedEmployee, getSearchKey])
  const filtered = useMemo(() => rows.filter((row, index) => selectedEmployee !== null
    ? searchPeople ? matchingRows.has(index) : getSearchKey(row) === selectedEmployee
    : matchingRows === null || matchingRows.has(index)), [rows, matchingRows, selectedEmployee, searchPeople, getSearchKey])
  const sorted = useMemo(() => sortEmployeeRows(filtered, sort, dateKey), [filtered, sort, dateKey])
  const suggestions = useMemo(() => {
    const seen = new Set()
    const candidates = searchPeople
      ? sortEmployeeRows(searchRows.filter((row, index) => matches === null || matches.has(index)), sort, dateKey)
      : sorted
    return candidates.filter(row => {
      const key = getSearchKey(row)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }).slice(0, 6)
  }, [sorted, searchRows, searchPeople, matches, sort, dateKey, getSearchKey])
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
    setSelectedEmployee(getSearchKey(row))
    setSuggesting(false)
    setActive(-1)
  }
  const sortControl = (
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
  )

  return (
    <div className={`employee-table ${className}`} aria-busy={loading}>
      <div className="employee-table-toolbar">
        <div className={`employee-table-search ${expanded ? 'is-expanded' : ''}${inline ? ' is-inline' : ''}`}
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setSuggesting(false)
          }}>
          {inline ? (
            <svg className="employee-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="7.5" /><path d="m16 16 5 5" />
            </svg>
          ) : <button ref={buttonRef} type="button" className="btn btn-secondary employee-search-toggle"
            aria-label={`Search ${label}`} aria-expanded={expanded} aria-controls={`${id}-search`}
            onClick={() => {
              setExpanded(!expanded)
            }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="7.5" /><path d="m16 16 5 5" />
            </svg>
          </button>}
          <div className="employee-search-reveal" id={`${id}-search`} aria-hidden={!expanded}>
            <div className="employee-search-input-wrap">
              <input ref={inputRef} role="combobox" aria-label={searchInputLabel || `Search ${label} by name or ID`}
                aria-autocomplete="list" aria-expanded={Boolean(showSuggestions)} aria-controls={`${id}-suggestions`}
                aria-activedescendant={showSuggestions && suggestions[active] ? `${id}-option-${active}` : undefined}
                tabIndex={expanded ? 0 : -1} maxLength={100} autoComplete="off"
                placeholder={searchPlaceholder} value={query}
                onChange={event => updateQuery(event.target.value)} onFocus={() => setSuggesting(true)}
                onKeyDown={event => {
                  if (event.key === 'Escape') {
                    setSuggesting(false)
                    if (!inline) {
                      setExpanded(false)
                      buttonRef.current?.focus()
                    }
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
            <ul id={`${id}-suggestions`} className="employee-search-suggestions" role="listbox" aria-label={suggestionLabel}>
              {suggestions.map((row, index) => (
                <li id={`${id}-option-${index}`} key={getSearchKey(row)} role="option"
                  aria-selected={active === index} onMouseDown={event => event.preventDefault()}
                  onClick={() => choose(row)}>
                  <strong>{employeeName(row)}</strong><small>{suggestionDetail(row)}</small>
                </li>
              ))}
            </ul>
          )}
        </div>
        {query && <button type="button" className="btn btn-secondary btn-sm" onClick={() => updateQuery('')}>Clear search</button>}
        {toolbarExtra ? <div className="employee-table-controls">{toolbarExtra}{sortControl}</div> : sortControl}
        <span className="employee-table-count" role="status">{loading ? 'Updating results...' : `${sorted.length} ${query ? 'matching' : 'total'} records`}</span>
        {!inline && <small className="employee-table-date-note">Date order: {dateLabel}; undated records last.</small>}
      </div>
      <div ref={scrollRef} className="table-wrapper employee-table-scroll" tabIndex={0} role="region" aria-label={`Scrollable ${tableLabel || label}`}>
        {children(sorted)}
      </div>
      {inline && <small className="employee-table-caption">Date order: {dateLabel}; undated records last.</small>}
    </div>
  )
}
