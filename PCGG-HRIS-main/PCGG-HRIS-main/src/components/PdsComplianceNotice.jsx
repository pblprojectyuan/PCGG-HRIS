import { Link } from 'react-router-dom'
import { usePdsCompliance } from '../context/PdsComplianceContext'
import { formatComplianceDeadline } from '../modules/compliance-records/document-rules'
import './PdsCompliance.css'

export default function PdsComplianceNotice() {
  const { status, data, error, reload } = usePdsCompliance()
  if (status === 'loading') return <p className="pds-compliance-loading" role="status">Checking PDS requirements...</p>
  if (status === 'error') return <div className="alert alert-warning" role="alert">
    <p>Your PDS requirements could not be loaded.</p>
    {error && <p>{error}</p>}
    <button type="button" className="btn btn-secondary" onClick={reload}>Retry PDS requirements</button>
  </div>
  if (!data) return null
  if (data.status === 'complete') return null
  const overdue = data.status === 'overdue'
  return <section id="pds-compliance" className={`card pds-compliance${overdue ? ' is-overdue' : ''}`}
    aria-label="PDS deadline reminder">
    <div className="card-body">
      <div className="pds-compliance-heading">
        <h2>{overdue ? 'Overdue: PDS supporting documents' : 'Action required: PDS supporting documents'}</h2>
        <span className={`badge ${overdue ? 'badge-danger' : 'badge-warning'}`}>{overdue ? 'Overdue' : '3 working days'}</span>
      </div>
      <p>{data.source === 'manual'
        ? 'Complete the necessary information in your PDS (CS Form No. 212), save it, and attach supporting documents for each repository section.'
        : 'Upload the missing supporting documents for each repository section. Review and save your PDS before uploading proof for its entries.'}</p>
      <p className="pds-compliance-deadline"><strong>{overdue ? 'Deadline passed:' : 'Due:'} {formatComplianceDeadline(data.due_at)} (Philippine time)</strong></p>
      <ul className="pds-compliance-sections">
        {data.sections.filter(section => section.missing_entries.length).map(section => <li key={section.slot}>
          <strong>{section.name}</strong>
          <span>{section.missing_entries.length} missing; {section.supported_count} of {section.required_count} supported</span>
        </li>)}
      </ul>
      <p className="pds-compliance-note">Saturday and Sunday do not count. {overdue
        ? 'You can still upload now; your account remains accessible.'
        : 'The deadline does not reset when you log in or edit your PDS.'}</p>
      <Link className="btn btn-primary" to="/my-profile?tab=pds">Open PDS and upload supporting documents</Link>
    </div>
  </section>
}
