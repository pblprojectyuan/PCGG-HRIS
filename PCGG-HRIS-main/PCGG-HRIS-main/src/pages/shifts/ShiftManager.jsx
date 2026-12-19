import { useState, useEffect } from 'react'
import EmployeeTable, { RecordWarning } from '../../components/EmployeeTable'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import EmployeeSelect from '../../components/EmployeeSelect'
import ActionMenu from '../../components/ActionMenu'
import SubmitButton from '../../components/SubmitButton'
import { todayManila } from '../../utils/dates'
import './ShiftManager.css'

// Pure function: compute shift duration in minutes
// (time_out - time_in in minutes) - break_duration
export function computeShiftDuration(timeIn, timeOut, breakDuration) {
  if (!timeIn || !timeOut) return null
  const [inH, inM] = timeIn.split(':').map(Number)
  const [outH, outM] = timeOut.split(':').map(Number)
  const inMinutes = inH * 60 + inM
  const outMinutes = outH * 60 + outM
  const duration = (outMinutes - inMinutes) - Number(breakDuration || 0)
  return duration
}

// "08:00" / "08:00:00" -> "8:00 AM"
export function formatShiftTime(value) {
  if (!value) return '—'
  const [h, m] = value.split(':').map(Number)
  if (Number.isNaN(h)) return '—'
  const hour = h % 12 || 12
  return `${hour}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

// 480 -> "8 h", 450 -> "7 h 30 m"
export function formatMinutes(minutes) {
  if (minutes == null || Number.isNaN(minutes)) return '—'
  if (minutes <= 0) return '0 h'
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return m ? `${h} h ${m} m` : `${h} h`
}

export function shiftTimeRange(template) {
  if (template.shift_type === 'FLEXI') {
    return `In ${formatShiftTime(template.flexi_window_start)} – ${formatShiftTime(template.time_in)}`
  }
  return `${formatShiftTime(template.time_in)} – ${formatShiftTime(template.time_out)}`
}

const isActiveOn = (assignment, day) => {
  const start = assignment.effective_date?.split('T')[0]
  const end = assignment.end_date?.split('T')[0]
  return Boolean(start) && start <= day && (!end || end >= day)
}

// Distinct colors for shift templates in the calendar
const SHIFT_COLORS = [
  '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
  '#06b6d4', '#f97316', '#84cc16', '#ec4899', '#6366f1',
]

// ---------------------------------------------------------------------------
// Reusable Confirm Modal
// ---------------------------------------------------------------------------
function ConfirmModal({ title, message, confirmLabel = 'Confirm', confirmClass = 'btn-danger', onConfirm, onCancel }) {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="close-btn" onClick={onCancel}>×</button>
        </div>
        <div className="modal-body">
          <p style={{ margin: 0, fontSize: 14 }}>{message}</p>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          <button className={`btn ${confirmClass}`} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Reusable Error/Info Modal
// ---------------------------------------------------------------------------
function InfoModal({ title, message, onClose }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <p style={{ margin: 0, fontSize: 14 }}>{message}</p>
        </div>
        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>OK</button>
        </div>
      </div>
    </div>
  )
}

export default function ShiftManager() {
  const [activeTab, setActiveTab] = useState('templates')

  // Templates state
  const [templates, setTemplates] = useState([])
  const [loadingTemplates, setLoadingTemplates] = useState(true)
  const [showTemplateModal, setShowTemplateModal] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState(null)

  // Assignments state
  const [assignments, setAssignments] = useState([])
  const [loadingAssignments, setLoadingAssignments] = useState(true)
  const [showAssignmentModal, setShowAssignmentModal] = useState(false)
  const [editingAssignment, setEditingAssignment] = useState(null)
  const [filterEmployee, setFilterEmployee] = useState('')
  const [filterDateFrom, setFilterDateFrom] = useState('')
  const [filterDateTo, setFilterDateTo] = useState('')
  const [allEmployees, setAllEmployees] = useState([])

  // Batch assignment state
  const [showBatchModal, setShowBatchModal] = useState(false)

  // Unfiltered assignments, for "assigned staff" counts on each shift card
  const [allAssignments, setAllAssignments] = useState([])

  // Unassigned employees state
  const [unassigned, setUnassigned] = useState([])
  const [loadingUnassigned, setLoadingUnassigned] = useState(false)
  const [showUnassigned, setShowUnassigned] = useState(false)

  // Calendar state
  const today = new Date()
  const [calYear, setCalYear]   = useState(today.getFullYear())
  const [calMonth, setCalMonth] = useState(today.getMonth() + 1)
  const [calData, setCalData]   = useState([])
  const [loadingCal, setLoadingCal] = useState(false)

  // Confirm / info modal state
  const [confirmModal, setConfirmModal] = useState(null) // { title, message, confirmLabel, confirmClass, onConfirm }
  const [infoModal, setInfoModal]       = useState(null) // { title, message }

  useEffect(() => {
    loadTemplates()
    loadAllAssignments()
    loadUnassigned()
    // Load employees for the filter dropdown
    // Filter options only; the assignment list itself still loads without them.
    apiGet('/employees').then(data => setAllEmployees(data || [])).catch(err => console.error('Employee filter list failed to load:', err))
  }, [])

  useEffect(() => {
    if (activeTab === 'assignments') {
      loadAssignments()
    }
    if (activeTab === 'calendar') {
      loadCalendar()
    }
  }, [activeTab, filterEmployee, filterDateFrom, filterDateTo, calYear, calMonth])

  // Load unassigned whenever assignments tab is active
  useEffect(() => {
    if (activeTab === 'assignments') {
      loadUnassigned()
    }
  }, [activeTab])

  const loadTemplates = async () => {
    setLoadingTemplates(true)
    try {
      const data = await apiGet('/shifts/templates')
      setTemplates(data)
    } catch (err) {
      setInfoModal({ title: 'Error', message: err.message })
    } finally {
      setLoadingTemplates(false)
    }
  }

  const loadAssignments = async () => {
    setLoadingAssignments(true)
    try {
      const params = new URLSearchParams()
      if (filterEmployee) params.append('emp_id', filterEmployee)
      if (filterDateFrom) params.append('date_from', filterDateFrom)
      if (filterDateTo) params.append('date_to', filterDateTo)
      const query = params.toString() ? `?${params.toString()}` : ''
      const data = await apiGet(`/shifts/assignments${query}`)
      setAssignments(data)
    } catch (err) {
      setInfoModal({ title: 'Error', message: err.message })
    } finally {
      setLoadingAssignments(false)
    }
  }

  const loadAllAssignments = async () => {
    try {
      setAllAssignments(await apiGet('/shifts/assignments') || [])
    } catch (err) {
      console.error('Error loading shift counts:', err)
    }
  }

  const refreshAssignments = () => {
    loadAssignments()
    loadUnassigned()
    loadAllAssignments()
  }

  const loadUnassigned = async () => {
    setLoadingUnassigned(true)
    try {
      const data = await apiGet('/shifts/unassigned')
      setUnassigned(data || [])
    } catch (err) {
      console.error('Error loading unassigned:', err)
    } finally {
      setLoadingUnassigned(false)
    }
  }

  const loadCalendar = async () => {
    setLoadingCal(true)
    try {
      const data = await apiGet(`/shifts/calendar?year=${calYear}&month=${calMonth}`)
      setCalData(data || [])
    } catch (err) {
      setInfoModal({ title: 'Error', message: err.message })
    } finally {
      setLoadingCal(false)
    }
  }

  const handleDeactivateTemplate = (template) => {
    setConfirmModal({
      title: 'Deactivate Shift Template',
      message: `Deactivate "${template.shift_name}"? Employees currently on this shift will keep their assignment but the template cannot be assigned to new employees.`,
      confirmLabel: 'Deactivate',
      confirmClass: 'btn-secondary',
      onConfirm: async () => {
        setConfirmModal(null)
        try {
          await apiPut(`/shifts/templates/${template.id}`, { ...template, is_active: false })
          loadTemplates()
        } catch (err) {
          setInfoModal({ title: 'Error', message: err.message })
        }
      }
    })
  }

  const handleDeleteTemplate = (id, name) => {
    setConfirmModal({
      title: 'Archive shift template',
      message: `Archive "${name}"? It will no longer be listed or assignable. Past attendance keeps using it.`,
      confirmLabel: 'Archive',
      confirmClass: 'btn-danger',
      onConfirm: async () => {
        setConfirmModal(null)
        try {
          await apiPut(`/shifts/templates/${id}/archive`)
          loadTemplates()
        } catch (err) {
          // Show blocked message as info modal instead of alert
          setInfoModal({
            title: 'Shift template not archived',
            message: err.message.includes('existing employee assignments')
              ? 'Employees are still assigned to this shift. End or archive their assignments first, then archive the template.'
              : err.message
          })
        }
      }
    })
  }

  const handleDeleteAssignment = (id) => {
    setConfirmModal({
      title: 'Archive shift assignment',
      message: 'Archive this shift assignment? The employee will fall back to the default 8:00 AM – 5:00 PM schedule.',
      confirmLabel: 'Archive',
      confirmClass: 'btn-danger',
      onConfirm: async () => {
        setConfirmModal(null)
        try {
          await apiPut(`/shifts/assignments/${id}/archive`)
          refreshAssignments()
        } catch (err) {
          setInfoModal({ title: 'Error', message: err.message })
        }
      }
    })
  }

  const today_ = todayManila()
  const activeTemplates = templates.filter(t => t.is_active)
  const currentAssignments = allAssignments.filter(a => isActiveOn(a, today_))
  const onShiftToday = new Set(currentAssignments.map(a => a.emp_id)).size
  const staffByShift = currentAssignments.reduce((map, a) => ({ ...map, [a.shift_id]: (map[a.shift_id] || 0) + 1 }), {})

  return (
    <div className="sm-page">
      <PageGuide pageId="shift-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Shift Management</h2>
          <p>Work schedules, who is on them, and the month at a glance</p>
        </div>
        <div className="sm-actions">
          <button className="btn btn-secondary" onClick={() => setShowBatchModal(true)}>Batch assign</button>
          <button className="btn btn-secondary" onClick={() => { setEditingAssignment(null); setShowAssignmentModal(true) }}>Assign shift</button>
          <button className="btn btn-primary" onClick={() => { setEditingTemplate(null); setShowTemplateModal(true) }}>+ New shift</button>
        </div>
      </div>

      <ul className="sm-summary" aria-label="Shifts at a glance">
        <li><span className="sm-summary__value">{loadingTemplates ? '–' : activeTemplates.length}</span><span className="sm-summary__label">Active shifts</span></li>
        <li><span className="sm-summary__value">{onShiftToday}</span><span className="sm-summary__label">Employees on a shift today</span></li>
        <li className={unassigned.length ? 'is-warning' : ''}>
          <span className="sm-summary__value">{loadingUnassigned ? '–' : unassigned.length}</span>
          <span className="sm-summary__label">Using the default schedule</span>
          {unassigned.length > 0 && (
            <button type="button" className="sm-summary__link" onClick={() => { setActiveTab('assignments'); setShowUnassigned(true) }}>
              Review list
            </button>
          )}
        </li>
        <li><span className="sm-summary__value">{loadingTemplates ? '–' : activeTemplates.filter(t => t.shift_type === 'FLEXI').length}</span><span className="sm-summary__label">Flexi-time shifts</span></li>
      </ul>

      {/* Tab Switcher */}
      <div className="tab-nav" role="tablist" aria-label="Shift management views">
        {[['templates', 'Shifts'], ['assignments', 'Assignments'], ['calendar', 'Calendar']].map(([key, label]) => (
          <button key={key} role="tab" aria-selected={activeTab === key}
            className={`tab-nav-button${activeTab === key ? ' active' : ''}`}
            onClick={() => { setActiveTab(key); if (key === 'assignments') loadAssignments() }}>
            {label}
          </button>
        ))}
      </div>

      {/* Shift Templates Tab */}
      {activeTab === 'templates' && (
        loadingTemplates ? (
          <div className="sm-grid" aria-busy="true">
            {[0, 1, 2].map(key => <div key={key} className="sm-card sm-card--skeleton" />)}
          </div>
        ) : templates.length === 0 ? (
          <div className="card sm-empty">
            <h3>No shifts yet</h3>
            <p>Create a shift such as "Regular 8–5" or a flexi-time schedule, then assign employees to it.</p>
            <button className="btn btn-primary" onClick={() => { setEditingTemplate(null); setShowTemplateModal(true) }}>+ New shift</button>
          </div>
        ) : (
          <ul className="sm-grid">
            {[...templates].sort((x, y) => Number(y.is_active) - Number(x.is_active)).map((tmpl, index) => {
              const duration = computeShiftDuration(tmpl.time_in, tmpl.time_out, tmpl.break_duration)
              const isFlexiRow = tmpl.shift_type === 'FLEXI'
              const staff = staffByShift[tmpl.id] || 0
              return (
                <li key={tmpl.id} className={`sm-card${tmpl.is_active ? '' : ' is-inactive'}`}
                  style={{ '--shift-color': SHIFT_COLORS[templates.indexOf(tmpl) % SHIFT_COLORS.length] || SHIFT_COLORS[index % SHIFT_COLORS.length] }}>
                  <div className="sm-card__top">
                    <div className="sm-card__title">
                      <h3>{tmpl.shift_name}</h3>
                      <span className="sm-code">{tmpl.shift_code}</span>
                    </div>
                    <span className={`badge ${tmpl.is_active ? 'badge-success' : 'badge-default'}`}>{tmpl.is_active ? 'Active' : 'Inactive'}</span>
                  </div>
                  <p className="sm-card__time">{shiftTimeRange(tmpl)}</p>
                  <dl className="sm-card__facts">
                    <div><dt>Type</dt><dd>{isFlexiRow ? 'Flexi-time' : 'Fixed'}</dd></div>
                    <div><dt>{isFlexiRow ? 'Required' : 'Paid hours'}</dt><dd>{isFlexiRow ? formatMinutes(Number(tmpl.required_hours) * 60) : formatMinutes(duration)}</dd></div>
                    <div><dt>Break</dt><dd>{tmpl.break_duration} min</dd></div>
                    <div><dt>Assigned</dt><dd>{staff} {staff === 1 ? 'employee' : 'employees'}</dd></div>
                  </dl>
                  <div className="sm-card__actions">
                    <button className="btn btn-secondary btn-sm" onClick={() => { setEditingTemplate(tmpl); setShowTemplateModal(true) }}
                      aria-label={`Edit ${tmpl.shift_name}`}>
                      Edit
                    </button>
                    <ActionMenu label={`More actions for ${tmpl.shift_name}`} items={[
                      tmpl.is_active && { label: 'Assign employees', onSelect: () => setShowBatchModal(true) },
                      tmpl.is_active && { label: 'Deactivate', onSelect: () => handleDeactivateTemplate(tmpl) },
                      { label: 'Archive shift', danger: true, onSelect: () => handleDeleteTemplate(tmpl.id, tmpl.shift_name) },
                    ]} />
                  </div>
                </li>
              )
            })}
          </ul>
        )
      )}

      {/* Employee Assignments Tab */}
      {activeTab === 'assignments' && (
        <>
          {/* Unassigned employees notice */}
          {!loadingUnassigned && unassigned.length > 0 && (
            <div className="sm-notice" role="status">
              <div>
                <strong>{unassigned.length} employee{unassigned.length > 1 ? 's' : ''} without a shift</strong>
                <span>They use the default 8:00 AM – 5:00 PM schedule for payroll and the DTR.</span>
              </div>
              <div className="sm-notice__actions">
                <button className="btn btn-secondary btn-sm" onClick={() => setShowUnassigned(v => !v)} aria-expanded={showUnassigned}>
                  {showUnassigned ? 'Hide list' : 'View list'}
                </button>
                <button className="btn btn-primary btn-sm" onClick={() => setShowBatchModal(true)}>Assign shift</button>
              </div>
            </div>
          )}

          {/* Expandable unassigned list */}
          {showUnassigned && unassigned.length > 0 && (
            <div className="card" style={{ marginBottom: 16 }}>
              <div style={{ padding: '8px 0', fontWeight: 600, fontSize: 13, marginBottom: 8 }}>
                Employees Without Active Shift Assignment
              </div>
              <EmployeeTable rows={unassigned} label="employees without shifts" dateKey="date_hired" dateLabel="hire date">
                {rows => (
                <table style={{ fontSize: 13 }}>
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Department</th>
                      <th>Position</th>
                      <th style={{ textAlign: 'center' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(emp => (
                      <tr key={emp.emp_id}>
                        <td>
                          <div style={{ fontWeight: 500 }}><RecordWarning label="Missing shift assignment" />{emp.first_name} {emp.last_name}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{emp.emp_id}</div>
                        </td>
                        <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{emp.department || '—'}</td>
                        <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{emp.position || '—'}</td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setEditingAssignment({ _prefillEmpId: emp.emp_id })
                              setShowAssignmentModal(true)
                            }}
                          >
                            Assign
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                )}
              </EmployeeTable>
            </div>
          )}
          {/* Filter Bar */}
          <div className="sm-filters" role="search" aria-label="Filter shift assignments">
            <div className="sm-filter sm-filter--employee">
              <label htmlFor="sm-filter-employee">Employee</label>
              <EmployeeSelect
                id="sm-filter-employee"
                employees={allEmployees}
                value={filterEmployee}
                onChange={setFilterEmployee}
                placeholder="Search employee..."
                allLabel="All Employees"
              />
            </div>
            <div className="sm-filter">
              <label htmlFor="sm-filter-from">From</label>
              <input id="sm-filter-from" type="date" className="filter-select" value={filterDateFrom} onChange={e => setFilterDateFrom(e.target.value)} />
            </div>
            <div className="sm-filter">
              <label htmlFor="sm-filter-to">To</label>
              <input id="sm-filter-to" type="date" className="filter-select" value={filterDateTo} onChange={e => setFilterDateTo(e.target.value)} />
            </div>
            {(filterEmployee || filterDateFrom || filterDateTo) && (
              <button className="btn btn-secondary btn-sm sm-filters__clear"
                onClick={() => { setFilterEmployee(''); setFilterDateFrom(''); setFilterDateTo('') }}>
                Clear filters
              </button>
            )}
          </div>

            <div className="card sm-table-card">
              <EmployeeTable rows={assignments} label="shift assignments" dateKey="effective_date"
                dateLabel="effective date" loading={loadingAssignments}>
                {rows => (
                <table className="sm-table">
                  <colgroup><col /><col /><col className="sm-col-date" /><col className="sm-col-date" /><col className="sm-col-act" /></colgroup>
                  <thead>
                    <tr>
                      <th scope="col">Employee</th>
                      <th scope="col">Shift</th>
                      <th scope="col">Starts</th>
                      <th scope="col">Ends</th>
                      <th scope="col" className="sm-th-act">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(asgn => (
                      <tr key={asgn.id}>
                        <td>
                          <div style={{ fontWeight: 500 }}>
                            {asgn.first_name} {asgn.last_name}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {asgn.emp_id}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 500 }}>{asgn.shift_name || '—'}</div>
                          {asgn.time_in && <div className="sm-sub">{formatShiftTime(asgn.time_in)} – {formatShiftTime(asgn.time_out)}</div>}
                        </td>
                        <td className="sm-date">{asgn.effective_date ? asgn.effective_date.split('T')[0] : '—'}</td>
                        <td className="sm-date">{asgn.end_date ? asgn.end_date.split('T')[0] : <span className="badge badge-info">Ongoing</span>}</td>
                        <td className="sm-td-act">
                          <div className="sm-row-actions">
                            <button
                              className="btn btn-secondary btn-sm"
                              aria-label={`Edit shift assignment for ${asgn.first_name} ${asgn.last_name}`}
                              onClick={() => { setEditingAssignment(asgn); setShowAssignmentModal(true) }}
                            >
                              Edit
                            </button>
                            <ActionMenu label={`More actions for ${asgn.first_name} ${asgn.last_name}`} items={[
                              { label: 'Archive assignment', danger: true, onSelect: () => handleDeleteAssignment(asgn.id) },
                            ]} />
                          </div>
                        </td>
                      </tr>
                    ))}
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan="5" className="sm-empty-row">
                          {loadingAssignments ? 'Loading assignments...' : (filterEmployee || filterDateFrom || filterDateTo)
                            ? 'No assignments match these filters.'
                            : 'No shift assignments yet. Use "Assign shift" to add the first one.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                )}
              </EmployeeTable>
            </div>
        </>
      )}

      {showTemplateModal && (
        <ShiftTemplateModal
          template={editingTemplate}
          onClose={() => setShowTemplateModal(false)}
          onSuccess={() => {
            loadTemplates()
            setShowTemplateModal(false)
          }}
        />
      )}

      {showAssignmentModal && (
        <ShiftAssignmentModal
          assignment={editingAssignment}
          onClose={() => setShowAssignmentModal(false)}
          onSuccess={() => {
            refreshAssignments()
            setShowAssignmentModal(false)
          }}
        />
      )}

      {showBatchModal && (
        <BatchAssignModal
          templates={templates.filter(t => t.is_active)}
          onClose={() => setShowBatchModal(false)}
          onSuccess={() => {
            refreshAssignments()
            setShowBatchModal(false)
          }}
        />
      )}

      {confirmModal && (
        <ConfirmModal
          title={confirmModal.title}
          message={confirmModal.message}
          confirmLabel={confirmModal.confirmLabel}
          confirmClass={confirmModal.confirmClass}
          onConfirm={confirmModal.onConfirm}
          onCancel={() => setConfirmModal(null)}
        />
      )}

      {infoModal && (
        <InfoModal
          title={infoModal.title}
          message={infoModal.message}
          onClose={() => setInfoModal(null)}
        />
      )}

      {/* Calendar Tab */}
      {activeTab === 'calendar' && (
        <>
          {/* Month/Year selector */}
          <div className="sm-monthbar">
            <div className="sm-monthbar__inner">
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const d = new Date(calYear, calMonth - 2, 1)
                  setCalYear(d.getFullYear())
                  setCalMonth(d.getMonth() + 1)
                }}
              >
                ‹ Prev
              </button>
              <strong style={{ minWidth: 140, textAlign: 'center', fontSize: 15 }}>
                {new Date(calYear, calMonth - 1).toLocaleString('default', { month: 'long', year: 'numeric' })}
              </strong>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const d = new Date(calYear, calMonth, 1)
                  setCalYear(d.getFullYear())
                  setCalMonth(d.getMonth() + 1)
                }}
              >
                Next ›
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => { setCalYear(today.getFullYear()); setCalMonth(today.getMonth() + 1) }}
              >
                Today
              </button>
            </div>
          </div>

          {loadingCal ? (
            <div className="page-content"><p>Loading calendar...</p></div>
          ) : (
            <ShiftCalendar
              year={calYear}
              month={calMonth}
              assignments={calData}
              templates={templates}
            />
          )}
        </>
      )}
    </div>
  )
}

function ShiftTemplateModal({ template, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    shift_name:         template?.shift_name         || '',
    shift_code:         template?.shift_code         || '',
    shift_type:         template?.shift_type         || 'FIXED',
    time_in:            template?.time_in            ? template.time_in.slice(0, 5) : '',
    time_out:           template?.time_out           ? template.time_out.slice(0, 5) : '',
    break_duration:     template?.break_duration     != null ? template.break_duration : 60,
    flexi_window_start: template?.flexi_window_start ? template.flexi_window_start.slice(0, 5) : '07:00',
    required_hours:     template?.required_hours     != null ? template.required_hours : 8,
    is_active:          template?.is_active          != null ? template.is_active : true
  })
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState(null)

  const isFlexiMode = formData.shift_type === 'FLEXI'

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setErrorMsg(null)
    try {
      // For FLEXI shifts, time_out is informational — default to 17:00 if blank
      const payload = { ...formData }
      if (isFlexiMode && !payload.time_out) {
        payload.time_out = '17:00'
      }
      if (template) {
        await apiPut(`/shifts/templates/${template.id}`, payload)
      } else {
        await apiPost('/shifts/templates', payload)
      }
      onSuccess()
    } catch (err) {
      setErrorMsg(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{template ? 'Edit shift' : 'New shift'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Shift Name *</label>
              <input
                value={formData.shift_name}
                onChange={e => setFormData({ ...formData, shift_name: e.target.value })}
                placeholder="e.g., Morning Shift"
                required
              />
            </div>

            <div className="form-group">
              <label>Shift Code *</label>
              <input
                value={formData.shift_code}
                onChange={e => setFormData({ ...formData, shift_code: e.target.value.toUpperCase() })}
                placeholder="e.g., MORN, FLEXI, NGHT"
                required
                disabled={!!template}
              />
              {template && (
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Shift code cannot be changed after creation
                </small>
              )}
            </div>

            {/* Schedule Type Toggle */}
            <div className="form-group">
              <label>Schedule Type *</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${formData.shift_type === 'FIXED' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setFormData({ ...formData, shift_type: 'FIXED' })}
                >
                  Fixed Schedule
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${formData.shift_type === 'FLEXI' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setFormData({ ...formData, shift_type: 'FLEXI' })}
                >
                  Flexible (Flexi-Time)
                </button>
              </div>
              <small style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                {isFlexiMode
                  ? 'Flexi: employees clock in between the window start and cutoff. Late only after the cutoff. Undertime if total hours worked is less than required.'
                  : 'Fixed: employees must clock in at the set time. Late after the 10-minute grace period. Undertime if they leave before the official end time.'}
              </small>
            </div>

            {isFlexiMode ? (
              /* ── FLEXI FIELDS ── */
              <>
                <div className="form-grid" style={{ gap: 12 }}>
                  <div className="form-group">
                    <label>Window Start (Earliest Clock-In) *</label>
                    <input
                      type="time"
                      value={formData.flexi_window_start}
                      onChange={e => setFormData({ ...formData, flexi_window_start: e.target.value })}
                      required
                    />
                    <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      e.g. 07:00 — earliest allowed clock-in
                    </small>
                  </div>
                  <div className="form-group">
                    <label>Cutoff Time (Latest Clock-In) *</label>
                    <input
                      type="time"
                      value={formData.time_in}
                      onChange={e => setFormData({ ...formData, time_in: e.target.value })}
                      required
                    />
                    <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      e.g. 10:00 — clocking in after this = Late
                    </small>
                  </div>
                </div>
                <div className="form-grid" style={{ gap: 12 }}>
                  <div className="form-group">
                    <label>Required Hours per Day *</label>
                    <input
                      type="number"
                      min="1"
                      max="12"
                      step="0.5"
                      value={formData.required_hours}
                      onChange={e => setFormData({ ...formData, required_hours: parseFloat(e.target.value) })}
                      required
                    />
                    <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      Less than this = Undertime
                    </small>
                  </div>
                  <div className="form-group">
                    <label>Break Duration (minutes)</label>
                    <input
                      type="number"
                      min="0"
                      value={formData.break_duration}
                      onChange={e => setFormData({ ...formData, break_duration: Number(e.target.value) })}
                    />
                    <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      Excluded from total hours worked
                    </small>
                  </div>
                </div>
              </>
            ) : (
              /* ── FIXED FIELDS ── */
              <>
                <div className="form-grid" style={{ gap: 12 }}>
                  <div className="form-group">
                    <label>Time In *</label>
                    <input
                      type="time"
                      value={formData.time_in}
                      onChange={e => setFormData({ ...formData, time_in: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Time Out *</label>
                    <input
                      type="time"
                      value={formData.time_out}
                      onChange={e => setFormData({ ...formData, time_out: e.target.value })}
                      required
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label>Break Duration (minutes)</label>
                  <input
                    type="number"
                    min="0"
                    value={formData.break_duration}
                    onChange={e => setFormData({ ...formData, break_duration: Number(e.target.value) })}
                  />
                </div>
              </>
            )}

            <div className="sm-preview" aria-live="polite">
              <span className="sm-preview__label">Preview</span>
              <strong>{formData.shift_name || 'Untitled shift'}</strong>
              <span>{shiftTimeRange(formData)}</span>
              <span className="sm-sub">
                {isFlexiMode
                  ? `${formatMinutes(Number(formData.required_hours) * 60)} required · ${formData.break_duration || 0} min break`
                  : `${formatMinutes(computeShiftDuration(formData.time_in, formData.time_out, formData.break_duration))} paid · ${formData.break_duration || 0} min break`}
              </span>
            </div>

            <div className="form-group">
              <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={formData.is_active}
                  onChange={e => setFormData({ ...formData, is_active: e.target.checked })}
                  style={{ marginRight: 8 }}
                />
                <span>Active</span>
              </label>
              <small style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 24 }}>
                Inactive templates cannot be assigned to employees
              </small>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <SubmitButton loading={loading} loadingLabel="Saving shift">
              {template ? 'Update shift' : 'Create shift'}
            </SubmitButton>
          </div>
        </form>
        {errorMsg && (
          <InfoModal title="Error" message={errorMsg} onClose={() => setErrorMsg(null)} />
        )}
      </div>
    </div>
  )
}

function ShiftAssignmentModal({ assignment, onClose, onSuccess }) {
  const [employees, setEmployees]         = useState([])
  const [shiftTemplates, setShiftTemplates] = useState([])
  // assignment.id present → edit; assignment._prefillEmpId → new with pre-filled emp; null → new blank
  const isEdit    = !!(assignment?.id)
  const prefillId = assignment?._prefillEmpId || null

  const [formData, setFormData] = useState({
    emp_id:         isEdit ? (assignment.emp_id || '') : (prefillId || ''),
    shift_id:       isEdit ? (assignment.shift_id || '') : '',
    effective_date: isEdit && assignment.effective_date ? assignment.effective_date.split('T')[0] : '',
    end_date:       isEdit && assignment.end_date       ? assignment.end_date.split('T')[0]       : ''
  })
  const [loading, setLoading]   = useState(false)
  const [errorModal, setErrorModal] = useState(null)

  useEffect(() => {
    apiGet('/employees')
      .then(data => setEmployees(data || []))
      .catch(err => console.error('Error loading employees:', err))

    apiGet('/shifts/templates')
      .then(data => setShiftTemplates((data || []).filter(t => t.is_active)))
      .catch(err => console.error('Error loading shift templates:', err))
  }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setErrorModal(null)
    try {
      const payload = { ...formData, end_date: formData.end_date || null }
      if (isEdit) {
        await apiPut(`/shifts/assignments/${assignment.id}`, payload)
      } else {
        await apiPost('/shifts/assignments', payload)
      }
      onSuccess()
    } catch (err) {
      // Show overlap error in modal instead of inline
      if (err.message && (err.message.toLowerCase().includes('overlap') || err.message.toLowerCase().includes('active shift'))) {
        setErrorModal({
          title: 'Cannot Assign Shift',
          message: 'This employee already has an active shift assignment for the selected date range. Choose a different date range or end the existing assignment first.'
        })
      } else {
        setErrorModal({
          title: 'Error',
          message: err.message
        })
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{isEdit ? 'Edit Shift Assignment' : 'Add Shift Assignment'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Employee *</label>
              <select
                value={formData.emp_id}
                onChange={e => setFormData({ ...formData, emp_id: e.target.value })}
                required
                disabled={isEdit}
              >
                <option value="">— Select Employee —</option>
                {employees.map(emp => (
                  <option key={emp.emp_id} value={emp.emp_id}>
                    {emp.first_name} {emp.last_name} ({emp.emp_id})
                  </option>
                ))}
              </select>
              {isEdit && (
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Employee cannot be changed after creation
                </small>
              )}
            </div>

            <div className="form-group">
              <label>Shift Template *</label>
              <select
                value={formData.shift_id}
                onChange={e => setFormData({ ...formData, shift_id: e.target.value })}
                required
              >
                <option value="">— Select Shift —</option>
                {shiftTemplates.map(tmpl => (
                  <option key={tmpl.id} value={tmpl.id}>
                    {tmpl.shift_name} ({tmpl.shift_code}) — {shiftTimeRange(tmpl)}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-grid" style={{ gap: 12 }}>
              <div className="form-group">
                <label>Effective Date *</label>
                <input
                  type="date"
                  value={formData.effective_date}
                  onChange={e => setFormData({ ...formData, effective_date: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label>End Date <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(optional)</span></label>
                <input
                  type="date"
                  value={formData.end_date}
                  onChange={e => setFormData({ ...formData, end_date: e.target.value })}
                />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Leave blank for an ongoing assignment
                </small>
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <SubmitButton loading={loading} loadingLabel="Saving assignment">
              {isEdit ? 'Update assignment' : 'Assign shift'}
            </SubmitButton>
          </div>
        </form>
      </div>

      {errorModal && (
        <InfoModal
          title={errorModal.title}
          message={errorModal.message}
          onClose={() => setErrorModal(null)}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shift Calendar Component
// ---------------------------------------------------------------------------
function ShiftCalendar({ year, month, assignments, templates }) {
  // Build a color map: shift_id → color
  const colorMap = {}
  templates.forEach((t, i) => {
    colorMap[t.id] = SHIFT_COLORS[i % SHIFT_COLORS.length]
  })

  const daysInMonth = new Date(year, month, 0).getDate()
  const firstDow    = new Date(year, month - 1, 1).getDay() // 0=Sun

  // Group assignments by department for the legend
  const departments = [...new Set(assignments.map(a => a.department || 'Unassigned'))].sort()

  // Build a map: emp_id → array of assignments (employee can have multiple date ranges)
  const empShiftMap = {}
  assignments.forEach(a => {
    if (!empShiftMap[a.emp_id]) empShiftMap[a.emp_id] = []
    empShiftMap[a.emp_id].push(a)
  })

  // Unique employees sorted by dept then name
  const employees = Object.values(
    assignments.reduce((acc, a) => {
      if (!acc[a.emp_id]) acc[a.emp_id] = a
      return acc
    }, {})
  ).sort((a, b) => {
    const deptCmp = (a.department || '').localeCompare(b.department || '')
    if (deptCmp !== 0) return deptCmp
    return `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`)
  })

  const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December']

  return (
    <div>
      {/* Legend */}
      {templates.filter(t => assignments.some(a => a.shift_id === t.id)).length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 10 }}>Shift Legend</div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            {templates
              .filter(t => assignments.some(a => a.shift_id === t.id))
              .map(t => (
                <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <div style={{ width: 14, height: 14, borderRadius: 3, background: colorMap[t.id] }} />
                  <span style={{ fontSize: 13 }}>
                    <strong>{t.shift_code}</strong> — {t.shift_name} ({t.time_in?.slice(0,5)} – {t.time_out?.slice(0,5)})
                  </span>
                </div>
              ))
            }
          </div>
        </div>
      )}

      {/* Employee-row calendar grid */}
      {employees.length === 0 ? (
        <div className="card">
          <p style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
            No active shift assignments found for {monthNames[month - 1]} {year}.
          </p>
        </div>
      ) : (
        <div className="card">
          <EmployeeTable rows={employees} label="monthly shift roster" dateKey="date_hired" dateLabel="hire date when recorded">
            {rows => (
          <table style={{ fontSize: 12, borderCollapse: 'collapse', minWidth: 900 }}>
            <thead>
              <tr style={{ background: 'var(--table-head-bg)' }}>
                <th style={{ padding: '8px 12px', textAlign: 'left', minWidth: 160, position: 'sticky', left: 0, background: 'var(--table-head-bg)', zIndex: 1 }}>
                  Employee
                </th>
                {Array.from({ length: daysInMonth }, (_, i) => {
                  const d = new Date(year, month - 1, i + 1)
                  const dow = d.getDay()
                  const isWeekend = dow === 0 || dow === 6
                  return (
                    <th
                      key={i}
                      style={{
                        padding: '4px 2px',
                        textAlign: 'center',
                        minWidth: 28,
                        color: isWeekend ? 'rgba(255, 255, 255, 0.7)' : 'inherit',
                        background: isWeekend ? 'var(--primary-dark)' : 'var(--table-head-bg)',
                      }}
                    >
                      <div style={{ fontSize: 10, opacity: 0.75 }}>
                        {['Su','Mo','Tu','We','Th','Fr','Sa'][dow]}
                      </div>
                      <div>{i + 1}</div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {[...new Set(rows.map(e => e.department || 'Unassigned'))].map(dept => {
                const deptEmps = rows.filter(e => (e.department || 'Unassigned') === dept)
                return [
                  <tr key={`dept-${dept}`}>
                    <td
                      colSpan={daysInMonth + 1}
                      style={{
                        padding: '6px 12px',
                        background: 'var(--surface2)',
                        fontWeight: 700,
                        fontSize: 11,
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        color: 'var(--text-muted)',
                        borderTop: '2px solid var(--border)',
                      }}
                    >
                      {dept}
                    </td>
                  </tr>,
                  ...deptEmps.map(emp => {
                    const empAsgns = empShiftMap[emp.emp_id] || []

                    return (
                      <tr key={emp.emp_id} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td
                          style={{
                            padding: '6px 12px',
                            position: 'sticky',
                            left: 0,
                            background: 'var(--surface)',
                            zIndex: 1,
                            borderRight: '1px solid var(--border)',
                          }}
                        >
                          <div style={{ fontWeight: 500 }}>{emp.first_name} {emp.last_name}</div>
                          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{emp.emp_id}</div>
                        </td>
                        {Array.from({ length: daysInMonth }, (_, i) => {
                          const dayNum  = i + 1
                          const dateStr = `${year}-${String(month).padStart(2,'0')}-${String(dayNum).padStart(2,'0')}`
                          const dow     = new Date(year, month - 1, dayNum).getDay()
                          const isWeekend = dow === 0 || dow === 6

                          // Find the assignment active on this specific day
                          const asgn = empAsgns.find(a => {
                            const eff = a.effective_date?.split('T')[0]
                            const end = a.end_date?.split('T')[0]
                            return dateStr >= eff && (!end || dateStr <= end)
                          })
                          const color = asgn ? (colorMap[asgn.shift_id] || '#94a3b8') : null

                          return (
                            <td
                              key={dayNum}
                              title={asgn ? `${asgn.shift_name} (${formatShiftTime(asgn.time_in)} – ${formatShiftTime(asgn.time_out)})` : ''}
                              style={{
                                padding: '3px 2px',
                                textAlign: 'center',
                                background: isWeekend ? 'var(--surface2)' : 'var(--surface)',
                              }}
                            >
                              {asgn && !isWeekend && (
                                <div
                                  style={{
                                    background: color,
                                    borderRadius: 3,
                                    height: 18,
                                    width: '100%',
                                    opacity: 0.85,
                                  }}
                                />
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })
                ]
              })}
            </tbody>
          </table>
            )}
          </EmployeeTable>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Batch Assign Modal
// ---------------------------------------------------------------------------
function BatchAssignModal({ templates, onClose, onSuccess }) {
  const [employees, setEmployees]     = useState([])
  const [departments, setDepartments] = useState([])
  const [filterDept, setFilterDept]   = useState('')
  const [selectedIds, setSelectedIds] = useState([])
  const [formData, setFormData] = useState({
    shift_id:       '',
    effective_date: new Date().toISOString().split('T')[0],
    end_date:       '',
  })
  const [loading, setLoading]   = useState(false)
  const [result, setResult]     = useState(null)
  const [loadingEmps, setLoadingEmps] = useState(true)
  const [errorMsg, setErrorMsg] = useState(null)

  useEffect(() => {
    apiGet('/employees')
      .then(data => {
        const active = (data || []).filter(e => e.status === 'Active')
        setEmployees(active)
        const depts = [...new Set(active.map(e => e.department).filter(Boolean))].sort()
        setDepartments(depts)
      })
      .catch(err => console.error('Error loading employees:', err))
      .finally(() => setLoadingEmps(false))
  }, [])

  const filteredEmps = filterDept
    ? employees.filter(e => e.department === filterDept)
    : employees

  const allSelected = filteredEmps.length > 0 && filteredEmps.every(e => selectedIds.includes(e.emp_id))

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(ids => ids.filter(id => !filteredEmps.some(e => e.emp_id === id)))
    } else {
      setSelectedIds(ids => [...new Set([...ids, ...filteredEmps.map(e => e.emp_id)])])
    }
  }

  const toggleOne = (emp_id) => {
    setSelectedIds(ids =>
      ids.includes(emp_id) ? ids.filter(id => id !== emp_id) : [...ids, emp_id]
    )
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!formData.shift_id) { setErrorMsg('Please select a shift template.'); return }
    if (selectedIds.length === 0) { setErrorMsg('Please select at least one employee.'); return }

    setLoading(true)
    try {
      const res = await apiPost('/shifts/assignments/batch', {
        shift_id:       parseInt(formData.shift_id),
        emp_ids:        selectedIds,
        effective_date: formData.effective_date,
        end_date:       formData.end_date || null,
      })
      setResult(res)
    } catch (err) {
      setErrorMsg(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {errorMsg && (
        <InfoModal title="Error" message={errorMsg} onClose={() => setErrorMsg(null)} />
      )}
      <div className="modal" style={{ maxWidth: 640 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Batch Assign Shift</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>

        {result ? (
          // Result screen
          <div className="modal-body">
            <div style={{ textAlign: 'center', marginBottom: 20 }}>
              <div style={{ fontSize: 40, marginBottom: 8 }}>✅</div>
              <h4>Batch Assignment Complete</h4>
              <p style={{ color: 'var(--text-muted)' }}>
                <strong style={{ color: 'var(--success)' }}>{result.assigned_count}</strong> assigned successfully
                {result.skipped_count > 0 && (
                  <>, <strong style={{ color: 'var(--warning)' }}>{result.skipped_count}</strong> skipped (already have an active assignment)</>
                )}
              </p>
            </div>
            {result.skipped_count > 0 && (
              <div style={{ background: 'var(--warning-bg, #fffbeb)', borderRadius: 6, padding: 12, marginBottom: 12 }}>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Skipped employees:</div>
                {result.skipped.map(s => (
                  <div key={s.emp_id} style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {s.emp_id} — {s.reason}
                  </div>
                ))}
              </div>
            )}
            <div className="modal-footer" style={{ padding: 0, paddingTop: 12 }}>
              <button className="btn btn-primary" style={{ width: '100%' }} onClick={onSuccess}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="modal-body">
              {/* Shift + dates */}
              <div className="form-group">
                <label>Shift Template *</label>
                <select
                  value={formData.shift_id}
                  onChange={e => setFormData({ ...formData, shift_id: e.target.value })}
                  required
                >
                  <option value="">— Select Shift —</option>
                  {templates.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.shift_name} ({t.shift_code}) — {shiftTimeRange(t)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-grid" style={{ gap: 12 }}>
                <div className="form-group">
                  <label>Effective Date *</label>
                  <input
                    type="date"
                    value={formData.effective_date}
                    onChange={e => setFormData({ ...formData, effective_date: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>End Date <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(optional)</span></label>
                  <input
                    type="date"
                    value={formData.end_date}
                    onChange={e => setFormData({ ...formData, end_date: e.target.value })}
                  />
                </div>
              </div>

              {/* Employee selector */}
              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, marginTop: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <label style={{ fontWeight: 600, fontSize: 13 }}>
                    Select Employees
                    {selectedIds.length > 0 && (
                      <span style={{ marginLeft: 8, color: 'var(--primary)', fontWeight: 400 }}>
                        ({selectedIds.length} selected)
                      </span>
                    )}
                  </label>
                  <select
                    value={filterDept}
                    onChange={e => setFilterDept(e.target.value)}
                    style={{ fontSize: 12, padding: '2px 6px' }}
                  >
                    <option value="">All Departments</option>
                    {departments.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>

                {loadingEmps ? (
                  <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Loading employees...</p>
                ) : (
                  <EmployeeTable rows={filteredEmps} label="batch shift employees" dateKey="date_hired" dateLabel="hire date">
                    {rows => (
                    <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
                      <thead style={{ position: 'sticky', top: 0, background: 'var(--table-head-bg)' }}>
                        <tr>
                          <th style={{ padding: '6px 10px', width: 32 }}>
                            <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                          </th>
                          <th style={{ padding: '6px 10px', textAlign: 'left' }}>Employee</th>
                          <th style={{ padding: '6px 10px', textAlign: 'left' }}>Department</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map(emp => (
                          <tr
                            key={emp.emp_id}
                            style={{
                              borderTop: '1px solid var(--border)',
                              background: selectedIds.includes(emp.emp_id) ? 'var(--upload-fill, #fef3c7)' : 'var(--surface)',
                              cursor: 'pointer',
                            }}
                            onClick={() => toggleOne(emp.emp_id)}
                          >
                            <td style={{ padding: '5px 10px' }}>
                              <input
                                type="checkbox"
                                checked={selectedIds.includes(emp.emp_id)}
                                onChange={() => toggleOne(emp.emp_id)}
                                onClick={e => e.stopPropagation()}
                              />
                            </td>
                            <td style={{ padding: '5px 10px' }}>
                              <div style={{ fontWeight: 500 }}>{emp.first_name} {emp.last_name}</div>
                              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{emp.emp_id}</div>
                            </td>
                            <td style={{ padding: '5px 10px', color: 'var(--text-muted)' }}>
                              {emp.department || '—'}
                            </td>
                          </tr>
                        ))}
                        {rows.length === 0 && (
                          <tr>
                            <td colSpan="3" style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>
                              No employees found.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                    )}
                  </EmployeeTable>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
              <SubmitButton loading={loading} disabled={selectedIds.length === 0} loadingLabel="Assigning shift">
                {`Assign to ${selectedIds.length} Employee${selectedIds.length !== 1 ? 's' : ''}`}
              </SubmitButton>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
