// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { apiBlob } from '../../utils/api'
import { saveBlob } from '../../utils/download'
import EmployeeDocumentFolders from './EmployeeDocumentFolders'

vi.mock('../../utils/api', () => ({ apiGet: vi.fn(), apiBlob: vi.fn() }))
vi.mock('../../utils/download', () => ({ saveBlob: vi.fn() }))
vi.mock('../../components/AppModals', () => ({
  useModal: () => ({ modal: null, showError: vi.fn(), showSuccess: vi.fn() }),
}))
vi.mock('../../components/Pagination', () => ({ default: () => null }))
vi.mock('../../components/Icons', () => ({ FolderIcon: () => null }))
vi.mock('./DocumentModals', () => ({
  AccessLogModal: () => null,
  ArchiveDocumentModal: () => null,
  DocumentUploadModal: () => null,
  RenameDocumentModal: () => null,
}))

afterEach(cleanup)

test('downloads the filed PDS XLSX and keeps profile navigation separate', async () => {
  const workbook = new Blob(['xlsx']);
  vi.mocked(apiBlob).mockResolvedValue(workbook)
  render(<MemoryRouter><EmployeeDocumentFolders
    employeeId="EMP-001"
    employeeName="Sample Employee"
    summary={{ folders: [], total_documents: 0 }}
    pdsRecords={[{ id: '42', source_name: 'sample.xlsx', imported_at: '2026-11-15T12:00:00Z', has_source_workbook: true }]}
    canManage={false}
  /></MemoryRouter>)

  expect(screen.getByText('Imported Personal Data Sheet')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'View PDS profile' }).getAttribute('href'))
    .toBe('/employees/EMP-001?tab=pds')
  fireEvent.click(screen.getByRole('button', { name: 'Download filed PDS XLSX 42' }))
  await waitFor(() => expect(apiBlob).toHaveBeenCalledWith('/pds-records/42/source.xlsx'))
  expect(saveBlob).toHaveBeenCalledWith(workbook, 'sample.xlsx')
})
