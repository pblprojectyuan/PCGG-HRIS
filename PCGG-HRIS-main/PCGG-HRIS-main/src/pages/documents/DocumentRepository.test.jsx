// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useParams, useSearchParams } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { apiGet } from '../../utils/api'
import DocumentRepository from './DocumentRepository'
import EmployeeDocumentFolders from './EmployeeDocumentFolders'

vi.mock('../../utils/api', () => ({ apiGet: vi.fn() }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ isHR: () => true }) }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/PdsOverduePanel', () => ({ default: () => <h3>Overdue PDS supporting documents</h3> }))
vi.mock('../../components/AppModals', () => ({ useModal: () => ({ modal: null, showSuccess: vi.fn() }) }))
vi.mock('./DocumentModals', () => ({ DocumentUploadModal: () => null }))

const employees = [
  { emp_id: 'EMP-1', first_name: 'Ana', last_name: 'Reyes', position: 'Analyst', office: 'HR', status: 'Active', document_count: 2, last_updated: '2026-11-01 09:00:00' },
  { emp_id: 'EMP-2', first_name: 'Ben', last_name: 'Cruz', position: 'Clerk', office: 'Legal', status: 'Active', document_count: 0, last_updated: null },
]
const folders = [
  { slot: 1, name: 'Civil Service Eligibility', document_count: 2, last_updated: '2026-11-01 09:00:00' },
  { slot: 2, name: 'Work Experience', document_count: 0, last_updated: null },
]

beforeEach(() => {
  apiGet.mockImplementation(path => {
    if (path.startsWith('/documents/employees?')) return Promise.resolve({ data: employees, total: employees.length })
    if (path.includes('/folders/')) return Promise.resolve({ data: [], total: 0 })
    return Promise.resolve({ folders, total_documents: 2 })
  })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const open = async () => {
  render(<MemoryRouter><DocumentRepository /></MemoryRouter>)
  return screen.findByRole('button', { name: 'Ana Reyes' })
}

test('shows the employee repository without the separate overdue panel', async () => {
  await open()
  expect(screen.queryByRole('heading', { name: 'Overdue PDS supporting documents' })).toBeNull()
  expect(screen.getByRole('heading', { name: 'Employees (2)' })).toBeTruthy()
})

test('keeps full employee details available for long values', async () => {
  const position = 'A particularly long position title for the office'
  apiGet.mockResolvedValue({
    data: [{ ...employees[0], position, office: 'HR' }],
    total: 1,
  })
  const name = await open()
  expect(name.querySelector('[title="Ana Reyes"]')).toBeTruthy()
  expect(screen.getByTitle(`${position} · HR`)).toBeTruthy()
  expect(screen.getByTitle('EMP-1')).toBeTruthy()
})

test('employee folders expand independently and load subfolders even when empty', async () => {
  const ana = await open()
  const ben = screen.getByRole('button', { name: 'Ben Cruz' })
  expect(ana.getAttribute('aria-expanded')).toBe('false')
  expect(document.getElementById(ana.getAttribute('aria-controls'))).not.toBeNull()

  fireEvent.click(ana)
  expect(ana.getAttribute('aria-expanded')).toBe('true')
  expect(await screen.findByText('Civil Service Eligibility')).toBeTruthy()
  expect(screen.getByRole('link', { name: /Work Experience/ }).getAttribute('href'))
    .toBe('/employees/EMP-1?tab=documents&folder=2')
  expect(apiGet).toHaveBeenCalledWith('/documents/employees/EMP-1/folders')

  fireEvent.click(ben)
  expect(ana.getAttribute('aria-expanded')).toBe('true')
  expect(ben.getAttribute('aria-expanded')).toBe('true')
  const benPanel = document.getElementById(ben.getAttribute('aria-controls'))
  await waitFor(() => expect(benPanel.textContent).toContain('Work Experience'))
  expect(apiGet).toHaveBeenCalledWith('/documents/employees/EMP-2/folders')

  fireEvent.click(ana)
  expect(ana.getAttribute('aria-expanded')).toBe('false')
  expect(ben.getAttribute('aria-expanded')).toBe('true')
})

test('native toggle buttons support Enter and Space without double toggling', async () => {
  const ana = await open()
  ana.focus()
  fireEvent.keyDown(ana, { key: 'Enter' })
  fireEvent.click(ana)
  expect(ana.getAttribute('aria-expanded')).toBe('true')
  fireEvent.keyUp(ana, { key: ' ' })
  fireEvent.click(ana)
  expect(ana.getAttribute('aria-expanded')).toBe('false')
  await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
})

test('failed subfolder loads explain the retry path and retry after reopening', async () => {
  apiGet.mockImplementation(path => path.startsWith('/documents/employees?')
    ? Promise.resolve({ data: employees, total: employees.length })
    : Promise.reject(new Error('offline')))
  const ana = await open()
  fireEvent.click(ana)
  expect((await screen.findByRole('alert')).textContent).toContain('Close and reopen')
  apiGet.mockImplementation(path => Promise.resolve(path.startsWith('/documents/employees?') ? { data: employees, total: 2 } : { folders }))
  fireEvent.click(ana)
  fireEvent.click(ana)
  expect(await screen.findByText('Work Experience')).toBeTruthy()
})

test('a subfolder link opens the selected folder in the employee documents tab', async () => {
  function EmployeeDocuments() {
    const { id } = useParams()
    const [params, setParams] = useSearchParams()
    return <EmployeeDocumentFolders employeeId={id} employeeName="Ana Reyes"
      summary={{ folders, total_documents: 2 }} requestedFolder={params.get('folder')}
      onFolderChange={slot => setParams({ tab: 'documents', ...(slot == null ? {} : { folder: String(slot) }) })}
      onChanged={vi.fn()} />
  }
  render(<MemoryRouter initialEntries={['/documents']}><Routes>
    <Route path="/documents" element={<DocumentRepository />} />
    <Route path="/employees/:id" element={<EmployeeDocuments />} />
  </Routes></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: 'Ana Reyes' }))
  fireEvent.click(await screen.findByRole('link', { name: /Work Experience/ }))
  expect(await screen.findByText('No documents in Work Experience yet.')).toBeTruthy()
  expect(apiGet).toHaveBeenCalledWith('/documents/employees/EMP-1/folders/2/documents?page=1&per_page=10')
  fireEvent.click(screen.getByRole('button', { name: /Back to folders/ }))
  expect(screen.getByRole('button', { name: 'Work Experience' })).toBeTruthy()
})

