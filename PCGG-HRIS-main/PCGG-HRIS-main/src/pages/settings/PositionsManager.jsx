import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'

export default function PositionsManager() {
  const [positions, setPositions] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingPosition, setEditingPosition] = useState(null)
  const [salaryGrades, setSalaryGrades] = useState([])
  const [departments, setDepartments] = useState([])
  const [employmentTypes, setEmploymentTypes] = useState([])
  const [hierarchyView, setHierarchyView] = useState(false)
  const [filters, setFilters] = useState({ department: '', salary_grade: '', active: 'all' })
  const { modal, showError, showAlert, showConfirm } = useModal()

  useEffect(() => {
    loadPositions()
    loadSalaryGrades()
    loadDepartments()
    loadEmploymentTypes()
  }, [])

  const loadPositions = async () => {
    try {
      const params = new URLSearchParams()
      if (filters.department) params.append('department', filters.department)
      if (filters.salary_grade) params.append('salary_grade', filters.salary_grade)
      if (filters.active !== 'all') params.append('active', filters.active)
      
      const data = await apiGet(`/positions?${params.toString()}`)
      setPositions(data)
    } catch (err) {
      console.error('Error loading positions:', err)
      showError(err.message, 'Error Loading Positions')
    } finally {
      setLoading(false)
    }
  }

  const loadSalaryGrades = async () => {
    try {
      const data = await apiGet('/salary-grades')
      // Get unique grades
      const uniqueGrades = [...new Set(data.map(sg => sg.grade))].sort((a, b) => a - b)
      setSalaryGrades(uniqueGrades.map(g => ({ grade: g })))
    } catch (err) {
      console.error('Error loading salary grades:', err)
    }
  }

  const loadDepartments = async () => {
    try {
      const data = await apiGet('/departments')
      setDepartments(data.filter(d => d.is_active))
    } catch (err) {
      console.error('Error loading departments:', err)
    }
  }

  const loadEmploymentTypes = async () => {
    try {
      const data = await apiGet('/employment-types?is_active=true')
      setEmploymentTypes(data)
    } catch (err) {
      console.error('Error loading employment types:', err)
    }
  }

  const handleDelete = (id, employeeCount) => {
    if (employeeCount > 0) {
      showAlert(
        `Cannot delete this position because ${employeeCount} employee(s) are currently assigned to it. Please reassign these employees to a different position before deleting.`,
        'Cannot Delete Position'
      )
      return
    }
    showConfirm({
      title: 'Delete Position',
      message: 'Are you sure you want to delete this position?',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiDelete(`/positions/${id}`)
          loadPositions()
        } catch (err) {
          showError(err.message, 'Error Deleting Position')
        }
      }
    })
  }

  const applyFilters = () => {
    setLoading(true)
    loadPositions()
  }

  const clearFilters = () => {
    setFilters({ department: '', salary_grade: '', active: 'all' })
    setTimeout(() => {
      setLoading(true)
      loadPositions()
    }, 0)
  }

  if (loading) {
    return (
      <div className="page-content">
        <div style={{ textAlign: 'center', padding: 40 }}>
          <div className="spinner"></div>
          <p style={{ marginTop: 16, color: 'var(--text-muted)' }}>Loading positions...</p>
        </div>
      </div>
    )
  }

  return (
    <>
      {modal}
      <PageGuide pageId="positions-manager" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Positions Manager</h2>
          <p>Manage organizational positions and hierarchy</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button 
            className={`btn ${hierarchyView ? 'btn-secondary' : 'btn-primary'}`}
            onClick={() => setHierarchyView(!hierarchyView)}
          >
            {hierarchyView ? '📋 List View' : '🌳 Hierarchy View'}
          </button>
          <button className="btn btn-primary" onClick={() => { setEditingPosition(null); setShowModal(true) }}>
            + Add Position
          </button>
        </div>
      </div>

      {!hierarchyView && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ padding: 16 }}>
            <h3 style={{ fontSize: 14, marginBottom: 12, fontWeight: 600 }}>Filters</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 500, marginBottom: 4, display: 'block' }}>Department</label>
                <select
                  value={filters.department}
                  onChange={(e) => setFilters({ ...filters, department: e.target.value })}
                  style={{ width: '100%', padding: '6px 8px', fontSize: 13 }}
                  title="Filter positions by department"
                >
                  <option value="">All Departments</option>
                  {departments.map(dept => (
                    <option key={dept.id} value={dept.name}>{dept.name}</option>
                  ))}
                </select>
              </div>
              
              <div>
                <label style={{ fontSize: 12, fontWeight: 500, marginBottom: 4, display: 'block' }}>Salary Grade</label>
                <select
                  value={filters.salary_grade}
                  onChange={(e) => setFilters({ ...filters, salary_grade: e.target.value })}
                  style={{ width: '100%', padding: '6px 8px', fontSize: 13 }}
                  title="Filter positions by salary grade"
                >
                  <option value="">All Grades</option>
                  {salaryGrades.map(sg => (
                    <option key={sg.grade} value={sg.grade}>SG {sg.grade}</option>
                  ))}
                </select>
              </div>
              
              <div>
                <label style={{ fontSize: 12, fontWeight: 500, marginBottom: 4, display: 'block' }}>Status</label>
                <select
                  value={filters.active}
                  onChange={(e) => setFilters({ ...filters, active: e.target.value })}
                  style={{ width: '100%', padding: '6px 8px', fontSize: 13 }}
                  title="Filter positions by active status"
                >
                  <option value="all">All</option>
                  <option value="true">Active</option>
                  <option value="false">Inactive</option>
                </select>
              </div>
              
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <button className="btn btn-primary btn-sm" onClick={applyFilters} style={{ flex: 1 }}>
                  Apply
                </button>
                <button className="btn btn-secondary btn-sm" onClick={clearFilters} style={{ flex: 1 }}>
                  Clear
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="card">
        {hierarchyView ? (
          <HierarchyView 
            positions={positions}
            onEdit={(pos) => { setEditingPosition(pos); setShowModal(true) }}
            onDelete={handleDelete}
          />
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Position Title</th>
                  <th>Salary Grade</th>
                  <th>Department</th>
                  <th>Employment Type</th>
                  <th>Position Level</th>
                  <th style={{ textAlign: 'center' }}>Employees</th>
                  <th style={{ textAlign: 'center' }}>Status</th>
                  <th style={{ textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {positions.map(pos => (
                  <tr key={pos.id}>
                    <td style={{ fontWeight: 500 }}>{pos.title}</td>
                    <td>
                      <code>SG {pos.grade}</code>
                    </td>
                    <td style={{ fontSize: 13, color: 'var(--text-muted)' }}>{pos.department || '—'}</td>
                    <td>
                      {pos.employment_type
                        ? <span className="badge badge-info">{pos.employment_type}</span>
                        : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                    </td>
                    <td>
                      <span className="badge badge-default">{pos.position_level || '—'}</span>
                    </td>
                    <td style={{ textAlign: 'center' }}>{pos.employee_count || 0}</td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={`badge badge-${pos.is_active ? 'success' : 'default'}`}>
                        {pos.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                        <button 
                          className="btn btn-secondary btn-sm" 
                          onClick={() => { setEditingPosition(pos); setShowModal(true) }}
                        >
                          Edit
                        </button>
                        <button 
                          className="btn btn-danger btn-sm" 
                          onClick={() => handleDelete(pos.id, pos.employee_count)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {positions.length === 0 && (
                  <tr>
                    <td colSpan="8" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                      No positions found. Add your first position to get started.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <PositionModal
          position={editingPosition}
          salaryGrades={salaryGrades}
          departments={departments}
          employmentTypes={employmentTypes}
          positions={positions}
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            loadPositions()
            setShowModal(false)
          }}
        />
      )}
    </>
  )
}

function HierarchyView({ positions, onEdit, onDelete }) {
  const [expanded, setExpanded] = useState({})

  // Build hierarchy tree
  const buildTree = () => {
    const posMap = {}
    positions.forEach(pos => {
      posMap[pos.id] = { ...pos, children: [] }
    })

    const roots = []
    positions.forEach(pos => {
      if (pos.reports_to_position_id && posMap[pos.reports_to_position_id]) {
        posMap[pos.reports_to_position_id].children.push(posMap[pos.id])
      } else {
        roots.push(posMap[pos.id])
      }
    })

    return roots
  }

  const toggleExpand = (id) => {
    setExpanded(prev => ({ ...prev, [id]: !prev[id] }))
  }

  const renderNode = (node, level = 0) => {
    const hasChildren = node.children && node.children.length > 0
    const isExpanded = expanded[node.id]

    return (
      <div key={node.id}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          padding: '12px 16px',
          marginLeft: level * 32,
          borderBottom: '1px solid var(--border-color)',
          background: level % 2 === 0 ? 'transparent' : 'var(--bg-secondary)'
        }}>
          <div style={{ width: 24, marginRight: 8 }}>
            {hasChildren && (
              <button
                onClick={() => toggleExpand(node.id)}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 14,
                  padding: 0
                }}
              >
                {isExpanded ? '▼' : '▶'}
              </button>
            )}
          </div>
          
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 500, fontSize: 14 }}>{node.title}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                SG {node.grade} • {node.department || 'No Department'} • {node.employee_count || 0} employees
              </div>
            </div>
            
            <span className={`badge badge-${node.is_active ? 'success' : 'default'}`}>
              {node.is_active ? 'Active' : 'Inactive'}
            </span>
            
            <div style={{ display: 'flex', gap: 8 }}>
              <button 
                className="btn btn-secondary btn-sm" 
                onClick={() => onEdit(node)}
              >
                Edit
              </button>
              <button 
                className="btn btn-danger btn-sm" 
                onClick={() => onDelete(node.id, node.employee_count)}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
        
        {hasChildren && isExpanded && (
          <div>
            {node.children.map(child => renderNode(child, level + 1))}
          </div>
        )}
      </div>
    )
  }

  const tree = buildTree()

  return (
    <div style={{ padding: 16 }}>
      <h3 style={{ fontSize: 14, marginBottom: 16, fontWeight: 600 }}>
        Position Hierarchy ({positions.length} positions)
      </h3>
      {tree.length > 0 ? (
        <div style={{ border: '1px solid var(--border-color)', borderRadius: 6, overflow: 'hidden' }}>
          {tree.map(node => renderNode(node))}
        </div>
      ) : (
        <p style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
          No positions found.
        </p>
      )}
    </div>
  )
}

