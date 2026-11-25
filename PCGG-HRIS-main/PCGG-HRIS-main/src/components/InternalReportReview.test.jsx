// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import InternalReportReview from './InternalReportReview'
import { apiGet, apiPut } from '../utils/api'
import { publishLiveRefresh, setLiveRefreshConnected } from '../utils/live-refresh-events'

vi.mock('../utils/api', () => ({ apiGet: vi.fn(), apiPut: vi.fn() }))
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); setLiveRefreshConnected(false) })

test('opens a case for the selected employee without an HR-approval warning', async () => {
  apiGet.mockImplementation(path => Promise.resolve(path === '/employees'
    ? [{ emp_id: 'EMP-2', first_name: 'Example', last_name: 'Employee', status: 'Active' }]
    : [{ id: 1, title: 'Concern', status: 'Pending', filed_by: 'EMP-1', reporter_name: 'Reporter',
      description: 'Details', subject_emp_ids: ['EMP-2'], subject_names: ['Example Employee (EMP-2)'] }]))
  apiPut.mockResolvedValue({})
  render(<InternalReportReview />)
  fireEvent.click(await screen.findByRole('button', { name: 'Open case' }))
  await screen.findByLabelText('Case type *')
  expect(screen.queryByText(/must approve this case/)).toBeNull()
  const caseType = screen.getByLabelText('Case type *')
  expect(Array.from(caseType.options, option => option.value)).toEqual(['', 'Disciplinary', 'Non-Disciplinary'])
  expect(caseType.required).toBe(true)
  fireEvent.change(caseType, { target: { value: 'Disciplinary' } })
  fireEvent.change(screen.getByLabelText('Severity *'), { target: { value: 'Minor' } })
  fireEvent.click(screen.getByRole('button', { name: 'Open Case' }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/internal-reports/1/review', expect.objectContaining({
    action: 'Open Case', emp_id: 'EMP-2', case_type: 'Disciplinary', severity: 'Minor',
  })))
})

test('table view searches named employees and opens report details for review', async () => {
  const reports = [
    { id: 1, title: 'First report', status: 'Pending', filed_by: 'EMP-1', reporter_name: 'Reporter One',
      description: 'First details', subject_emp_ids: ['EMP-2'], subject_names: ['Named Person (EMP-2)'] },
    { id: 2, title: 'Second report', status: 'Pending', filed_by: 'EMP-1', reporter_name: 'Reporter One',
      description: 'Second details', subject_emp_ids: ['EMP-3'], subject_names: ['Other Person (EMP-3)'] },
  ]
  apiGet.mockResolvedValue(reports)
  apiPut.mockResolvedValue({})
  render(<InternalReportReview tableView />)
  await screen.findByText('First report')
  expect(screen.queryByText('First details')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Search internal reports' }))
  const search = screen.getByRole('combobox', { name: 'Search internal reports by name or ID' })
  fireEvent.change(search, { target: { value: 'Named' } })
  fireEvent.click(within(screen.getByRole('listbox')).getByText('Named Person'))
  expect(screen.getByText('First report')).toBeTruthy()
  expect(screen.queryByText('Second report')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'View report First report' }))
  const details = screen.getByRole('dialog', { name: 'Report details' })
  expect(within(details).getByText('First details')).toBeTruthy()
  fireEvent.click(within(details).getByRole('button', { name: 'Close report' }))
  fireEvent.change(screen.getByLabelText('Remarks *'), { target: { value: 'Reviewed' } })
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/internal-reports/1/review',
    expect.objectContaining({ action: 'Close', remarks: 'Reviewed' })))
})

test('a live update disables a report review that is no longer pending', async () => {
  const report = { id: 1, title: 'Concern', status: 'Pending', filed_by: 'EMP-1',
    reporter_name: 'Reporter', description: 'Details', subject_emp_ids: [], subject_names: [] }
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  setLiveRefreshConnected(true)
  apiGet.mockResolvedValue([report])
  render(<InternalReportReview tableView />)
  fireEvent.click(await screen.findByRole('button', { name: 'View report Concern' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Report details' })).getByRole('button', { name: 'Close report' }))
  apiGet.mockResolvedValue([])
  await act(async () => { publishLiveRefresh('internal-reports') })
  expect(screen.getByRole('alert').textContent).toContain('no longer available')
  expect(screen.getByRole('button', { name: 'Close' }).disabled).toBe(true)
})

test('employee loading failures are visible in report details', async () => {
  apiGet.mockImplementation(path => path === '/employees' ? Promise.reject(new Error('Unavailable')) :
    Promise.resolve([{ id: 1, title: 'Concern', status: 'Pending', filed_by: 'EMP-1',
      reporter_name: 'Reporter', description: 'Details', subject_emp_ids: [], subject_names: [] }]))
  render(<InternalReportReview tableView />)
  fireEvent.click(await screen.findByRole('button', { name: 'View report Concern' }))
  const details = screen.getByRole('dialog', { name: 'Report details' })
  fireEvent.click(within(details).getByRole('button', { name: 'Open case' }))
  expect((await within(details).findByRole('alert')).textContent).toContain('Unable to load employees: Unavailable')
})

test('processed report details show the recorded reviewer and decision', async () => {
  apiGet.mockResolvedValue([{ id: 1, title: 'Concern', status: 'Closed', filed_by: 'EMP-1',
    reporter_name: 'Reporter', description: 'Details', subject_emp_ids: [], subject_names: [],
    reviewed_by: 'HR-1', reviewed_at: '2026-01-05T12:30:00Z', review_remarks: 'Closed after review' }])
  render(<InternalReportReview />)
  fireEvent.click(await screen.findByRole('button', { name: 'View report Concern' }))
  const details = screen.getByRole('dialog', { name: 'Report details' })
  expect(details.textContent).toContain('Closed after review')
  expect(details.textContent).toContain('HR-1')
  expect(details.textContent).toContain('2026-01-05 12:30')
  expect(within(details).queryByRole('button', { name: /open case|close report/i })).toBeNull()
})