test('an unavailable subfolder link reports the problem and shows the folder list', () => {
  render(<MemoryRouter><EmployeeDocumentFolders employeeId="EMP-1" employeeName="Ana Reyes"
    summary={{ folders }} requestedFolder="99" onChanged={vi.fn()} /></MemoryRouter>)
  expect(screen.getByRole('alert').textContent).toContain('requested subfolder is unavailable')
  expect(screen.getByRole('button', { name: 'Work Experience' })).toBeTruthy()
})

test('loads every index page once and finds employees beyond the first page locally', async () => {
  const firstPage = Array.from({ length: 200 }, (_, index) => ({
    ...employees[0], emp_id: `INDEX-${index}`, first_name: 'Index', last_name: String(index),
  }))
  apiGet.mockImplementation(path => Promise.resolve({
    data: path.includes('page=1&') ? firstPage : [employees[1]], total: 201,
  }))
  render(<MemoryRouter><DocumentRepository /></MemoryRouter>)
  await screen.findByRole('button', { name: 'Ben Cruz' })
  expect(apiGet.mock.calls.map(([path]) => path)).toEqual([
    '/documents/employees?page=1&per_page=200',
    '/documents/employees?page=2&per_page=200',
  ])
  fireEvent.click(screen.getByRole('button', { name: 'Search document employees', exact: true }))
  fireEvent.change(screen.getByRole('combobox', { name: /Search document employees by name or ID/ }), {
    target: { value: 'Ben' },
  })
  expect(screen.getByRole('button', { name: 'Ben Cruz' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Index 0' })).toBeNull()
  expect(apiGet).toHaveBeenCalledTimes(2)
}, 15000)
