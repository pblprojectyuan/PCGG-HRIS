import { useState } from 'react'
import { DocumentUploadModal } from './DocumentModals'

const DEFAULT_PROOF_TYPE = { 3: 'Training Certificate', 5: 'Diploma', 6: 'Government-Issued ID' }

export default function PDSProofPanel({ employee, slot, summary, editing, canUpload, onChanged }) {
  const [selectedEntry, setSelectedEntry] = useState(null)
  const folder = summary?.folders.find(item => Number(item.slot) === slot)
  const proof = folder?.proof

  if (editing) {
    return <p className="alert alert-info" style={{ marginTop: 16 }}>Save your PDS changes before uploading supporting documents. Proof status is checked against saved entries.</p>
  }
  if (!proof) {
    return (
      <div role="alert" style={{ marginTop: 16 }}>
        Supporting document status could not be loaded.
        <button type="button" className="btn btn-secondary btn-sm" onClick={onChanged} style={{ marginLeft: 8 }}>Retry proof status</button>
      </div>
    )
  }

  return (
    <div style={{ marginTop: 16 }}>
      <p style={{ marginBottom: 8 }}>
        <strong>Supporting documents </strong>
        <span className={`badge ${proof.complete ? 'badge-success' : 'badge-warning'}`}>
          {proof.complete ? 'Complete' : 'Incomplete'}
        </span>
        {' '}{proof.supported_count} of {proof.required_count} supported
      </p>
      <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
        Each entry needs its own proof. View or download uploaded files in the Documents tab.
        Upload status does not mean HR has verified the document.
      </p>
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {proof.entries.map(entry => (
          <li key={entry.key} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span style={{ flex: '1 1 240px', overflowWrap: 'anywhere' }}>{entry.label}</span>
            <span className={`badge ${entry.document_count ? 'badge-success' : 'badge-warning'}`}>
              {entry.document_count ? 'Complete' : 'Incomplete'}
            </span>
            {canUpload && (
              <button type="button" className="btn btn-secondary btn-sm"
                aria-label={`Upload proof for ${entry.label}`} onClick={() => setSelectedEntry(entry)}>
                Upload proof
              </button>
            )}
          </li>
        ))}
      </ul>
      {selectedEntry && (
        <DocumentUploadModal
          fixedEmployee={{ emp_id: employee.emp_id, name: `${employee.first_name} ${employee.last_name}` }}
          subfolders={[folder]}
          defaultSlot={slot}
          defaultType={DEFAULT_PROOF_TYPE[slot] || 'Other'}
          defaultEntryKey={selectedEntry.key}
          proofRequired
          onClose={() => setSelectedEntry(null)}
          onUploaded={async () => {
            setSelectedEntry(null)
            await onChanged()
          }}
        />
      )}
    </div>
  )
}
