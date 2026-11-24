import { useState } from 'react'
import { createPortal } from 'react-dom'

export default function ProcessedRequestDetails({ user, request, title, reference, fields, remarks, remarksLabel = 'Remarks', children }) {
  const [open, setOpen] = useState(false)
  const allowed = ['HR Administrator', 'Super Administrator'].includes(user?.role)
    || Boolean(user?.emp_id && user.emp_id === request.emp_id)

  if (!allowed || !['Approved', 'Rejected'].includes(request.status)) return null

  return <>
    <button type="button" className="btn btn-secondary btn-sm"
      aria-label={`View result for ${reference}`} onClick={() => setOpen(true)}>
      View result
    </button>
    {open && createPortal(<div className="modal-overlay" onClick={() => setOpen(false)}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={`${title} result`}
        onClick={event => event.stopPropagation()}>
        <div className="modal-header"><h3>{title} result</h3></div>
        <div className="modal-body">
          <div><strong>Request:</strong> {reference}</div>
          <div><strong>Employee:</strong> {request.employee_name ? `${request.employee_name} (${request.emp_id})` : request.emp_id}</div>
          {fields.map(([label, value]) => <div key={label} style={{ whiteSpace: 'pre-wrap' }}>
            <strong>{label}:</strong> {value == null || value === '' ? '—' : value}
          </div>)}
          <div><strong>Decision:</strong> {request.status}</div>
          <div><strong>Reviewed by:</strong> {request.approver_name || request.approved_by || 'Not recorded'}</div>
          <div><strong>Decision date:</strong> {request.approved_date ? String(request.approved_date).slice(0, 10) : 'Not recorded'}</div>
          <div style={{ whiteSpace: 'pre-wrap' }}><strong>{remarksLabel}:</strong> {remarks || 'None recorded'}</div>
          {children}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Close</button>
        </div>
      </div>
    </div>, document.body)}
  </>
}
