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
 */
import { useState, useRef, useEffect } from 'react'

export default function EmployeeSelect({
  employees = [],
  value = '',
  onChange,
  placeholder = 'Search employee...',
  allLabel = 'All Employees',
  showAll = true,
  filterActive = true,
  style = {},
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef(null)
  const inputRef = useRef(null)

  // Derive display name from current value
  const selectedEmp = employees.find(e => e.emp_id === value)
  const displayValue = open
    ? query
    : selectedEmp
      ? `${selectedEmp.first_name} ${selectedEmp.last_name}`
      : ''

  // Filter employees by query
  const pool = filterActive ? employees.filter(e => e.status === 'Active') : employees
  const filtered = query.trim() === ''
    ? pool
    : pool.filter(e => {
        const q = query.toLowerCase()
        return (
          e.first_name.toLowerCase().includes(q) ||
          e.last_name.toLowerCase().includes(q) ||
          e.emp_id.toLowerCase().includes(q) ||
          `${e.first_name} ${e.last_name}`.toLowerCase().includes(q)
        )
      })

  // Close on outside click
  useEffect(() => {
    const handler = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const handleInputChange = (e) => {
    setQuery(e.target.value)
    setOpen(true)
    // If user clears the input, also clear the selection
    if (e.target.value === '') {
      onChange('')
    }
  }

  const handleSelect = (empId) => {
    onChange(empId)
    setQuery('')
    setOpen(false)
  }

  const handleFocus = () => {
    setQuery('')
    setOpen(true)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      setOpen(false)
      setQuery('')
    }
  }

  return (
    <div ref={wrapperRef} style={{ position: 'relative', ...style }}>
      <input
        ref={inputRef}
        type="text"
        value={displayValue}
        onChange={handleInputChange}
        onFocus={handleFocus}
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
        {open ? '▲' : '▼'}
      </span>

      {open && (
        <div style={{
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
              No employees found
            </div>
          ) : (
            filtered.map(emp => (
              <div
                key={emp.emp_id}
                onMouseDown={() => handleSelect(emp.emp_id)}
                style={{
                  padding: '8px 12px',
                  cursor: 'pointer',
                  fontSize: 13,
                  background: emp.emp_id === value ? 'var(--surface2)' : 'transparent',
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
                    {emp.first_name} {emp.last_name}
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
        </div>
      )}
    </div>
  )
}
