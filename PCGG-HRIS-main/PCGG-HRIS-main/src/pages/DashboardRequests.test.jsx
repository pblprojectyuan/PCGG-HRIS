// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import DashboardRequests from './DashboardRequests'
import { apiGet } from '../utils/api'

vi.mock('../utils/api', async importOriginal => ({ ...await importOriginal(), apiGet: vi.fn() }))
const emptyData = () => ({
  pending_total: 0,
  queues: ['pass-slips', 'overtime', 'shift-changes', 'dtr-corrections', 'internal-reports', 'administrative-cases', 'licenses'].map(key => ({ key, total: 0, rows: [] })),
  incomplete_proofs: { total: 0, page: 1, per_page: 5, rows: [] },
})
const open = () => render(<MemoryRouter><DashboardRequests /></MemoryRouter>)
beforeEach(() => { vi.clearAllMocks(); apiGet.mockResolvedValue(emptyData()) })
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('shows a loading state instead of claiming there are no requests', () => {
  apiGet.mockReturnValue(new Promise(() => {}))
  open()
  expect(screen.getByRole('status').textContent).toBe('Loading requests...')
  expect(screen.queryByText('No pending requests.')).toBeNull()
})

test('renders one pending-approvals card with tabs and module links', async () => {
  open()
  expect(await screen.findByText('No employees with missing certification proof.')).toBeTruthy()
  expect(screen.getAllByText('No pending requests.')).toHaveLength(1)
  expect(screen.getAllByRole('table')).toHaveLength(2)
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['All 0', 'O.B. slips 0', 'Overtime filings 0', 'DTR corrections 0'])
  expect(screen.getByText('APPROVAL QUEUE')).toBeTruthy()
  expect(screen.queryByText('QUICK SETUP')).toBeNull()
  expect(screen.getByRole('link', { name: 'View all O.B. slips' }).getAttribute('href')).toBe('/pass-slips')
  expect(screen.queryByRole('link', { name: 'View all Administrative cases' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'View all License renewals' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'View all Shift changes' })).toBeNull()
})

test('excludes removed queues from dashboard cards, summary links and pending totals', async () => {
  const data = emptyData()
  const removed = ['internal-reports', 'administrative-cases', 'licenses']
  data.queues = data.queues.map(queue => ({
    ...queue, total: removed.includes(queue.key) ? 5 : queue.key === 'overtime' ? 2 : 0,
  }))
  data.pending_total = 17
  apiGet.mockResolvedValue(data)
  open()
  await screen.findByRole('table', { name: 'Pending approvals' })
  expect(screen.getByRole('tab', { name: 'Overtime filings 2' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'All 2' })).toBeTruthy()
  expect(document.querySelector('.dashboard-pending-total').textContent).toBe('2')
  for (const title of ['Internal reports', 'Administrative cases', 'License renewals']) {
    expect(screen.queryByText(title)).toBeNull()
    expect(screen.queryByRole('table', { name: `Pending ${title}` })).toBeNull()
  }
  for (const key of removed) expect(document.querySelector(`a[href="/${key}"]`)).toBeNull()
})

test('renders approval counts separately from PDS employees and links to the correct review module', async () => {
  const data = emptyData()
  data.pending_total = 8
  data.queues[0] = {
    key: 'pass-slips', total: 8,
    rows: [{ id: 1, emp_id: 'DEMO-1', employee_name: 'Demo Employee', department: 'Demo Office', request_date: '2026-11-02', detail: 'Demo meeting' }],
  }
  data.incomplete_proofs = {
    total: 1, page: 1, per_page: 5,
    rows: [{ emp_id: 'DEMO-2', employee_name: 'Proof Employee', detail: 'Eligibility: 1 missing' }],
  }
  apiGet.mockResolvedValue(data)
  open()
  const all = await screen.findByRole('table', { name: 'Pending approvals' })
  expect(within(all).getByText('Demo meeting')).toBeTruthy()
  expect(within(all).getByText('O.B. slip')).toBeTruthy()
  expect(within(all).getByRole('link', { name: /Review/ }).getAttribute('href')).toBe('/pass-slips')
  // Summary rows switch the card to that queue.
  fireEvent.click(screen.getByRole('button', { name: 'Show pending O.B. slips (8)' }))
  const requests = screen.getByRole('table', { name: 'Pending O.B. slips' })
  expect(screen.getByRole('tab', { name: /O.B. slips/ }).getAttribute('aria-selected')).toBe('true')
  expect(within(requests).getByText('Demo meeting')).toBeTruthy()
  fireEvent.click(screen.getByRole('tab', { name: /DTR corrections/ }))
  expect(screen.getByText('No pending DTR corrections.')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'View proof for Proof Employee' }).getAttribute('href')).toBe('/employees/DEMO-2?tab=documents')
  expect(document.querySelector('.dashboard-pending-total').textContent).toBe('8')
  expect(screen.getByText('Separate from approval requests.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull()
})

