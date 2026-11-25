// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ThemeProvider } from '../../context/ThemeContext'
import Settings from './Settings'
import { publishReconnected } from '../../utils/live-refresh-events'

const { auth, apiGet, apiPut } = vi.hoisted(() => ({
  auth: { user: null }, apiGet: vi.fn(), apiPut: vi.fn(),
}))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../../utils/api', () => ({ apiGet, apiPut }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/ProfilePhotoControls', () => ({ default: () => null }))
vi.mock('../../context/ProfilePhotoContext', () => ({
  useProfilePhoto: () => ({ imageUrl: '', imageFailed: vi.fn() }),
}))

let record
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  auth.user = { emp_id: 'SELF-1', first_name: 'Sample', last_name: 'User', role: 'Employee', email: 'account@sample.org' }
  record = {
    emp_id: 'SELF-1', first_name: 'Sample', last_name: 'User', department: 'Sample Department', position: 'Analyst',
    pds: { email: 'contact@sample.org', mobile_no: '+639171234567', telephone_no: '02 1234 5678',
      date_of_birth: '1990-01-01', education: [{ level: 'College', school_name: 'Original College' }] },
  }
  apiGet.mockImplementation(async () => record)
  apiPut.mockImplementation(async (endpoint, payload) => {
    record = { ...record, ...payload }
    return { message: 'Employee updated successfully.' }
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete document.documentElement.dataset.theme
})

const open = () => render(<ThemeProvider><MemoryRouter><Settings /></MemoryRouter></ThemeProvider>)
const ready = () => screen.findByLabelText('PDS contact email')
const edit = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save contact details' }))

test.each(['Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor', 'HR Administrator', 'Super Administrator'])('%s manages only their own contact profile', async role => {
  auth.user.role = role
  open()
  expect(screen.getByRole('status').textContent).toBe('Loading your profile...')
  const email = await ready()
  expect(apiGet).toHaveBeenCalledTimes(1)
  expect(apiGet).toHaveBeenCalledWith('/employees/SELF-1')
  expect(email.value).toBe('contact@sample.org')
  expect(screen.getByText('account@sample.org')).toBeTruthy()
  expect(screen.queryByRole('textbox', { name: 'First name' })).toBeNull()
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(screen.getByRole('link', { name: 'Open full PDS' }).getAttribute('href')).toBe('/my-profile?tab=pds')
  expect(screen.getByRole('link', { name: 'Manage account security' }).getAttribute('href')).toBe('/account/security')
  expect(screen.getByRole('link', { name: 'Change appearance' }).getAttribute('href')).toBe('/settings/appearance')
})

test('saves contact details against the latest PDS, preserves other sections, and reloads persisted values', async () => {
  open()
  await ready()
  record = { ...record, pds: { ...record.pds, education: [{ level: 'College', school_name: 'Latest College' }] } }
  edit('PDS contact email', ' new@sample.org ')
  edit('Mobile number', ' 09181234567 ')
  save()
  await screen.findByText('Your contact details have been saved.')
  expect(apiPut).toHaveBeenCalledTimes(1)
  expect(apiPut).toHaveBeenCalledWith('/employees/SELF-1', {
    pds: { ...record.pds, email: 'new@sample.org', mobile_no: '+639181234567' },
  })
  expect(record.pds.education[0].school_name).toBe('Latest College')
  expect(record.pds.date_of_birth).toBe('1990-01-01')
  expect(screen.getByLabelText('Mobile number').value).toBe('+639181234567')
  expect(screen.getByRole('button', { name: 'Save contact details' }).matches(':disabled')).toBe(true)
  cleanup()
  open()
  expect((await ready()).value).toBe('new@sample.org')
})

test('invalid contact formats are reported without submitting or clearing input', async () => {
  open()
  await ready()
  edit('PDS contact email', 'not an email')
  edit('Mobile number', '123')
  save()
  expect(screen.getByText('Not a valid email address')).toBeTruthy()
  expect(screen.getByText('Format: 0917-123-4567 or +63-917-123-4567')).toBeTruthy()
  expect(screen.getByLabelText('PDS contact email').getAttribute('aria-invalid')).toBe('true')
  expect(screen.getByLabelText('Mobile number').value).toBe('123')
  expect(apiPut).not.toHaveBeenCalled()
  expect(apiGet).toHaveBeenCalledTimes(1)
})

