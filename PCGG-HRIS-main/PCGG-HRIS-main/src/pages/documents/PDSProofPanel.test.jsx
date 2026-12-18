// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import PDSProofPanel from './PDSProofPanel'
import EmployeeDocumentFolders from './EmployeeDocumentFolders'
import PDSForm, { EMPTY_PDS } from '../employees/PDSForm'

const { apiUpload: apiPost, apiGet } = vi.hoisted(() => ({ apiUpload: vi.fn(), apiGet: vi.fn() }))
vi.mock('../../utils/api', () => ({ apiUpload: apiPost, apiPost: vi.fn(), apiGet, apiPut: vi.fn(), apiBlob: vi.fn() }))
vi.mock('../../components/AppModals', () => ({
  useModal: () => ({ modal: null, showError: vi.fn(), showSuccess: vi.fn() }),
}))

const key = 'a'.repeat(64)
const folder = {
  slot: 3, name: 'Learning and Development (L&D) Interventions / Training Programs', document_count: 0,
  proof: {
    complete: false, supported_count: 0, required_count: 1,
    entries: [{ key, label: 'Entry 1: Data privacy', index: 0, document_count: 0 }],
  },
}
const employee = { emp_id: 'SAMPLE-1', first_name: 'Sample', last_name: 'Employee' }
const onChanged = vi.fn()
const props = { employee, slot: 3, summary: { folders: [folder] }, canUpload: true, onChanged }

beforeEach(() => {
  vi.clearAllMocks()
  apiPost.mockResolvedValue({ id: 1, subfolder_slot: 3 })
  apiGet.mockResolvedValue([])
})
afterEach(cleanup)

test('shows missing proof to the user and admin, and complete when every entry is supported', () => {
  const { rerender } = render(<PDSProofPanel {...props} />)
  expect(screen.getAllByText('Incomplete')).toHaveLength(2)
  expect(screen.getByText('0 of 1 supported')).toBeTruthy()
  rerender(<PDSProofPanel {...props} summary={{ folders: [{
    ...folder, proof: { ...folder.proof, complete: true, supported_count: 1, entries: [{ ...folder.proof.entries[0], document_count: 1 }] },
  }] }} />)
  expect(screen.getAllByText('Complete')).toHaveLength(2)
})

test('uploads a file linked to the selected saved entry and refreshes the shared status', async () => {
  render(<PDSProofPanel {...props} />)
  fireEvent.click(screen.getByRole('button', { name: /Upload proof for Entry 1/ }))
  expect(screen.getByLabelText('Supporting PDS entry *').value).toBe(key)
  fireEvent.change(screen.getByLabelText(/File \*/), {
    target: { files: [new File(['%PDF-1.7'], 'sample-proof.pdf', { type: 'application/pdf' })] },
  })
  fireEvent.submit(screen.getByRole('dialog').querySelector('form'))
  await waitFor(() => expect(apiPost).toHaveBeenCalled())
  const [url, body] = apiPost.mock.calls[0]
  expect(url).toBe('/documents/upload')
  expect(body.get('pds_entry_key')).toBe(key)
  expect(body.get('emp_id')).toBe(employee.emp_id)
  expect(body.get('subfolder')).toBe('3')
  expect(body.get('file').name).toBe('sample-proof.pdf')
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
})

test('shows upload failures and does not report completion', async () => {
  apiPost.mockRejectedValue(new Error('Upload failed'))
  render(<PDSProofPanel {...props} />)
  fireEvent.click(screen.getByRole('button', { name: /Upload proof for Entry 1/ }))
  fireEvent.change(screen.getByLabelText(/File \*/), { target: { files: [new File(['proof'], 'proof.pdf')] } })
  fireEvent.submit(screen.getByRole('dialog').querySelector('form'))
  expect(await screen.findByText('Upload failed')).toBeTruthy()
  expect(onChanged).not.toHaveBeenCalled()
})

test('blocks proof upload while editing, and reports unavailable status rather than false completeness', () => {
  const { rerender } = render(<PDSProofPanel {...props} editing />)
  expect(screen.getByText(/Save your PDS changes/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Upload proof/ })).toBeNull()
  rerender(<PDSProofPanel {...props} summary={null} />)
  expect(screen.getByRole('alert').textContent).toContain('could not be loaded')
  fireEvent.click(screen.getByText('Retry proof status'))
  expect(onChanged).toHaveBeenCalled()
})

test('documents tab exposes proof upload to the owner without HR management actions', () => {
  render(<EmployeeDocumentFolders employeeId={employee.emp_id} employeeName="Sample Employee"
    summary={{ folders: [folder] }} canManage={false} canUpload onChanged={onChanged} />)
  expect(screen.getByText(folder.name)).toBeTruthy()
  expect(screen.getByText('Incomplete')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Quick Upload' }))
  expect(screen.getByLabelText('Subfolder *').querySelector('option[value="3"]').textContent).toBe(folder.name)
  expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull()
})

test('new PDS training selections exclude Others without rewriting legacy values', () => {
  const form = { pds: { ...EMPTY_PDS, learning_development: [{ title: 'Sample training', ld_type: 'Technical' }] } }
  const { rerender } = render(<PDSForm emp={employee} form={form} editing setForm={vi.fn()} />)
  expect([...screen.getByDisplayValue('Technical').options].map(option => option.value)).toEqual([
    '', 'Managerial', 'Supervisory', 'Technical', 'Foundation',
  ])
  rerender(<PDSForm emp={employee} form={{ pds: { ...form.pds, learning_development: [{ title: 'Legacy training', ld_type: 'Others' }] } }} editing setForm={vi.fn()} />)
  const previous = screen.getByRole('option', { name: 'Others (previously saved)' })
  expect(previous.disabled).toBe(true)
})
