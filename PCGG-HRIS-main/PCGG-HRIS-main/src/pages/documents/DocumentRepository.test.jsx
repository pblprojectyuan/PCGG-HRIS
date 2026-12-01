// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { apiGet } from '../../utils/api'
import DocumentRepository from './DocumentRepository'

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
const files = [
  { id: 1, title: 'Service Record', filename: 'service-record.pdf', updated_at: '2026-11-01 09:00:00' },
  { id: 2, title: 'ID Photo', filename: 'photo.png', updated_at: '2026-10-28 09:00:00' },
]

beforeEach(() => {
  apiGet.mockImplementation(path => Promise.resolve(
    path.startsWith('/documents/employees?') ? { data: employees, total: employees.length } : files
  ))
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

test('keeps full employee details available when long values are truncated', async () => {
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

test('rows expand independently and lazily list each employee\u2019s files', async () => {
  const ana = await open()
  const ben = screen.getByRole('button', { name: 'Ben Cruz' })
  expect(ana.getAttribute('aria-expanded')).toBe('false')
  expect(document.getElementById(ana.getAttribute('aria-controls'))).not.toBeNull()

  fireEvent.click(ana.closest('tr').cells[2])
  expect(ana.getAttribute('aria-expanded')).toBe('true')
  expect(await screen.findByText('Service Record')).toBeTruthy()
  expect(screen.getByText('PDF')).toBeTruthy()
  expect(screen.getByText('PNG')).toBeTruthy()
  expect(apiGet).toHaveBeenCalledWith('/documents/employee/EMP-1')

  fireEvent.click(ben)
  expect(ana.getAttribute('aria-expanded')).toBe('true')
  expect(ben.getAttribute('aria-expanded')).toBe('true')
  const benPanel = document.getElementById(ben.getAttribute('aria-controls'))
  expect(benPanel.textContent).toContain('No files yet')
  expect(apiGet).not.toHaveBeenCalledWith('/documents/employee/EMP-2')
  expect(screen.getAllByRole('link', { name: 'Open full folder' })[0].getAttribute('href'))
    .toBe('/employees/EMP-1?tab=documents')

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

test('failed file loads explain the retry path and retry after reopening', async () => {
  apiGet.mockImplementation(path => path.startsWith('/documents/employees?')
    ? Promise.resolve({ data: employees, total: employees.length })
    : Promise.reject(new Error('offline')))
  const ana = await open()
  fireEvent.click(ana)
  expect((await screen.findByRole('alert')).textContent).toContain('Close and reopen')
  apiGet.mockImplementation(path => Promise.resolve(path.startsWith('/documents/employees?') ? { data: employees, total: 2 } : files))
  fireEvent.click(ana)
  fireEvent.click(ana)
  expect(await screen.findByText('Service Record')).toBeTruthy()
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