test('contact fields may be cleared without clearing the rest of the PDS', async () => {
  open()
  await ready()
  edit('PDS contact email', ' ')
  edit('Mobile number', '')
  edit('Telephone / landline', '')
  save()
  await screen.findByText('Your contact details have been saved.')
  expect(record.pds).toMatchObject({ email: '', mobile_no: '', telephone_no: '', date_of_birth: '1990-01-01' })
  expect(record.pds.education).toHaveLength(1)
})

test('cancel restores saved details without a write', async () => {
  open()
  await ready()
  edit('Mobile number', '09181234567')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel changes' }))
  expect(screen.getByLabelText('Mobile number').value).toBe('+639171234567')
  expect(apiPut).not.toHaveBeenCalled()
})

test('refreshes profile data after reconnection without overwriting edited contact details', async () => {
  open()
  await ready()
  edit('PDS contact email', 'draft@sample.org')
  record = { ...record, pds: { ...record.pds, mobile_no: '09189999999' } }
  act(() => publishReconnected())
  await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(screen.getByLabelText('PDS contact email').value).toBe('draft@sample.org'))
  expect(screen.getByLabelText('Mobile number').value).toBe('+639171234567')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel changes' }))
  expect(screen.getByLabelText('Mobile number').value).toBe('09189999999')
})

test('a reconnect response started before saving cannot replace the saved profile', async () => {
  open()
  await ready()
  const oldRecord = record
  let finishRefresh
  apiGet.mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve }))
  edit('PDS contact email', 'saved@sample.org')
  act(() => publishReconnected())
  save()
  await screen.findByText('Your contact details have been saved.')
  await act(async () => finishRefresh(oldRecord))
  expect(screen.getByLabelText('PDS contact email').value).toBe('saved@sample.org')
  expect(screen.getByRole('button', { name: 'Save contact details' }).matches(':disabled')).toBe(true)
})

test('failed saves keep the draft and do not display success', async () => {
  apiPut.mockRejectedValueOnce(new Error('Connection lost'))
  open()
  await ready()
  edit('Telephone / landline', 'New telephone')
  save()
  expect((await screen.findByRole('alert')).textContent).toContain('could not be saved')
  expect(screen.getByLabelText('Telephone / landline').value).toBe('New telephone')
  expect(screen.queryByText('Your contact details have been saved.')).toBeNull()
  expect(console.error).toHaveBeenCalled()
})

test('profile load failures have a working retry', async () => {
  apiGet.mockRejectedValueOnce(new Error('Connection lost'))
  open()
  expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded')
  expect(screen.queryByLabelText('PDS contact email')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Retry profile' }))
  await ready()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a committed save with a failed reload is not mistaken for a failed write', async () => {
  open()
  await ready()
  edit('Telephone / landline', 'New telephone')
  apiGet.mockResolvedValueOnce(record).mockRejectedValueOnce(new Error('Reload failed'))
  save()
  expect((await screen.findByRole('alert')).textContent).toContain('were saved, but the updated profile could not be loaded')
  expect(screen.getByRole('button', { name: 'Save contact details' }).matches(':disabled')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Reload profile' }))
  expect((await screen.findByLabelText('Telephone / landline')).value).toBe('New telephone')
  expect(apiPut).toHaveBeenCalledTimes(1)
})

test('an existing invalid PDS is not silently changed by a contact-only save', async () => {
  record.pds.tin_no = 'invalid'
  open()
  await ready()
  edit('Telephone / landline', 'New telephone')
  save()
  expect((await screen.findByRole('alert')).textContent).toContain('existing PDS needs review')
  expect(apiPut).not.toHaveBeenCalled()
  expect(record.pds.tin_no).toBe('invalid')
})

test('a pending save disables editing and prevents duplicate writes', async () => {
  let resolve
  apiPut.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  open()
  await ready()
  edit('Telephone / landline', 'New telephone')
  save()
  await waitFor(() => expect(apiPut).toHaveBeenCalledTimes(1))
  const pending = screen.getByRole('button', { name: 'Saving...' })
  expect(pending.matches(':disabled')).toBe(true)
  expect(screen.getByLabelText('PDS contact email').matches(':disabled')).toBe(true)
  fireEvent.click(pending)
  expect(apiPut).toHaveBeenCalledTimes(1)
  await act(async () => resolve({ message: 'Employee updated successfully.' }))
})
