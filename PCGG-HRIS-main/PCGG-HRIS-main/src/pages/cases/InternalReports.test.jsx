// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import InternalReports from './InternalReports'
import { apiGet, apiPost } from '../../utils/api'
import { publishLiveRefresh, setLiveRefreshConnected } from '../../utils/live-refresh-events'

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { emp_id: 'EMP-1', role: 'Regular Employee' } }) }))
vi.mock('../../utils/api', () => ({
  apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn(), formatDate: value => value,
}))

beforeEach(() => {
  vi.clearAllMocks()
  apiGet.mockImplementation(path => Promise.resolve(path.startsWith('/internal-reports/subjects')
    ? [{ emp_id: 'HR-2', first_name: 'Sample', last_name: 'Person' },
      { emp_id: 'HR-3', first_name: 'Sample', last_name: 'Other' }] : []))
  apiPost.mockResolvedValue({ id: 1 })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); setLiveRefreshConnected(false) })

const reports = [
  { id: 1, title: 'Shared title', description: 'First description', status: 'Pending', created_at: '2026-01-01',
    filed_subject_emp_ids: ['EMP-1'], filed_subject_names: ['Named Person (EMP-1)'] },
  { id: 2, title: 'Shared title', description: 'Other details', status: 'Closed', created_at: '2026-02-01',
    filed_subject_emp_ids: ['EMP-10'], filed_subject_names: ['Other Person (EMP-10)'] },
  { id: 3, title: 'Older report', description: 'Historic details', status: 'Closed', created_at: '2025-01-01',
    filed_subject_emp_ids: null, filed_subject_names: [] },
]

test('my reports searches report details and named employees with exact suggestions', async () => {
  apiGet.mockResolvedValue(reports)
  render(<InternalReports />)
  await screen.findByRole('button', { name: 'View report Shared title #1' })
  expect(screen.getByText(/Employee search is unavailable for reports filed before/)).toBeTruthy()
  const region = screen.getByRole('region', { name: 'Scrollable my reports' })
  expect(region.tabIndex).toBe(0)
  expect(within(region).getAllByRole('row')).toHaveLength(4)
  fireEvent.click(screen.getByRole('button', { name: 'Search my reports' }))
  const search = screen.getByRole('combobox', { name: 'Search my reports by report details or employee' })

  fireEvent.change(search, { target: { value: 'Shared title' } })
  const suggestions = screen.getByRole('listbox', { name: 'Suggested reports and employees' })
  expect(within(suggestions).getAllByText('Shared title')).toHaveLength(2)
  fireEvent.click(within(suggestions).getByText('Report #1'))
  expect(within(region).getByRole('button', { name: 'View report Shared title #1' })).toBeTruthy()
  expect(within(region).queryByRole('button', { name: 'View report Shared title #2' })).toBeNull()

  fireEvent.change(search, { target: { value: 'Named Person' } })
  expect(within(region).getByRole('button', { name: 'View report Shared title #1' })).toBeTruthy()
  expect(within(region).queryByRole('button', { name: 'View report Shared title #2' })).toBeNull()
  fireEvent.change(search, { target: { value: 'EMP-1' } })
  fireEvent.click(within(screen.getByRole('listbox')).getByText('Named Person'))
  expect(within(region).getByRole('button', { name: 'View report Shared title #1' })).toBeTruthy()
  expect(within(region).queryByRole('button', { name: 'View report Shared title #2' })).toBeNull()
  fireEvent.change(search, { target: { value: 'other details' } })
  expect(within(region).getByRole('button', { name: 'View report Shared title #2' })).toBeTruthy()
  expect(within(region).queryByRole('button', { name: 'View report Shared title #1' })).toBeNull()
  fireEvent.change(search, { target: { value: 'Pending' } })
  expect(within(region).getByRole('button', { name: 'View report Shared title #1' })).toBeTruthy()
  fireEvent.change(search, { target: { value: '#2' } })
  expect(within(region).getByRole('button', { name: 'View report Shared title #2' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  fireEvent.change(screen.getByRole('combobox', { name: 'Sort my reports' }), { target: { value: 'newest' } })
  expect(within(region).getAllByRole('button')[0].getAttribute('aria-label')).toBe('View report Shared title #2')
})

test('shows loading and failures separately from an empty report list', async () => {
  let resolve
  apiGet.mockReturnValue(new Promise(done => { resolve = done }))
  render(<InternalReports />)
  expect(screen.getByText('Loading reports...')).toBeTruthy()
  await act(async () => resolve([]))
  expect(screen.getByText('No reports submitted.')).toBeTruthy()
  apiGet.mockRejectedValue(new Error('Unavailable'))
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  await act(async () => { publishLiveRefresh('internal-reports') })
  expect(screen.getByRole('alert').textContent).toContain('Unable to load your reports: Unavailable')
  expect(screen.getByText('Unable to load reports.')).toBeTruthy()
})

test('report details track live changes and show when the report becomes unavailable', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  setLiveRefreshConnected(true)
  apiGet.mockResolvedValue([reports[0]])
  render(<InternalReports />)
  fireEvent.click(await screen.findByRole('button', { name: 'View report Shared title #1' }))
  const details = screen.getByRole('dialog', { name: 'Report details' })
  expect(within(details).getByText('First description')).toBeTruthy()
  expect(within(details).getByText(/Named Person \(EMP-1\)/)).toBeTruthy()
  apiGet.mockResolvedValue([{ ...reports[0], status: 'Closed', description: 'Updated description' }])
  await act(async () => { publishLiveRefresh('internal-reports') })
  expect(within(details).getByText('Updated description')).toBeTruthy()
  expect(within(details).getByText('Closed')).toBeTruthy()
  apiGet.mockResolvedValue([])
  await act(async () => { publishLiveRefresh('internal-reports') })
  expect(within(details).getByText('This report is no longer available.')).toBeTruthy()
})

test('employee files an identified report with selected excluded employees', async () => {
  render(<InternalReports />)
  fireEvent.click(screen.getByRole('button', { name: /File report/ }))
  expect(screen.getByText(/Only selected employees are excluded/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Title *'), { target: { value: 'Concern' } })
  fireEvent.change(screen.getByLabelText('Description *'), { target: { value: 'Details' } })
  const search = screen.getByRole('combobox', { name: 'Employees named in this report (if any)' })
  fireEvent.focus(search)
  expect(screen.getByText('Enter at least two characters.')).toBeTruthy()
  fireEvent.change(search, { target: { value: 'Sample' } })
  fireEvent.mouseDown(await screen.findByRole('option', { name: /Sample Person/ }))
  expect(apiGet).toHaveBeenCalledWith('/internal-reports/subjects?search=Sample')
  fireEvent.focus(search)
  fireEvent.change(search, { target: { value: 'Sample' } })
  expect(await screen.findByRole('option', { name: /Sample Other/ })).toBeTruthy()
  expect(screen.queryByRole('option', { name: /Sample Person/ })).toBeNull()
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  fireEvent.keyDown(search, { key: 'Enter' })
  fireEvent.click(screen.getByRole('button', { name: 'Remove Sample Person' }))
  fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))
  await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/internal-reports', {
    title: 'Concern', description: 'Details', subject_emp_ids: ['HR-3'],
  }))
  expect(await screen.findByText('Your report was submitted for review.')).toBeTruthy()
  expect(screen.queryByText('Internal reports for review')).toBeNull()
})

