// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import ComplianceReviewRequests from './ComplianceReviewRequests'
import { apiGet, apiPut } from '../utils/api'
import { publishLiveRefresh, setLiveRefreshConnected } from '../utils/live-refresh-events'

vi.mock('../utils/api', () => ({ apiGet: vi.fn(), apiPut: vi.fn() }))
vi.mock('./AppModals', () => ({ useModal: () => ({ modal: null, showError: vi.fn() }) }))

const request = { id: 1, emp_id: 'EMP-1', employee_name: 'Sample Employee', filed_by: 'SUPER-1',
  status: 'Pending', payload: { emp_id: 'EMP-1', case_type: 'Example', description: 'Details' }, can_review: true }
beforeEach(() => {
  apiGet.mockResolvedValue([request])
  apiPut.mockResolvedValue({})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  setLiveRefreshConnected(false)
})

test('HR can review the submitted details and reject with remarks', async () => {
  const onChanged = vi.fn()
  render(<ComplianceReviewRequests endpoint="/administrative-cases" onChanged={onChanged} />)
  expect(await screen.findByText('Details')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
  const modal = screen.getByText('Reject submission').closest('.modal')
  fireEvent.change(within(modal).getByLabelText('Remarks *'), { target: { value: 'Needs correction' } })
  fireEvent.click(within(modal).getByRole('button', { name: 'Reject' }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/administrative-cases/review-requests/1',
    { status: 'Rejected', remarks: 'Needs correction' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
})

test('a live update disables stale review controls', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  setLiveRefreshConnected(true)
  render(<ComplianceReviewRequests endpoint="/licenses" onChanged={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  apiGet.mockResolvedValue([{ ...request, status: 'Approved', can_review: false }])
  await act(async () => { publishLiveRefresh('compliance-review') })
  const modal = screen.getByText('Approve submission').closest('.modal')
  expect(within(modal).getByRole('alert').textContent).toContain('no longer available')
  expect(within(modal).getByRole('button', { name: 'Approve' }).disabled).toBe(true)
})

test('case submission table supports employee search and review from details', async () => {
  const onChanged = vi.fn()
  render(<ComplianceReviewRequests tableView endpoint="/administrative-cases" onChanged={onChanged} />)
  await screen.findByText('Sample Employee')
  expect(screen.queryByText('Details')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Search case submissions' }))
  fireEvent.change(screen.getByRole('combobox', { name: 'Search case submissions by name or ID' }),
    { target: { value: 'EMP-1' } })
  fireEvent.click(screen.getByRole('button', { name: 'View submission for Sample Employee' }))
  const details = screen.getByRole('dialog', { name: 'Submission details' })
  expect(within(details).getByText('Details')).toBeTruthy()
  fireEvent.click(within(details).getByRole('button', { name: 'Approve' }))
  const modal = screen.getByText('Approve submission').closest('.modal')
  fireEvent.click(within(modal).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/administrative-cases/review-requests/1',
    { status: 'Approved', remarks: null }))
})

test('processed license submissions expose read-only decision details', async () => {
  apiGet.mockResolvedValue([{ ...request, status: 'Rejected', can_review: false,
    reviewed_by: 'HR-2', reviewed_at: '2026-01-05T12:30:00Z', review_remarks: 'Needs correction' }])
  render(<ComplianceReviewRequests endpoint="/licenses" onChanged={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'View submission for Sample Employee' }))
  const details = screen.getByRole('dialog', { name: 'Submission details' })
  expect(details.textContent).toContain('Rejected')
  expect(details.textContent).toContain('Needs correction')
  expect(details.textContent).toContain('HR-2')
  expect(details.textContent).toContain('2026-01-05 12:30')
  expect(within(details).queryByRole('button', { name: /approve|reject/i })).toBeNull()
})
