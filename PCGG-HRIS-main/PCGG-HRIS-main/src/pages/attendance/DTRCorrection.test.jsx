// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import DTRCorrection from './DTRCorrection'
import { apiBlob, apiGet, apiPost, apiPut } from '../../utils/api'
import { saveBlob } from '../../utils/download'
import { publishLiveRefresh, setLiveRefreshConnected } from '../../utils/live-refresh-events'

const state = vi.hoisted(() => ({ user: null, showError: vi.fn() }))
vi.mock('../../utils/api', () => { const apiPost = vi.fn(); return { apiGet: vi.fn(), apiPost, apiPut: vi.fn(), apiBlob: vi.fn(), apiUpload: (url, body) => apiPost(url, body) } })
vi.mock('../../utils/download', () => ({ saveBlob: vi.fn() }))
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: state.user,
    isHR: () => ['Super Administrator', 'HR Administrator'].includes(state.user.role),
    isSupervisor: () => state.user.role === 'Department Supervisor',
  }),
}))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/AppModals', () => ({ useModal: () => ({ modal: null, showError: state.showError }) }))
vi.mock('../../components/EmployeeTable', () => ({
  default: ({ rows, children }) => children(rows),
  RecordWarning: () => null,
}))

const request = {
  id: 1, correction_id: 'DTRC1', emp_id: 'EMP-1', employee_name: 'Employee',
  filed_by: 'EMP-1', filed_by_role: 'Regular Employee', correction_date: '2026-01-05',
  field_to_correct: 'time_in', current_value: '09:00', corrected_value: '08:00',
  reason: 'Forgot to punch', status: 'Pending', can_review: true,
}

beforeEach(() => {
  vi.resetAllMocks()
  apiGet.mockResolvedValue([request])
  apiPut.mockResolvedValue({})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setLiveRefreshConnected(false)
})

function pickTimePart(group, label, value) {
  fireEvent.click(within(group).getByRole('button', { name: label }))
  fireEvent.click(screen.getByRole('option', { name: value, exact: true }))
}

test('payroll can approve a revised value without changing the displayed request', async () => {
  state.user = { emp_id: 'PAY-1', role: 'Payroll Officer' }
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  const modal = screen.getByText('Approve DTR Correction').closest('.modal')
  const picker = within(modal).getByRole('group', { name: 'Approved Value' })
  pickTimePart(picker, 'Minute', '30')
  pickTimePart(picker, 'AM or PM', 'PM')
  expect(within(modal).getByText('Corrected Value:').parentElement.textContent).toContain('8:00 AM')
  expect(within(modal).getByText('8:30 PM')).toBeTruthy()
  fireEvent.click(within(modal).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/dtr-corrections/1/approve', {
    status: 'Approved', remarks: null, approved_value: '20:30',
  }))
})

test('HR cannot review a request the server has restricted', async () => {
  state.user = { emp_id: 'HR-1', role: 'HR Administrator' }
  apiGet.mockResolvedValue([{ ...request, filed_by: 'PAY-1', filed_by_role: 'Payroll Officer', can_review: false }])
  render(<DTRCorrection />)
  await screen.findByText('DTRC1')
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull()
})

test('refreshes a request without closing review and prevents reviewing an updated request', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  setLiveRefreshConnected(true)
  state.user = { emp_id: 'HR-1', role: 'HR Administrator' }
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  apiGet.mockResolvedValue([{ ...request, status: 'Approved', can_review: false }])
  await act(async () => { publishLiveRefresh('dtr') })
  const modal = screen.getByText('Approve DTR Correction').closest('.modal')
  expect(within(modal).getByRole('alert').textContent).toContain('no longer available')
  expect(within(modal).getByRole('button', { name: 'Approve' }).disabled).toBe(true)
  vi.restoreAllMocks()
})

test('reviewer can reject a request with remarks', async () => {
  state.user = { emp_id: 'HR-1', role: 'HR Administrator' }
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Reject' }))
  const modal = screen.getByText('Reject DTR Correction').closest('.modal')
  fireEvent.change(within(modal).getByPlaceholderText('Reason for rejection...'), { target: { value: 'Not supported' } })
  fireEvent.click(within(modal).getByRole('button', { name: 'Reject' }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/dtr-corrections/1/approve', {
    status: 'Rejected', remarks: 'Not supported',
  }))
})

test('super administrator can file a correction and review eligible requests', async () => {
  state.user = { emp_id: 'SUPER-1', role: 'Super Administrator' }
  render(<DTRCorrection />)
  expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '+ File DTR Correction' })).toBeTruthy()
})

