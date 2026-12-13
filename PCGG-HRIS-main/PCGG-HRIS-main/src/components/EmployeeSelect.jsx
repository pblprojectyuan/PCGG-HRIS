/**
 * EmployeeSelect — Searchable employee combobox
 *
 * Renders a text input that filters a dropdown list of employees.
 * Selecting an employee sets the emp_id value (not the display name).
 *
 * Props:
 *   employees   — array of employee objects { emp_id, first_name, last_name, department, status }
 *   value       — currently selected emp_id ('' = none)
 *   onChange    — called with emp_id string when selection changes
 *   placeholder — input placeholder text (default: 'Search employee...')
 *   allLabel    — label for the "all employees" option (default: 'All Employees')
 *   showAll     — whether to show the "all" option (default: true)
 *   filterActive — only show Active employees (default: true)
 *   style       — optional style overrides for the wrapper div
 *   id          — input ID for an associated label
 *   required    — require a confirmed employee selection (default: false)
 *   lastNameFirst — display "Last name, First name" (default: false)
 *   onSearchChange — receive search text for remotely loaded employee lists
 *   emptyMessage — message shown when no employees match
 *   maxLength   — optional maximum search length
 */
import { useState, useRef, useEffect, useId } from 'react'
import { MotionPopover } from '../motion/MotionPopover'
import { CrossfadeIcon } from '../motion/primitives'

export default function EmployeeSelect({
  employees = [],
  value = '',
  onChange,
  placeholder = 'Search employee...',
  allLabel = 'All Employees',
  showAll = true,
  filterActive = true,
  style = {},
  id,
  required = false,
  lastNameFirst = false,
  onSearchChange,
  emptyMessage = 'No employees found',
  maxLength,
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef(null)
  const inputRef = useRef(null)
  const listId = useId()
  const [activeIndex, setActiveIndex] = useState(-1)
  const formatName = employee => lastNameFirst
    ? `${employee.last_name}, ${employee.first_name}`
    : `${employee.first_name} ${employee.last_name}`

  // Derive display name from current value
  const selectedEmp = employees.find(e => e.emp_id === value)
  const displayValue = open
    ? query
    : selectedEmp
      ? formatName(selectedEmp)
      : ''

  // Filter employees by query
  const pool = filterActive ? employees.filter(e => e.status === 'Active') : employees
  const filtered = query.trim() === ''
    ? pool
    : pool.filter(e => {
        const q = query.trim().toLowerCase()
        return (
          e.first_name.toLowerCase().includes(q) ||
          e.last_name.toLowerCase().includes(q) ||
          e.emp_id.toLowerCase().includes(q) ||
          `${e.first_name} ${e.last_name}`.toLowerCase().includes(q) ||
          `${e.last_name}, ${e.first_name}`.toLowerCase().includes(q)
        )
      })

  useEffect(() => {
    inputRef.current.setCustomValidity(required && !selectedEmp
      ? 'Select an active employee from the matching results.'
      : '')
  }, [required, selectedEmp])

  // Close on outside click
  useEffect(() => {
    const handler = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false)
        setQuery('')
        onSearchChange?.('')
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onSearchChange])

  const handleInputChange = (e) => {
    setQuery(e.target.value)
    onSearchChange?.(e.target.value)
    setOpen(true)
    setActiveIndex(-1)
    // Required selections cannot keep a previous employee while searching.
    if (required || e.target.value === '') {
      onChange('')
    }
  }

  const handleSelect = (empId) => {
    onChange(empId)
    setQuery('')
    onSearchChange?.('')
    setOpen(false)
    setActiveIndex(-1)
  }

  const handleFocus = () => {
    setQuery('')
    setOpen(true)
    setActiveIndex(-1)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      setOpen(false)
      setQuery('')
      onSearchChange?.('')
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      setActiveIndex(current => e.key === 'ArrowDown'
        ? Math.min(current + 1, filtered.length - 1)
        : Math.max(current - 1, 0))
    }
    if (e.key === 'Enter' && open) {
      e.preventDefault()
      if (filtered[activeIndex]) handleSelect(filtered[activeIndex].emp_id)
    }
  }

  return (
    <div ref={wrapperRef} style={{ position: 'relative', ...style }}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && filtered[activeIndex] ? `${listId}-${activeIndex}` : undefined}
        required={required}
        maxLength={maxLength}
        value={displayValue}
        onChange={handleInputChange}
        onFocus={handleFocus}
        onClick={() => { if (!open) handleFocus() }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        style={{ width: '100%' }}
      />

      {/* Dropdown arrow indicator */}
      <span style={{
        position: 'absolute', right: 10, top: '50%',
        transform: 'translateY(-50%)',
        pointerEvents: 'none',
        color: 'var(--text-muted)',
        fontSize: 10,
      }}>
        <CrossfadeIcon iconKey={open ? 'up' : 'down'}>{open ? '▲' : '▼'}</CrossfadeIcon>
      </span>

      <MotionPopover open={open} triggerRef={inputRef} id={listId} role="listbox" aria-label="Matching employees" style={{
          position: 'absolute',
          top: 'calc(100% + 4px)',
          left: 0,
          right: 0,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          boxShadow: 'var(--shadow-md)',
          zIndex: 1000,
          maxHeight: 240,
          overflowY: 'auto',
        }}>
          {/* All employees option */}
          {showAll && (
            <div
              role="option"
              aria-selected={value === ''}
              onMouseDown={() => handleSelect('')}
              style={{
                padding: '8px 12px',
                cursor: 'pointer',
                fontSize: 13,
                color: value === '' ? 'var(--primary)' : 'var(--text-muted)',
                fontWeight: value === '' ? 600 : 400,
                borderBottom: '1px solid var(--border)',
                background: value === '' ? 'var(--surface2)' : 'transparent',
              }}
            >
              {allLabel}
            </div>
          )}

          {/* Employee options */}
          {filtered.length === 0 ? (
            <div style={{ padding: '10px 12px', fontSize: 13, color: 'var(--text-muted)', textAlign: 'center' }}>
              {emptyMessage}
            </div>
          ) : (
            filtered.map((emp, index) => (
              <div
                key={emp.emp_id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={emp.emp_id === value}
                onMouseDown={event => { event.preventDefault(); handleSelect(emp.emp_id) }}
                ref={element => {
                  if (open && index === activeIndex) element?.scrollIntoView?.({ block: 'nearest' })
                }}
                style={{
                  padding: '8px 12px',
                  cursor: 'pointer',
                  fontSize: 13,
                  background: emp.emp_id === value || index === activeIndex ? 'var(--surface2)' : 'transparent',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--surface2)'}
                onMouseLeave={e => e.currentTarget.style.background = emp.emp_id === value ? 'var(--surface2)' : 'transparent'}
              >
                <div>
                  <span style={{ fontWeight: 500 }}>
                    {formatName(emp)}
                  </span>
                  {emp.department && (
                    <span style={{ color: 'var(--text-muted)', marginLeft: 6, fontSize: 11 }}>
                      · {emp.department}
                    </span>
                  )}
                </div>
                <span style={{ color: 'var(--text-muted)', fontSize: 11, flexShrink: 0 }}>
                  {emp.emp_id}
                </span>
              </div>
            ))
          )}
      </MotionPopover>
    </div>
  )
}
