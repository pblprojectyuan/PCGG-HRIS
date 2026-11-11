import {
  formatDeductionName,
  getEmployeeDeductions,
  getEmployeeName,
} from '../../modules/compensation/payroll-display-functions'
import EmployeeTable from '../../components/EmployeeTable'

export default function PayrollPreviewSection({ preview, employees, onCancel, onGenerate, onViewDetails }) {
  return (
    <>
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header">
          <h3>Step 2: Review Computed Payroll</h3>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
            <button className="btn btn-success" onClick={onGenerate}>Generate {preview.length} Payroll Records</button>
          </div>
        </div>
      </div>

      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 20 }}>
        <div className="stat-card"><div className="stat-card-label">Total Employees</div><div className="stat-card-value">{preview.length}</div></div>
        <div className="stat-card"><div className="stat-card-label">Total Gross Pay</div><div className="stat-card-value">₱{preview.reduce((sum, payroll) => sum + payroll.gross_pay, 0).toLocaleString()}</div></div>
        <div className="stat-card"><div className="stat-card-label">Total Deductions</div><div className="stat-card-value" style={{ color: 'var(--danger)' }}>₱{preview.reduce((sum, payroll) => sum + Object.values(payroll.deductions).reduce((total, amount) => total + amount, 0), 0).toLocaleString()}</div></div>
        <div className="stat-card"><div className="stat-card-label">Total Net Pay</div><div className="stat-card-value" style={{ color: 'var(--success)' }}>₱{preview.reduce((sum, payroll) => sum + payroll.net_pay, 0).toLocaleString()}</div></div>
      </div>

      <div className="card">
        <EmployeeTable rows={preview.map(row => ({ ...row, employee_name: getEmployeeName(employees, row.emp_id) }))}
          label="payroll preview" dateKey="period_start" dateLabel="period start">
          {rows => (
          <table>
            <thead>
              <tr>
                <th style={{ width: '120px', fontSize: '12px' }}>Employee</th>
                <th style={{ width: '75px', fontSize: '12px' }}>Basic Pay</th>
                <th style={{ width: '75px', fontSize: '12px' }}>Allow.</th>
                <th style={{ width: '75px', fontSize: '12px', color: '#ddd6fe' }}>OT Pay</th>
                <th style={{ width: '60px', fontSize: '12px' }}>Late</th>
                <th style={{ width: '70px', fontSize: '12px' }}>U.Time</th>
                <th style={{ width: '60px', fontSize: '12px' }}>LWOP</th>
                <th style={{ width: '70px', fontSize: '12px' }}>Gov't</th>
                <th style={{ width: '60px', fontSize: '12px' }}>Tax</th>
                <th style={{ width: '75px', fontSize: '12px' }}>Emp. Ded.</th>
                <th style={{ width: '85px', fontSize: '12px' }}>Net Pay</th>
                <th style={{ width: '70px', fontSize: '12px' }}>Details</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(payroll => {
                const totalAllow = Object.values(payroll.allowances).reduce((sum, amount) => sum + amount, 0)
                const govtDed = (payroll.deductions.gsis || 0) + (payroll.deductions.sss || 0) + (payroll.deductions.philhealth || 0) + (payroll.deductions.pagibig || 0)
                const empDeductions = getEmployeeDeductions(payroll.deductions)
                const totalEmpDed = Object.values(empDeductions).reduce((sum, amount) => sum + amount, 0)
                const hasTaxDist = payroll.deductions.tax_distribution && payroll.deductions.tax_distribution > 0

                return (
                  <tr key={payroll.payroll_id} style={{ fontSize: '11px' }}>
                    <td>
                      <div style={{ fontWeight: 500, lineHeight: 1.3, fontSize: '12px' }}>{getEmployeeName(employees, payroll.emp_id)}</div>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.3 }}>{payroll.emp_id}</div>
                      {payroll.computation_details?.salary_grade && (
                        <div style={{ fontSize: 9, color: 'var(--primary)', lineHeight: 1.3 }}>
                          SG {payroll.computation_details.salary_grade}-{payroll.computation_details.salary_step}
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: '11px' }}>₱{payroll.basic_pay.toLocaleString()}</td>
                    <td style={{ color: 'var(--success)', fontSize: '11px' }}>+₱{totalAllow.toLocaleString()}</td>
                    <td style={{ color: (payroll.overtime_pay || 0) > 0 ? '#7c3aed' : 'var(--text-muted)', fontWeight: (payroll.overtime_pay || 0) > 0 ? 600 : 400, fontSize: '11px' }}>
                      {(payroll.overtime_pay || 0) > 0 ? `+₱${payroll.overtime_pay.toLocaleString()}` : '—'}
                    </td>
                    <td style={{ color: payroll.deductions.late > 0 ? 'var(--danger)' : 'var(--text-muted)', fontSize: '11px' }}>{payroll.deductions.late > 0 ? `-₱${payroll.deductions.late.toLocaleString()}` : '—'}</td>
                    <td style={{ color: payroll.deductions.undertime > 0 ? 'var(--danger)' : 'var(--text-muted)', fontSize: '11px' }}>{payroll.deductions.undertime > 0 ? `-₱${payroll.deductions.undertime.toLocaleString()}` : '—'}</td>
                    <td style={{ color: payroll.deductions.lwop > 0 ? 'var(--danger)' : 'var(--text-muted)', fontSize: '11px' }}>{payroll.deductions.lwop > 0 ? `-₱${payroll.deductions.lwop.toLocaleString()}` : '—'}</td>
                    <td style={{ color: 'var(--warning)', fontSize: '11px' }}>-₱{govtDed.toLocaleString()}</td>
                    <td style={{ color: 'var(--warning)', fontSize: '11px' }}>-₱{payroll.deductions.tax.toLocaleString()}</td>
                    <td style={{ color: totalEmpDed > 0 || hasTaxDist ? 'var(--danger)' : 'var(--text-muted)', fontSize: '11px' }}>
                      {totalEmpDed > 0 || hasTaxDist ? (
                        <div style={{ position: 'relative', display: 'inline-block' }}>
                          <span title={
                            Object.keys(empDeductions).map(key =>
                              `${formatDeductionName(key)}: ₱${empDeductions[key].toLocaleString()}`
                            ).concat(hasTaxDist ? [`Tax Distribution: ₱${payroll.deductions.tax_distribution.toLocaleString()}`] : []).join('\n')
                          }>
                            -₱{(totalEmpDed + (hasTaxDist ? payroll.deductions.tax_distribution : 0)).toLocaleString()}
                            {(Object.keys(empDeductions).length > 0 || hasTaxDist) && <span style={{ fontSize: 9, marginLeft: 2 }}>ⓘ</span>}
                          </span>
                        </div>
                      ) : '—'}
                    </td>
                    <td style={{ fontWeight: 700, color: 'var(--primary)', fontSize: '12px' }}>₱{payroll.net_pay.toLocaleString()}</td>
                    <td>
                      <button className="btn btn-secondary btn-sm" onClick={() => onViewDetails(payroll, getEmployeeName(employees, payroll.emp_id))} style={{ fontSize: '10px', padding: '3px 6px' }}>View</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr style={{ background: 'var(--surface2)', fontWeight: 700, fontSize: '11px' }}>
                <td style={{ fontSize: '12px' }}>TOTAL (entire batch)</td>
                <td>₱{preview.reduce((sum, payroll) => sum + payroll.basic_pay, 0).toLocaleString()}</td>
                <td style={{ color: 'var(--success)' }}>+₱{preview.reduce((sum, payroll) => sum + Object.values(payroll.allowances).reduce((total, amount) => total + amount, 0), 0).toLocaleString()}</td>
                <td style={{ color: '#7c3aed' }}>+₱{preview.reduce((sum, payroll) => sum + (payroll.holiday_pay || 0), 0).toLocaleString()}</td>
                <td style={{ color: 'var(--danger)' }}>-₱{preview.reduce((sum, payroll) => sum + (payroll.deductions.late || 0), 0).toLocaleString()}</td>
                <td style={{ color: 'var(--danger)' }}>-₱{preview.reduce((sum, payroll) => sum + (payroll.deductions.undertime || 0), 0).toLocaleString()}</td>
                <td style={{ color: 'var(--danger)' }}>-₱{preview.reduce((sum, payroll) => sum + (payroll.deductions.lwop || 0), 0).toLocaleString()}</td>
                <td style={{ color: 'var(--warning)' }}>-₱{preview.reduce((sum, payroll) => sum + (payroll.deductions.gsis || 0) + (payroll.deductions.sss || 0) + (payroll.deductions.philhealth || 0) + (payroll.deductions.pagibig || 0), 0).toLocaleString()}</td>
                <td style={{ color: 'var(--warning)' }}>-₱{preview.reduce((sum, payroll) => sum + (payroll.deductions.tax || 0), 0).toLocaleString()}</td>
                <td style={{ color: 'var(--danger)' }}>-₱{preview.reduce((sum, payroll) => {
                  const empDed = getEmployeeDeductions(payroll.deductions)
                  const totalEmpDed = Object.values(empDed).reduce((a, b) => a + b, 0)
                  const taxDist = payroll.deductions.tax_distribution || 0
                  return sum + totalEmpDed + taxDist
                }, 0).toLocaleString()}</td>
                <td style={{ fontWeight: 700, color: 'var(--primary)', fontSize: '13px' }}>₱{preview.reduce((sum, payroll) => sum + payroll.net_pay, 0).toLocaleString()}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
          )}
        </EmployeeTable>
      </div>
    </>
  )
}