test('employees see the approved revision and review remarks', async () => {
  state.user = { emp_id: 'EMP-1', role: 'Regular Employee' }
  apiGet.mockResolvedValue([{ ...request, status: 'Approved', can_review: false, approved_value: '08:30', remarks: 'Original', review_remarks: 'Adjusted' }])
  render(<DTRCorrection />)
  expect(await screen.findByText('Approved: 8:30 AM')).toBeTruthy()
  expect(screen.getByText('Remarks: Original')).toBeTruthy()
  expect(screen.getByText('Review: Adjusted')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'View result for DTRC1' }))
  const details = screen.getByRole('dialog', { name: 'DTR correction result' })
  expect(details.textContent).toContain('Approved value: 8:30 AM')
  expect(details.textContent).toContain('Decision remarks: Adjusted')
  expect(details.textContent).toContain('Request remarks: Original')
})

test.each([
  ['time_in', '13:45:00', '1:45 PM'],
  ['time_out', '18:30:00', '6:30 PM'],
])('filing %s requires a complete 12-hour time and converts midnight for the API', async (field, current, display) => {
  state.user = { emp_id: 'EMP-1', role: 'Regular Employee' }
  apiGet.mockImplementation(path => Promise.resolve(path.startsWith('/attendance?')
    ? [{ id: 5, date: '2026-01-05', time_in: '13:45:00', time_out: '18:30:00', status: 'Present' }]
    : []))
  apiPost.mockResolvedValue({ id: 1 })
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: '+ File DTR Correction' }))
  const modal = screen.getByText('File DTR Correction').closest('.modal')
  fireEvent.change(modal.querySelector('input[type="date"]'), { target: { value: '2026-01-05' } })
  expect(await within(modal).findByText(/1:45 PM/)).toBeTruthy()
  fireEvent.change(within(modal).getByRole('combobox'), { target: { value: field } })
  expect(within(modal).getByDisplayValue(display)).toBeTruthy()
  const picker = within(modal).getByRole('group', { name: 'Corrected Value' })
  fireEvent.click(within(picker).getByRole('button', { name: 'Hour' }))
  expect(within(screen.getByRole('listbox', { name: 'Hour' })).getAllByRole('option')).toHaveLength(12)
  fireEvent.click(screen.getByRole('option', { name: '12', exact: true }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Minute' }))
  expect(within(screen.getByRole('listbox', { name: 'Minute' })).getAllByRole('option')).toHaveLength(60)
  fireEvent.click(screen.getByRole('option', { name: '05', exact: true }))
  fireEvent.change(within(modal).getByPlaceholderText('Explain why this correction is needed...'), { target: { value: 'Forgot punch' } })
  fireEvent.click(within(modal).getByRole('button', { name: 'Submit Correction' }))
  expect(state.showError).toHaveBeenCalledWith('Select an hour, minute and AM/PM for the corrected time.')
  expect(apiPost).not.toHaveBeenCalled()
  pickTimePart(picker, 'AM or PM', 'AM')
  fireEvent.click(within(modal).getByRole('button', { name: 'Submit Correction' }))
  await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/dtr-corrections', expect.objectContaining({
    field_to_correct: field, corrected_value: '00:05', current_value: current,
  })))
})

test.each(['Late', 'Present', 'Absent'])('files a status correction using the %s dropdown option', async status => {
  state.user = { emp_id: 'EMP-1', role: 'Regular Employee' }
  apiGet.mockImplementation(path => Promise.resolve(path.startsWith('/attendance?')
    ? [{ id: 5, date: '2026-01-05', status: 'Late' }]
    : []))
  apiPost.mockResolvedValue({ id: 1 })
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: '+ File DTR Correction' }))
  const modal = screen.getByText('File DTR Correction').closest('.modal')
  fireEvent.change(modal.querySelector('input[type="date"]'), { target: { value: '2026-01-05' } })
  await within(modal).findByText('Attendance Record Found', { exact: false })
  fireEvent.change(within(modal).getByRole('combobox'), { target: { value: 'status' } })
  const select = within(modal).getByLabelText('Corrected Value *')
  expect(Array.from(select.options, option => option.value)).toEqual(['', 'Late', 'Present', 'Absent'])
  expect(select.required).toBe(true)
  fireEvent.change(within(modal).getByPlaceholderText('Explain why this correction is needed...'), { target: { value: 'Correction needed' } })
  fireEvent.click(within(modal).getByRole('button', { name: 'Submit Correction' }))
  expect(apiPost).not.toHaveBeenCalled()
  fireEvent.change(select, { target: { value: status } })
  fireEvent.click(within(modal).getByRole('button', { name: 'Submit Correction' }))
  await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/dtr-corrections', expect.objectContaining({
    field_to_correct: 'status', corrected_value: status, current_value: 'Late',
  })))
})

