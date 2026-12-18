// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import LeaveApplications from './LeaveApplications'
import { apiGet, apiPost, apiPut } from '../../utils/api'

const auth = { user: { emp_id: 'EMP-1', role: 'Regular Employee', first_name: 'Juan', last_name: 'Cruz' } }
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({
  user: auth.user,
  isHR: () => ['Super Administrator', 'HR Administrator'].includes(auth.user.role),
  hasRole: (...roles) => roles.includes(auth.user.role),
}) }))
vi.mock('../../utils/api', () => { const apiPost = vi.fn(); return { apiGet: vi.fn(), apiPost, apiPut: vi.fn(), apiBlob: vi.fn(), apiUpload: (path, body) => apiPost(path, body) } })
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

const ledgerPage = { data: [], page: 1, per_page: 10, total: 0, total_pages: 1 }

beforeEach(() => {
  auth.user = { emp_id: 'EMP-1', role: 'Regular Employee', first_name: 'Juan', last_name: 'Cruz' }
  apiGet.mockImplementation(async path => {
    if (path === '/leave/policy') return policy
    if (path.startsWith('/leave/summary')) return summary
    if (path.startsWith('/leave/ledger')) return ledgerPage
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
  // One request carries the application and its documents.
  expect(apiPost.mock.calls.filter(([path]) => path === '/leave')).toHaveLength(1)
  expect(apiPost).not.toHaveBeenCalledWith(expect.stringContaining('/documents'), expect.anything())
  const form = apiPost.mock.calls.find(([path]) => path === '/leave')[1]
  expect(form).toBeInstanceOf(FormData)
  expect(JSON.parse(form.get('payload'))).toEqual({ leave_code: 'PL', details: {}, commutation: 'Not Requested', start_date: '2027-03-01', end_date: '2027-03-02' })
  expect(form.get('proof_of_delivery').name).toBe('birth.pdf')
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

const ledgerEntries = [
  { id: 12, credit_type: 'VL', change_days: 2, balance_before: 1.5, balance_after: 3.5, reason: 'APPLICATION_CANCELLED',
    leave_id: 'LV7', leave_type: 'Vacation Leave', created_at: '2027-02-03 09:00:00' },
  { id: 11, credit_type: 'VL', change_days: -2, balance_before: 3.5, balance_after: 1.5, reason: 'APPLICATION_APPROVED',
    leave_id: 'LV7', leave_type: 'Vacation Leave', created_at: '2027-02-01 10:00:00' },
  { id: 10, credit_type: 'SL', change_days: -1, balance_before: 11, balance_after: 10, reason: 'APPLICATION_APPROVED',
    leave_id: 'LV3', leave_type: 'Sick Leave', created_at: '2027-01-15 08:00:00' },
]

test('credit history lists every change newest first with signs and the balance after', async () => {
  apiGet.mockImplementation(async path => {
    if (path === '/leave/policy') return policy
    if (path.startsWith('/leave/summary')) return summary
    if (path.startsWith('/leave/ledger')) return { data: ledgerEntries, page: 1, per_page: 10, total: 3, total_pages: 1 }
    return []
  })
  render(<LeaveApplications />)
  const table = await screen.findByRole('table', { name: /credit changes/ })
  const rows = within(table).getAllByRole('row').slice(1).map(row => within(row).getAllByRole('cell').map(cell => cell.textContent))
  expect(rows).toEqual([
    ['2027-02-03', 'LV7 · Vacation Leave', 'Vacation Leave', '+2', '3.5', 'Approved leave cancelled (credits restored)'],
    ['2027-02-01', 'LV7 · Vacation Leave', 'Vacation Leave', '\u22122', '1.5', 'Leave approved'],
    ['2027-01-15', 'LV3 · Sick Leave', 'Sick Leave', '\u22121', '10', 'Leave approved'],
  ])
  expect(apiGet).toHaveBeenCalledWith('/leave/ledger?page=1&per_page=10')
  expect(screen.getByText('Page 1 of 1 (3 changes)')).toBeTruthy()
})

test('credit history explains an empty history', async () => {
  render(<LeaveApplications />)
  expect(await screen.findByText(/No credit changes yet/)).toBeTruthy()
})

test('credit history filters by credit and pages through results', async () => {
  apiGet.mockImplementation(async path => {
    if (path === '/leave/policy') return policy
    if (path.startsWith('/leave/summary')) return summary
    if (path.startsWith('/leave/ledger')) return { data: ledgerEntries.slice(0, 1), page: path.includes('page=2') ? 2 : 1, per_page: 10, total: 14, total_pages: 2 }
    return []
  })
  render(<LeaveApplications />)
  await screen.findByText('Page 1 of 2 (14 changes)')
  expect(screen.getByRole('button', { name: 'Previous' }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  await screen.findByText('Page 2 of 2 (14 changes)')
  expect(apiGet).toHaveBeenCalledWith('/leave/ledger?page=2&per_page=10')
  expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true)

  fireEvent.change(screen.getByRole('combobox', { name: 'Credit' }), { target: { value: 'SL' } })
  await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/leave/ledger?page=1&per_page=10&credit_type=SL'))
})

test('credit history shows an error with Retry instead of failing the page', async () => {
  let fail = true
  apiGet.mockImplementation(async path => {
    if (path === '/leave/policy') return policy
    if (path.startsWith('/leave/summary')) return summary
    if (path.startsWith('/leave/ledger')) {
      if (fail) throw new Error('offline')
      return { data: ledgerEntries.slice(0, 1), page: 1, per_page: 10, total: 1, total_pages: 1 }
    }
    return []
  })
  render(<LeaveApplications />)
  expect((await screen.findByText(/The credit history could not be loaded: offline/)).textContent).toContain('offline')
  expect(screen.getByText('3.5')).toBeTruthy()
  fail = false
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await screen.findByRole('table', { name: /credit changes/ })
})

const fullSummary = {
  ...summary,
  usage: [
    { code: 'FL', label: 'Mandatory/Forced Leave', cap: 5, approved: 2, pending: 0 },
    { code: 'SPL', label: 'Special Privilege Leave', cap: 3, approved: 1, pending: 1 },
    { code: 'SOLO', label: 'Solo Parent Leave', cap: 7, approved: 0, pending: 0 },
    { code: 'VAWC', label: '10-Day VAWC Leave', cap: 10, approved: 4, pending: 0 },
  ],
  lwop: { year: 2027, days: 3.5, hris_days: 2, external_days: 1.5 },
  cto: { balance_hours: 20, balance_days: 2.5, updated_at: '2027-01-30 08:00:00', source: 'HRDD' },
}

test('shows CTO and leave without pay next to the credits', async () => {
  apiGet.mockImplementation(async path => {
    if (path === '/leave/policy') return policy
    if (path.startsWith('/leave/summary')) return fullSummary
    if (path.startsWith('/leave/ledger')) return ledgerPage
    return []
  })
  render(<LeaveApplications />)
  const cto = (await screen.findByText('CTO balance')).closest('.stat-card')
  expect(within(cto).getByText('20 hrs')).toBeTruthy()
  expect(within(cto).getByText('about 2.5 day(s) · from HRDD')).toBeTruthy()
  const lwop = screen.getByText('Leave without pay (2027)').closest('.stat-card')
  expect(within(lwop).getByText('3.5')).toBeTruthy()
  expect(within(lwop).getByText('approved days, deducted from salary')).toBeTruthy()
})

test('missing CTO and LWOP data shows dashes instead of breaking the page', async () => {
  render(<LeaveApplications />)
  const cto = (await screen.findByText('CTO balance')).closest('.stat-card')
  expect(within(cto).getByText('—')).toBeTruthy()
  expect(within(cto).getByText('No balance from HRDD yet')).toBeTruthy()
  expect(within(screen.getByText('Leave without pay (2027)').closest('.stat-card')).getByText('—')).toBeTruthy()
})

test('lists the other yearly entitlements with what is left, without repeating forced leave', async () => {
  apiGet.mockImplementation(async path => {
    if (path === '/leave/policy') return policy
    if (path.startsWith('/leave/summary')) return fullSummary
    if (path.startsWith('/leave/ledger')) return ledgerPage
    return []
  })
  render(<LeaveApplications />)
  const table = await screen.findByRole('table', { name: 'Leave entitlements with a yearly limit' })
  const rows = within(table).getAllByRole('row').slice(1).map(row => within(row).getAllByRole('cell').map(cell => cell.textContent))
  expect(rows).toEqual([
    ['Special Privilege Leave', '1', '1', '3', '1'],
    ['Solo Parent Leave', '0', '0', '7', '7'],
    ['10-Day VAWC Leave', '4', '0', '10', '6'],
  ])
})

describe('supporting documents on the filing form', () => {
  const documents = [
    { kind: 'proof_of_delivery', label: "Proof of child's delivery", required: true },
    { kind: 'marriage_contract', label: 'Marriage contract', required: true },
    { kind: 'extra_note', label: 'Notes (optional)', required: false },
  ]
  const valid = { days: 2, days_with_pay: 2, days_without_pay: 0, errors: [], flags: [], balances: summary.balances, documents }
  const pdf = name => new File(['%PDF-1.4'], name, { type: 'application/pdf' })

  async function openPaternity() {
    render(<LeaveApplications />)
    fireEvent.click(await screen.findByRole('button', { name: '+ File Leave Application' }))
    const dialog = screen.getByRole('dialog', { name: 'File leave application' })
    fireEvent.change(within(dialog).getByLabelText('6.A Type of leave *'), { target: { value: 'PL' } })
    fireEvent.change(within(dialog).getByLabelText('From *'), { target: { value: '2027-03-01' } })
    fireEvent.change(within(dialog).getByLabelText('To *'), { target: { value: '2027-03-02' } })
    await within(dialog).findByLabelText("Proof of child's delivery *")
    return dialog
  }

  beforeEach(() => {
    apiPost.mockImplementation(async path => {
      if (path === '/leave/validate') return valid
      if (path === '/leave') return { id: 5, leave_id: 'LV5' }
      throw new Error(`unexpected ${path}`)
    })
  })

  test('every required document is asked for, optional ones are labelled, and all must be attached before submitting', async () => {
    const dialog = await openPaternity()
    expect(within(dialog).getByLabelText('Marriage contract *')).toBeTruthy()
    expect(within(dialog).getByLabelText('Notes (optional) (optional)')).toBeTruthy()
    fireEvent.change(within(dialog).getByLabelText("Proof of child's delivery *"), { target: { files: [pdf('birth.pdf')] } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit Application' }))
    const alert = await within(dialog).findByRole('alert')
    expect(alert.textContent).toContain('Attach: Marriage contract')
    expect(alert.textContent).not.toContain("Proof of child's delivery")
    expect(apiPost).not.toHaveBeenCalledWith('/leave', expect.anything())
  })

  test('with every required document attached, the application and the documents go in one request', async () => {
    const dialog = await openPaternity()
    fireEvent.change(within(dialog).getByLabelText("Proof of child's delivery *"), { target: { files: [pdf('birth.pdf')] } })
    fireEvent.change(within(dialog).getByLabelText('Marriage contract *'), { target: { files: [pdf('marriage.pdf')] } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit Application' }))
    await waitFor(() => expect(showSuccess).toHaveBeenCalledWith('Leave application LV5 was filed and is pending HR action.'))
    const form = apiPost.mock.calls.find(([path]) => path === '/leave')[1]
    expect([...form.keys()].sort()).toEqual(['marriage_contract', 'payload', 'proof_of_delivery'])
  })

  test.each([
    ['wrong type', new File(['MZ'], 'virus.exe', { type: 'application/octet-stream' }), 'This file must be a PDF, JPG or PNG.'],
    ['empty file', new File([], 'empty.pdf', { type: 'application/pdf' }), 'This file is empty.'],
    ['over 10 MB', Object.defineProperty(new File(['x'], 'big.pdf', { type: 'application/pdf' }), 'size', { value: 11 * 1024 * 1024 }), 'This file is larger than 10 MB.'],
  ])('a %s is rejected next to its field and blocks submitting', async (label, file, message) => {
    const dialog = await openPaternity()
    const input = within(dialog).getByLabelText("Proof of child's delivery *")
    fireEvent.change(input, { target: { files: [file] } })
    expect(await within(dialog).findByText(message)).toBeTruthy()
    expect(input.getAttribute('aria-invalid')).toBe('true')
    fireEvent.change(within(dialog).getByLabelText('Marriage contract *'), { target: { files: [pdf('marriage.pdf')] } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit Application' }))
    expect(apiPost).not.toHaveBeenCalledWith('/leave', expect.anything())
    // Choosing a good file clears the problem.
    fireEvent.change(input, { target: { files: [pdf('birth.pdf')] } })
    await waitFor(() => expect(within(dialog).queryByText(message)).toBeNull())
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit Application' }))
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/leave', expect.any(FormData)))
  })

  test('changing the type of leave clears the documents already chosen', async () => {
    const dialog = await openPaternity()
    fireEvent.change(within(dialog).getByLabelText("Proof of child's delivery *"), { target: { files: [pdf('birth.pdf')] } })
    fireEvent.change(within(dialog).getByLabelText('6.A Type of leave *'), { target: { value: 'PL' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit Application' }))
    expect((await within(dialog).findByRole('alert')).textContent).toContain("Attach: Proof of child's delivery")
  })

  test('a leave with no required documents is sent as plain JSON', async () => {
    apiPost.mockImplementation(async path => {
      if (path === '/leave/validate') return { ...valid, documents: [] }
      if (path === '/leave') return { id: 6, leave_id: 'LV6' }
      throw new Error(`unexpected ${path}`)
    })
    const dialog = await (async () => {
      render(<LeaveApplications />)
      fireEvent.click(await screen.findByRole('button', { name: '+ File Leave Application' }))
      const modal = screen.getByRole('dialog', { name: 'File leave application' })
      fireEvent.change(within(modal).getByLabelText('6.A Type of leave *'), { target: { value: 'VL' } })
      fireEvent.change(within(modal).getByLabelText('From *'), { target: { value: '2027-03-01' } })
      fireEvent.change(within(modal).getByLabelText('To *'), { target: { value: '2027-03-02' } })
      await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/leave/validate', expect.anything()))
      return modal
    })()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit Application' }))
    await waitFor(() => expect(showSuccess).toHaveBeenCalledWith('Leave application LV6 was filed and is pending HR action.'))
    expect(apiPost.mock.calls.find(([path]) => path === '/leave')[1]).not.toBeInstanceOf(FormData)
  })

  test('rule errors from the server block submitting and are marked on the date fields', async () => {
    apiPost.mockImplementation(async path => (path === '/leave/validate'
      ? { ...valid, days: 0, errors: ['The end date cannot be before the start date.'] }
      : { id: 7, leave_id: 'LV7' }))
    const dialog = await openPaternity()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit Application' }))
    expect((await within(dialog).findByRole('alert')).textContent).toContain('The end date cannot be before the start date.')
    expect(within(dialog).getByLabelText('From *').getAttribute('aria-invalid')).toBe('true')
    expect(within(dialog).getByLabelText('To *').getAttribute('aria-invalid')).toBe('true')
    expect(apiPost).not.toHaveBeenCalledWith('/leave', expect.anything())
  })
})
