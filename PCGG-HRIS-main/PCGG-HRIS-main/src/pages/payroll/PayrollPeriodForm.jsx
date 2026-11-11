export default function PayrollPeriodForm({
  periodStart,
  periodEnd,
  filters,
  plantillaOffices,
  employmentTypes,
  generating,
  onPeriodStartChange,
  onPeriodEndChange,
  onFiltersChange,
  onQuickPeriod,
  onPreview,
}) {
  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <div className="card-header"><h3>Step 1: Select Payroll Period</h3></div>
      <div className="card-body">
        <div className="alert alert-info" style={{ marginBottom: 16 }}>
          The system will automatically compute:
          <ul style={{ marginTop: 8, marginBottom: 0, paddingLeft: 20 }}>
            <li>Late and undertime deductions from biometric attendance</li>
            <li>Leave Without Pay (LWOP) from approved leave requests</li>
            <li>Government contributions (GSIS, PhilHealth, Pag-IBIG; SSS for Contract of Service)</li>
            <li>Withholding tax based on 2024 TRAIN Law</li>
            <li>Employee-specific deductions (loans, advances, etc.)</li>
            <li>Tax distributions (13th/14th month pay tax spreading)</li>
          </ul>
        </div>

        <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary btn-sm" onClick={() => onQuickPeriod('current-a')}>Current Month (1-15)</button>
          <button className="btn btn-secondary btn-sm" onClick={() => onQuickPeriod('current-b')}>Current Month (16-End)</button>
          <button className="btn btn-secondary btn-sm" onClick={() => onQuickPeriod('next-a')}>Next Month (1-15)</button>
        </div>

        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
          <div className="form-group">
            <label>Period Start Date</label>
            <input type="date" value={periodStart} onChange={e => onPeriodStartChange(e.target.value)} required />
          </div>
          <div className="form-group">
            <label>Period End Date</label>
            <input type="date" value={periodEnd} onChange={e => onPeriodEndChange(e.target.value)} min={periodStart} required />
          </div>
          <div className="form-group">
            <label>Plantilla Office (Optional)</label>
            <select value={filters.plantilla_office} onChange={e => onFiltersChange({ ...filters, plantilla_office: e.target.value })}>
              <option value="">All Plantilla Offices</option>
              {plantillaOffices.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
              <option value="none">No Plantilla Item</option>
            </select>
          </div>
          <div className="form-group">
            <label>Employee Type (Optional)</label>
            <select value={filters.employee_type} onChange={e => onFiltersChange({ ...filters, employee_type: e.target.value })}>
              <option value="">All Types</option>
              {employmentTypes.map(type => (
                <option key={type.id} value={type.name}>{type.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <button className="btn btn-primary" onClick={onPreview} disabled={!periodStart || !periodEnd || generating} style={{ width: '100%' }}>
            {generating ? 'Computing...' : 'Preview Payroll'}
          </button>
        </div>
      </div>
    </div>
  )
}
