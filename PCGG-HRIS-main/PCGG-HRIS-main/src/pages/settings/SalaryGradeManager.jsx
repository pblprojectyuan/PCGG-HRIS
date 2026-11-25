import { Fragment, useState, useEffect, useRef } from 'react'
import { apiGet, apiPut, apiPost, apiBlob } from '../../utils/api'
import { saveBlob } from '../../utils/download'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'

export default function SalaryGradeManager() {
  const [salaryGrades, setSalaryGrades] = useState([])
  const [loading, setLoading] = useState(true)
  const [editingCell, setEditingCell] = useState(null)
  const [editValue, setEditValue] = useState('')
  const [expandedGrades, setExpandedGrades] = useState({})
  const [plantillaPositions, setPlantillaPositions] = useState(null)
  const [positionsError, setPositionsError] = useState('')
  const savingCell = useRef(false)
  const [showImportModal, setShowImportModal] = useState(false)
  const [effectiveDate, setEffectiveDate] = useState(null)
  const { modal, showError } = useModal()

  useEffect(() => {
    loadSalaryGrades()
    loadPlantillaPositions()
  }, [])

  const loadPlantillaPositions = async () => {
    setPositionsError('')
    setPlantillaPositions(null)
    try {
      setPlantillaPositions(await apiGet('/plantilla'))
    } catch (err) {
      console.error('Error loading plantilla positions:', err)
      setPositionsError(err.message)
    }
  }

  const loadSalaryGrades = async () => {
    try {
      const data = await apiGet('/salary-grades')
      setSalaryGrades(data)
      
      // Get the most recent effective date
      if (data.length > 0) {
        const dates = data.map(g => new Date(g.effective_date))
        const mostRecent = new Date(Math.max(...dates))
        setEffectiveDate(mostRecent.toLocaleDateString())
      }
    } catch (err) {
      console.error('Error loading salary grades:', err)
      showError(err.message, 'Error Loading Salary Grades')
    } finally {
      setLoading(false)
    }
  }

  // Organize salary grades into a grid structure
  const getGradeGrid = () => {
    const grid = {}
    salaryGrades.forEach(sg => {
      if (!grid[sg.grade]) {
        grid[sg.grade] = {}
      }
      grid[sg.grade][sg.step] = sg
    })
    return grid
  }

  const handleCellClick = (grade, step, currentValue) => {
    setEditingCell({ grade, step })
    setEditValue(currentValue)
  }

  const handleCellEdit = async (gradeId) => {
    if (savingCell.current) return
    const newValue = parseFloat(editValue)
    
    if (!Number.isFinite(newValue) || newValue <= 0) {
      showError('Please enter a valid positive number greater than zero for the monthly salary amount.', 'Invalid Value')
      setEditingCell(null)
      return
    }

    savingCell.current = true
    try {
      const updated = await apiPut(`/salary-grades/${gradeId}`, { monthly_salary: newValue })
      setSalaryGrades(previous => previous.map(sg => sg.id === updated.id ? updated : sg))
      setEditingCell(null)
    } catch (err) {
      showError(err.message, 'Error Updating Salary Grade')
    } finally {
      savingCell.current = false
    }
  }

  const handleExport = async () => {
    try {
      const blob = await apiBlob('/salary-grades/export')
      saveBlob(blob, 'salary-schedule.csv')
    } catch (err) {
      showError(err.message, 'Error Exporting Salary Grades')
    }
  }

  const toggleGradeExpansion = (grade) => {
    setExpandedGrades(prev => ({ ...prev, [grade]: !prev[grade] }))
  }

  if (loading) {
    return (
      <div className="page-content">
        <div style={{ textAlign: 'center', padding: 40 }}>
          <div className="spinner"></div>
          <p style={{ marginTop: 16, color: 'var(--text-muted)' }}>Loading salary grades...</p>
        </div>
      </div>
    )
  }

  const grid = getGradeGrid()
  const grades = Object.keys(grid).map(Number).sort((a, b) => a - b)

  return (
    <>
      {modal}
      <PageGuide pageId="salary-grade-manager" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Salary Grade Manager</h2>
          <p>Manage Philippine government salary schedule</p>
          {effectiveDate && (
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
              Effective Date: {effectiveDate}
            </p>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary" onClick={handleExport}>
            📥 Export CSV
          </button>
          <button className="btn btn-primary" onClick={() => setShowImportModal(true)}>
            📤 Import CSV
          </button>
        </div>
      </div>

      <div className="card">
        <div style={{ padding: 16, borderBottom: '1px solid var(--border-color)' }}>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
            💡 Click on any salary amount to edit. Press Enter or click outside to save.
          </p>
        </div>
        
        <div className="table-wrapper" style={{ overflowX: 'auto' }}>
          <table style={{ minWidth: 900 }}>
            <thead>
              <tr>
                <th style={{ position: 'sticky', left: 0, background: 'var(--table-head-bg)', zIndex: 2 }}>
                  Grade
                </th>
                {[1, 2, 3, 4, 5, 6, 7, 8].map(step => (
                  <th key={step} style={{ textAlign: 'right' }}>Step {step}</th>
                ))}
                <th style={{ textAlign: 'center', width: 80 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {grades.map(grade => (
                <Fragment key={grade}>
                  <tr>
                    <td style={{ 
                      position: 'sticky', 
                      left: 0, 
                      background: 'var(--bg-primary)', 
                      fontWeight: 600,
                      zIndex: 1
                    }}>
                      SG {grade}
                    </td>
                    {[1, 2, 3, 4, 5, 6, 7, 8].map(step => {
                      const sg = grid[grade]?.[step]
                      const isDisabled = grade === 33 && step > 2
                      const isEditing = editingCell?.grade === grade && editingCell?.step === step
                      
                      return (
                        <td 
                          key={step} 
                          style={{ 
                            textAlign: 'right',
                            background: isDisabled ? 'var(--bg-secondary)' : undefined,
                            cursor: isDisabled ? 'not-allowed' : 'pointer',
                            padding: 4
                          }}
                          onClick={() => !isDisabled && sg && handleCellClick(grade, step, sg.monthly_salary)}
                        >
                          {isDisabled ? (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          ) : isEditing ? (
                            <input
                              type="number"
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              onBlur={() => handleCellEdit(sg.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleCellEdit(sg.id)
                                if (e.key === 'Escape') setEditingCell(null)
                              }}
                              autoFocus
                              style={{
                                width: '100%',
                                padding: '4px 8px',
                                border: '2px solid var(--primary-color)',
                                borderRadius: 4,
                                textAlign: 'right',
                                fontSize: 13
                              }}
                            />
                          ) : sg ? (
                            <span style={{ 
                              display: 'block',
                              padding: '4px 8px',
                              borderRadius: 4,
                              transition: 'background 0.2s'
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-hover)'}
                            onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                            >
                              ₱{Number(sg.monthly_salary).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>
                      )
                    })}
                    <td style={{ textAlign: 'center' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => toggleGradeExpansion(grade)}
                        aria-expanded={!!expandedGrades[grade]}
                        aria-controls={`plantilla-grade-${grade}`}
                        aria-label={`Plantilla positions in SG ${grade}`}
                        style={{ fontSize: 11, padding: '4px 8px' }}
                      >
                        {expandedGrades[grade] ? '▼' : '▶'} Plantilla
                      </button>
                    </td>
                  </tr>
                  
                  {expandedGrades[grade] && (
                    <tr>
                      <td colSpan="10" style={{ background: 'var(--bg-secondary)', padding: 16 }}>
                        <div id={`plantilla-grade-${grade}`} style={{ marginLeft: 20 }}>
                          <h4 style={{ fontSize: 14, marginBottom: 12, color: 'var(--text-secondary)' }}>
                            Plantilla Positions in SG {grade}
                          </h4>
                          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>
                            Monthly salary by step (synced with the schedule above):
                            {' '}{[1, 2, 3, 4, 5, 6, 7, 8].filter(step => grade !== 33 || step <= 2).map(step => (
                              <span key={step} style={{ display: 'inline-block', marginRight: 16 }}>
                                Step {step}: {grid[grade][step]
                                  ? `₱${Number(grid[grade][step].monthly_salary).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                  : 'Not configured'}
                              </span>
                            ))}
                          </p>
                          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
                            These rates apply to every item below. An employee's step determines their applicable rate.
                          </p>
                          {positionsError ? (
                            <div role="alert">
                              <p>Unable to load plantilla positions: {positionsError}</p>
                              <button className="btn btn-secondary btn-sm" onClick={loadPlantillaPositions}>Retry</button>
                            </div>
                          ) : plantillaPositions ? (
                            plantillaPositions.some(pos => Number(pos.salary_grade) === grade) ? (
                              <div style={{ display: 'grid', gap: 8 }}>
                                {plantillaPositions.filter(pos => Number(pos.salary_grade) === grade).map(pos => (
                                  <div 
                                    key={pos.id}
                                    style={{
                                      display: 'grid',
                                      gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                                      gap: 8,
                                      padding: '8px 12px',
                                      background: 'var(--bg-primary)',
                                      borderRadius: 6,
                                      fontSize: 13
                                    }}
                                  >
                                    <span style={{ fontWeight: 500 }}>{pos.position_title}</span>
                                    <span>Item {pos.item_number}</span>
                                    <span>{[pos.department_name, pos.division_name].filter(Boolean).join(' / ')}</span>
                                    <span style={{ color: 'var(--text-muted)' }}>
                                      {pos.occupancy_status} · {pos.appointment_status}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
                                No active plantilla items assigned to this salary grade yet.
                              </p>
                            )
                          ) : (
                            <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
                              Loading plantilla positions...
                            </p>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showImportModal && (
        <ImportModal
          onClose={() => setShowImportModal(false)}
          onImported={loadSalaryGrades}
          onSuccess={() => {
            setShowImportModal(false)
          }}
        />
      )}
    </>
  )
}

function ImportModal({ onClose, onSuccess, onImported }) {
  const [file, setFile] = useState(null)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const { modal, showError, showAlert } = useModal()

  const handleFileChange = (e) => {
    const selectedFile = e.target.files[0]
    if (selectedFile && !selectedFile.name.toLowerCase().endsWith('.csv')) {
      showAlert('Only CSV files are supported for salary grade imports. Please select a .csv file.', 'Invalid File Type')
      return
    }
    setFile(selectedFile)
    setResult(null)
  }

  const handleImport = async (e) => {
    e.preventDefault()
    if (!file) {
      showAlert('Please select a CSV file to import.', 'No File Selected')
      return
    }
    setLoading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const data = await apiPost('/salary-grades/import', formData)
      setResult(data)
      await onImported()
      if (data.errors && data.errors.length === 0) setTimeout(() => onSuccess(), 2000)
    } catch (err) {
      showError(err.message, 'Error Importing Salary Grades')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
        <div className="modal-header">
          <h3>Import Salary Schedule</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        
        <form onSubmit={handleImport}>
          <div className="modal-body">
            <div className="form-group">
              <label>CSV File *</label>
              <input
                type="file"
                accept=".csv"
                onChange={handleFileChange}
                title="Select a CSV file containing salary grade data. Required field. Format: grade,step,monthly_salary"
                required
              />
              <small style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block', marginTop: 8 }}>
                CSV format: grade,step,monthly_salary
              </small>
            </div>

            {file && (
              <div style={{ 
                padding: 12, 
                background: 'var(--bg-secondary)', 
                borderRadius: 6,
                fontSize: 13
              }}>
                <strong>Selected file:</strong> {file.name}
                <br />
                <span style={{ color: 'var(--text-muted)' }}>
                  Size: {(file.size / 1024).toFixed(2)} KB
                </span>
              </div>
            )}

            {result && (
              <div style={{ 
                marginTop: 16,
                padding: 16,
                background: result.errors?.length > 0 ? 'var(--danger-bg)' : 'var(--success-bg)',
                border: `1px solid ${result.errors?.length > 0 ? 'var(--danger-color)' : 'var(--success-color)'}`,
                borderRadius: 6
              }}>
                <h4 style={{ fontSize: 14, marginBottom: 8 }}>Import Results</h4>
                <p style={{ fontSize: 13, margin: '4px 0' }}>
                  ✓ Imported: {result.imported || 0} records
                </p>
                <p style={{ fontSize: 13, margin: '4px 0' }}>
                  ✓ Updated: {result.updated || 0} records
                </p>
                
                {result.errors && result.errors.length > 0 && (
                  <div style={{ marginTop: 12 }}>
                    <strong style={{ fontSize: 13, color: 'var(--danger-color)' }}>
                      Errors ({result.errors.length}):
                    </strong>
                    <ul style={{ margin: '8px 0 0 0', paddingLeft: 20, fontSize: 12 }}>
                      {result.errors.slice(0, 5).map((err, i) => (
                        <li key={i} style={{ color: 'var(--danger-color)' }}>{err}</li>
                      ))}
                      {result.errors.length > 5 && (
                        <li style={{ color: 'var(--text-muted)' }}>
                          ... and {result.errors.length - 5} more errors
                        </li>
                      )}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
          
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {result ? 'Close' : 'Cancel'}
            </button>
            {!result && (
              <button type="submit" className="btn btn-primary" disabled={loading || !file}>
                {loading ? 'Importing...' : 'Import'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
