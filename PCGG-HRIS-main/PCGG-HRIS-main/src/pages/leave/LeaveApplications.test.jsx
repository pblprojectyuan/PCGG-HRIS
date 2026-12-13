// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import LeaveApplications from './LeaveApplications'
import { apiGet, apiPost, apiPut } from '../../utils/api'

const auth = { user: { emp_id: 'EMP-1', role: 'Regular Employee', first_name: 'Juan', last_name: 'Cruz' } }
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({
  user: auth.user,
  isHR: () => ['Super Administrator', 'HR Administrator'].includes(auth.user.role),
  hasRole: (...roles) => roles.includes(auth.user.role),
}) }))
vi.mock('../../utils/api', () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn(), apiBlob: vi.fn() }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/RequestEmployeeSelect', () => ({ default: () => null }))
const showError = vi.fn()
const showSuccess = vi.fn()
vi.mock('../../components/AppModals', () => ({ useModal: () => ({ modal: null, showError, showSuccess }) }))

const policy = {
  types: [
    { code: 'VL', label: 'Vacation Leave', basis: 'Sec. 51', unit: 'working', credit: 'VL', rule: 'File five days ahead.',
      fields: [
        { key: 'location', label: 'Where the leave will be spent', type: 'choice', required: true,
          options: [{ value: 'within_ph', label: 'Within the Philippines' }, { value: 'abroad', label: 'Abroad' }] },
        { key: 'location_detail', label: 'Specify place', type: 'text', required: true },
      ], documents: [] },
    { code: 'PL', label: 'Paternity Leave', basis: 'R.A. No. 8187', unit: 'working', credit: null, rule: '7 days.', fields: [],
      documents: [{ kind: 'proof_of_delivery', label: "Proof of child's delivery", when: 'always' }] },
  ],
}
const summary = { year: 2027, balances: { vacation_leave: 3.5, sick_leave: 10 }, usage: [{ code: 'SPL', cap: 3, approved: 1, pending: 0 }],
  forced_leave: { required: 5, taken: 2, remaining: 3 } }
const pendingVl = {
  id: 9, leave_id: 'LV001A', emp_id: 'EMP-2', employee_name: 'Ana Reyes', leave_code: 'VL', leave_type: 'Vacation Leave',
  start_date: '2027-03-01', end_date: '2027-03-05', days: 5, status: 'Pending', date_filed: '2027-02-01',
  commutation: 'Not Requested', attachments: [], missing_documents: [], filing_flags: [], required_documents: [],
  can_review: true, can_cancel: true, can_upload: true, can_view_documents: true,
  first_name: 'Ana', last_name: 'Reyes', leave_details: { location: 'within_ph', location_detail: 'Cebu' },
}