test('shows every incomplete employee inside the table instead of page buttons', async () => {
  const data = emptyData()
  data.incomplete_proofs = { total: 12, rows: Array.from({ length: 12 }, (_, i) => ({
    emp_id: `DEMO-${i}`, employee_name: `Employee ${i}`, detail: 'Eligibility: 1 missing',
  })) }
  apiGet.mockResolvedValue(data)
  open()
  const table = await screen.findByRole('table', { name: 'Employees missing PDS certification proof' })
  expect(within(table).getAllByRole('row')).toHaveLength(13)
  expect(screen.queryByTitle('Next page')).toBeNull()
  expect(apiGet).toHaveBeenLastCalledWith('/dashboard/updates?all_rows=true')
})

test('missing proof shows as short chips with the full wording kept for screen readers', async () => {
  const data = emptyData()
  data.incomplete_proofs = { total: 1, rows: [
    { emp_id: 'DEMO-1', employee_name: 'Chip Person', detail: 'Civil Service Eligibility: 1 missing; Work experience: 2 missing; Learning and Development (L&D) Interventions / Training Programs: 1 missing; Voluntary Work or Involvement in Civic / Non-Government Organizations: 3 missing' },
  ] }
  apiGet.mockResolvedValue(data)
  open()
  const table = await screen.findByRole('table', { name: 'Employees missing PDS certification proof' })
  const chips = [...table.querySelectorAll('.dashboard-proof-chip')]
  expect(chips.map(chip => chip.querySelector('[aria-hidden]').textContent)).toEqual(['Eligibility: 1', 'Work exp.: 2', 'L&D: 1', 'Voluntary: 3'])
  expect(chips[1].getAttribute('title')).toBe('Work experience: 2 missing')
  expect(within(table).getByText('Work experience: 2 missing')).toBeTruthy()
})

test('filters PDS follow-up rows by incomplete or overdue status without refetching', async () => {
  const data = emptyData()
  data.incomplete_proofs = { total: 2, overall_total: 2, overdue_total: 1, rows: [
    { emp_id: 'DEMO-1', employee_name: 'Incomplete Person', status: 'incomplete', detail: 'Eligibility: 1 missing' },
    { emp_id: 'DEMO-2', employee_name: 'Overdue Person', status: 'overdue', due_at: '2026-11-05T09:00:00.000Z', detail: 'Work experience: 2 missing' },
  ] }
  apiGet.mockResolvedValue(data)
  open()
  const table = await screen.findByRole('table', { name: 'Employees missing PDS certification proof' })
  expect(within(table).getAllByRole('row')).toHaveLength(3)
  const status = screen.getByRole('combobox', { name: 'Filter incomplete PDS employees by status' })
  fireEvent.change(status, { target: { value: 'overdue' } })
  expect(within(table).queryByText('Incomplete Person')).toBeNull()
  expect(within(table).getByText('Overdue Person')).toBeTruthy()
  expect(within(table).getByRole('img', { name: 'Overdue PDS supporting documents' })).toBeTruthy()
  fireEvent.change(status, { target: { value: 'incomplete' } })
  expect(within(table).getByText('Incomplete Person')).toBeTruthy()
  expect(within(table).queryByText('Overdue Person')).toBeNull()
  expect(apiGet).toHaveBeenCalledTimes(1)
})

