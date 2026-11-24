import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, apiPost, apiDelete, formatDate } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import EmployeeTable from '../../components/EmployeeTable'
import useReconnectVersion from '../../hooks/useReconnectVersion'

export default function TaxDistributionManager() {
  const reconnectVersion = useReconnectVersion()
  const [distributions, setDistributions] = useState([])
  const [settings, setSettings] = useState([])
  const [loading, setLoading] = useState(true)
  const [showCalculator, setShowCalculator] = useState(false)
  const [selectedDistribution, setSelectedDistribution] = useState(null)
  const { modal, showError, showConfirm } = useModal()

  useEffect(() => {
    let active = true
    loadData(() => active)
    return () => { active = false }
  }, [reconnectVersion])

  const loadData = async (isActive = () => true) => {
    try {
      const [distData, settingsData] = await Promise.all([
        apiGet('/tax-distributions'),
        apiGet('/tax-distributions/settings')
      ])
      if (isActive()) {
        setDistributions(distData)
        setSettings(settingsData)
      }
    } catch (err) {
      if (isActive()) console.error('Error loading data:', err)
    } finally {
      if (isActive()) setLoading(false)
    }
  }

  const handleCancelDistribution = (id) => {
    showConfirm({
      title: 'Cancel Tax Distribution',
      message: 'Are you sure you want to cancel this tax distribution?',
      confirmLabel: 'Cancel Distribution',
      onConfirm: async () => {
        try {
          await apiDelete(`/tax-distributions/${id}`)
          loadData()
        } catch (err) {
          showError(err.message, 'Error Cancelling Distribution')
        }
      }
    })
  }

  const handleUpdateSetting = async (id, field, value) => {
    try {
      await apiPost(`/tax-distributions/settings/${id}`, { [field]: value })
      loadData()
    } catch (err) {
      showError(err.message, 'Error Updating Setting')
    }
  }

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="tax-distribution-manager" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Tax Distribution Manager</h2>
          <p>Manage 13th/14th month pay tax distributions</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCalculator(true)}>
          Calculate & Create Distribution
        </button>
      </div>

      {/* Active Distributions */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header">
          <h3>Active Distributions</h3>
        </div>
        <EmployeeTable rows={distributions.filter(d => d.status === 'Active')} label="tax distributions" dateLabel="record created">
          {rows => (
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Bonus Type</th>
                <th style={{ textAlign: 'right' }}>Total Tax</th>
                <th style={{ textAlign: 'right' }}>Monthly</th>
                <th style={{ textAlign: 'center' }}>Progress</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th style={{ textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(dist => (
                <tr key={dist.id}>
                  <td>
                    <div style={{ fontWeight: 500 }}>{dist.first_name} {dist.last_name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{dist.emp_id}</div>
                  </td>
                  <td>{dist.bonus_type}</td>
                  <td style={{ textAlign: 'right' }}>₱{parseFloat(dist.total_tax_due).toLocaleString()}</td>
                  <td style={{ textAlign: 'right' }}>₱{parseFloat(dist.monthly_deduction).toLocaleString()}</td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: 12, marginBottom: 4 }}>
                      {dist.distribution_months - dist.months_remaining} / {dist.distribution_months} months
                    </div>
                    <div style={{ width: '100%', background: 'var(--surface2)', borderRadius: 4, height: 8 }}>
                      <div
                        style={{
                          width: `${((dist.distribution_months - dist.months_remaining) / dist.distribution_months) * 100}%`,
                          background: 'var(--primary)',
                          height: 8,
                          borderRadius: 4
                        }}
                      />
                    </div>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className="badge badge-success">{dist.status}</span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => setSelectedDistribution(dist)}>
                        View
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => handleCancelDistribution(dist.id)}>
                        Cancel
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                    No active tax distributions
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          )}
        </EmployeeTable>
      </div>

      <CurrentPayrollRecords />

      {/* Bonus Type Settings */}
      <div className="card">
        <div className="card-header">
          <h3>Bonus Type Settings</h3>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
            Configure which bonuses count toward the ₱90,000 tax threshold
          </p>
        </div>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Bonus Type</th>
                <th style={{ textAlign: 'center' }}>Counts Toward Threshold</th>
                <th style={{ textAlign: 'center' }}>Active</th>
              </tr>
            </thead>
            <tbody>
              {settings.map(setting => (
                <tr key={setting.id}>
                  <td>{setting.bonus_type}</td>
                  <td style={{ textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={setting.counts_toward_threshold}
                      onChange={(e) => handleUpdateSetting(setting.id, 'counts_toward_threshold', e.target.checked)}
                    />
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={setting.is_active}
                      onChange={(e) => handleUpdateSetting(setting.id, 'is_active', e.target.checked)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modals */}
      {showCalculator && <TaxCalculatorModal onClose={() => setShowCalculator(false)} onSuccess={loadData} />}
      {selectedDistribution && (
        <DistributionDetailModal distribution={selectedDistribution} onClose={() => setSelectedDistribution(null)} />
      )}
    </>
  )
}

function CurrentPayrollRecords() {
  const reconnectVersion = useReconnectVersion()
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    Promise.all([apiGet('/payroll'), apiGet('/employees')]).then(([payroll, employees]) => {
      if (!active) return
      const byId = new Map(employees.map(employee => [employee.emp_id, employee]))
      setRecords(payroll.map(record => ({
        ...record,
        first_name: byId.get(record.emp_id)?.first_name,
        last_name: byId.get(record.emp_id)?.last_name,
      })))
    }).catch(err => {
      if (!active) return
      console.error('Error loading current payroll:', err)
      setError(err.message || 'Could not load current payroll.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [reconnectVersion, retry])

  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <div className="card-header">
        <h3>Current Payroll Records</h3>
        <p>Draft and released, non-archived payroll records. Tax distribution amounts are those saved in each payroll record.</p>
      </div>
      {loading ? <p role="status">Loading payroll records...</p> : error ? (
        <div role="alert">
          <p>Could not load payroll records: {error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRetry(value => value + 1)}>Retry</button>
        </div>
      ) : (
        <EmployeeTable rows={records} label="payroll records" dateKey="period_start" dateLabel="payroll period">
          {rows => (
            <table>
              <thead><tr>
                <th>Employee</th><th>Payroll ID</th><th>Period</th><th>Status</th>
                <th style={{ textAlign: 'right' }}>Tax Distribution</th><th>Details</th>
              </tr></thead>
              <tbody>
                {rows.map(record => (
                  <tr key={record.payroll_id}>
                    <td>{record.first_name || record.last_name ? <>{`${record.first_name || ''} ${record.last_name || ''}`.trim()}<br /></> : null}<small>{record.emp_id}</small></td>
                    <td>{record.payroll_id}</td>
                    <td>{formatDate(record.period_start)} – {formatDate(record.period_end)}</td>
                    <td>{record.status}</td>
                    <td style={{ textAlign: 'right' }}>{record.deductions?.tax_distribution == null ? '—' : Number.isFinite(Number(record.deductions.tax_distribution)) ? `₱${Number(record.deductions.tax_distribution).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'Invalid amount'}</td>
                    <td><Link to={`/payroll/payslip/${encodeURIComponent(record.payroll_id)}`}>View payslip</Link></td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan="6">No current payroll records found.</td></tr>}
              </tbody>
            </table>
          )}
        </EmployeeTable>
      )}
    </div>
  )
}

function TaxCalculatorModal({ onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    emp_id: '',
    bonus_amount: '',
    bonus_type: '13th Month Pay',
    distribution_months: 12
  })
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const { modal, showError, showSuccess } = useModal()

  const handleCalculate = async () => {
    setLoading(true)
    try {
      const data = await apiPost('/tax-distributions/calculate', formData)
      setResult(data)
    } catch (err) {
      showError(err.message, 'Error Calculating')
    } finally {
      setLoading(false)
    }
  }

  const handleCreate = async () => {
    if (!result) return
    try {
      await apiPost('/tax-distributions', {
        emp_id: formData.emp_id,
        tax_year: new Date().getFullYear(),
        bonus_type: formData.bonus_type,
        total_bonus_amount: result.bonus_amount,
        taxable_amount: result.taxable_amount,
        total_tax_due: result.total_tax_due,
        distribution_months: result.distribution_months
      })
      showSuccess('Tax distribution created successfully!')
      setTimeout(() => { onSuccess(); onClose() }, 1200)
    } catch (err) {
      showError(err.message, 'Error Creating Distribution')
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Tax Distribution Calculator</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <div className="form-group">
            <label>Employee ID *</label>
            <input
              type="text"
              value={formData.emp_id}
              onChange={(e) => setFormData({ ...formData, emp_id: e.target.value })}
              placeholder="PCGG-2024-001"
              required
            />
          </div>

          <div className="form-group">
            <label>Bonus Amount *</label>
            <input
              type="number"
              value={formData.bonus_amount}
              onChange={(e) => setFormData({ ...formData, bonus_amount: e.target.value })}
              placeholder="100000"
              required
            />
          </div>

          <div className="form-group">
            <label>Bonus Type *</label>
            <select
              value={formData.bonus_type}
              onChange={(e) => setFormData({ ...formData, bonus_type: e.target.value })}
            >
              <option>13th Month Pay</option>
              <option>14th Month Pay</option>
              <option>Performance Bonus</option>
              <option>Mid-Year Bonus</option>
            </select>
          </div>

          <div className="form-group">
            <label>Distribution Months *</label>
            <select
              value={formData.distribution_months}
              onChange={(e) => setFormData({ ...formData, distribution_months: parseInt(e.target.value) })}
            >
              <option value="6">6 months</option>
              <option value="9">9 months</option>
              <option value="12">12 months</option>
            </select>
          </div>

          <button
            onClick={handleCalculate}
            disabled={loading}
            className="btn btn-primary"
            style={{ width: '100%', marginBottom: 16 }}
          >
            {loading ? 'Calculating...' : 'Calculate'}
          </button>

          {result && (
            <div style={{ background: 'var(--surface2)', padding: 16, borderRadius: 6 }}>
              <div className="info-grid">
                <div className="info-item">
                  <label>Bonus Amount</label>
                  <p>₱{result.bonus_amount.toLocaleString()}</p>
                </div>
                <div className="info-item">
                  <label>Tax-Free Threshold</label>
                  <p>₱{result.tax_free_threshold.toLocaleString()}</p>
                </div>
                <div className="info-item">
                  <label>Taxable Amount</label>
                  <p>₱{result.taxable_amount.toLocaleString()}</p>
                </div>
                <div className="info-item">
                  <label>Total Tax Due</label>
                  <p style={{ color: 'var(--danger)', fontWeight: 600 }}>₱{result.total_tax_due.toLocaleString()}</p>
                </div>
                <div className="info-item" style={{ gridColumn: 'span 2' }}>
                  <label>Monthly Deduction</label>
                  <p style={{ color: 'var(--primary)', fontWeight: 600, fontSize: 18 }}>
                    ₱{result.monthly_deduction.toLocaleString()}
                  </p>
                </div>
              </div>
              <button onClick={handleCreate} className="btn btn-success" style={{ width: '100%', marginTop: 12 }}>
                Create Distribution
              </button>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}

function DistributionDetailModal({ distribution, onClose }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Distribution Details</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <div className="info-grid">
            <div className="info-item">
              <label>Employee</label>
              <p>{distribution.first_name} {distribution.last_name}</p>
            </div>
            <div className="info-item">
              <label>Bonus Type</label>
              <p>{distribution.bonus_type}</p>
            </div>
            <div className="info-item">
              <label>Tax Year</label>
              <p>{distribution.tax_year}</p>
            </div>
            <div className="info-item">
              <label>Total Bonus</label>
              <p>₱{parseFloat(distribution.total_bonus_amount).toLocaleString()}</p>
            </div>
            <div className="info-item">
              <label>Taxable Amount</label>
              <p>₱{parseFloat(distribution.taxable_amount).toLocaleString()}</p>
            </div>
            <div className="info-item">
              <label>Total Tax Due</label>
              <p style={{ color: 'var(--danger)' }}>₱{parseFloat(distribution.total_tax_due).toLocaleString()}</p>
            </div>
            <div className="info-item">
              <label>Monthly Deduction</label>
              <p style={{ color: 'var(--primary)', fontWeight: 600 }}>₱{parseFloat(distribution.monthly_deduction).toLocaleString()}</p>
            </div>
            <div className="info-item">
              <label>Distribution Period</label>
              <p>{distribution.distribution_months} months</p>
            </div>
            <div className="info-item">
              <label>Months Remaining</label>
              <p>{distribution.months_remaining} months</p>
            </div>
            <div className="info-item">
              <label>Start Date</label>
              <p>{new Date(distribution.start_date).toLocaleDateString()}</p>
            </div>
            <div className="info-item">
              <label>End Date</label>
              <p>{new Date(distribution.end_date).toLocaleDateString()}</p>
            </div>
            <div className="info-item">
              <label>Status</label>
              <p><span className={`badge badge-${distribution.status === 'Active' ? 'success' : 'default'}`}>{distribution.status}</span></p>
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}