beforeEach(() => {
  auth.user = { emp_id: 'EMP-1', role: 'Regular Employee', first_name: 'Juan', last_name: 'Cruz' }
  apiGet.mockImplementation(async path => {
    if (path === '/leave/policy') return policy
    if (path.startsWith('/leave/summary')) return summary
    if (path.startsWith('/leave')) return []
    return []
  })
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

test('shows credits and files a paternity leave with its required document', async () => {
  apiPost.mockImplementation(async (path, body) => {
    if (path === '/leave/validate') {
      return { days: 2, days_with_pay: 2, days_without_pay: 0, errors: [], flags: [], balances: summary.balances,
        documents: [{ kind: 'proof_of_delivery', label: "Proof of child's delivery", required: true }] }
    }
    if (path === '/leave') return { id: 5, leave_id: 'LV5' }
    if (path === '/leave/5/documents') return { id: 5 }
    throw new Error(`unexpected ${path} ${body}`)
  })
  render(<LeaveApplications />)
  expect(await screen.findByText('3.5')).toBeTruthy()
  expect(screen.getByText('2 / 5')).toBeTruthy()
  expect(screen.queryByRole('columnheader', { name: 'Employee' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: '+ File Leave Application' }))
  const dialog = screen.getByRole('dialog', { name: 'File leave application' })
  fireEvent.change(within(dialog).getByLabelText('6.A Type of leave *'), { target: { value: 'PL' } })
  fireEvent.change(within(dialog).getByLabelText('From *'), { target: { value: '2027-03-01' } })
  fireEvent.change(within(dialog).getByLabelText('To *'), { target: { value: '2027-03-02' } })
  const proof = await within(dialog).findByLabelText("Proof of child's delivery *")
  const submit = within(dialog).getByRole('button', { name: 'Submit Application' })
  expect(within(dialog).queryByRole('alert')).toBeNull()
  fireEvent.click(submit)
  expect((await within(dialog).findByRole('alert')).textContent).toContain("Attach: Proof of child's delivery")
  expect(apiPost).not.toHaveBeenCalledWith('/leave', expect.anything())
  const file = new File(['%PDF-1.4'], 'birth.pdf', { type: 'application/pdf' })
  fireEvent.change(proof, { target: { files: [file] } })
  await waitFor(() => expect(within(dialog).queryByRole('alert')).toBeNull())
  fireEvent.click(submit)

  await waitFor(() => expect(showSuccess).toHaveBeenCalledWith('Leave application LV5 was filed and is pending HR action.'))
  expect(apiPost).toHaveBeenCalledWith('/leave', { leave_code: 'PL', details: {}, commutation: 'Not Requested', start_date: '2027-03-01', end_date: '2027-03-02' })
  const upload = apiPost.mock.calls.find(([path]) => path === '/leave/5/documents')[1]
  expect(upload.get('kind')).toBe('proof_of_delivery')
  expect(upload.get('file').name).toBe('birth.pdf')
})

test('"required" messages wait for a submit attempt; real rule violations show immediately', async () => {
  apiPost.mockImplementation(async (path, body) => ({
    days: 0, flags: [], documents: [],
    errors: body.start_date === '2027-03-01'
      ? ['Special Privilege Leave must be filed at least one (1) week before availment unless it is an emergency.']
      : ['Where the leave will be spent is required.', 'Specify place is required.'],
  }))
  render(<LeaveApplications />)
  fireEvent.click(await screen.findByRole('button', { name: '+ File Leave Application' }))
  const dialog = screen.getByRole('dialog', { name: 'File leave application' })
  fireEvent.change(within(dialog).getByLabelText('6.A Type of leave *'), { target: { value: 'VL' } })
  await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/leave/validate', expect.anything()))
  expect(within(dialog).queryByRole('alert')).toBeNull()

  // Radio options render as full, readable choices.
  expect(within(dialog).getByRole('radio', { name: 'Within the Philippines' })).toBeTruthy()
  expect(within(dialog).getByRole('radio', { name: 'Abroad' })).toBeTruthy()
  expect(within(dialog).getByRole('radio', { name: 'Not Requested' }).checked).toBe(true)

  fireEvent.click(within(dialog).getByRole('button', { name: 'Submit Application' }))
  expect((await within(dialog).findByRole('alert')).textContent).toContain('Specify place is required.')
  expect(apiPost).not.toHaveBeenCalledWith('/leave', expect.anything())

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  fireEvent.click(screen.getByRole('button', { name: '+ File Leave Application' }))
  const fresh = screen.getByRole('dialog', { name: 'File leave application' })
  fireEvent.change(within(fresh).getByLabelText('6.A Type of leave *'), { target: { value: 'VL' } })
  fireEvent.change(within(fresh).getByLabelText('From *'), { target: { value: '2027-03-01' } })
  expect((await within(fresh).findByRole('alert')).textContent).toContain('at least one (1) week')
})

test('HR sees the 7.A certification preview and can approve with fewer paid days', async () => {
  auth.user = { emp_id: 'HR-1', role: 'HR Administrator', first_name: 'Hilda', last_name: 'Reyes' }
  apiGet.mockImplementation(async path => {
    if (path === '/leave/policy') return policy
    if (path.startsWith('/leave/summary')) return summary
    if (path.startsWith('/leave')) return [pendingVl]
    return []
  })
  apiPut.mockResolvedValue({ ...pendingVl, status: 'Approved' })
  render(<LeaveApplications />)
  expect(await screen.findByText('Ana Reyes')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Review LV001A' }))
  const dialog = screen.getByRole('dialog', { name: 'Review leave application' })
  await within(dialog).findByText('7.A Certification of leave credits (as of today)')
  expect(apiGet).toHaveBeenCalledWith('/leave/summary?emp_id=EMP-2')
  const rows = [...within(dialog).getAllByRole('row')].slice(1).map(row => row.textContent)
  expect(rows).toEqual(['Total Earned3.510', 'Less this application30', 'Balance0.510'])
  fireEvent.change(within(dialog).getByLabelText('Days with pay (0–3)'), { target: { value: '2' } })
  const split = dialog.querySelector('.leave-summary')
  expect([...split.children].map(chip => chip.textContent)).toEqual(['2 day(s) with pay', '3 day(s) without pay'])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/leave/9/review', expect.objectContaining({ decision: 'Approved', days_with_pay: 2 })))
})

test('disapproval requires and sends the 7.D reason', async () => {
  auth.user = { emp_id: 'HR-1', role: 'HR Administrator' }
  apiGet.mockImplementation(async path => {
    if (path === '/leave/policy') return policy
    if (path.startsWith('/leave/summary')) return summary
    if (path.startsWith('/leave')) return [pendingVl]
    return []
  })
  apiPut.mockResolvedValue({ ...pendingVl, status: 'Rejected' })
  render(<LeaveApplications />)
  fireEvent.click(await screen.findByRole('button', { name: 'Review LV001A' }))
  const dialog = screen.getByRole('dialog', { name: 'Review leave application' })
  fireEvent.click(within(dialog).getByLabelText('For disapproval'))
  const reason = within(dialog).getByLabelText('7.D Disapproved due to *')
  expect(reason.required).toBe(true)
  fireEvent.change(reason, { target: { value: 'Exigency of service' } })
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Disapprove' }).disabled).toBe(false))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Disapprove' }))
  await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/leave/9/review', { decision: 'Rejected', disapproval_reason: 'Exigency of service', remarks: '' }))
})

test('any application can be previewed and printed as CS Form No. 6', async () => {
  apiGet.mockImplementation(async path => {
    if (path === '/leave/policy') return policy
    if (path.startsWith('/leave/summary')) return summary
    if (path.startsWith('/leave')) return [{ ...pendingVl, emp_id: 'EMP-1', can_review: false }]
    return []
  })
  render(<LeaveApplications />)
  fireEvent.click(await screen.findByRole('button', { name: 'Print CS Form 6 for LV001A' }))
  const frame = screen.getByTitle('Leave application form preview')
  expect(frame.getAttribute('srcdoc')).toContain('APPLICATION FOR LEAVE')
  expect(frame.getAttribute('srcdoc')).toContain('Cebu')
  const print = vi.fn()
  frame.contentWindow.print = print
  fireEvent.click(screen.getByRole('button', { name: 'Print / Save as PDF' }))
  expect(print).toHaveBeenCalledTimes(1)
})