test('ignores stale search results when a newer query completes first', async () => {
  let resolveFirst
  let resolveSecond
  apiGet.mockImplementation(path => {
    if (path.endsWith('search=Sam')) return new Promise(resolve => { resolveFirst = resolve })
    if (path.endsWith('search=Sal')) return new Promise(resolve => { resolveSecond = resolve })
    return Promise.resolve([])
  })
  render(<InternalReports />)
  fireEvent.click(screen.getByRole('button', { name: /File report/ }))
  const search = screen.getByRole('combobox', { name: 'Employees named in this report (if any)' })
  fireEvent.focus(search)
  fireEvent.change(search, { target: { value: 'Sam' } })
  await waitFor(() => expect(resolveFirst).toBeTypeOf('function'))
  fireEvent.change(search, { target: { value: 'Sal' } })
  await waitFor(() => expect(resolveSecond).toBeTypeOf('function'))
  await act(async () => resolveSecond([{ emp_id: 'E-2', first_name: 'Sal', last_name: 'Person' }]))
  expect(screen.getByRole('option', { name: /Sal Person/ })).toBeTruthy()
  await act(async () => resolveFirst([{ emp_id: 'E-1', first_name: 'Sam', last_name: 'Person' }]))
  expect(screen.getByRole('option', { name: /Sal Person/ })).toBeTruthy()
})

test('surfaces employee search failures and permits a retry', async () => {
  apiGet.mockImplementation(path => path.includes('subjects?')
    ? Promise.reject(new Error('Directory unavailable')) : Promise.resolve([]))
  render(<InternalReports />)
  fireEvent.click(screen.getByRole('button', { name: /File report/ }))
  const search = screen.getByRole('combobox', { name: 'Employees named in this report (if any)' })
  fireEvent.focus(search)
  fireEvent.change(search, { target: { value: 'Sample' } })
  expect((await screen.findByRole('alert')).textContent).toContain('Directory unavailable')
  apiGet.mockImplementation(path => Promise.resolve(path.includes('subjects?')
    ? [{ emp_id: 'HR-2', first_name: 'Sample', last_name: 'Person' }] : []))
  fireEvent.change(search, { target: { value: 'Sample P' } })
  expect(await screen.findByRole('option', { name: /Sample Person/ })).toBeTruthy()
})

test('a submission error is displayed without discarding the report', async () => {
  apiPost.mockRejectedValue(new Error('Please retry'))
  render(<InternalReports />)
  fireEvent.click(screen.getByRole('button', { name: /File report/ }))
  fireEvent.change(screen.getByLabelText('Title *'), { target: { value: 'Concern' } })
  fireEvent.change(screen.getByLabelText('Description *'), { target: { value: 'Details' } })
  fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))
  await waitFor(() => expect(screen.getAllByRole('alert')[0].textContent).toContain('Please retry'))
  expect(screen.getByLabelText('Title *').value).toBe('Concern')
})
