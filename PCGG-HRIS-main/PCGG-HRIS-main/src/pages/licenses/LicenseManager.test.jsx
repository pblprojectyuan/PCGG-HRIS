// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import LicenseManager from './LicenseManager'
import { apiGet, apiPost, apiPut } from '../../utils/api'

const { isHR, showError, showSuccess } = vi.hoisted(() => ({
  isHR: vi.fn(() => true),
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))

vi.mock('../../utils/api', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  apiDelete: vi.fn(),
}))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/ComplianceReviewRequests', () => ({ default: () => null }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ isHR }) }))
vi.mock('../../components/AppModals', () => ({
  useModal: () => ({ modal: null, showError, showSuccess, showConfirm: vi.fn() }),
}))

const pdsLicense = {
  id: null,
  emp_id: 'TEST-1',
  pds_eligibility_id: 'elig-1',
  first_name: 'Test',
  last_name: 'Employee',
  pds_linked: true,
  license_type: 'PDS License',
  license_number: 'TEST-123',
  expiration_date: null,
  pds_license_type: 'PDS License',
  pds_license_number: 'TEST-123',
  pds_expiration_date: '',
  expiry_status: null,
  days_until_expiry: null,
  status: null,
}
let pdsValidity = ''

beforeEach(() => {
  vi.clearAllMocks()
  isHR.mockReturnValue(true)
  pdsValidity = ''
  apiGet.mockImplementation(async path => {
    if (path.startsWith('/licenses/pds-eligibility/')) {
      return [{
        eligibility_id: 'elig-1',
        eligibility_name: 'PDS License',
        license_number: 'TEST-123',
        license_validity: pdsValidity,
      }]
    }
    if (path.startsWith('/licenses')) return [pdsLicense]
    if (path === '/employees') return [{ emp_id: 'TEST-1', first_name: 'Test', last_name: 'Employee' }]
    if (path.startsWith('/issuing-authorities')) return [{ id: 1, name: 'Test Authority' }]
    if (path.startsWith('/license-types')) return [{ id: 1, name: 'PDS License' }]
    return []
  })
})

afterEach(cleanup)

function renderManager() {
  render(<MemoryRouter><LicenseManager /></MemoryRouter>)
}

function fillRequiredDetails() {
  fireEvent.change(screen.getByLabelText('Issuing Authority *'), { target: { value: 'Test Authority' } })
  fireEvent.change(screen.getByLabelText('Issue Date *'), { target: { value: '2020-01-01' } })
  fireEvent.change(screen.getByLabelText('Status *'), { target: { value: 'Active' } })
}

async function openPdsDetails() {
  renderManager()
  const row = (await screen.findByText('PDS License')).closest('tr')
  fireEvent.click(within(row).getByRole('button', { name: 'Add Renewal Details' }))
  await screen.findByRole('option', { name: /PDS License/ })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save Renewal Details' }).disabled).toBe(false))
}

