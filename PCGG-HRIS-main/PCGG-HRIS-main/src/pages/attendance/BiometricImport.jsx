/**
 * Biometric Data Import
 *
 * Upload ZKTeco Excel export → parse → preview → import to attendance.
 * Clear Data tab removes incorrect imports before re-importing.
 */
import { useState, useRef } from 'react'
import { useAuth } from '../../context/AuthContext'
import { apiPut, apiBlob } from '../../utils/api'
import { saveBlob } from '../../utils/download'
import UploadProgress, { useUploadProgress } from '../../components/UploadProgress'
import PageGuide from '../../components/PageGuide'
import BackButton from '../../components/BackButton'
import { useModal } from '../../components/AppModals'

// ── Icons ────────────────────────────────────────────────────────────────────
const IconUpload = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/>
    <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>
  </svg>
)
const IconFile = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
    <polyline points="14 2 14 8 20 8"/>
  </svg>
)
const IconCheck = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
)
const IconX = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
)
const IconDownload = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="8 17 12 21 16 17"/><line x1="12" y1="12" x2="12" y2="21"/>
    <path d="M20.88 18.09A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>
  </svg>
)

// ── Main Component ────────────────────────────────────────────────────────────
export default function BiometricImport() {
  const { isHR } = useAuth()
  const { modal, showAlert, showError, showConfirm } = useModal()
  const fileInputRef = useRef(null)
  const upload = useUploadProgress()

  const [activeTab, setActiveTab] = useState('import')

  // Import tab state
  const [file, setFile] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState(null)
  const [backupFile, setBackupFile] = useState(null)
  const [convertingBackup, setConvertingBackup] = useState(false)

  // Clear attendance state
  const [clearMode, setClearMode] = useState('date')
  const [clearDate, setClearDate] = useState(new Date().toISOString().split('T')[0])
  const [clearMonth, setClearMonth] = useState(new Date().toISOString().slice(0, 7))
  const [clearing, setClearing] = useState(false)

  if (!isHR()) {
    return (
      <div className="page-content">
        <div className="alert alert-danger">Access Denied: Only HR Administrators can manage biometric data.</div>
      </div>
    )
  }

  // ── File handling ──────────────────────────────────────────────────────────
  const handleFileSelect = (f) => {
    if (!f) return
    const ext = f.name.toLowerCase()
    if (!ext.endsWith('.xlsx') && !ext.endsWith('.xls')) {
      showError('Only Excel files (.xlsx, .xls) are accepted.', 'Invalid File')
      return
    }
    setFile(f)
    upload.attach(f)
    setResult(null)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer.files[0]
    handleFileSelect(f)
  }

  const handleImport = async () => {
    if (!file) return
    setImporting(true)
    setResult(null)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const data = await upload.upload('/biometric-import/upload', formData)
      setResult(data)
    } catch (err) {
      showError(err.message, 'Import Failed')
    } finally {
      setImporting(false)
    }
  }

  const handleDownloadTemplate = async () => {
    try {
      const blob = await apiBlob('/biometric-import/template')
      saveBlob(blob, 'zkteco_template.xlsx')
    } catch {
      showError('Failed to download template')
      return
    }
  }

  const handleConvertBackup = async (event) => {
    event.preventDefault()
    if (!backupFile || convertingBackup) return
    setConvertingBackup(true)
    try {
      const { convertAnvizBackup } = await import('../../modules/attendance/anviz-backup')
      const workbook = await convertAnvizBackup(backupFile)
      saveBlob(workbook, 'anviz_punches.xlsx')
    } catch (err) {
      showError(err.message, 'Anviz Conversion Failed')
    } finally {
      setConvertingBackup(false)
    }
  }

  // ── Clear attendance ───────────────────────────────────────────────────────
  const handleClearAttendance = () => {
    const label = clearMode === 'date' ? `date ${clearDate}` : `month ${clearMonth}`
    showConfirm({
      title: 'Clear Attendance Data',
      message: `This will permanently delete all attendance records for ${label}. This cannot be undone.`,
      confirmLabel: 'Delete Records',
      confirmClass: 'btn-danger',
      onConfirm: async () => {
        setClearing(true)
        try {
          const param = clearMode === 'date' ? `date=${clearDate}` : `month=${clearMonth}`
          const res = await apiPut(`/attendance/bulk-archive?${param}`)
          const correctionText = res.dtr_corrections_deleted
            ? ` Also deleted ${res.dtr_corrections_deleted} linked DTR correction${res.dtr_corrections_deleted !== 1 ? 's' : ''}.`
            : ''
          showAlert(`Deleted ${res.deleted} attendance record${res.deleted !== 1 ? 's' : ''} for ${label}.${correctionText}`, 'Cleared')
        } catch (err) {
          showError(err.message, 'Error')
        } finally {
          setClearing(false)
        }
      }
    })
  }

  return (
    <>
      {modal}
      <PageGuide pageId="biometric-import" />
      <BackButton fallback="/attendance" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>Biometric Attendance Data</h2>
          <p>Import ZKTeco exports, convert Anviz backups to Excel, and manage attendance data</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <a
            href="/zkteco_sample_export.xlsx"
            download
            className="btn btn-secondary btn-sm"
            style={{ display: 'flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}
          >
            <IconDownload /> Sample Export File
          </a>
          <button className="btn btn-secondary btn-sm" onClick={handleDownloadTemplate} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <IconDownload /> Column Template
          </button>
        </div>
      </div>

      {/* Tab switcher */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 0, borderBottom: '1px solid var(--border)' }}>
          <button
            className={`btn ${activeTab === 'import' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ borderRadius: '4px 0 0 0', borderBottom: 'none' }}
            onClick={() => { setActiveTab('import'); setBackupFile(null) }}
          >
            Import from ZKTeco
          </button>
          <button
            className={`btn ${activeTab === 'anviz' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('anviz')}
          >
            Anviz to Excel
          </button>
          <button
            className={`btn ${activeTab === 'clear' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ borderRadius: '0 4px 0 0', borderBottom: 'none' }}
            onClick={() => { setActiveTab('clear'); setBackupFile(null) }}
          >
            Clear Data
          </button>
        </div>
      </div>

      {activeTab === 'anviz' && (
        <div className="card">
          <div className="card-header"><h3>Convert Anviz Backup to Excel</h3></div>
          <div className="card-body">
            <p>Choose an Anviz BAK.KQ backup to download a spreadsheet of punches. The file stays in your browser and does not change attendance records.</p>
            <form onSubmit={handleConvertBackup}>
              <div className="form-group">
                <label htmlFor="anviz-backup">Anviz backup (.kq)</label>
                <input
                  id="anviz-backup"
                  type="file"
                  accept=".kq"
                  disabled={convertingBackup}
                  onChange={event => setBackupFile(event.target.files[0] ?? null)}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={!backupFile || convertingBackup}>
                {convertingBackup ? 'Converting...' : 'Download Excel'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ── IMPORT TAB ── */}
      {activeTab === 'import' && (
        <>
          <div className="alert alert-info" style={{ marginBottom: 16 }}>
            <strong>How it works:</strong> Export the attendance report from your ZKTeco device as an Excel file,
            then upload it here. Each row is matched to an employee by the identical Biometric ID. If the row has no ID, or the ID is not in the system, it is matched by the employee's full name ("First Last" or "Last, First"). Rows that cannot be matched, or match more than one employee, are skipped and listed with the reason.
          </div>

          {/* Drop zone */}
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-header"><h3>Upload ZKTeco Export</h3></div>
            <div className="card-body">
              <div
                onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                style={{
                  border: `2px dashed ${dragOver ? 'var(--primary)' : file ? 'var(--success)' : 'var(--border)'}`,
                  borderRadius: 8,
                  padding: '32px 24px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  background: dragOver ? 'var(--primary-bg, #eff6ff)' : file ? 'var(--success-bg)' : 'var(--surface2)',
                  transition: 'all 0.15s',
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  style={{ display: 'none' }}
                  onChange={e => handleFileSelect(e.target.files[0])}
                />
                <div style={{ color: file ? 'var(--success)' : 'var(--text-muted)', marginBottom: 8 }}>
                  {file ? <IconCheck /> : <IconUpload />}
                </div>
                {file ? (
                  <>
                    <p style={{ fontWeight: 600, color: 'var(--success)', margin: '0 0 4px' }}>
                      <IconFile /> {file.name}
                    </p>
                    <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>
                      {(file.size / 1024).toFixed(1)} KB — Click to change file
                    </p>
                  </>
                ) : (
                  <>
                    <p style={{ fontWeight: 600, margin: '0 0 4px' }}>Drop your ZKTeco Excel file here</p>
                    <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>
                      or click to browse — .xlsx and .xls accepted
                    </p>
                  </>
                )}
              </div>

              <UploadProgress file={file} status={upload.status} loaded={upload.loaded} total={upload.total} />
              {file && (
                <div style={{ marginTop: 16, display: 'flex', gap: 10 }}>
                  <button
                    className="btn btn-primary"
                    onClick={handleImport}
                    disabled={importing}
                    style={{ flex: 1 }}
                  >
                    {importing ? 'Importing...' : 'Import Attendance Data'}
                  </button>
                  <button
                    className="btn btn-secondary"
                    onClick={() => { setFile(null); upload.reset(); setResult(null) }}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Result */}
          {result && (
            <div className="card">
              <div className="card-header">
                <h3>Import Result</h3>
                <span className={`badge badge-${result.summary.inserted > 0 ? 'success' : 'warning'}`}>
                  {result.summary.inserted > 0 ? 'Completed' : 'No new records'}
                </span>
              </div>
              <div className="card-body">
                {/* Summary stats */}
                <div className="responsive-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 20 }}>
                  {[
                    { label: 'Rows Parsed', value: result.summary.parsed, color: 'var(--primary)' },
                    { label: 'Inserted', value: result.summary.inserted, color: 'var(--success)' },
                    { label: 'Duplicates Skipped', value: result.summary.duplicates, color: 'var(--warning)' },
                    { label: 'Failed / Unmapped', value: result.summary.skipped + result.summary.errors, color: 'var(--danger)' },
                  ].map(s => (
                    <div key={s.label} style={{ padding: '12px 16px', background: 'var(--surface2)', borderRadius: 8, textAlign: 'center' }}>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>{s.label}</div>
                      <div style={{ fontSize: 24, fontWeight: 700, color: s.color }}>{s.value}</div>
                    </div>
                  ))}
                </div>

                {(result.summary.matched_by_biometric_id > 0 || result.summary.matched_by_name > 0) && (
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: -8, marginBottom: 16 }}>
                    Matched by Biometric ID: {result.summary.matched_by_biometric_id ?? 0} rows. Matched by name: {result.summary.matched_by_name ?? 0} rows.
                  </p>
                )}

                {/* Unmapped employees */}
                {result.summary.unmapped.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <h4 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: 'var(--danger)' }}>
                      Unmapped Employees (no matching record found)
                    </h4>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {result.summary.unmapped.map(name => (
                        <span key={name} className="badge badge-danger">{name}</span>
                      ))}
                    </div>
                    <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
                      Set the employee's Biometric ID in their profile to the device's employee number, or make sure
                      the name in the file matches the employee's full name in the HRIS. Rows are never matched by guessing.
                    </p>
                  </div>
                )}

                {/* Skipped rows */}
                {result.skipped.length > 0 && (
                  <details style={{ marginTop: 8 }}>
                    <summary style={{ cursor: 'pointer', fontSize: 13, color: 'var(--text-muted)', fontWeight: 500 }}>
                      View {result.skipped.length} skipped rows
                    </summary>
                    <div className="table-wrapper" style={{ marginTop: 8 }}>
                      <table style={{ fontSize: 12 }}>
                        <thead><tr><th>Row</th><th>Reason</th></tr></thead>
                        <tbody>
                          {result.skipped.slice(0, 50).map((s, i) => (
                            <tr key={i}><td>{s.row}</td><td style={{ color: 'var(--text-muted)' }}>{s.reason}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}
              </div>
            </div>
          )}

          {/* Column mapping guide */}
          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-header"><h3>Expected Column Layout</h3></div>
            <div className="card-body">
              <div className="table-wrapper">
                <table style={{ fontSize: 13 }}>
                  <thead>
                    <tr><th>Column</th><th>Field</th><th>Example</th><th>Required</th></tr>
                  </thead>
                  <tbody>
                    {[
                      ['A (Col 1)', 'Employee ID (device number)', '1', 'Matched to the identical Biometric ID; may be blank if the name is given'],
                      ['B (Col 2)', 'Name', 'Juan Dela Cruz', 'Full name ("First Last" or "Last, First"); may be blank if the ID is given. A first name alone works only if no other employee shares it'],
                      ['C (Col 3)', 'Date', '01/05/2026', 'Yes — DD/MM/YYYY format'],
                      ['D (Col 4)', 'Weekday', 'Friday', 'Informational only'],
                      ['E (Col 5)', 'Timetable', 'Regular Day', 'Informational only'],
                      ['F (Col 6)', 'Clock In', '08:30:00', 'Blank = Absent'],
                      ['G (Col 7)', 'Clock Out', '17:15:00', 'Blank = Absent'],
                    ].map(([col, field, ex, note]) => (
                      <tr key={col}>
                        <td><code>{col}</code></td>
                        <td style={{ fontWeight: 500 }}>{field}</td>
                        <td style={{ color: 'var(--text-muted)' }}>{ex}</td>
                        <td style={{ fontSize: 11, color: 'var(--text-muted)' }}>{note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ── CLEAR TAB ── */}
      {activeTab === 'clear' && (
        <div className="card" style={{ borderColor: 'var(--danger)' }}>
          <div className="card-header" style={{ background: '#fef2f2' }}>
            <h3 style={{ color: 'var(--danger)', margin: 0 }}>Clear Attendance Data</h3>
          </div>
          <div className="card-body">
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
              Permanently delete attendance records. Use this to remove incorrect imports before re-importing.
            </p>
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label>Delete by</label>
                <select value={clearMode} onChange={e => setClearMode(e.target.value)}>
                  <option value="date">Single Date</option>
                  <option value="month">Entire Month</option>
                </select>
              </div>
              {clearMode === 'date' ? (
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Date</label>
                  <input type="date" value={clearDate} onChange={e => setClearDate(e.target.value)} />
                </div>
              ) : (
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Month</label>
                  <input type="month" value={clearMonth} onChange={e => setClearMonth(e.target.value)} />
                </div>
              )}
              <button className="btn btn-danger" onClick={handleClearAttendance} disabled={clearing}>
                {clearing ? 'Deleting...' : 'Delete Records'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
