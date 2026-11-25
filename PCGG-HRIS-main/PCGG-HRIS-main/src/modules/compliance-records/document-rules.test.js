import { describe, it, expect } from 'vitest'
import {
  MAX_FILE_SIZE_BYTES,
  DOCUMENT_TYPE_OPTIONS,
  DEFAULT_DOCUMENT_TYPE,
  validateUploadFile,
  formatFileSize,
  formatDocumentDate,
  employeeDisplayName,
  fileExtension,
  positionAndOffice,
  folderLabel,
  documentsTabLabel,
  validateRename,
} from './document-rules'

describe('validateUploadFile', () => {
  it('accepts allowed types within the size limit', () => {
    for (const name of ['a.pdf', 'A.PDF', 'a.doc', 'a.docx', 'a.jpg', 'a.jpeg', 'a.png']) {
      expect(validateUploadFile({ name, size: 1024 })).toBe('')
    }
    expect(validateUploadFile({ name: 'a.pdf', size: MAX_FILE_SIZE_BYTES })).toBe('')
  })

  it('explains what to do for a missing, wrong-type, empty or oversized file', () => {
    expect(validateUploadFile(null)).toMatch(/Choose a file/)
    expect(validateUploadFile({ name: 'run.exe', size: 10 })).toMatch(/PDF, DOC, DOCX, JPG or PNG/)
    expect(validateUploadFile({ name: 'noextension', size: 10 })).toMatch(/not allowed/)
    expect(validateUploadFile({ name: 'a.pdf', size: 0 })).toMatch(/empty/)
    expect(validateUploadFile({ name: 'a.pdf', size: MAX_FILE_SIZE_BYTES + 1 })).toMatch(/10 MB/)
  })
})

describe('formatting', () => {
  it('formats file sizes like the existing table', () => {
    expect(formatFileSize(830441)).toBe('810.98 KB')
    expect(formatFileSize(0)).toBe('—')
    expect(formatFileSize(null)).toBe('—')
  })

  it('formats API timestamps and tolerates bad values', () => {
    expect(formatDocumentDate('2026-05-13 18:42:52')).toBe(new Date('2026-05-13T18:42:52').toLocaleDateString())
    expect(formatDocumentDate(null)).toBe('—')
    expect(formatDocumentDate('not a date')).toBe('—')
  })

  it('builds employee labels', () => {
    expect(fileExtension('Med Cert.PDF')).toBe('.pdf')
    expect(fileExtension('noextension')).toBe('')
    expect(fileExtension(undefined)).toBe('')
    expect(employeeDisplayName({ first_name: 'Juan', last_name: 'Dela Cruz', emp_id: 'PCGG-2024-001' })).toBe('Juan Dela Cruz')
    expect(employeeDisplayName({ emp_id: 'PCGG-2024-001' })).toBe('PCGG-2024-001')
    expect(positionAndOffice({ position: 'CLERK II', office: 'Executive Offices' })).toBe('CLERK II · Executive Offices')
    expect(positionAndOffice({ position: 'CLERK II' })).toBe('CLERK II')
    expect(positionAndOffice({})).toBe('—')
  })
})

describe('folders', () => {
  const folders = [{ slot: 1, name: 'Subfolder 1' }, { slot: 2, name: 'Renamed folder' }]

  it('resolves display names from the configured folders', () => {
    expect(folderLabel(folders, 2)).toBe('Renamed folder')
    expect(folderLabel(folders, '1')).toBe('Subfolder 1')
    expect(folderLabel(folders, 9)).toBe('Subfolder 9')
    expect(folderLabel(undefined, 1)).toBe('Subfolder 1')
  })

  it('shows the total across all subfolders in the tab label', () => {
    expect(documentsTabLabel({ total_documents: 7 })).toBe('Documents (7)')
    expect(documentsTabLabel(null)).toBe('Documents (0)')
  })
})

describe('validateRename', () => {
  it('requires a non-blank name of reasonable length', () => {
    expect(validateRename('   ')).toMatch(/Enter a new name/)
    expect(validateRename(undefined)).toMatch(/Enter a new name/)
    expect(validateRename('x'.repeat(256))).toMatch(/too long/)
    expect(validateRename('Med Cert')).toBe('')
  })
})

describe('document type options', () => {
  it('include the default type', () => {
    expect(DOCUMENT_TYPE_OPTIONS).toContain(DEFAULT_DOCUMENT_TYPE)
  })
})
