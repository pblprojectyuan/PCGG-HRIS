/**
 * Payroll Adjustment Page
 *
 * Allows Payroll Officers / HR Admins to add, edit, and delete manual
 * additions and deductions on top of a generated (Draft) payroll record.
 *
 * Route: /payroll/adjust/:payrollId
 */
import { useState, useEffect } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { apiGet, apiPost, apiPut } from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import BackButton from '../../components/BackButton'

// ── Preset categories ──────────────────────────────────────────────────────
const ADDITION_CATEGORIES = [
  'Holiday Pay',
  'Overtime Pay',
  'Night Differential',
  'Performance Bonus',
  'Hazard Pay',
  'Allowance Correction',
  'Back Pay',
  'Other Addition',
]

const DEDUCTION_CATEGORIES = [
  'Salary Correction',
  'Overpayment Recovery',
  'Loan Repayment',
  'Cash Advance',
  'Other Deduction',
]

// ── Helpers ────────────────────────────────────────────────────────────────
function fmt(n) {
  return '₱' + parseFloat(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function Badge({ type }) {
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '2px 8px',
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 600,
        background: type === 'addition' ? 'var(--success-bg)' : 'var(--danger-bg)',
        color: type === 'addition' ? 'var(--success)' : 'var(--danger)',
      }}
    >
      {type === 'addition' ? '+ Addition' : '− Deduction'}
    </span>
  )
}

// ── Confirm Modal ──────────────────────────────────────────────────────────
function ConfirmModal({ message, onConfirm, onCancel }) {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Confirm Delete</h3>
          <button className="close-btn" onClick={onCancel}>×</button>
        </div>
        <div className="modal-body">
          <p style={{ margin: 0, fontSize: 14 }}>{message}</p>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          <button className="btn btn-danger" onClick={onConfirm}>Delete</button>
        </div>
      </div>
    </div>
  )
}