function PositionModal({ position, salaryGrades, departments, employmentTypes, positions, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    title: position?.title || '',
    salary_grade_id: position?.salary_grade_id || '',
    employment_type_id: position?.employment_type_id || '',
    department: position?.department || '',
    education_requirement: position?.education_requirement || '',
    eligibility_requirement: position?.eligibility_requirement || '',
    reports_to_position_id: position?.reports_to_position_id || '',
    position_level: position?.position_level || '',
    is_active: position?.is_active ?? true
  })
  const [loading, setLoading] = useState(false)
  const [availableSalaryGrades, setAvailableSalaryGrades] = useState([])
  const { modal, showError, showAlert } = useModal()

  useEffect(() => { loadFullSalaryGrades() }, [])

  const loadFullSalaryGrades = async () => {
    try {
      const data = await apiGet('/salary-grades')
      setAvailableSalaryGrades(data)
    } catch (err) { console.error('Error loading salary grades:', err) }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      if (formData.reports_to_position_id && position) {
        if (parseInt(formData.reports_to_position_id) === position.id) {
          showAlert('A position cannot report to itself. Please select a different supervisor position.', 'Invalid Selection')
          setLoading(false)
          return
        }
      }
      if (position) {
        await apiPut(`/positions/${position.id}`, formData)
      } else {
        await apiPost('/positions', formData)
      }
      onSuccess()
    } catch (err) {
      showError(err.message, `Error ${position ? 'Updating' : 'Creating'} Position`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
        <div className="modal-header">
          <h3>{position ? 'Edit Position' : 'Add New Position'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Position Title *</label>
              <input
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                placeholder="e.g., Administrative Aide VI"
                title="Enter a unique position title. Required field. Must be unique across all positions."
                required
              />
            </div>

            <div className="form-group">
              <label>Salary Grade *</label>
              <select
                value={formData.salary_grade_id}
                onChange={(e) => setFormData({ ...formData, salary_grade_id: e.target.value })}
                title="Select the salary grade for this position. Required field. Determines the base salary range."
                required
              >
                <option value="">Select Salary Grade</option>
                {salaryGrades.map(sg => (
                  <optgroup key={sg.grade} label={`SG ${sg.grade}`}>
                    {availableSalaryGrades
                      .filter(asg => asg.grade === sg.grade)
                      .map(asg => (
                        <option key={asg.id} value={asg.id}>
                          SG {asg.grade} Step {asg.step} - ₱{Number(asg.monthly_salary).toLocaleString()}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Select the salary grade and step for this position
              </small>
            </div>

            <div className="form-group">
              <label>Department</label>
              <select
                value={formData.department}
                onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                title="Assign this position to a department. Optional field."
              >
                <option value="">No Department</option>
                {departments.map(dept => (
                  <option key={dept.id} value={dept.name}>{dept.name}</option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label>Employment Type</label>
              <select
                value={formData.employment_type_id}
                onChange={(e) => setFormData({ ...formData, employment_type_id: e.target.value })}
                title="The appointment status carried by this plantilla position. Employees assigned to this position inherit it automatically."
              >
                <option value="">Select Employment Type</option>
                {employmentTypes.map(type => (
                  <option key={type.id} value={type.id}>{type.name}</option>
                ))}
              </select>
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Employees occupying this position inherit this employment type
              </small>
            </div>

            <div className="form-group">
              <label>Position Level</label>
              <select
                value={formData.position_level}
                onChange={(e) => setFormData({ ...formData, position_level: e.target.value })}
                title="Select the organizational level for this position. Optional field. Used for hierarchy and reporting."
              >
                <option value="">Select Level</option>
                <option value="Entry">Entry</option>
                <option value="Mid">Mid</option>
                <option value="Senior">Senior</option>
                <option value="Executive">Executive</option>
              </select>
            </div>

            <div className="form-group">
              <label>Reports To</label>
              <select
                value={formData.reports_to_position_id}
                onChange={(e) => setFormData({ ...formData, reports_to_position_id: e.target.value })}
                title="Select the position this role reports to. Optional field. Used to build organizational hierarchy."
              >
                <option value="">No Supervisor</option>
                {positions
                  .filter(p => !position || p.id !== position.id)
                  .map(p => (
                    <option key={p.id} value={p.id}>{p.title}</option>
                  ))}
              </select>
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Select the position this role reports to
              </small>
            </div>

            <div className="form-group">
              <label>Education Requirement</label>
              <input
                value={formData.education_requirement}
                onChange={(e) => setFormData({ ...formData, education_requirement: e.target.value })}
                placeholder="e.g., Bachelor's Degree"
                title="Specify the minimum education requirement for this position. Optional field."
              />
            </div>

            <div className="form-group">
              <label>Eligibility Requirement</label>
              <input
                value={formData.eligibility_requirement}
                onChange={(e) => setFormData({ ...formData, eligibility_requirement: e.target.value })}
                placeholder="e.g., Career Service Professional"
                title="Specify the civil service eligibility requirement for this position. Optional field."
              />
            </div>

            <div className="form-group">
              <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={formData.is_active}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                  style={{ marginRight: 8 }}
                  title="Active positions appear in dropdowns and can be assigned to employees. Inactive positions are hidden."
                />
                <span>Active</span>
              </label>
              <small style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 24 }}>
                Inactive positions won't appear in dropdowns
              </small>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : position ? 'Update Position' : 'Create Position'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
