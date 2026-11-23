import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import useReconnectVersion from '../../hooks/useReconnectVersion'
import {
  DEDUCTION_CATEGORIES,
  DEDUCTION_FREQUENCIES,
  categoryLabel,
  formatPeso,
  frequencyLabel,
  maximumText,
} from '../../modules/compensation/deduction-catalog'

export default function DeductionTypeManager() {
  const reconnectVersion = useReconnectVersion()
  const [deductionTypes, setDeductionTypes] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingType, setEditingType] = useState(null)
  const [filter, setFilter] = useState('ALL')
  const [categoryFilter, setCategoryFilter] = useState('ALL')
  const [employmentTypes, setEmploymentTypes] = useState([])
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    let active = true
    loadDeductionTypes(() => active)
    loadEmploymentTypes(() => active)
    return () => { active = false }
  }, [reconnectVersion])

  const loadDeductionTypes = async (isActive = () => true) => {
    try {
      const data = await apiGet('/deductions/types')
      if (isActive()) setDeductionTypes(data)
    } catch (err) {
      if (isActive()) console.error('Error loading deduction types:', err)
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

  const applyActive = async (type) => {
    try {
      await apiPut(`/deductions/types/${type.id}`, { is_active: !type.is_active })
      loadDeductionTypes()
    } catch (err) {
      showError(err.message, 'Error Updating Deduction Type')
    }
  }

  const handleToggleActive = (type) => {
    // Turning off a statutory item stops it being deducted from every payslip.
    if (type.is_active && type.category === 'STATUTORY') {
      showConfirm({
        title: 'Deactivate Statutory Deduction',
        message: `${type.name} will no longer be deducted when payroll is generated. Deactivate it?`,
        confirmLabel: 'Deactivate',
        onConfirm: () => applyActive(type),
      })
      return
    }
    applyActive(type)
  }

  const filteredTypes = deductionTypes.filter(type => {
    if (categoryFilter !== 'ALL' && (type.category || 'OTHER') !== categoryFilter) return false
    if (filter === 'ALL') return true
    return type.applies_to === filter
  })

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="deduction-type-manager" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Deduction Type Manager</h2>
          <p>Configure deduction types with flexible calculation methods</p>
        </div>
        <button
          onClick={() => {
            setEditingType(null)
            setShowModal(true)
          }}
          className="btn btn-primary"
        >
          Add Deduction Type
        </button>
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ fontWeight: 500 }}>Category:</label>
            {[{ value: 'ALL', label: 'All' }, ...DEDUCTION_CATEGORIES].map(category => (
              <button
                key={category.value}
                onClick={() => setCategoryFilter(category.value)}
                className={`btn btn-sm ${categoryFilter === category.value ? 'btn-primary' : 'btn-secondary'}`}
              >
                {category.label}
              </button>
            ))}
          </div>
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
          <h3>Deduction Types ({filteredTypes.length})</h3>
        </div>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Category</th>
                <th>Calculation Method</th>
                <th style={{ textAlign: 'right' }}>Rate/Amount</th>
                <th>Maximum</th>
                <th style={{ textAlign: 'center' }}>Applies To</th>
                <th style={{ textAlign: 'center' }}>Mandatory</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th style={{ textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredTypes.map(type => (
                <tr key={type.id}>
                  <td><code>{type.deduction_code}</code></td>
                  <td>
                    <div style={{ fontWeight: 500 }}>{type.name}</div>
                    {type.description && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{type.description}</div>
                    )}
                  </td>
                  <td>
                    <span className="badge badge-default">{categoryLabel(type.category)}</span>
                    {type.lender && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{type.lender}</div>
                    )}
                  </td>
                  <td>
                    <span className="badge badge-primary">
                      {type.calculation_method.replace('_', ' ')}
                    </span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {type.calculation_method === 'FIXED' && (
                      type.fixed_amount != null && parseFloat(type.fixed_amount) > 0
                        ? formatPeso(type.fixed_amount)
                        : <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Set per employee</span>
                    )}
                    {(type.calculation_method === 'PERCENTAGE_BASIC' || type.calculation_method === 'PERCENTAGE_GROSS') && 
                      `${parseFloat(type.rate)}%`}
                    {type.calculation_method === 'FORMULA' && <span style={{ fontSize: 11 }}>Formula</span>}
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{frequencyLabel(type.frequency).split(' (')[0]}</div>
                  </td>
                  <td style={{ fontSize: 12, maxWidth: 220 }}>{maximumText(type)}</td>
                  <td style={{ textAlign: 'center' }}>
                    <span className="badge badge-default">{type.applies_to}</span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    {type.is_mandatory ? '✓' : '—'}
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
                  <td colSpan="10" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                    No deduction types found
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <DeductionTypeModal
          deductionType={editingType}
          employmentTypes={employmentTypes}
          onClose={() => {
            setShowModal(false)
            setEditingType(null)
          }}
          onSave={() => {
            loadDeductionTypes()
            setShowModal(false)
            setEditingType(null)
          }}
        />
      )}
    </>
  )
}

