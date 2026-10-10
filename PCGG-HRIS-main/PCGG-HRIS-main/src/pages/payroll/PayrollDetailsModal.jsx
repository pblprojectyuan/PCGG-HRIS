// Payroll Details Modal Component
export default function PayrollDetailsModal({ payroll, empName, onClose, formatDeductionName, getEmployeeDeductions }) {
  const details = payroll.computation_details
  const empDeductions = getEmployeeDeductions(payroll.deductions)
  const hasTaxDist = payroll.deductions.tax_distribution && payroll.deductions.tax_distribution > 0

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 600 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Payroll Computation Details</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          {/* Employee Info */}
          <div style={{ background: 'var(--surface2)', padding: 16, borderRadius: 8, marginBottom: 16 }}>
            <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 8 }}>{empName}</div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{payroll.emp_id}</div>
            {details.salary_grade && (
              <div style={{ fontSize: 13, color: 'var(--primary)', marginTop: 4 }}>
                Salary Grade: SG {details.salary_grade} - Step {details.salary_step}
              </div>
            )}
            {details.employment_type && (
              <div style={{ marginTop: 6 }}>
                <span style={{
                  fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 4,
                  background: details.employment_type === 'Casual' ? '#fef3c7' : '#dbeafe',
                  color:      details.employment_type === 'Casual' ? '#92400e' : '#1d4ed8'
                }}>
                  {details.employment_type}
                </span>
                {details.employment_type === 'Casual' && details.daily_rate && (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 8 }}>
                    Daily Rate: ₱{details.daily_rate.toLocaleString()} × {details.days_present} days present
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Attendance Summary */}
          <div style={{ marginBottom: 20 }}>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Attendance Summary</h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12 }}>
              <div style={{ padding: 12, background: 'var(--success-bg)', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: 'var(--success)', fontWeight: 600 }}>Working Days Present</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--success)' }}>{details.working_days_present}</div>
              </div>
              <div style={{ padding: 12, background: 'var(--danger-bg)', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 600 }}>Absent Days</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--danger)' }}>{details.absent_days}</div>
              </div>
              <div style={{ padding: 12, background: 'var(--warning-bg)', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: 'var(--warning)', fontWeight: 600 }}>Total Late</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--warning)' }}>{details.total_late_minutes} min</div>
              </div>
              <div style={{ padding: 12, background: 'var(--warning-bg)', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: 'var(--warning)', fontWeight: 600 }}>Total Undertime</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--warning)' }}>{details.total_undertime_minutes} min</div>
              </div>
              <div style={{ padding: 12, background: 'var(--danger-bg)', borderRadius: 6, gridColumn: 'span 2' }}>
                <div style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 600 }}>LWOP Days</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--danger)' }}>{details.lwop_days}</div>
              </div>
            </div>
          </div>

          {/* Shift Information */}
          <div style={{ marginBottom: 20 }}>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Shift Schedule</h4>
            <div style={{ padding: 12, background: 'var(--primary-bg)', borderRadius: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 600, color: 'var(--primary)' }}>
                  {details.shift_name || 'Standard Shift'}
                </span>
                {details.shift_type === 'FLEXI' && (
                  <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 6px', borderRadius: 4, background: '#dbeafe', color: '#1d4ed8' }}>
                    FLEXI
                  </span>
                )}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
                {details.shift_type === 'FLEXI'
                  ? `Window: ${details.flexi_window_start || '07:00'} – ${details.shift_time_in} (cutoff) · ${details.required_hours}h required`
                  : `${details.shift_time_in} – ${details.shift_time_out}`
                }
              </div>
            </div>
          </div>

          {/* Holiday Info — no pay per PCGG policy */}
          {details.holiday_days_worked && details.holiday_days_worked.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Holidays (No Pay)</h4>
              <div style={{ padding: 12, background: '#fef3c7', borderRadius: 6, border: '1px solid #fde68a' }}>
                {details.holiday_days_worked.map((h, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0', borderBottom: i < details.holiday_days_worked.length - 1 ? '1px solid #fde68a' : 'none', fontSize: 13 }}>
                    <div>
                      <span style={{ fontWeight: 500 }}>{h.date}</span>
                      <span style={{ marginLeft: 8, color: '#92400e' }}>{h.holiday_name}</span>
                      <span style={{ marginLeft: 8, fontSize: 11, background: '#fde68a', color: '#92400e', borderRadius: 4, padding: '1px 6px' }}>{h.holiday_type}</span>
                    </div>
                    <span style={{ fontWeight: 600, color: '#92400e', fontSize: 11 }}>No Pay</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Overtime Pay */}
          {(details.overtime_hours > 0) && (
            <div style={{ marginBottom: 20 }}>
              <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Overtime Pay</h4>
              <div style={{ padding: 12, background: '#f5f3ff', borderRadius: 6, border: '1px solid #ede9fe', display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span>{details.overtime_hours} hour(s) × hourly rate</span>
                <span style={{ fontWeight: 700, color: '#7c3aed' }}>+₱{(details.overtime_pay || 0).toLocaleString()}</span>
              </div>
            </div>
          )}

          {/* Deductions Breakdown */}
          <div style={{ marginBottom: 20 }}>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Standard Deductions</h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>SSS:</span>
                <span style={{ fontWeight: 600 }}>₱{payroll.deductions.sss.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>PhilHealth:</span>
                <span style={{ fontWeight: 600 }}>₱{payroll.deductions.philhealth.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>Pag-IBIG:</span>
                <span style={{ fontWeight: 600 }}>₱{payroll.deductions.pagibig.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>Tax:</span>
                <span style={{ fontWeight: 600 }}>₱{payroll.deductions.tax.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>Late:</span>
                <span style={{ fontWeight: 600, color: 'var(--danger)' }}>₱{payroll.deductions.late.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>Undertime:</span>
                <span style={{ fontWeight: 600, color: 'var(--danger)' }}>₱{payroll.deductions.undertime.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)', gridColumn: 'span 2' }}>
                <span>LWOP:</span>
                <span style={{ fontWeight: 600, color: 'var(--danger)' }}>₱{payroll.deductions.lwop.toLocaleString()}</span>
              </div>
            </div>
          </div>

          {/* Employee Deductions */}
          {(Object.keys(empDeductions).length > 0 || hasTaxDist) && (
            <div style={{ marginBottom: 20 }}>
              <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Employee Deductions</h4>
              <div style={{ fontSize: 13 }}>
                {Object.keys(empDeductions).map(key => (
                  <div key={key} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                    <span>{formatDeductionName(key)}:</span>
                    <span style={{ fontWeight: 600, color: 'var(--danger)' }}>₱{empDeductions[key].toLocaleString()}</span>
                  </div>
                ))}
                {hasTaxDist && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                    <span>Tax Distribution:</span>
                    <span style={{ fontWeight: 600, color: 'var(--danger)' }}>₱{payroll.deductions.tax_distribution.toLocaleString()}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Summary */}
          <div style={{ background: 'var(--primary-bg)', padding: 16, borderRadius: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontWeight: 600 }}>Basic Pay:</span>
              <span style={{ fontWeight: 700, fontSize: 15 }}>₱{payroll.basic_pay.toLocaleString()}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontWeight: 600 }}>Allowances:</span>
              <span style={{ fontWeight: 600, color: 'var(--success)' }}>+₱{Object.values(payroll.allowances).reduce((a, b) => a + b, 0).toLocaleString()}</span>
            </div>
            {(payroll.overtime_pay || 0) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontWeight: 600 }}>Overtime Pay:</span>
                <span style={{ fontWeight: 600, color: '#7c3aed' }}>+₱{payroll.overtime_pay.toLocaleString()}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontWeight: 600 }}>Gross Pay:</span>
              <span style={{ fontWeight: 700, fontSize: 16 }}>₱{payroll.gross_pay.toLocaleString()}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontWeight: 600 }}>Total Deductions:</span>
              <span style={{ fontWeight: 700, fontSize: 16, color: 'var(--danger)' }}>-₱{Object.values(payroll.deductions).reduce((a, b) => a + b, 0).toLocaleString()}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, borderTop: '2px solid var(--primary)' }}>
              <span style={{ fontWeight: 700, fontSize: 15 }}>Net Pay:</span>
              <span style={{ fontWeight: 700, fontSize: 20, color: 'var(--primary)' }}>₱{payroll.net_pay.toLocaleString()}</span>
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}
