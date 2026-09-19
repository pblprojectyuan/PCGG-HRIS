import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'

export default function PromotionTracksManager() {
  const [tracks, setTracks] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingTrack, setEditingTrack] = useState(null)
  const [positions, setPositions] = useState([])
  const [salaryGrades, setSalaryGrades] = useState([])
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    loadTracks()
    loadPositions()
    loadSalaryGrades()
  }, [])

  const loadTracks = async () => {
    try {
      const data = await apiGet('/promotions/promotion-tracks')
      setTracks(data)
    } catch (err) {
      console.error('Error loading promotion tracks:', err)
      showError(err.message, 'Error Loading Promotion Tracks')
    } finally {
      setLoading(false)
    }
  }

  const loadPositions = async () => {
    try {
      const data = await apiGet('/positions')
      setPositions(data.filter(p => p.is_active))
    } catch (err) {
      console.error('Error loading positions:', err)
    }
  }

  const loadSalaryGrades = async () => {
    try {
      const data = await apiGet('/salary-grades')
      setSalaryGrades(data)
    } catch (err) {
      console.error('Error loading salary grades:', err)
    }
  }

  const handleDelete = (id) => {
    showConfirm({
      title: 'Delete Promotion Track',
      message: 'Are you sure you want to delete this promotion track?',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiDelete(`/promotions/promotion-tracks/${id}`)
          loadTracks()
        } catch (err) {
          showError(err.message, 'Error Deleting Promotion Track')
        }
      }
    })
  }

  if (loading) {
    return (
      <div className="page-content">
        <div style={{ textAlign: 'center', padding: 40 }}>
          <div className="spinner"></div>
          <p style={{ marginTop: 16, color: 'var(--text-muted)' }}>Loading promotion tracks...</p>
        </div>
      </div>
    )
  }

  return (
    <>
      {modal}
      <PageGuide pageId="promotion-tracks-manager" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Promotion Tracks Manager</h2>
          <p>Define career progression paths and promotion requirements</p>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditingTrack(null); setShowModal(true) }}>
          + Add Promotion Track
        </button>
      </div>

      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>From Position</th>
                <th>To Position</th>
                <th style={{ textAlign: 'right' }}>Salary Increase</th>
                <th>Requirements</th>
                <th style={{ textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tracks.map(track => (
                <tr key={track.id}>
                  <td>
                    <div style={{ fontWeight: 500 }}>{track.from_position_title || '—'}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {track.from_grade ? `SG ${track.from_grade}` : ''}
                    </div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 500 }}>{track.to_position_title || '—'}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {track.to_grade ? `SG ${track.to_grade}` : ''}
                    </div>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {track.salary_increase ? (
                      <span style={{ color: 'var(--success-color)', fontWeight: 500 }}>
                        +₱{Number(track.salary_increase).toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>—</span>
                    )}
                  </td>
                  <td>
                    <div style={{ fontSize: 13 }}>
                      {track.min_years_service > 0 && (
                        <div>• {track.min_years_service} years of service</div>
                      )}
                      {track.min_training_hours > 0 && (
                        <div>• {track.min_training_hours} training hours</div>
                      )}
                      {track.min_performance_rating && (
                        <div>• Performance rating: {track.min_performance_rating}</div>
                      )}
                      {track.education && (
                        <div>• Education: {track.education}</div>
                      )}
                      {track.eligibility && (
                        <div>• Eligibility: {track.eligibility}</div>
                      )}
                      {!track.min_years_service && !track.min_training_hours && !track.min_performance_rating && !track.education && !track.eligibility && (
                        <span style={{ color: 'var(--text-muted)' }}>No specific requirements</span>
                      )}
                    </div>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                      <button 
                        className="btn btn-secondary btn-sm" 
                        onClick={() => { setEditingTrack(track); setShowModal(true) }}
                      >
                        Edit
                      </button>
                      <button 
                        className="btn btn-danger btn-sm" 
                        onClick={() => handleDelete(track.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {tracks.length === 0 && (
                <tr>
                  <td colSpan="5" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                    No promotion tracks found. Add your first promotion track to get started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <PromotionTrackModal
          track={editingTrack}
          positions={positions}
          salaryGrades={salaryGrades}
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            loadTracks()
            setShowModal(false)
          }}
        />
      )}
    </>
  )
}

function PromotionTrackModal({ track, positions, salaryGrades, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    from_position_id: track?.from_position_id || '',
    to_position_id: track?.to_position_id || '',
    min_years_service: track?.min_years_service || 0,
    min_training_hours: track?.min_training_hours || 0,
    required_certifications: track?.required_certifications || '',
    min_performance_rating: track?.min_performance_rating || '',
    education: track?.education || '',
    eligibility: track?.eligibility || ''
  })
  const [loading, setLoading] = useState(false)
  const [availableToPositions, setAvailableToPositions] = useState([])
  const { modal, showError, showAlert } = useModal()

  useEffect(() => {
    if (formData.from_position_id) {
      filterToPositions(formData.from_position_id)
    } else {
      setAvailableToPositions(positions)
    }
  }, [formData.from_position_id, positions])

  const filterToPositions = (fromPositionId) => {
    const fromPosition = positions.find(p => p.id === parseInt(fromPositionId))
    if (!fromPosition) { setAvailableToPositions(positions); return }
    setAvailableToPositions(positions.filter(p => p.id !== parseInt(fromPositionId) && p.grade > fromPosition.grade))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      if (formData.from_position_id === formData.to_position_id) {
        showAlert('The source position and target position must be different. Please select two different positions.', 'Invalid Selection')
        setLoading(false)
        return
      }
      const fromPosition = positions.find(p => p.id === parseInt(formData.from_position_id))
      const toPosition = positions.find(p => p.id === parseInt(formData.to_position_id))
      if (fromPosition && toPosition && toPosition.grade <= fromPosition.grade) {
        showAlert(`The target position must have a higher salary grade than the source position. Source is SG ${fromPosition.grade}, target is SG ${toPosition.grade}.`, 'Invalid Salary Grade')
        setLoading(false)
        return
      }
      if (track) {
        await apiPut(`/promotions/promotion-tracks/${track.id}`, formData)
      } else {
        await apiPost('/promotions/promotion-tracks', formData)
      }
      onSuccess()
    } catch (err) {
      showError(err.message, `Error ${track ? 'Updating' : 'Creating'} Promotion Track`)
    } finally {
      setLoading(false)
    }
  }

  const getPositionLabel = (position) => `${position.title} (SG ${position.grade})`

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 700 }}>
        <div className="modal-header">
          <h3>{track ? 'Edit Promotion Track' : 'Add New Promotion Track'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>From Position *</label>
              <select
                value={formData.from_position_id}
                onChange={(e) => setFormData({ ...formData, from_position_id: e.target.value, to_position_id: '' })}
                title="Select the source position employees are currently in. Required field."
                required
              >
                <option value="">Select Source Position</option>
                {positions.map(pos => (
                  <option key={pos.id} value={pos.id}>{getPositionLabel(pos)}</option>
                ))}
              </select>
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                The position employees are currently in
              </small>
            </div>

            <div className="form-group">
              <label>To Position *</label>
              <select
                value={formData.to_position_id}
                onChange={(e) => setFormData({ ...formData, to_position_id: e.target.value })}
                title="Select the target position for promotion. Required field. Must have a higher salary grade than the source position."
                required
                disabled={!formData.from_position_id}
              >
                <option value="">Select Target Position</option>
                {availableToPositions.map(pos => (
                  <option key={pos.id} value={pos.id}>{getPositionLabel(pos)}</option>
                ))}
              </select>
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {formData.from_position_id 
                  ? 'Only positions with higher salary grades are shown'
                  : 'Select a source position first'}
              </small>
            </div>

            <div style={{ 
              padding: 12, 
              background: 'var(--bg-secondary)', 
              borderRadius: 6, 
              marginBottom: 16,
              fontSize: 13
            }}>
              <strong>Promotion Requirements</strong>
              <p style={{ margin: '8px 0 0 0', color: 'var(--text-muted)' }}>
                Define the criteria employees must meet to be eligible for this promotion
              </p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="form-group">
                <label>Minimum Years of Service</label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={formData.min_years_service}
                  onChange={(e) => setFormData({ ...formData, min_years_service: parseFloat(e.target.value) || 0 })}
                  placeholder="0"
                  title="Minimum years of service required for this promotion. Optional field. Must be a positive number."
                />
              </div>

              <div className="form-group">
                <label>Minimum Training Hours</label>
                <input
                  type="number"
                  min="0"
                  value={formData.min_training_hours}
                  onChange={(e) => setFormData({ ...formData, min_training_hours: parseInt(e.target.value) || 0 })}
                  placeholder="0"
                  title="Minimum training hours required for this promotion. Optional field. Must be a positive number."
                />
              </div>
            </div>

            <div className="form-group">
              <label>Required Certifications</label>
              <input
                value={formData.required_certifications}
                onChange={(e) => setFormData({ ...formData, required_certifications: e.target.value })}
                placeholder="e.g., PMP, CISSP (comma-separated)"
                title="List required certifications separated by commas. Optional field."
              />
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                List required certifications, separated by commas
              </small>
            </div>

            <div className="form-group">
              <label>Minimum Performance Rating</label>
              <select
                value={formData.min_performance_rating}
                onChange={(e) => setFormData({ ...formData, min_performance_rating: e.target.value })}
                title="Minimum performance rating required for this promotion. Optional field."
              >
                <option value="">No minimum rating</option>
                <option value="Outstanding">Outstanding</option>
                <option value="Very Satisfactory">Very Satisfactory</option>
                <option value="Satisfactory">Satisfactory</option>
              </select>
            </div>

            <div className="form-group">
              <label>Education Requirement</label>
              <input
                value={formData.education}
                onChange={(e) => setFormData({ ...formData, education: e.target.value })}
                placeholder="e.g., Master's Degree"
                title="Specify the education requirement for this promotion. Optional field."
              />
            </div>

            <div className="form-group">
              <label>Eligibility Requirement</label>
              <input
                value={formData.eligibility}
                onChange={(e) => setFormData({ ...formData, eligibility: e.target.value })}
                placeholder="e.g., Career Service Professional"
                title="Specify the civil service eligibility requirement for this promotion. Optional field."
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : track ? 'Update Track' : 'Create Track'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
