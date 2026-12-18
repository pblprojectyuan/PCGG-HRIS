// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import OvertimeManager from './OvertimeManager'

const mocks = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn(), apiBlob: vi.fn(), saveBlob: vi.fn(), showError: vi.fn(), role: 'HR' }))
vi.mock('../../utils/api', () => ({ apiGet: mocks.apiGet, apiPost: mocks.apiPost, apiPut: mocks.apiPut, apiBlob: mocks.apiBlob, apiUpload: (url, body) => mocks.apiPost(url, body) }))
vi.mock('../../utils/download', () => ({ saveBlob: mocks.saveBlob }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({
  user: { emp_id: 'EMP-1' }, isHR: () => mocks.role === 'HR', isSupervisor: () => false,
}) }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/AppModals', () => ({ useModal: () => ({ modal: null, showError: mocks.showError }) }))

beforeEach(() => {
  mocks.role = 'HR'
  mocks.apiGet.mockResolvedValue([
    { id: 1, overtime_id: 'OT-1', overtime_date: '2026-10-01', planned_hours: 2, status: 'Pending', can_review: true },
    { id: 2, overtime_id: 'OT-2', overtime_date: '2026-10-01', planned_hours: 2, status: 'Approved', actual_hours: null, is_paid: false },
  ])
  mocks.apiPost.mockResolvedValue({})
  mocks.apiPut.mockResolvedValue({})
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

const memo = (name = 'memo.pdf', type = 'application/pdf') => new File(['%PDF-1.4'], name, { type })
const attachMemo = (form, file = memo()) => fireEvent.change(within(form).getByLabelText('Supporting Memo *'), { target: { files: [file] } })

test('HR enters actual hours when approving', async () => {
  render(<OvertimeManager />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  fireEvent.change(screen.getByLabelText('Actual Hours *'), { target: { value: '1.5' } })
  fireEvent.click(within(screen.getByLabelText('Actual Hours *').closest('form')).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(mocks.apiPut).toHaveBeenCalledWith('/overtime/1/approve', {
    status: 'Approved', remarks: null, actual_hours: 1.5,
  }))
})

test('employees cannot record actual hours on legacy approved requests', async () => {
  mocks.role = 'Employee'
  render(<OvertimeManager />)
  await screen.findByText('OT-2')
  expect(screen.queryByRole('button', { name: 'Record' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
})

test('the employee concerned can inspect an overtime decision', async () => {
  mocks.role = 'Employee'
  mocks.apiGet.mockResolvedValue([{ id: 2, overtime_id: 'OT-2', emp_id: 'EMP-1',
    overtime_date: '2026-10-01', planned_hours: 2, actual_hours: 1.5,
    status: 'Approved', remarks: 'Approved as adjusted', approved_by: 'HR-1' }])
  render(<OvertimeManager />)
  fireEvent.click(await screen.findByRole('button', { name: 'View result for OT-2' }))
  const dialog = screen.getByRole('dialog', { name: 'Overtime request result' })
  expect(dialog.textContent).toContain('Actual hours: 1.5')
  expect(dialog.textContent).toContain('Approved as adjusted')
})

test('planned overtime uses hours and minutes selectors and submits decimal hours', async () => {
  mocks.role = 'Employee'
  render(<OvertimeManager />)
  fireEvent.click(await screen.findByRole('button', { name: '+ File Overtime Request' }))
  const form = screen.getByText('File Overtime Request').closest('.modal').querySelector('form')
  fireEvent.change(form.querySelector('input[type="date"]'), { target: { value: '2999-01-01' } })
  fireEvent.change(within(form).getByPlaceholderText('Why is overtime needed?'), { target: { value: 'Work' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Submit Request' }))
  expect(mocks.showError).toHaveBeenCalledWith('Planned hours are required — select hours and minutes.')
  expect(mocks.apiPost).not.toHaveBeenCalled()

  fireEvent.click(within(form).getByRole('button', { name: 'Planned hours' }))
  fireEvent.click(screen.getByRole('option', { name: '00' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Submit Request' }))
  expect(mocks.showError).toHaveBeenCalledWith('Planned hours must be greater than zero.')
  expect(mocks.apiPost).not.toHaveBeenCalled()

  fireEvent.click(within(form).getByRole('button', { name: 'Planned hours' }))
  fireEvent.click(screen.getByRole('option', { name: '02' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Planned minutes' }))
  fireEvent.click(screen.getByRole('option', { name: '20' }))
  attachMemo(form)
  fireEvent.click(within(form).getByRole('button', { name: 'Submit Request' }))
  await waitFor(() => expect(mocks.apiPost).toHaveBeenCalledWith('/overtime', expect.any(FormData)))
  const body = mocks.apiPost.mock.calls[0][1]
  expect(Object.fromEntries([...body.entries()].filter(([key]) => key !== 'memo'))).toMatchObject({
    emp_id: 'EMP-1', overtime_date: '2999-01-01', planned_hours: '2.33', reason: 'Work', compensation_type: 'Pay',
  })
  expect(body.get('memo').name).toBe('memo.pdf')
})

test('filing is blocked until a valid supporting memo is attached', async () => {
  mocks.role = 'Employee'
  render(<OvertimeManager />)
  fireEvent.click(await screen.findByRole('button', { name: '+ File Overtime Request' }))
  const form = screen.getByText('File Overtime Request').closest('.modal').querySelector('form')
  fireEvent.change(form.querySelector('input[type="date"]'), { target: { value: '2999-01-01' } })
  fireEvent.change(within(form).getByPlaceholderText('Why is overtime needed?'), { target: { value: 'Work' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Planned hours' }))
  fireEvent.click(screen.getByRole('option', { name: '01' }))
  fireEvent.click(within(form).getByRole('button', { name: 'Submit Request' }))
  expect(within(form).getByRole('alert').textContent).toBe('Attach the memo that supports this overtime request.')
  expect(mocks.apiPost).not.toHaveBeenCalled()

  attachMemo(form, memo('memo.exe', 'application/octet-stream'))
  expect(within(form).getByRole('alert').textContent).toBe('The memo must be a PDF, DOC, DOCX, JPG or PNG file.')
  fireEvent.click(within(form).getByRole('button', { name: 'Submit Request' }))
  expect(mocks.apiPost).not.toHaveBeenCalled()
})

const memoRows = () => mocks.apiGet.mockResolvedValue([
  { id: 7, overtime_id: 'OT-7', overtime_date: '2026-10-01', planned_hours: 1, status: 'Pending', memo: { original_name: 'memo.pdf' } },
  { id: 8, overtime_id: 'OT-8', overtime_date: '2026-10-01', planned_hours: 1, status: 'Pending', memo: null },
  { id: 9, overtime_id: 'OT-9', overtime_date: '2026-10-01', planned_hours: 1, status: 'Pending', memo: { original_name: 'scan.PNG' } },
  { id: 10, overtime_id: 'OT-10', overtime_date: '2026-10-01', planned_hours: 1, status: 'Pending', memo: { original_name: 'memo.docx' } },
])

describe('memo viewer', () => {
  beforeEach(() => {
    memoRows()
    mocks.apiBlob.mockResolvedValue(new Blob(['x']))
    URL.createObjectURL = vi.fn(() => 'blob:memo-preview')
    URL.revokeObjectURL = vi.fn()
  })

  test('a request without a memo says so', async () => {
    render(<OvertimeManager />)
    await screen.findByText('OT-8')
    expect(screen.getByText('No memo')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'View memo for OT-8' })).toBeNull()
  })

  test('a PDF memo is shown in the page, not downloaded', async () => {
    render(<OvertimeManager />)
    fireEvent.click(await screen.findByRole('button', { name: 'View memo for OT-7' }))
    const dialog = await screen.findByRole('dialog', { name: 'Memo for OT-7' })
    await waitFor(() => expect(dialog.querySelector('iframe')?.getAttribute('src')).toBe('blob:memo-preview'))
    expect(mocks.apiBlob).toHaveBeenCalledWith('/overtime/7/memo')
    expect(mocks.saveBlob).not.toHaveBeenCalled()
    expect(URL.createObjectURL.mock.calls[0][0].type).toBe('application/pdf')
  })

  test('an image memo is shown inline', async () => {
    render(<OvertimeManager />)
    fireEvent.click(await screen.findByRole('button', { name: 'View memo for OT-9' }))
    const dialog = await screen.findByRole('dialog', { name: 'Memo for OT-9' })
    await waitFor(() => expect(within(dialog).getByRole('img').getAttribute('src')).toBe('blob:memo-preview'))
    expect(URL.createObjectURL.mock.calls[0][0].type).toBe('image/png')
  })

  test('a Word memo cannot be previewed and is not fetched until downloaded', async () => {
    render(<OvertimeManager />)
    fireEvent.click(await screen.findByRole('button', { name: 'View memo for OT-10' }))
    const dialog = await screen.findByRole('dialog', { name: 'Memo for OT-10' })
    expect(dialog.textContent).toContain("can't be previewed")
    expect(mocks.apiBlob).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download' }))
    await waitFor(() => expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'memo.docx'))
  })

  test('the viewer closes with Escape and the Close button, and releases the preview', async () => {
    render(<OvertimeManager />)
    fireEvent.click(await screen.findByRole('button', { name: 'View memo for OT-7' }))
    await screen.findByRole('dialog', { name: 'Memo for OT-7' })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Memo for OT-7' })).toBeNull()
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:memo-preview'))
    fireEvent.click(screen.getByRole('button', { name: 'View memo for OT-7' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: 'Memo for OT-7' })).toBeNull()
  })

  test('a failed load shows an error with the reason', async () => {
    mocks.apiBlob.mockRejectedValue(new Error('Overtime request not found.'))
    render(<OvertimeManager />)
    fireEvent.click(await screen.findByRole('button', { name: 'View memo for OT-7' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Could not load the memo: Overtime request not found.')
  })
})
