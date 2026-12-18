// Pure helpers for the employee document folders UI. The server re-checks
// every rule here (type, size, content); these only give faster feedback.

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024

export const ALLOWED_EXTENSIONS = ['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png']

export const ACCEPT_ATTRIBUTE = ALLOWED_EXTENSIONS.join(',')

export const DOCUMENT_TYPE_OPTIONS = [
  'Birth Certificate', 'Marriage Certificate', 'Diploma', 'Transcript of Records',
  'PDS', 'NBI Clearance', 'Medical Certificate', 'TIN ID', 'SSS ID',
  'PhilHealth ID', 'Pag-IBIG ID', 'Contract', 'Appointment Letter',
  'NOSA', 'Promotion Document', 'Performance Evaluation', 'Training Certificate',
  'Disciplinary Action', 'Employment Contract', 'Clearance Document',
  'Certificate of Graduation', 'Government-Issued ID', 'Passport', "Driver's License",
  'UMID', 'PhilSys ID', 'GSIS ID', 'PRC ID', 'Leave Document', 'Overtime Memo', 'Other',
]

export const DEFAULT_DOCUMENT_TYPE = 'Other'

// Returns a plain-language problem with the chosen file, or '' when it is fine.
export function validateUploadFile(file) {
  if (!file) return 'Choose a file to upload.'
  const name = String(file.name || '').toLowerCase()
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.')) : ''
  if (!ALLOWED_EXTENSIONS.includes(extension)) {
    return 'This file type is not allowed. Choose a PDF, DOC, DOCX, JPG or PNG file.'
  }
  if (file.size <= 0) return 'The file is empty. Choose a file with content.'
  if (file.size > MAX_FILE_SIZE_BYTES) return 'The file is larger than 10 MB. Choose a smaller file.'
  return ''
}

export function fileExtension(filename) {
  const match = String(filename || '').match(/\.[^.]+$/)
  return match ? match[0].toLowerCase() : ''
}

export function formatFileSize(bytes) {
  return bytes ? `${(bytes / 1024).toFixed(2)} KB` : '—'
}

// API timestamps arrive as 'YYYY-MM-DD HH:MM:SS' strings.
export function formatDocumentDate(value) {
  if (!value) return '—'
  const date = new Date(String(value).replace(' ', 'T'))
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString()
}

export function formatDocumentDateTime(value) {
  if (!value) return '—'
  const date = new Date(String(value).replace(' ', 'T'))
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString()
}

export function formatComplianceDeadline(value) {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  }).format(new Date(value))
}

export function isPdsComplianceResponse(data) {
  if (!data || !['manual', 'csv_import', 'pds_xlsx_import', 'legacy'].includes(data.source) ||
    !['pending', 'overdue', 'complete'].includes(data.status) ||
    typeof data.emp_id !== 'string' || typeof data.employee_name !== 'string' ||
    ![data.started_at, data.due_at, data.server_now].every(value => typeof value === 'string' && Number.isFinite(new Date(value).getTime())) ||
    !Number.isInteger(data.missing_count) || data.missing_count < 0 ||
    !Array.isArray(data.sections) || data.sections.length !== 4) return false
  const valid = data.sections.every(section => section && [1, 2, 3, 4].includes(section.slot) &&
    typeof section.name === 'string' && Number.isInteger(section.required_count) && section.required_count > 0 &&
    Number.isInteger(section.supported_count) && section.supported_count >= 0 &&
    Array.isArray(section.missing_entries) && section.missing_entries.every(entry => typeof entry === 'string') &&
    section.supported_count + section.missing_entries.length === section.required_count)
  return valid && new Set(data.sections.map(section => section.slot)).size === 4 &&
    data.sections.reduce((sum, section) => sum + section.missing_entries.length, 0) === data.missing_count &&
    (data.status === 'complete') === (data.missing_count === 0)
}

export function employeeDisplayName(employee) {
  return [employee?.first_name, employee?.last_name].filter(Boolean).join(' ') || employee?.emp_id || ''
}

// "Position · Office", skipping whichever part is missing.
export function positionAndOffice(employee) {
  return [employee?.position, employee?.office].filter(Boolean).join(' · ') || '—'
}

export function folderLabel(folders, slot) {
  const folder = (folders || []).find(item => Number(item.slot) === Number(slot))
  return folder ? folder.name : `Subfolder ${slot}`
}

export function documentsTabLabel(summary) {
  return `Documents (${summary?.total_documents ?? 0})`
}

export function validateRename(value) {
  const trimmed = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!trimmed) return 'Enter a new name for the file.'
  if (trimmed.length > 255) return 'The name is too long. Use 255 characters or fewer.'
  return ''
}
