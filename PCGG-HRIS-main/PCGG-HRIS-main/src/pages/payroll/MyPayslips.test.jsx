// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import MyPayslips from './MyPayslips'
import { apiGet } from '../../utils/api'
import { publishReconnected } from '../../utils/live-refresh-events'

vi.mock('../../utils/api', () => ({ apiGet: vi.fn(), formatDate: value => value }))
afterEach(() => { cleanup(); vi.resetAllMocks() })

test('lists own current and archived released payslips with links to their details', async () => {
  apiGet.mockResolvedValue([
    { payroll_id: 'PAY-1', period_start: '2026-01-01', period_end: '2026-01-15', net_pay: 100, adjusted_net_pay: 120, is_archived: false },
    { payroll_id: 'PAY-2', period_start: '2025-12-01', period_end: '2025-12-15', net_pay: 90, is_archived: true },
  ])
  render(<MemoryRouter><MyPayslips /></MemoryRouter>)
  expect(screen.getByText('Loading payslips...')).toBeTruthy()
  const links = await screen.findAllByRole('link', { name: 'View payslip' })
  expect(links.map(link => link.getAttribute('href'))).toEqual(['/my-payslips/PAY-1', '/my-payslips/PAY-2'])
  expect(screen.getByText('₱120.00')).toBeTruthy()
  expect(screen.getByText('Archived')).toBeTruthy()
  expect(apiGet).toHaveBeenCalledWith('/payroll/mine')
})

test('displays a loading error rather than an empty success state', async () => {
  apiGet.mockRejectedValue(new Error('Unavailable'))
  render(<MemoryRouter><MyPayslips /></MemoryRouter>)
  expect((await screen.findByRole('alert')).textContent).toContain('Unavailable')
  expect(screen.queryByText('No released payslips found.')).toBeNull()
})

test('recovers an initially failed list after reconnection', async () => {
  apiGet.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce([
    { payroll_id: 'PAY-3', period_start: '2026-02-01', period_end: '2026-02-15', net_pay: 100 },
  ])
  render(<MemoryRouter><MyPayslips /></MemoryRouter>)
  expect(await screen.findByRole('alert')).toBeTruthy()
  act(() => publishReconnected())
  expect(await screen.findByRole('link', { name: 'View payslip' })).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('ignores a stale response from before reconnection', async () => {
  let finishOld
  apiGet.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
    .mockResolvedValueOnce([
      { payroll_id: 'NEW', period_start: '2026-02-01', period_end: '2026-02-15', net_pay: 100 },
    ])
  render(<MemoryRouter><MyPayslips /></MemoryRouter>)
  await act(async () => publishReconnected())
  expect((await screen.findByRole('link', { name: 'View payslip' })).getAttribute('href')).toBe('/my-payslips/NEW')
  await act(async () => finishOld([
    { payroll_id: 'OLD', period_start: '2025-01-01', period_end: '2025-01-15', net_pay: 50 },
  ]))
  expect(screen.getByRole('link', { name: 'View payslip' }).getAttribute('href')).toBe('/my-payslips/NEW')
})
