import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { apiGet } from '../../utils/api'
import PageGuide from '../../components/PageGuide'

export default function Payslip() {
  const { payrollId } = useParams()
  const { getEmployee } = useData()
  const { user, isHR, isPayroll } = useAuth()
  const [p, setP] = useState(null)
  const [emp, setEmp] = useState(null)
  const [adjustments, setAdjustments] = useState([])
  const [earningTypeLabels, setEarningTypeLabels] = useState({})
  const [loading, setLoading] = useState(true)
  const [accessDenied, setAccessDenied] = useState(false)
  const [isArchived, setIsArchived] = useState(false)

  useEffect(() => {
    const load = async () => {
      try {
        // Fetch the single record directly — works for both active and archived
        const payroll = await apiGet(`/payroll/${payrollId}`).catch(() => null)

        if (!payroll) { setLoading(false); return }

        // SECURITY: Regular employees can only view their own payslips
        const isRegularEmployee = !isHR() && !isPayroll()
        if (isRegularEmployee && payroll.emp_id !== user.emp_id) {
          setAccessDenied(true)
          setLoading(false)
          return
        }

        setP(payroll)
        setIsArchived(!!payroll.is_archived)

        const [empData, adjData, earningTypes] = await Promise.all([
          getEmployee(payroll.emp_id),
          // Only HR/Payroll can fetch adjustments; employees see the net result
          (!isRegularEmployee
            ? apiGet(`/payroll-adjustments?payroll_id=${payrollId}`).catch(() => [])
            : Promise.resolve([]))
          ,
          apiGet('/earnings/types?is_active=true').catch(() => []),
        ])
        setEmp(empData)
        setAdjustments(adjData || [])
        const labelMap = {}
        ;(earningTypes || []).forEach(t => { if (t?.earning_code) labelMap[t.earning_code] = t.name })
        setEarningTypeLabels(labelMap)
      } catch (err) { console.error('Load payslip error:', err) }
      setLoading(false)
    }
    load()
  }, [payrollId])

  if (loading) return <p>Loading...</p>
  if (accessDenied) return (
    <div className="page-content">
      <div className="alert alert-danger">
        <h3>Access Denied</h3>
        <p>You do not have permission to view this payslip.</p>
      </div>
      <Link to="/payroll" className="btn btn-secondary">← Back to Payroll</Link>
    </div>
  )
  if (!p)   return <div><p>Payslip not found.</p><Link to="/payroll">← Back</Link></div>
  if (!emp) return <div><p>Employee not found.</p><Link to="/payroll">← Back</Link></div>

  const totalAllow   = Object.values(p.allowances  || {}).reduce((s, v) => s + v, 0)
  const totalDed     = Object.values(p.deductions   || {}).reduce((s, v) => s + v, 0)
  const gross        = parseFloat(p.basic_pay) + totalAllow + parseFloat(p.holiday_pay || 0)
  const engineNet    = parseFloat(p.net_pay)
  const holidayPay   = parseFloat(p.holiday_pay || 0)

  // Adjustments
  const additions    = adjustments.filter(a => a.adjustment_type === 'addition')
  const deductions   = adjustments.filter(a => a.adjustment_type === 'deduction')
  const totalAdd     = additions.reduce((s, a)  => s + parseFloat(a.amount), 0)
  const totalAdjDed  = deductions.reduce((s, a) => s + parseFloat(a.amount), 0)
  const hasAdj       = adjustments.length > 0

  // Final net: use adjusted_net_pay from DB if available, else compute from adjustments, else engine net
  const finalNet = p.adjusted_net_pay != null
    ? parseFloat(p.adjusted_net_pay)
    : Math.round((engineNet + totalAdd - totalAdjDed) * 100) / 100

  const dedLabels = {
    tax:          'Withholding Tax',
    sss:          'SSS Contribution',
    philhealth:   'PhilHealth Contribution',
    pagibig:      'Pag-IBIG Contribution',
    lwop:         'Leave Without Pay (LWOP)',
    late:         'Late Deduction',
    undertime:    'Undertime Deduction',
    tax_distribution: 'Tax Distribution',
  }
  const allowLabels = {
    rice: 'Rice Subsidy',
    transportation: 'Transportation Allowance',
    ...earningTypeLabels,
  }

  const fmt = (n) => parseFloat(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  return (
    <>
      <PageGuide pageId="payslip" />

      {/* Override @page for payslip: long bond, 3 per page */}
      <style>{`
        @media print {
          @page { size: 216mm 330mm; margin: 3mm 4mm; }
        }
      `}</style>

      <div className="breadcrumb no-print">
        <Link to="/payroll">Payroll</Link>
        <span>›</span>
        <span>Payslip — {p.payroll_id}</span>
      </div>

      <div className="page-header no-print">
        <div className="page-header-left">
          <h2>Electronic Payslip</h2>
          <p>{p.period_start} – {p.period_end}</p>
        </div>
        <button className="btn btn-primary" onClick={() => window.print()}>Print Payslip</button>
      </div>

      {/* Archived notice */}
      {isArchived && (
        <div className="no-print" style={{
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
          📦 This payslip is from the <strong>archive</strong>. It is read-only and cannot be modified.
        </div>
      )}

      <div className="card payslip-print">
        {/* Copy 1 — always visible on screen and in print */}
        <div className="payslip-copy">
        <div className="card-body">

          {/* ── Header ── */}
          <div style={{ textAlign: 'center', marginBottom: 16, paddingBottom: 12, borderBottom: '2px solid var(--primary)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
              <img src="/pcgg-logo.png" alt="PCGG Logo" style={{ height: 60, marginRight: 16 }} />
              <div>
                <h2 style={{ fontSize: 20, fontWeight: 700, color: 'var(--primary)', margin: 0 }}>PAYSLIP</h2>
                <p style={{ fontWeight: 600, color: 'var(--primary-dark)', margin: 0 }}>Presidential Commission on Good Government</p>
              </div>
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>21st & 22nd Floors, JMT Corporate Condominium, Ortigas Center, Pasig City</p>
            <div style={{ marginTop: 6, display: 'inline-block', background: 'var(--primary)', color: 'white', padding: '3px 14px', borderRadius: 99, fontSize: 13, fontWeight: 600 }}>
              Pay Period: {p.period_start} – {p.period_end}
            </div>
          </div>

          {/* ── Employee Info ── */}
          <div className="payslip-info-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16, padding: '12px 14px', background: 'var(--surface2)', borderRadius: 8 }}>
            <div className="info-item"><label>Employee Name</label><p>{emp.last_name}, {emp.first_name}</p></div>
            <div className="info-item"><label>Employee ID</label><p>{emp.emp_id}</p></div>
            <div className="info-item"><label>Department</label><p>{emp.department}</p></div>
            <div className="info-item"><label>Position</label><p>{emp.position_title || emp.position}</p></div>
            {emp.grade && emp.step && (
              <div className="info-item"><label>Salary Grade</label><p>SG {emp.grade} - Step {emp.step}</p></div>
            )}
          </div>

          {/* ── Earnings & Deductions ── */}
          <div className="payslip-columns grid-2" style={{ gap: 20, marginBottom: 8 }}>
            {/* Earnings */}
            <div>
              <h4 style={{ fontWeight: 600, marginBottom: 10, color: 'var(--success)', fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Earnings</h4>
              <table style={{ width: '100%' }}>
                <tbody>
                  <tr>
                    <td style={{ padding: '5px 0', fontSize: 13 }}>
                      Basic Pay
                      {emp.grade && emp.step && (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 6 }}>(SG {emp.grade} - Step {emp.step})</span>
                      )}
                    </td>
                    <td style={{ padding: '5px 0', textAlign: 'right', fontWeight: 500 }}>₱{fmt(p.basic_pay)}</td>
                  </tr>
                  {Object.entries(p.allowances || {}).map(([key, val]) => val > 0 && (
                    <tr key={key}>
                      <td style={{ padding: '5px 0', fontSize: 13 }}>{allowLabels[key] || key}</td>
                      <td style={{ padding: '5px 0', textAlign: 'right', fontWeight: 500 }}>₱{fmt(val)}</td>
                    </tr>
                  ))}
                  {holidayPay > 0 && (
                    <tr>
                      <td style={{ padding: '5px 0', fontSize: 13, color: '#7c3aed' }}>Holiday Pay Premium</td>
                      <td style={{ padding: '5px 0', textAlign: 'right', fontWeight: 600, color: '#7c3aed' }}>₱{fmt(holidayPay)}</td>
                    </tr>
                  )}
                  <tr style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ padding: '8px 0 5px', fontSize: 13, fontWeight: 700 }}>Gross Pay</td>
                    <td style={{ padding: '8px 0 5px', textAlign: 'right', fontWeight: 700, fontSize: 14, color: 'var(--success)' }}>₱{fmt(gross)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Deductions */}
            <div>
              <h4 style={{ fontWeight: 600, marginBottom: 10, color: 'var(--danger)', fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Deductions</h4>
              <table style={{ width: '100%' }}>
                <tbody>
                  {Object.entries(p.deductions || {}).map(([key, val]) => (
                    <tr key={key}>
                      <td style={{ padding: '5px 0', fontSize: 13 }}>{dedLabels[key] || key}</td>
                      <td style={{ padding: '5px 0', textAlign: 'right', fontWeight: 500, color: val > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
                        {val > 0 ? `-₱${fmt(val)}` : '—'}
                      </td>
                    </tr>
                  ))}
                  <tr style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ padding: '8px 0 5px', fontSize: 13, fontWeight: 700 }}>Total Deductions</td>
                    <td style={{ padding: '8px 0 5px', textAlign: 'right', fontWeight: 700, fontSize: 14, color: 'var(--danger)' }}>-₱{fmt(totalDed)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* ── Engine Net Pay (shown only when there are adjustments) ── */}
          {hasAdj && (
            <div style={{ padding: '8px 12px', background: 'var(--surface2)', borderRadius: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Net Pay (before adjustments)</span>
              <span style={{ fontWeight: 600, fontSize: 13 }}>₱{fmt(engineNet)}</span>
            </div>
          )}

          {/* ── Adjustments Section ── */}
          {hasAdj && (
            <div className="payslip-adjustments" style={{ marginBottom: 6 }}>
              <h4 style={{ fontWeight: 600, marginBottom: 8, fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
                Payroll Adjustments
              </h4>
              <table style={{ width: '100%', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: 'var(--surface2)' }}>
                    <th style={{ padding: '5px 8px', textAlign: 'left', fontWeight: 600 }}>Type</th>
                    <th style={{ padding: '5px 8px', textAlign: 'left', fontWeight: 600 }}>Category</th>
                    <th style={{ padding: '5px 8px', textAlign: 'left', fontWeight: 600 }}>Description</th>
                    <th style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 600 }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {adjustments.map(adj => (
                    <tr key={adj.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '5px 8px' }}>
                        <span style={{
                          display: 'inline-block', padding: '2px 7px', borderRadius: 4, fontSize: 11, fontWeight: 600,
                          background: adj.adjustment_type === 'addition' ? 'var(--success-bg)' : 'var(--danger-bg)',
                          color: adj.adjustment_type === 'addition' ? 'var(--success)' : 'var(--danger)',
                        }}>
                          {adj.adjustment_type === 'addition' ? '+ Addition' : '− Deduction'}
                        </span>
                      </td>
                      <td style={{ padding: '5px 8px', fontWeight: 500 }}>{adj.category}</td>
                      <td style={{ padding: '5px 8px', color: 'var(--text-muted)' }}>{adj.description}</td>
                      <td style={{
                        padding: '5px 8px', textAlign: 'right', fontWeight: 600,
                        color: adj.adjustment_type === 'addition' ? 'var(--success)' : 'var(--danger)',
                      }}>
                        {adj.adjustment_type === 'addition' ? '+' : '−'}₱{fmt(adj.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  {additions.length > 0 && (
                    <tr>
                      <td colSpan={3} style={{ padding: '5px 8px', textAlign: 'right', fontSize: 12, color: 'var(--text-muted)' }}>Total Additions:</td>
                      <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 600, color: 'var(--success)' }}>+₱{fmt(totalAdd)}</td>
                    </tr>
                  )}
                  {deductions.length > 0 && (
                    <tr>
                      <td colSpan={3} style={{ padding: '5px 8px', textAlign: 'right', fontSize: 12, color: 'var(--text-muted)' }}>Total Adjustment Deductions:</td>
                      <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 600, color: 'var(--danger)' }}>−₱{fmt(totalAdjDed)}</td>
                    </tr>
                  )}
                </tfoot>
              </table>
            </div>
          )}

          {/* ── Final Net Pay ── */}
          <div className="payslip-net-banner" style={{ padding: '14px 20px', background: 'var(--primary)', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, margin: 0 }}>NET PAY</p>
              <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, margin: 0 }}>
                {hasAdj ? 'After all deductions and adjustments' : 'After all deductions'}
              </p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <p style={{ color: 'var(--accent)', fontSize: 30, fontWeight: 800, margin: 0 }}>₱{fmt(finalNet)}</p>
            </div>
          </div>

          {/* ── Footer ── */}
          <div className="payslip-footer" style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', background: 'var(--surface2)', borderRadius: 8 }}>
            <div>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Payroll ID: </span>
              <code style={{ fontSize: 12 }}>{p.payroll_id}</code>
            </div>
            <span className={`badge badge-${p.status === 'Released' ? 'success' : 'warning'}`}>{p.status}</span>
          </div>

          {/* ── Signatures ── */}
          <div className="payslip-signatures" style={{ marginTop: 24, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 24 }}>
            {['Prepared by: Payroll Officer', 'Certified by: HR Administrator', 'Received by: Employee'].map(label => (
              <div key={label} style={{ textAlign: 'center' }}>
                <div style={{ borderTop: '1px solid var(--text)', paddingTop: 8, marginTop: 36, fontSize: 12, color: 'var(--text-muted)' }}>{label}</div>
              </div>
            ))}
          </div>

        </div>
        </div>{/* end payslip-copy 1 */}

        {/* Copies 2 & 3 — only visible when printing, hidden on screen */}
        {[2, 3].map(copyNum => (
          <div key={copyNum} className="payslip-copy no-screen" style={{ display: 'none' }}>
            <style>{`.no-screen { display: none !important; } @media print { .no-screen { display: block !important; } }`}</style>
            <div className="card-body">
              {/* Compact header */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--primary)', paddingBottom: 4, marginBottom: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <img src="/pcgg-logo.png" alt="PCGG" style={{ height: 28 }} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 11, color: 'var(--primary)' }}>PAYSLIP — {copyNum === 2 ? 'HR Copy' : 'Employee Copy'}</div>
                    <div style={{ fontSize: 9, color: 'var(--text-muted)' }}>Presidential Commission on Good Government</div>
                  </div>
                </div>
                <div style={{ fontSize: 9, background: 'var(--primary)', color: 'white', padding: '2px 8px', borderRadius: 99 }}>
                  {p.period_start} – {p.period_end}
                </div>
              </div>
              {/* Employee info row */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 4, marginBottom: 6, fontSize: 9 }}>
                <div><span style={{ color: 'var(--text-muted)' }}>Name: </span><strong>{emp.last_name}, {emp.first_name}</strong></div>
                <div><span style={{ color: 'var(--text-muted)' }}>ID: </span>{emp.emp_id}</div>
                <div><span style={{ color: 'var(--text-muted)' }}>Dept: </span>{emp.department}</div>
                <div><span style={{ color: 'var(--text-muted)' }}>SG: </span>{emp.grade ? `SG ${emp.grade}-Step ${emp.step}` : '—'}</div>
              </div>
              {/* Earnings / Deductions */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 8 }}>
                <div>
                  <div style={{ fontWeight: 700, color: 'var(--success)', marginBottom: 2 }}>EARNINGS</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Basic Pay</span><span>₱{fmt(p.basic_pay)}</span></div>
                  {Object.entries(p.allowances || {}).map(([k, v]) => v > 0 && (
                    <div key={k} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{k}</span><span>₱{fmt(v)}</span></div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid #ccc', marginTop: 2, paddingTop: 2 }}>
                    <span>Gross Pay</span><span style={{ color: 'var(--success)' }}>₱{fmt(gross)}</span>
                  </div>
                </div>
                <div>
                  <div style={{ fontWeight: 700, color: 'var(--danger)', marginBottom: 2 }}>DEDUCTIONS</div>
                  {Object.entries(p.deductions || {}).filter(([, v]) => v > 0).map(([k, v]) => (
                    <div key={k} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{dedLabels[k] || k}</span><span style={{ color: 'var(--danger)' }}>-₱{fmt(v)}</span></div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid #ccc', marginTop: 2, paddingTop: 2 }}>
                    <span>Total Deductions</span><span style={{ color: 'var(--danger)' }}>-₱{fmt(totalDed)}</span>
                  </div>
                </div>
              </div>
              {/* Net pay */}
              <div style={{ background: 'var(--primary)', color: 'white', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 8px', borderRadius: 4, marginTop: 4 }}>
                <span style={{ fontSize: 8 }}>NET PAY</span>
                <span style={{ fontSize: 14, fontWeight: 800 }}>₱{fmt(finalNet)}</span>
              </div>
              {/* Signatures */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginTop: 6 }}>
                {['Prepared by', 'Certified by', 'Received by'].map(label => (
                  <div key={label} style={{ textAlign: 'center', fontSize: 7 }}>
                    <div style={{ borderTop: '1px solid #333', paddingTop: 3, marginTop: 14, color: '#666' }}>{label}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}

      </div>
    </>
  )
}
