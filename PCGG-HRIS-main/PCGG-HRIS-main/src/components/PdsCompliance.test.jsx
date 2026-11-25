// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { PdsComplianceProvider, usePdsCompliance } from '../context/PdsComplianceContext'
import PdsComplianceNotice from './PdsComplianceNotice'
import PdsOverduePanel from './PdsOverduePanel'

const { apiGet, auth } = vi.hoisted(() => ({ apiGet: vi.fn(), auth: { user: { emp_id: 'SELF' } } }))
vi.mock('../utils/api', () => ({ apiGet, PDS_COMPLIANCE_CHANGED: 'hris:pds-compliance-changed' }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))

function reminder(overrides = {}) {
  return {
    emp_id: 'SELF', employee_name: 'Sample Employee', source: 'manual', status: 'pending',
    started_at: '2026-11-14T02:00:00.000Z', due_at: '2026-11-18T02:00:00.000Z', server_now: '2026-11-14T02:00:00.000Z',
    missing_count: 4,
    sections: ['Civil Service Eligibility', 'Work Experience', 'Training', 'Voluntary Work'].map((name, index) => ({
      slot: index + 1, name, required_count: 1, supported_count: 0, missing_entries: ['Entry missing proof'],
    })),
    ...overrides,
  }
}
let current
beforeEach(() => {
  vi.resetAllMocks()
  auth.user = { emp_id: 'SELF', role: 'Regular Employee' }
  current = reminder()
  apiGet.mockImplementation(async path => path === '/documents/compliance'
    ? current : { total: 0, page: 1, per_page: 10, rows: [] })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers() })

function AccountLabel() {
  const { data } = usePdsCompliance()
  return data && <span>Account: {data.emp_id}</span>
}
const content = admin => <MemoryRouter initialEntries={['/dashboard']}><Routes><Route path="/dashboard" element={
  <PdsComplianceProvider><AccountLabel /><PdsComplianceNotice />{admin && <PdsOverduePanel />}</PdsComplianceProvider>
} /></Routes></MemoryRouter>
const open = admin => render(content(admin))

test('manual onboarding prominently explains PDS entry, all four sections, deadline and upload action', async () => {
  open()
  expect((await screen.findByRole('region', { name: 'PDS deadline reminder' })).textContent).toContain('Complete the necessary information')
  expect(screen.getByText('3 working days')).toBeTruthy()
  expect(screen.getByText(/Nov 18, 2026/).textContent).toContain('10:00')
  for (const section of current.sections) expect(screen.getByText(section.name)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Open PDS and upload supporting documents' }).getAttribute('href')).toBe('/my-profile?tab=pds')
})

test('CSV-origin users get document reminders and overdue wording explicitly allows late uploads', async () => {
  current = reminder({ source: 'csv_import', status: 'overdue', server_now: '2026-11-19T02:00:00.000Z' })
  open()
  await screen.findByRole('heading', { name: 'Overdue: PDS supporting documents' })
  expect(screen.getByText(/Upload the missing supporting documents/)).toBeTruthy()
  expect(screen.getByText(/account remains accessible/)).toBeTruthy()
  expect(screen.getByRole('link', { name: /Open PDS/ })).toBeTruthy()
})

test('PDS workbook imports receive their requirements reminder', async () => {
  current = reminder({ source: 'pds_xlsx_import' })
  open()
  expect(await screen.findByRole('region', { name: 'PDS deadline reminder' })).toBeTruthy()
})

test('explains a missing deadline instead of hiding the server error', async () => {
  apiGet.mockRejectedValueOnce(new Error('Your PDS deadline has not been initialized. Contact ICT.'))
  open()
  expect(await screen.findByText('Your PDS deadline has not been initialized. Contact ICT.')).toBeTruthy()
})

test('dashboard reminder clears after matching documents are uploaded without resetting the deadline', async () => {
  open()
  await screen.findByRole('region', { name: 'PDS deadline reminder' })
  current = reminder({ status: 'complete', missing_count: 0,
    sections: current.sections.map(section => ({ ...section, supported_count: 1, missing_entries: [] })),
  })
  fireEvent(window, new Event('hris:pds-compliance-changed'))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'PDS deadline reminder' })).toBeNull())
  expect(await screen.findByText('Account: SELF')).toBeTruthy()
  expect(apiGet).toHaveBeenCalledTimes(2)
})

test('an invalid response is visible and retryable rather than claiming completion', async () => {
  apiGet.mockResolvedValueOnce({ status: 'complete' })
  open()
  expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded')
  fireEvent.click(screen.getByRole('button', { name: 'Retry PDS requirements' }))
  await screen.findByRole('region', { name: 'PDS deadline reminder' })
})

test('old account responses cannot replace another user reminder', async () => {
  let resolveOld
  apiGet.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
  const view = open()
  auth.user = { emp_id: 'OTHER', role: 'Regular Employee' }
  current = reminder({ emp_id: 'OTHER' })
  view.rerender(content())
  await screen.findByText('Account: OTHER')
  await act(async () => { resolveOld(reminder()) })
  expect(screen.queryByText('Account: SELF')).toBeNull()
})

test('deadline refresh uses server time even if the browser clock is wrong', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2010-01-01T00:00:00Z'))
  current = reminder({ server_now: '2026-11-18T01:59:57.000Z' })
  await act(async () => { open() })
  expect(apiGet).toHaveBeenCalledTimes(1)
  current = reminder({ status: 'overdue', server_now: '2026-11-18T02:00:00.000Z' })
  await act(async () => { vi.advanceTimersByTime(3100) })
  expect(screen.getByRole('heading', { name: 'Overdue: PDS supporting documents' })).toBeTruthy()
  expect(apiGet).toHaveBeenCalledTimes(2)
})

test('admin overdue follow-up paginates real results and links to the employee repository', async () => {
  auth.user = { emp_id: 'ADMIN', role: 'HR Administrator' }
  const rows = Array.from({ length: 12 }, (_, index) => reminder({
    emp_id: `EMP-${index}`, employee_name: `Employee ${index}`, status: 'overdue', server_now: '2026-11-20T00:00:00Z',
  }))
  apiGet.mockImplementation(async path => path === '/documents/compliance' ? current : {
    total: 12, page: path.endsWith('2') ? 2 : 1, per_page: 10,
    rows: path.endsWith('2') ? rows.slice(10) : rows.slice(0, 10),
  })
  open(true)
  expect(screen.queryByRole('region', { name: 'PDS deadline reminder' })).toBeNull()
  expect(apiGet).not.toHaveBeenCalledWith('/documents/compliance')
  await screen.findByText('12 overdue')
  expect(screen.getAllByRole('link', { name: 'Review documents' })[0].getAttribute('href')).toBe('/employees/EMP-0?tab=documents')
  fireEvent.click(screen.getByTitle('Next page'))
  await screen.findByText('Employee 11')
  expect(screen.queryByText('Employee 0')).toBeNull()
  expect(apiGet).toHaveBeenCalledWith('/documents/compliance/overdue?page=2')
})