test('approval converts noon and preserves seconds if unchanged', async () => {
  state.user = { emp_id: 'PAY-1', role: 'Payroll Officer' }
  apiGet.mockResolvedValue([{ ...request, corrected_value: '00:01:45' }])
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  const modal = screen.getByText('Approve DTR Correction').closest('.modal')
  expect(within(modal).getByText('Corrected Value:').parentElement.textContent).toContain('12:01:45 AM')
  expect(within(modal).getByText(/Seconds are retained/)).toBeTruthy()
  fireEvent.click(within(modal).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/dtr-corrections/1/approve', {
    status: 'Approved', remarks: null, approved_value: '00:01:45',
  }))
})

test('approval converts 12 PM to noon', async () => {
  state.user = { emp_id: 'HR-1', role: 'HR Administrator' }
  apiGet.mockResolvedValue([{ ...request, corrected_value: '00:01' }])
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  const modal = screen.getByText('Approve DTR Correction').closest('.modal')
  const picker = within(modal).getByRole('group', { name: 'Approved Value' })
  pickTimePart(picker, 'AM or PM', 'PM')
  fireEvent.click(within(modal).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/dtr-corrections/1/approve', {
    status: 'Approved', remarks: null, approved_value: '12:01',
  }))
})

test('invalid legacy time must be replaced before approval', async () => {
  state.user = { emp_id: 'HR-1', role: 'HR Administrator' }
  apiGet.mockResolvedValue([{ ...request, corrected_value: '25:99' }])
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  const modal = screen.getByText('Approve DTR Correction').closest('.modal')
  fireEvent.click(within(modal).getByRole('button', { name: 'Approve' }))
  expect(state.showError).toHaveBeenCalledWith('Select an hour, minute and AM/PM for the approved time.')
  expect(apiPut).not.toHaveBeenCalled()
})

test('status corrections remain editable as text', async () => {
  state.user = { emp_id: 'HR-1', role: 'HR Administrator' }
  apiGet.mockResolvedValue([{ ...request, field_to_correct: 'status', current_value: 'Absent', corrected_value: 'Present' }])
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  const modal = screen.getByText('Approve DTR Correction').closest('.modal')
  fireEvent.change(within(modal).getByLabelText('Approved Value'), { target: { value: 'Late' } })
  fireEvent.click(within(modal).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/dtr-corrections/1/approve', {
    status: 'Approved', remarks: null, approved_value: 'Late',
  }))
})

test.each(['evidence.JPG', 'evidence.jpeg', 'evidence.png'])('review displays and releases an authenticated %s preview', async filename => {
  const createObjectURL = vi.fn(() => 'blob:dtr-preview')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
  const blob = new Blob(['image'], { type: 'image/jpeg' })
  apiBlob.mockResolvedValue(blob)
  apiGet.mockResolvedValue([{ ...request, supporting_document: filename }])
  state.user = { emp_id: 'HR-1', role: 'HR Administrator' }
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  const image = await screen.findByRole('img', { name: 'Supporting document for DTRC1' })
  expect(image.getAttribute('src')).toBe('blob:dtr-preview')
  expect(apiBlob).toHaveBeenCalledWith('/dtr-corrections/1/document')
  expect(createObjectURL).toHaveBeenCalledWith(blob)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:dtr-preview')
})

test('review previews and downloads an authenticated PDF', async () => {
  const createObjectURL = vi.fn(() => 'blob:dtr-pdf')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
  const blob = new Blob(['pdf'], { type: 'application/pdf' })
  apiBlob.mockResolvedValue(blob)
  apiGet.mockResolvedValue([{ ...request, supporting_document: 'evidence.pdf' }])
  state.user = { emp_id: 'PAY-1', role: 'Payroll Officer' }
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  const preview = await screen.findByTitle('Supporting document for DTRC1')
  expect(preview.getAttribute('data')).toBe('blob:dtr-pdf')
  expect(apiBlob).toHaveBeenCalledWith('/dtr-corrections/1/document')
  expect(screen.queryByRole('img')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Download supporting document' }))
  await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(blob, 'evidence.pdf'))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:dtr-pdf')
})

test.each([
  ['Approved', { emp_id: 'EMP-1', role: 'Regular Employee' }],
  ['Rejected', { emp_id: 'HR-1', role: 'HR Administrator' }],
])('%s result previews the supporting image for an authorized viewer', async (status, user) => {
  const createObjectURL = vi.fn(() => 'blob:result-image')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
  apiBlob.mockResolvedValue(new Blob(['image'], { type: 'image/png' }))
  apiGet.mockResolvedValue([{ ...request, status, can_review: false, supporting_document: 'evidence.png' }])
  state.user = user
  render(<DTRCorrection />)
  expect(apiBlob).not.toHaveBeenCalled()
  fireEvent.click(await screen.findByRole('button', { name: 'View result for DTRC1' }))
  const dialog = screen.getByRole('dialog', { name: 'DTR correction result' })
  expect((await within(dialog).findByRole('img', { name: 'Supporting document for DTRC1' })).getAttribute('src'))
    .toBe('blob:result-image')
  expect(apiBlob).toHaveBeenCalledWith('/dtr-corrections/1/document')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:result-image')
})