function DeductionTypeModal({ deductionType, employmentTypes, onClose, onSave }) {
  const [formData, setFormData] = useState({
    deduction_code: deductionType?.deduction_code || '',
    name: deductionType?.name || '',
    description: deductionType?.description || '',
    calculation_method: deductionType?.calculation_method || 'FIXED',
    rate: deductionType?.rate || '',
    fixed_amount: deductionType?.fixed_amount || '',
    formula: deductionType?.formula || '',
    applies_to: deductionType?.applies_to || 'ALL',
    category: deductionType?.category || 'OTHER',
    lender: deductionType?.lender || '',
    frequency: deductionType?.frequency || 'PER_PERIOD',
    max_amount: deductionType?.max_amount ?? '',
    max_note: deductionType?.max_note || '',
    is_mandatory: deductionType?.is_mandatory || false,
    is_active: deductionType?.is_active !== undefined ? deductionType.is_active : true
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  // Loans take their amount from each employee's own loan record.
  const amountPerEmployee = formData.category === 'LOAN'

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const cleanData = {
        deduction_code: formData.deduction_code,
        name: formData.name,
        description: formData.description,
        calculation_method: formData.calculation_method,
        applies_to: formData.applies_to,
        category: formData.category,
        lender: formData.lender,
        frequency: formData.frequency,
        max_amount: formData.max_amount,
        max_note: formData.max_note,
        is_mandatory: formData.is_mandatory,
        is_active: formData.is_active
      }
      if (formData.calculation_method === 'FIXED') {
        cleanData.fixed_amount = formData.fixed_amount === '' && amountPerEmployee ? null : (formData.fixed_amount || 0)
        cleanData.rate = null; cleanData.formula = null
      } else if (formData.calculation_method === 'PERCENTAGE_BASIC' || formData.calculation_method === 'PERCENTAGE_GROSS') {
        cleanData.rate = formData.rate || 0
        cleanData.fixed_amount = null; cleanData.formula = null
      } else if (formData.calculation_method === 'FORMULA') {
        cleanData.formula = formData.formula
        cleanData.rate = null; cleanData.fixed_amount = null
      }
      if (deductionType) {
        await apiPut(`/deductions/types/${deductionType.id}`, cleanData)
      } else {
        await apiPost('/deductions/types', cleanData)
      }
      onSave()
    } catch (err) {
      showError(err.message, 'Error Saving Deduction Type')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{deductionType ? 'Edit Deduction Type' : 'Add Deduction Type'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-grid">
              <div className="form-group">
                <label>Code *</label>
                <input
                  type="text"
                  value={formData.deduction_code}
                  onChange={(e) => setFormData({ ...formData, deduction_code: e.target.value })}
                  placeholder="SSS-LOAN"
                  required
                  disabled={!!deductionType}
                />
              </div>

              <div className="form-group">
                <label>Name *</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="SSS Salary Loan"
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label>Description</label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows="2"
                placeholder="Description of this deduction"
              />
            </div>

            <div className="form-grid">
              <div className="form-group">
                <label>Category *</label>
                <select
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                >
                  {DEDUCTION_CATEGORIES.map(category => (
                    <option key={category.value} value={category.value}>{category.label}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label>Lender / Agency</label>
                <input
                  type="text"
                  value={formData.lender}
                  onChange={(e) => setFormData({ ...formData, lender: e.target.value })}
                  placeholder="Ginhawa, Pag-IBIG, SSS"
                  maxLength={80}
                />
              </div>
            </div>

            <div className="form-grid">
              <div className="form-group">
                <label>Taken *</label>
                <select
                  value={formData.frequency}
                  onChange={(e) => setFormData({ ...formData, frequency: e.target.value })}
                >
                  {DEDUCTION_FREQUENCIES.map(frequency => (
                    <option key={frequency.value} value={frequency.value}>{frequency.label}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label>Maximum Amount (₱)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={formData.max_amount}
                  onChange={(e) => setFormData({ ...formData, max_amount: e.target.value })}
                  placeholder="Leave blank if there is no fixed maximum"
                />
              </div>
            </div>

            <div className="form-group">
              <label>Maximum Note</label>
              <input
                type="text"
                value={formData.max_note}
                onChange={(e) => setFormData({ ...formData, max_note: e.target.value })}
                placeholder="e.g. 90% of Pag-IBIG Regular Savings"
                maxLength={200}
              />
            </div>

            <div className="form-grid">
              <div className="form-group">
                <label>Calculation Method *</label>
                <select
                  value={formData.calculation_method}
                  onChange={(e) => setFormData({ ...formData, calculation_method: e.target.value })}
                  required
                >
                  <option value="FIXED">Fixed Amount</option>
                  <option value="PERCENTAGE_BASIC">Percentage of Basic Pay</option>
                  <option value="PERCENTAGE_GROSS">Percentage of Gross Pay</option>
                  <option value="FORMULA">Formula-based</option>
                </select>
              </div>

              {formData.calculation_method === 'FIXED' && (
                <div className="form-group">
                  <label>Fixed Amount {amountPerEmployee ? '' : '*'}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.fixed_amount}
                    onChange={(e) => setFormData({ ...formData, fixed_amount: e.target.value })}
                    placeholder={amountPerEmployee ? 'Set per employee' : '5000.00'}
                    required={!amountPerEmployee}
                  />
                </div>
              )}

              {(formData.calculation_method === 'PERCENTAGE_BASIC' || formData.calculation_method === 'PERCENTAGE_GROSS') && (
                <div className="form-group">
                  <label>Rate (%) *</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.rate}
                    onChange={(e) => setFormData({ ...formData, rate: e.target.value })}
                    placeholder="5.00"
                    required
                  />
                </div>
              )}
            </div>

            {formData.calculation_method === 'FORMULA' && (
              <div className="form-group">
                <label>Formula *</label>
                <input
                  type="text"
                  value={formData.formula}
                  onChange={(e) => setFormData({ ...formData, formula: e.target.value })}
                  placeholder="(basic_pay * 0.05) + 100"
                  required
                />
                <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                  Available variables: basic_pay, gross_pay, allowances
                </p>
              </div>
            )}

            <div className="form-grid">
              <div className="form-group">
                <label>Applies To *</label>
                <select
                  value={formData.applies_to}
                  onChange={(e) => setFormData({ ...formData, applies_to: e.target.value })}
                  required
                >
                  <option value="ALL">All Employees</option>
                  {employmentTypes.map(t => (
                    <option key={t.id} value={t.name}>{t.name} Only</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label style={{ display: 'block', marginTop: 0 }}>Flags</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', userSelect: 'none' }}>
                    <input
                      type="checkbox"
                      checked={formData.is_mandatory}
                      onChange={(e) => setFormData({ ...formData, is_mandatory: e.target.checked })}
                      style={{ width: 16, height: 16, margin: 0 }}
                    />
                    <span style={{ lineHeight: 1.2 }}>Mandatory Deduction</span>
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', userSelect: 'none' }}>
                    <input
                      type="checkbox"
                      checked={formData.is_active}
                      onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                      style={{ width: 16, height: 16, margin: 0 }}
                    />
                    <span style={{ lineHeight: 1.2 }}>Active</span>
                  </label>
                </div>
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