// ── Adjustment Form Modal ──────────────────────────────────────────────────
function AdjustmentModal({ payrollId, empId, adjustment, earningTypes, onClose, onSuccess }) {
  const isEdit = !!adjustment

  const [form, setForm] = useState({
    adjustment_type: adjustment?.adjustment_type || 'addition',
    category:        adjustment?.category        || '',
    description:     adjustment?.description     || '',
    amount:          adjustment?.amount          || '',
    earning_type_id: adjustment?.earning_type_id || '',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState('')

  const categories = form.adjustment_type === 'addition' ? ADDITION_CATEGORIES : DEDUCTION_CATEGORIES

  // Reset category when type changes
  const handleTypeChange = (type) => {
    setForm(f => ({ ...f, adjustment_type: type, category: '', earning_type_id: type === 'addition' ? f.earning_type_id : '' }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.category)    return setError('Please select a category.')
    if (!form.description) return setError('Description is required.')
    if (!form.amount || parseFloat(form.amount) <= 0) return setError('Amount must be greater than zero.')

    setLoading(true)
    setError('')
    try {
      const payload = {
        payroll_id:      payrollId,
        emp_id:          empId,
        adjustment_type: form.adjustment_type,
        category:        form.category,
        description:     form.description,
        amount:          parseFloat(form.amount),
      }
      if (form.adjustment_type === 'addition' && form.earning_type_id) {
        payload.earning_type_id = parseInt(form.earning_type_id)
      }

      if (isEdit) {
        await apiPut(`/payroll-adjustments/${adjustment.id}`, payload)
      } else {
        await apiPost('/payroll-adjustments', payload)
      }
      onSuccess()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 500 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{isEdit ? 'Edit Adjustment' : 'Add Adjustment'}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && (
              <div className="alert alert-danger" style={{ marginBottom: 12, padding: '8px 12px', fontSize: 13 }}>
                {error}
              </div>
            )}

            {/* Type toggle */}
            <div className="form-group">
              <label>Type *</label>
              <div style={{ display: 'flex', gap: 0, borderRadius: 6, overflow: 'hidden', border: '1px solid var(--border)' }}>
                {['addition', 'deduction'].map(t => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleTypeChange(t)}
                    style={{
                      flex: 1,
                      padding: '8px 0',
                      border: 'none',
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: 13,
                      background: form.adjustment_type === t
                        ? (t === 'addition' ? 'var(--success)' : 'var(--danger)')
                        : 'var(--surface2)',
                      color: form.adjustment_type === t ? 'white' : 'var(--text-muted)',
                      transition: 'background 0.15s',
                    }}
                  >
                    {t === 'addition' ? '+ Addition' : '− Deduction'}
                  </button>
                ))}
              </div>
              <small style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                {form.adjustment_type === 'addition'
                  ? 'Increases the employee\'s net pay (e.g. holiday pay, bonus)'
                  : 'Decreases the employee\'s net pay (e.g. overpayment recovery, correction)'}
              </small>
            </div>

            {/* Category */}
            <div className="form-group">
              <label>Category *</label>
              <select
                value={form.category}
                onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
                required
              >
                <option value="">— Select Category —</option>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            {/* Earning Type (optional, additions only) */}
            {form.adjustment_type === 'addition' && (
              <div className="form-group">
                <label>Earning Type (optional)</label>
                <select
                  value={form.earning_type_id}
                  onChange={e => setForm(f => ({ ...f, earning_type_id: e.target.value }))}
                >
                  <option value="">— None —</option>
                  {(earningTypes || []).filter(t => t.is_active).map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.earning_code})
                    </option>
                  ))}
                </select>
                <small style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                  Selecting a type standardizes additions; amount is still entered manually here.
                </small>
              </div>
            )}

            {/* Description */}
            <div className="form-group">
              <label>Description / Reason *</label>
              <textarea
                value={form.description}
                onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                rows={3}
                placeholder="Explain the reason for this adjustment…"
                required
              />
            </div>

            {/* Amount */}
            <div className="form-group">
              <label>Amount (₱) *</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={form.amount}
                onChange={e => setForm(f => ({ ...f, amount: e.target.value }))}
                placeholder="0.00"
                required
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button
              type="submit"
              className={`btn ${form.adjustment_type === 'addition' ? 'btn-success' : 'btn-danger'}`}
              disabled={loading}
            >
              {loading ? 'Saving…' : isEdit ? 'Update Adjustment' : 'Add Adjustment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Main Page ──────────────────────────────────────────────────────────────
export default function PayrollAdjustment() {
  const { payrollId } = useParams()
  const navigate      = useNavigate()
  const { isPayroll, isHR } = useAuth()

  const [payroll,     setPayroll]     = useState(null)
  const [employee,    setEmployee]    = useState(null)
  const [adjustments, setAdjustments] = useState([])
  const [earningTypes, setEarningTypes] = useState([])
  const [loading,     setLoading]     = useState(true)
  const [error,       setError]       = useState('')
  const [success,     setSuccess]     = useState('')

  const [showModal,   setShowModal]   = useState(false)
  const [editingAdj,  setEditingAdj]  = useState(null)
  const [confirmDel,  setConfirmDel]  = useState(null) // adjustment to delete

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [payData, adjData, eTypes] = await Promise.all([
        apiGet(`/payroll?status=`).then(records =>
          records.find(r => r.payroll_id === payrollId) || null
        ),
        apiGet(`/payroll-adjustments?payroll_id=${payrollId}`),
        apiGet('/earnings/types').catch(() => []),
      ])

      if (!payData) {
        setError('Payroll record not found.')
        setLoading(false)
        return
      }

      setPayroll(payData)
      setAdjustments(adjData)
      setEarningTypes(eTypes || [])

      // Load employee info
      const empData = await apiGet(`/employees/${payData.emp_id}`).catch(() => null)
      setEmployee(empData)
    } catch (err) {
      setError('Error loading data: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  const allowed = isPayroll() || isHR()
  useEffect(() => { if (allowed) load() }, [payrollId, allowed])

  // Access guard (after every hook: React requires the same hooks on each render).
  if (!allowed) {
    return (
      <div className="page-content">
        <div className="alert alert-danger">Access Denied: Only Payroll Officers and HR Administrators can manage payroll adjustments.</div>
      </div>
    )
  }

  const handleDelete = async () => {
    if (!confirmDel) return
    try {
      await apiPut(`/payroll-adjustments/${confirmDel.id}/archive`)
      setConfirmDel(null)
      setSuccess('Adjustment deleted.')
      setTimeout(() => setSuccess(''), 3000)
      load()
    } catch (err) {
      setError(err.message)
      setConfirmDel(null)
    }
  }

  const handleModalSuccess = () => {
    setShowModal(false)
    setEditingAdj(null)
    setSuccess('Adjustment saved.')
    setTimeout(() => setSuccess(''), 3000)
    load()
  }

  if (loading) return <div className="page-content"><p>Loading…</p></div>
  if (error && !payroll) return (
    <div className="page-content">
      <div className="alert alert-danger">{error}</div>
      <Link to="/payroll" className="btn btn-secondary">← Back to Payroll</Link>
    </div>
  )

  // Derived totals
  const baseNet       = parseFloat(payroll?.net_pay || 0)
  const totalAdd      = adjustments.filter(a => a.adjustment_type === 'addition').reduce((s, a) => s + parseFloat(a.amount), 0)
  const totalDed      = adjustments.filter(a => a.adjustment_type === 'deduction').reduce((s, a) => s + parseFloat(a.amount), 0)
  const adjustedNet   = Math.round((baseNet + totalAdd - totalDed) * 100) / 100
  const isReleased    = payroll?.status === 'Released'

  const periodLabel = payroll
    ? `${payroll.period_start?.split('T')[0] || payroll.period_start} – ${payroll.period_end?.split('T')[0] || payroll.period_end}`
    : ''

  const empName = employee
    ? `${employee.first_name} ${employee.last_name}`
    : payroll?.emp_id

  return (
    <>
      <PageGuide pageId="payroll-adjustment" />
      <BackButton fallback="/payroll" />

      {/* Breadcrumb */}
      <div className="breadcrumb no-print">
        <Link to="/payroll">Payroll Records</Link>
        <span>›</span>
        <span>Adjust — {payrollId}</span>
      </div>

      <div className="page-header">
        <div className="page-header-left">
          <h2>Payroll Adjustment</h2>
          <p>Manual additions and deductions for {empName} · {periodLabel}</p>
        </div>
        {!isReleased && (
          <button
            className="btn btn-primary"
            onClick={() => { setEditingAdj(null); setShowModal(true) }}
          >
            + Add Adjustment
          </button>
        )}
      </div>

      {success && <div className="alert alert-success">{success}</div>}
      {error   && <div className="alert alert-danger">{error}</div>}

      {isReleased && (
        <div style={{
          background: 'var(--warning-bg, #fffbeb)',
          border: '1px solid var(--warning, #f59e0b)',
          borderRadius: 8,
          padding: '10px 16px',
          marginBottom: 16,
          fontSize: 13,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}>
          🔒 This payroll record has been <strong>Released</strong>. Adjustments are read-only.
        </div>
      )}

      {/* ── Summary Cards ── */}
      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 20 }}>
        <div className="stat-card">
          <div className="stat-card-label">Engine Net Pay</div>
          <div className="stat-card-value">{fmt(baseNet)}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>Before adjustments</div>
        </div>
        <div className="stat-card">
          <div className="stat-card-label">Total Additions</div>
          <div className="stat-card-value" style={{ color: 'var(--success)' }}>+{fmt(totalAdd)}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{adjustments.filter(a => a.adjustment_type === 'addition').length} item(s)</div>
        </div>
        <div className="stat-card">
          <div className="stat-card-label">Total Deductions</div>
          <div className="stat-card-value" style={{ color: 'var(--danger)' }}>−{fmt(totalDed)}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{adjustments.filter(a => a.adjustment_type === 'deduction').length} item(s)</div>
        </div>
        <div className="stat-card" style={{ background: 'var(--primary-bg)', border: '2px solid var(--primary)' }}>
          <div className="stat-card-label" style={{ color: 'var(--primary)' }}>Adjusted Net Pay</div>
          <div className="stat-card-value" style={{ color: 'var(--primary)', fontSize: 22 }}>{fmt(adjustedNet)}</div>
          <div style={{ fontSize: 11, color: 'var(--primary)', marginTop: 4, opacity: 0.7 }}>Final take-home</div>
        </div>
      </div>

      {/* ── Payroll Summary Card ── */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 14 }}>
          Payroll Record Summary
        </div>
        <div className="responsive-grid" style={{ padding: 16, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, fontSize: 13 }}>
          <div>
            <div style={{ color: 'var(--text-muted)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Employee</div>
            <div style={{ fontWeight: 600 }}>{empName}</div>
            <div style={{ color: 'var(--text-muted)' }}>{payroll?.emp_id}</div>
          </div>
          <div>
            <div style={{ color: 'var(--text-muted)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Period</div>
            <div style={{ fontWeight: 500 }}>{periodLabel}</div>
          </div>
          <div>
            <div style={{ color: 'var(--text-muted)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Status</div>
            <span className={`badge badge-${payroll?.status === 'Released' ? 'success' : 'warning'}`}>
              {payroll?.status}
            </span>
          </div>
          <div>
            <div style={{ color: 'var(--text-muted)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Basic Pay</div>
            <div>{fmt(payroll?.basic_pay)}</div>
          </div>
          <div>
            <div style={{ color: 'var(--text-muted)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Gross Pay</div>
            <div>{fmt(parseFloat(payroll?.basic_pay || 0) + Object.values(payroll?.allowances || {}).reduce((s, v) => s + v, 0))}</div>
          </div>
          <div>
            <div style={{ color: 'var(--text-muted)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Total Deductions</div>
            <div style={{ color: 'var(--danger)' }}>−{fmt(Object.values(payroll?.deductions || {}).reduce((s, v) => s + v, 0))}</div>
          </div>
        </div>
      </div>

      {/* ── Adjustments Table ── */}
      <div className="card">
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Adjustments ({adjustments.length})</span>
          {!isReleased && adjustments.length > 0 && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => { setEditingAdj(null); setShowModal(true) }}
            >
              + Add
            </button>
          )}
        </div>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th>Category</th>
                <th>Description</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th>Added By</th>
                <th>Date</th>
                {!isReleased && <th style={{ textAlign: 'center' }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {adjustments.map(adj => (
                <tr key={adj.id}>
                  <td><Badge type={adj.adjustment_type} /></td>
                  <td style={{ fontWeight: 500 }}>{adj.category}</td>
                  <td style={{ color: 'var(--text-muted)', fontSize: 13, maxWidth: 280 }}>{adj.description}</td>
                  <td style={{
                    textAlign: 'right',
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                    color: adj.adjustment_type === 'addition' ? 'var(--success)' : 'var(--danger)',
                  }}>
                    {adj.adjustment_type === 'addition' ? '+' : '−'}{fmt(adj.amount)}
                  </td>
                  <td style={{ fontSize: 13 }}>
                    {adj.creator_first_name
                      ? `${adj.creator_first_name} ${adj.creator_last_name}`
                      : adj.created_by}
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {new Date(adj.created_at).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' })}
                  </td>
                  {!isReleased && (
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => { setEditingAdj(adj); setShowModal(true) }}
                        >
                          Edit
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => setConfirmDel(adj)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {adjustments.length === 0 && (
                <tr>
                  <td colSpan={isReleased ? 6 : 7} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                    No adjustments yet.{!isReleased && ' Click "+ Add Adjustment" to add one.'}
                  </td>
                </tr>
              )}
            </tbody>
            {adjustments.length > 0 && (
              <tfoot>
                <tr style={{ background: 'var(--surface2)', fontWeight: 700 }}>
                  <td colSpan={3} style={{ textAlign: 'right', paddingRight: 12 }}>Net Effect:</td>
                  <td style={{
                    textAlign: 'right',
                    fontVariantNumeric: 'tabular-nums',
                    color: (totalAdd - totalDed) >= 0 ? 'var(--success)' : 'var(--danger)',
                  }}>
                    {(totalAdd - totalDed) >= 0 ? '+' : '−'}{fmt(Math.abs(totalAdd - totalDed))}
                  </td>
                  <td colSpan={isReleased ? 2 : 3} />
                </tr>
                <tr style={{ background: 'var(--primary-bg)', fontWeight: 700 }}>
                  <td colSpan={3} style={{ textAlign: 'right', paddingRight: 12, color: 'var(--primary)' }}>Adjusted Net Pay:</td>
                  <td style={{ textAlign: 'right', color: 'var(--primary)', fontSize: 15, fontVariantNumeric: 'tabular-nums' }}>
                    {fmt(adjustedNet)}
                  </td>
                  <td colSpan={isReleased ? 2 : 3} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* ── Back link ── */}
      <div style={{ marginTop: 20 }}>
        <Link to="/payroll" className="btn btn-secondary">← Back to Payroll Records</Link>
      </div>

      {/* ── Modals ── */}
      {showModal && (
        <AdjustmentModal
          payrollId={payrollId}
          empId={payroll?.emp_id}
          adjustment={editingAdj}
          earningTypes={earningTypes}
          onClose={() => { setShowModal(false); setEditingAdj(null) }}
          onSuccess={handleModalSuccess}
        />
      )}

      {confirmDel && (
        <ConfirmModal
          message={`Delete "${confirmDel.category}" adjustment of ${fmt(confirmDel.amount)}? This cannot be undone.`}
          onConfirm={handleDelete}
          onCancel={() => setConfirmDel(null)}
        />
      )}
    </>
  )
}