test('shows request errors explicitly and retries successfully', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  apiGet.mockRejectedValueOnce(new Error('Unable to load workforce requests.'))
  open()
  expect((await screen.findByRole('alert')).textContent).toContain('Unable to load workforce requests.')
  expect(screen.queryByText('No pending requests.')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Retry requests' }))
  expect(await screen.findByText('No employees with missing certification proof.')).toBeTruthy()
  expect(apiGet).toHaveBeenCalledTimes(2)
  log.mockRestore()
})

test('filters locally as the user types, preserves overall counts and clears without refetching', async () => {
  const data = emptyData()
  data.incomplete_proofs = { total: 12, overall_total: 12, rows: [
    { emp_id: 'DEMO-1', employee_name: 'Juan Cruz', detail: 'Missing proof' },
  ] }
  apiGet.mockResolvedValue(data)
  open()
  // The search field is always visible on the dashboard (no toggle button).
  const input = await screen.findByRole('combobox', { name: 'Search incomplete PDS employees by name or ID' })
  expect(screen.queryByRole('button', { name: 'Search incomplete PDS employees' })).toBeNull()
  fireEvent.change(input, { target: { value: 'Demo & ID' } })
  expect(await screen.findByText('No incomplete employees match this name or ID.')).toBeTruthy()
  expect(screen.getByRole('link', { name: '12 employees missing PDS proof' })).toBeTruthy()
  const region = screen.getByRole('region', { name: 'Scrollable incomplete PDS employees' })
  expect(region.tabIndex).toBe(0)
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(apiGet).toHaveBeenCalledTimes(1)
  expect(input.value).toBe('')
  expect(await screen.findByText('Juan Cruz')).toBeTruthy()
})

test('updates visible data every 15 seconds without resetting search or scroll, and cleans up', async () => {
  vi.useFakeTimers()
  const data = emptyData()
  data.incomplete_proofs = { total: 1, rows: [{ emp_id: 'DEMO-1', employee_name: 'Juan Cruz', detail: 'Missing proof' }] }
  apiGet.mockResolvedValue(data)
  const { unmount } = open()
  await act(async () => {})
  expect(screen.queryByRole('button', { name: /Refresh/ })).toBeNull()
  const input = screen.getByRole('combobox', { name: /Search incomplete PDS/ })
  fireEvent.change(input, { target: { value: 'Juan' } })
  const region = screen.getByRole('region', { name: 'Scrollable incomplete PDS employees' })
  region.scrollTop = 100
  apiGet.mockResolvedValue({
    ...data, pending_total: 9,
    queues: data.queues.map(queue => queue.key === 'overtime' ? { ...queue, total: 9 } : queue),
  })
  await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
  expect(apiGet).toHaveBeenCalledTimes(2)
  expect(document.querySelector('.dashboard-pending-total').textContent).toBe('9')
  expect(screen.getByRole('combobox', { name: /Search incomplete PDS/ })).toBe(input)
  expect(input.value).toBe('Juan')
  expect(region.scrollTop).toBe(100)
  unmount()
  await vi.advanceTimersByTimeAsync(30000)
  expect(apiGet).toHaveBeenCalledTimes(2)
})

test('pauses while hidden, updates on return and does not overlap requests', async () => {
  vi.useFakeTimers()
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  let resolve
  apiGet.mockReturnValue(new Promise(done => { resolve = done }))
  open()
  await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
  expect(apiGet).toHaveBeenCalledTimes(1)
  await act(async () => resolve(emptyData()))
  visibility.mockReturnValue('hidden')
  await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
  expect(apiGet).toHaveBeenCalledTimes(1)
  apiGet.mockResolvedValue(emptyData())
  visibility.mockReturnValue('visible')
  await act(async () => document.dispatchEvent(new Event('visibilitychange')))
  expect(apiGet).toHaveBeenCalledTimes(2)
})

test('retains last loaded data on update failure and recovers automatically', async () => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  open()
  await act(async () => {})
  const table = screen.getByRole('table', { name: 'Employees missing PDS certification proof' })
  apiGet.mockRejectedValueOnce(new Error('Connection interrupted'))
  await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
  expect(screen.getByRole('alert').textContent).toContain('Showing last loaded information')
  expect(screen.getByRole('table', { name: 'Employees missing PDS certification proof' })).toBe(table)
  expect(screen.queryByRole('button', { name: 'Retry requests' })).toBeNull()
  await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
  expect(screen.queryByRole('alert')).toBeNull()
})