test('processed PDF can be viewed and downloaded in the result', async () => {
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: vi.fn(() => 'blob:result-pdf'), revokeObjectURL: vi.fn(),
  }))
  const blob = new Blob(['pdf'], { type: 'application/pdf' })
  apiBlob.mockResolvedValue(blob)
  apiGet.mockResolvedValue([{ ...request, status: 'Approved', supporting_document: 'evidence.pdf' }])
  state.user = { emp_id: 'SUPER-1', role: 'Super Administrator' }
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'View result for DTRC1' }))
  const dialog = screen.getByRole('dialog', { name: 'DTR correction result' })
  expect((await within(dialog).findByTitle('Supporting document for DTRC1')).getAttribute('data')).toBe('blob:result-pdf')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Download supporting document' }))
  await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(blob, 'evidence.pdf'))
})

test('result visibly reports preview and download errors', async () => {
  apiBlob.mockRejectedValue(new Error('File not found'))
  apiGet.mockResolvedValue([{ ...request, status: 'Rejected', supporting_document: 'evidence.png' }])
  state.user = { emp_id: 'EMP-1', role: 'Regular Employee' }
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'View result for DTRC1' }))
  const dialog = screen.getByRole('dialog', { name: 'DTR correction result' })
  expect((await within(dialog).findByRole('alert')).textContent).toContain('Could not load supporting image: File not found')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Download supporting document' }))
  await waitFor(() => expect(within(dialog).getByText('Could not download supporting document: File not found')).toBeTruthy())
})

test('a non-subject supervisor cannot open the processed result preview', async () => {
  apiGet.mockResolvedValue([{ ...request, status: 'Approved', supporting_document: 'evidence.png' }])
  state.user = { emp_id: 'OTHER', role: 'Department Supervisor' }
  render(<DTRCorrection />)
  await screen.findByText('DTRC1')
  expect(screen.queryByRole('button', { name: 'View result for DTRC1' })).toBeNull()
  expect(apiBlob).not.toHaveBeenCalled()
})

test('review surfaces image download failures', async () => {
  apiBlob.mockRejectedValue(new Error('File not found'))
  apiGet.mockResolvedValue([{ ...request, supporting_document: 'evidence.png' }])
  state.user = { emp_id: 'HR-1', role: 'HR Administrator' }
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Reject' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Could not load supporting image: File not found')
})

test('a late image response does not create an object URL after the modal closes', async () => {
  const createObjectURL = vi.fn(() => 'blob:dtr-preview')
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL: vi.fn() }))
  let resolveBlob
  apiBlob.mockReturnValue(new Promise(resolve => { resolveBlob = resolve }))
  apiGet.mockResolvedValue([{ ...request, supporting_document: 'evidence.png' }])
  state.user = { emp_id: 'HR-1', role: 'HR Administrator' }
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  resolveBlob(new Blob(['image']))
  await waitFor(() => expect(createObjectURL).not.toHaveBeenCalled())
})

test('reports an upload failure after the correction has been filed', async () => {
  state.user = { emp_id: 'EMP-1', role: 'Regular Employee' }
  apiGet.mockImplementation(path => Promise.resolve(path.startsWith('/attendance?')
    ? [{ id: 5, date: '2026-01-05', status: 'Absent' }] : []))
  apiPost.mockResolvedValueOnce({ id: 1 }).mockRejectedValueOnce(new Error('File content must match its extension.'))
  render(<DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: '+ File DTR Correction' }))
  const modal = screen.getByText('File DTR Correction').closest('.modal')
  fireEvent.change(modal.querySelector('input[type="date"]'), { target: { value: '2026-01-05' } })
  await within(modal).findByText(/Attendance Record Found/)
  fireEvent.change(within(modal).getByRole('combobox'), { target: { value: 'status' } })
  fireEvent.change(within(modal).getByLabelText('Corrected Value *'), { target: { value: 'Present' } })
  fireEvent.change(within(modal).getByPlaceholderText('Explain why this correction is needed...'), { target: { value: 'Correction' } })
  fireEvent.change(modal.querySelector('input[type="file"]'), { target: { files: [new File(['bad'], 'evidence.png')] } })
  fireEvent.click(within(modal).getByRole('button', { name: 'Submit Correction' }))
  await waitFor(() => expect(state.showError).toHaveBeenCalledWith(
    'Correction filed but file upload failed: File content must match its extension.', 'Upload Failed'
  ))
})