describe('PDS-backed license overview', () => {
  test('shows that a queued renewal is awaiting HR review', async () => {
    apiPost.mockResolvedValueOnce({ id: 8, status: 'Pending' })
    await openPdsDetails()
    fillRequiredDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Save Renewal Details' }))
    await waitFor(() => expect(showSuccess).toHaveBeenCalledWith(
      'Submitted for HR review. Renewal details will not take effect until approved.'
    ))
  })
  test('shows a PDS-only license without inventing a status or permitting deletion', async () => {
    renderManager()

    const row = (await screen.findByText('PDS License')).closest('tr')
    expect(within(row).getByText('Not tracked')).toBeTruthy()
    expect(within(row).getByText('No validity date')).toBeTruthy()
    expect(within(row).getByRole('link', { name: 'View in PDS' }).getAttribute('href'))
      .toBe('/employees/TEST-1?tab=pds')
    expect(within(row).queryByRole('button', { name: 'Archive' })).toBeNull()
    expect(apiPost).not.toHaveBeenCalled()
  })

  test('marks genuinely expired licenses with an overdue warning', async () => {
    apiGet.mockResolvedValueOnce([{ ...pdsLicense, expiry_status: 'Expired', days_until_expiry: -1 }])
    renderManager()
    expect((await screen.findByRole('img', { name: 'Overdue license renewal' })).textContent).toBe('!')
  })

  test('saves renewal metadata for a PDS-only row through POST with the existing eligibility ID', async () => {
    apiPost.mockResolvedValueOnce({ id: 7 })
    renderManager()
    const row = (await screen.findByText('PDS License')).closest('tr')
    fireEvent.click(within(row).getByRole('button', { name: 'Add Renewal Details' }))
    await screen.findByRole('option', { name: /PDS License/ })
    fillRequiredDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Save Renewal Details' }))

    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/licenses', expect.objectContaining({
      emp_id: 'TEST-1',
      pds_eligibility_id: 'elig-1',
      expiration_date: null,
      notes: null,
      issue_date: '2020-01-01',
      issuing_authority: 'Test Authority',
      status: 'Active',
    })))
    expect(apiPut).not.toHaveBeenCalled()
    expect(showError).not.toHaveBeenCalled()
  })

  test('keeps linked renewal records editable through PUT', async () => {
    apiGet.mockResolvedValueOnce([{
      ...pdsLicense, id: 7, status: 'Suspended', issue_date: '2020-01-01', issuing_authority: 'Test Authority',
    }])
    apiPut.mockResolvedValueOnce({ id: 7 })
    renderManager()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    await screen.findByRole('option', { name: /PDS License/ })
    fireEvent.click(screen.getByRole('button', { name: 'Update License' }))

    await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/licenses/7', expect.objectContaining({
      pds_eligibility_id: 'elig-1',
      status: 'Suspended',
    })))
    expect(apiPost).not.toHaveBeenCalled()
  })

  test('filters PDS-only entries using the untracked API filter', async () => {
    renderManager()
    await screen.findByText('PDS License')

    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'Untracked' } })

    await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/licenses?status=Untracked'))
  })

  test('keeps search mounted while filtering and ignores older filter responses', async () => {
    renderManager()
    await screen.findByText('PDS License')
    fireEvent.click(screen.getByRole('button', { name: 'Search license renewals', exact: true }))
    const search = screen.getByRole('combobox', { name: 'Search license renewals by name or ID' })
    fireEvent.change(search, { target: { value: 'Test' } })
    const pending = {}
    apiGet.mockImplementation(path => new Promise(resolve => { pending[path] = resolve }))
    const status = screen.getAllByRole('combobox')[0]
    fireEvent.change(status, { target: { value: 'Untracked' } })
    fireEvent.change(status, { target: { value: 'Active' } })
    expect(screen.getByRole('combobox', { name: 'Search license renewals by name or ID' })).toBe(search)
    expect(search.value).toBe('Test')

    await act(async () => pending['/licenses?status=Active']([{ ...pdsLicense, pds_license_type: 'Latest License' }]))
    await screen.findByText('Latest License')
    await act(async () => pending['/licenses?status=Untracked']([{ ...pdsLicense, pds_license_type: 'Stale License' }]))
    expect(screen.queryByText('Stale License')).toBeNull()
    expect(screen.getByText('Latest License')).toBeTruthy()
  })

  test('does not offer renewal changes to non-HR users', async () => {
    isHR.mockReturnValue(false)
    renderManager()
    await screen.findByText('PDS License')
    expect(screen.queryByRole('button', { name: /Add Renewal Details/ })).toBeNull()
  })

  test('requires new-record dropdown choices and does not default the status to Active', async () => {
    renderManager()
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Renewal Details' }))
    for (const label of ['Employee *', 'PDS Eligibility *', 'License Type *', 'Issuing Authority *', 'Status *']) {
      expect(screen.getByLabelText(label).required).toBe(true)
    }
    expect(screen.getByLabelText('Status *').value).toBe('')
    expect(screen.getByLabelText('Issue Date *').required).toBe(true)
    expect(screen.getByLabelText('Notes (optional)').required).toBe(false)
    expect(screen.getByLabelText('Expiration Date').required).toBe(false)
  })

  test.each([
    ['Issuing Authority *', '', 'Issuing authority must be selected.'],
    ['Status *', '', 'Select a valid license status.'],
    ['Issue Date *', '', 'Issue date is required.'],
  ])('rejects a missing %s without sending a request', async (label, value, message) => {
    await openPdsDetails()
    fillRequiredDetails()
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
    fireEvent.submit(screen.getByRole('button', { name: 'Save Renewal Details' }).closest('form'))

    expect(showError).toHaveBeenCalledWith(message)
    expect(apiPost).not.toHaveBeenCalled()
  })

  test('rejects a new renewal whose PDS expiry is in the past', async () => {
    pdsValidity = '2021-01-01'
    await openPdsDetails()
    fillRequiredDetails()
    fireEvent.submit(screen.getByRole('button', { name: 'Save Renewal Details' }).closest('form'))

    expect(showError).toHaveBeenCalledWith(expect.stringContaining('Expiration date must be in the future.'))
    expect(apiPost).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Expiration Date').readOnly).toBe(true)
  })

  test('rejects expiry on the issue date even for a linked PDS entry', async () => {
    pdsValidity = '2099-01-01'
    await openPdsDetails()
    fillRequiredDetails()
    fireEvent.change(screen.getByLabelText('Issue Date *'), { target: { value: '2099-01-01' } })
    fireEvent.submit(screen.getByRole('button', { name: 'Save Renewal Details' }).closest('form'))

    expect(showError).toHaveBeenCalledWith('Expiration date must be after the issue date.')
    expect(apiPost).not.toHaveBeenCalled()
  })

  test('keeps historical dates unchanged and sends null when notes are cleared', async () => {
    pdsValidity = '2021-01-01'
    apiGet.mockResolvedValueOnce([{
      ...pdsLicense, id: 7, status: 'Expired', issue_date: '2020-01-01',
      issuing_authority: 'Test Authority', notes: 'Remove this',
      expiration_date: pdsValidity, pds_expiration_date: pdsValidity,
    }])
    apiPut.mockResolvedValueOnce({ id: 7, notes: null })
    renderManager()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    await screen.findByRole('option', { name: /PDS License/ })
    fireEvent.change(screen.getByLabelText('Notes (optional)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update License' }))

    await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/licenses/7', expect.objectContaining({
      notes: null, expiration_date: '2021-01-01',
    })))
    expect(showError).not.toHaveBeenCalled()
  })

  test('surfaces lookup failures instead of accepting an empty success-shaped choice list', async () => {
    apiGet.mockImplementation(async path => {
      if (path.startsWith('/licenses')) return [pdsLicense]
      throw new Error('Lookup unavailable')
    })
    renderManager()
    const row = (await screen.findByText('PDS License')).closest('tr')
    fireEvent.click(within(row).getByRole('button', { name: 'Add Renewal Details' }))

    await waitFor(() => expect(showError).toHaveBeenCalledWith('Lookup unavailable'))
    expect(screen.getByRole('button', { name: 'Save Renewal Details' }).disabled).toBe(true)
    expect(apiPost).not.toHaveBeenCalled()
  })
})
