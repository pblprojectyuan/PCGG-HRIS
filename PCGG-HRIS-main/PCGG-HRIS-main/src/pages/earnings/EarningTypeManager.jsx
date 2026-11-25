import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import useReconnectVersion from '../../hooks/useReconnectVersion'

export default function EarningTypeManager() {
  const reconnectVersion = useReconnectVersion()
  const [earningTypes, setEarningTypes] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingType, setEditingType] = useState(null)
  const [filter, setFilter] = useState('ALL')
  const [employmentTypes, setEmploymentTypes] = useState([])
  const { modal, showError } = useModal()

  useEffect(() => {
    let active = true
    loadEarningTypes(() => active)
    loadEmploymentTypes(() => active)
    return () => { active = false }
  }, [reconnectVersion])

  const loadEarningTypes = async (isActive = () => true) => {
    try {
      const data = await apiGet('/earnings/types')
      if (isActive()) setEarningTypes(data)
    } catch (err) {
      if (isActive()) console.error('Error loading earning types:', err)
    } finally {
      if (isActive()) setLoading(false)
    }
  }

  const loadEmploymentTypes = async (isActive = () => true) => {
    try {
      const data = await apiGet('/employment-types?is_active=true')
      if (isActive()) setEmploymentTypes(data)
    } catch (err) {
      if (isActive()) console.error('Error loading employment types:', err)
    }
  }

  const handleEdit = (type) => {
    setEditingType(type)
    setShowModal(true)
  }

  const handleToggleActive = async (type) => {
    try {
      await apiPut(`/earnings/types/${type.id}`, { is_active: !type.is_active })
      loadEarningTypes()
    } catch (err) {
      showError(err.message, 'Error Updating Earning Type')
    }
  }

  const filteredTypes = earningTypes.filter(type => {
    if (filter === 'ALL') return true
    return type.applies_to === filter
  })

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="earning-type-manager" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Earning Type Manager</h2>
          <p>Configure earning types (allowances / additions) with taxable rules</p>
        </div>
        <button
          onClick={() => {
            setEditingType(null)
            setShowModal(true)
          }}
          className="btn btn-primary"
        >
          Add Earning Type
        </button>
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-body">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ fontWeight: 500 }}>Filter by Employee Type:</label>
            {['ALL', ...employmentTypes.map(t => t.name)].map(type => (
              <button
                key={type}
                onClick={() => setFilter(type)}
                className={`btn btn-sm ${filter === type ? 'btn-primary' : 'btn-secondary'}`}
              >
                {type}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3>Earning Types ({filteredTypes.length})</h3>
        </div>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Calculation Method</th>
                <th style={{ textAlign: 'right' }}>Rate/Amount</th>
                <th style={{ textAlign: 'center' }}>Taxable</th>
                <th style={{ textAlign: 'center' }}>Applies To</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th style={{ textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredTypes.map(type => (
                <tr key={type.id}>
                  <td><code>{type.earning_code}</code></td>
                  <td>
                    <div style={{ fontWeight: 500 }}>{type.name}</div>
                    {type.description && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{type.description}</div>
                    )}
                  </td>
                  <td>
                    <span className="badge badge-primary">
                      {(type.calculation_method || '').replace('_', ' ')}
                    </span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {type.calculation_method === 'FIXED' && `₱${parseFloat(type.fixed_amount || 0).toLocaleString()}`}
                    {(type.calculation_method === 'PERCENTAGE_BASIC' || type.calculation_method === 'PERCENTAGE_GROSS') &&
                      `${parseFloat(type.rate || 0)}%`}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={`badge badge-${type.is_taxable ? 'warning' : 'success'}`}>
                      {type.is_taxable ? 'Taxable' : 'Non-taxable'}
                    </span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className="badge badge-default">{type.applies_to}</span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={`badge badge-${type.is_active ? 'success' : 'default'}`}>
                      {type.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => handleEdit(type)}>
                        Edit
                      </button>
                      <button
                        className={`btn btn-sm ${type.is_active ? 'btn-warning' : 'btn-success'}`}
                        onClick={() => handleToggleActive(type)}
                      >
                        {type.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredTypes.length === 0 && (
                <tr>
                  <td colSpan="8" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                    No earning types found
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <EarningTypeModal
          earningType={editingType}
          employmentTypes={employmentTypes}
          onClose={() => {
            setShowModal(false)
            setEditingType(null)
          }}
          onSave={() => {
            loadEarningTypes()
            setShowModal(false)
            setEditingType(null)
          }}
        />
      )}
    </>
  )
}

function EarningTypeModal({ earningType, employmentTypes, onClose, onSave }) {
  const isEdit = !!earningType
  const [formData, setFormData] = useState({
    earning_code: earningType?.earning_code || '',
    name: earningType?.name || '',
    description: earningType?.description || '',
    calculation_method: earningType?.calculation_method || 'FIXED',
    rate: earningType?.rate || '',
    fixed_amount: earningType?.fixed_amount || '',
    applies_to: earningType?.applies_to || 'ALL',
    is_taxable: earningType?.is_taxable !== undefined ? !!earningType.is_taxable : true,
    is_active: earningType?.is_active !== undefined ? !!earningType.is_active : true
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const cleanData = {
        earning_code: formData.earning_code,
        name: formData.name,
        description: formData.description,
        calculation_method: formData.calculation_method,
        applies_to: formData.applies_to,
        is_taxable: !!formData.is_taxable,
        is_active: !!formData.is_active,
      }

      if (formData.calculation_method === 'FIXED') {
        cleanData.fixed_amount = formData.fixed_amount || 0
        cleanData.rate = null
      } else {
        cleanData.rate = formData.rate || 0
        cleanData.fixed_amount = null
      }

      if (isEdit) {
        // earning_code stays immutable (matches deduction manager behavior)
        delete cleanData.earning_code
        await apiPut(`/earnings/types/${earningType.id}`, cleanData)
      } else {
        await apiPost('/earnings/types', cleanData)
      }

      onSave()
    } catch (err) {
      showError(err.message, 'Error Saving Earning Type')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{isEdit ? 'Edit Earning Type' : 'Add Earning Type'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-grid">
              <div className="form-group">
                <label>Code *</label>
                <input
                  type="text"
                  value={formData.earning_code}
                  onChange={(e) => setFormData({ ...formData, earning_code: e.target.value })}
                  placeholder="HAZARD"
                  required
                  disabled={isEdit}
                />
              </div>
              <div className="form-group">
                <label>Name *</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Hazard Pay"
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label>Description</label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows={2}
                placeholder="Optional description…"
              />
            </div>

            <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <div className="form-group">
                <label>Calculation Method *</label>
                <select
                  value={formData.calculation_method}
                  onChange={(e) => setFormData({ ...formData, calculation_method: e.target.value, rate: '', fixed_amount: '' })}
                  required
                >
                  <option value="FIXED">FIXED</option>
                  <option value="PERCENTAGE_BASIC">% of Basic Pay</option>
                  <option value="PERCENTAGE_GROSS">% of Gross Pay</option>
                </select>
              </div>

              <div className="form-group">
                <label>{formData.calculation_method === 'FIXED' ? 'Fixed Amount (₱)' : 'Rate (%)'}</label>
                <input
                  type="number"
                  min="0"
                  step={formData.calculation_method === 'FIXED' ? '0.01' : '0.0001'}
                  value={formData.calculation_method === 'FIXED' ? formData.fixed_amount : formData.rate}
                  onChange={(e) => setFormData({
                    ...formData,
                    fixed_amount: formData.calculation_method === 'FIXED' ? e.target.value : formData.fixed_amount,
                    rate: formData.calculation_method !== 'FIXED' ? e.target.value : formData.rate
                  })}
                />
              </div>
            </div>

            <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
              <div className="form-group">
                <label>Applies To</label>
                <select value={formData.applies_to} onChange={(e) => setFormData({ ...formData, applies_to: e.target.value })}>
                  {['ALL', ...employmentTypes.map(t => t.name)].map(t => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>Taxable</label>
                <select value={formData.is_taxable ? 'yes' : 'no'} onChange={(e) => setFormData({ ...formData, is_taxable: e.target.value === 'yes' })}>
                  <option value="yes">Taxable</option>
                  <option value="no">Non-taxable</option>
                </select>
              </div>
              <div className="form-group">
                <label>Status</label>
                <select value={formData.is_active ? 'active' : 'inactive'} onChange={(e) => setFormData({ ...formData, is_active: e.target.value === 'active' })}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving…' : isEdit ? 'Update Type' : 'Create Type'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

