// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ThemeProvider } from '../../context/ThemeContext'
import Settings from './Settings'
import { publishReconnected } from '../../utils/live-refresh-events'

const { auth, apiGet, api } = vi.hoisted(() => ({
  auth: { user: null }, apiGet: vi.fn(), api: vi.fn(),
}))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../../utils/api', () => ({ apiGet, api }))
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
    pds: { email: 'contact@sample.org', mobile_no: '+639171234567', telephone_no: '(034) 433-7788',
      date_of_birth: '1990-01-01', education: [{ level: 'College', school_name: 'Original College' }] },
  }
  apiGet.mockImplementation(async () => record)
  api.mockImplementation(async (endpoint, { body }) => {
    record = { ...record, pds: { ...record.pds, ...body } }
    return { message: 'Contact details updated.', contact: body }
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

test('saves only contact fields through the contact endpoint and reloads persisted values', async () => {
  open()
  await ready()
  expect(screen.getByLabelText('Telephone / landline').value).toBe('+63344337788')
  edit('PDS contact email', ' new@sample.org ')
  edit('Mobile number', ' 09181234567 ')
  save()
  await screen.findByText('Your contact details have been saved.')
  expect(api).toHaveBeenCalledTimes(1)
  expect(api).toHaveBeenCalledWith('/employees/SELF-1/contact', {
    method: 'PATCH',
    body: { email: 'new@sample.org', mobile_no: '+639181234567', telephone_no: '+63344337788' },
  })
  expect(apiGet).toHaveBeenCalledTimes(2)
  expect(record.pds.education[0].school_name).toBe('Original College')
  expect(record.pds.date_of_birth).toBe('1990-01-01')
  expect(screen.getByLabelText('Mobile number').value).toBe('+639181234567')
  expect(screen.getByRole('button', { name: 'Save contact details' }).matches(':disabled')).toBe(true)
  cleanup()
  open()
  expect((await ready()).value).toBe('new@sample.org')
})

test('accepts international numbers and strips hyphens while typing', async () => {
  open()
  await ready()
  edit('Mobile number', '+1-415-555-2671')
  expect(screen.getByLabelText('Mobile number').value).toBe('+14155552671')
  save()
  await screen.findByText('Your contact details have been saved.')
  expect(record.pds.mobile_no).toBe('+14155552671')
})

test('invalid contact formats are reported on blur without submitting or clearing input', async () => {
  open()
  await ready()
  edit('PDS contact email', 'asfmkpiasfkm@gmail.asdasd')
  fireEvent.blur(screen.getByLabelText('PDS contact email'))
  expect(screen.getByText(/"\.asdasd" is not a recognized email domain ending/)).toBeTruthy()
  edit('Mobile number', '+6391712345')
  save()
  expect(screen.getByText(/Not a valid Philippines \(\+63\) number/)).toBeTruthy()
  expect(screen.getByLabelText('PDS contact email').getAttribute('aria-invalid')).toBe('true')
  expect(screen.getByLabelText('Mobile number').value).toBe('+6391712345')
  expect(api).not.toHaveBeenCalled()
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
  expect(api).not.toHaveBeenCalled()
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
  expect(screen.getByLabelText('Mobile number').value).toBe('+639189999999')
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
  api.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  open()
  await ready()
  edit('Telephone / landline', '0344337799')
  save()
  expect((await screen.findByRole('alert')).textContent).toContain('could not be saved')
  expect(screen.getByLabelText('Telephone / landline').value).toBe('0344337799')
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
  edit('Telephone / landline', '0344337799')
  apiGet.mockRejectedValueOnce(new Error('Reload failed'))
  save()
  expect((await screen.findByRole('alert')).textContent).toContain('were saved, but the updated profile could not be loaded')
  expect(screen.getByRole('button', { name: 'Save contact details' }).matches(':disabled')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Reload profile' }))
  await waitFor(() => expect(screen.getByLabelText('Telephone / landline').value).toBe('+63344337799'))
  expect(api).toHaveBeenCalledTimes(1)
})

test('server rejections are shown and nothing else in the PDS is sent', async () => {
  record.pds.tin_no = 'invalid'
  api.mockRejectedValueOnce(new Error('Your contact details could not be saved because other values in your PDS need HR review. Nothing was saved.'))
  open()
  await ready()
  edit('Telephone / landline', '0344337799')
  save()
  expect((await screen.findByRole('alert')).textContent).toContain('need HR review')
  expect(Object.keys(api.mock.calls[0][1].body).sort()).toEqual(['email', 'mobile_no', 'telephone_no'])
  expect(record.pds.tin_no).toBe('invalid')
})

test('a pending save disables editing and prevents duplicate writes', async () => {
  let resolve
  api.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  open()
  await ready()
  edit('Telephone / landline', '0344337799')
  save()
  await waitFor(() => expect(api).toHaveBeenCalledTimes(1))
  const pending = screen.getByRole('button', { name: 'Saving...' })
  expect(pending.matches(':disabled')).toBe(true)
  expect(screen.getByLabelText('PDS contact email').matches(':disabled')).toBe(true)
  fireEvent.click(pending)
  expect(api).toHaveBeenCalledTimes(1)
  await act(async () => resolve({ message: 'Contact details updated.' }))
})
