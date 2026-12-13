// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import PassSlipManager from './PassSlipManager'

vi.mock('../../utils/api', () => ({
  apiGet: vi.fn().mockResolvedValue([{ id: 1, pass_slip_id: 'OB-1', emp_id: 'EMP-1',
    date: '2026-01-05', time_out: '09:00', time_in: '10:00', purpose: 'Official visit',
    status: 'Rejected', remarks: 'No authority', approved_by: 'HR-1' }]),
  apiPost: vi.fn(), apiPut: vi.fn(),
}))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({
  user: { emp_id: 'EMP-1', role: 'Regular Employee' }, isHR: () => false, isSupervisor: () => false,
}) }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/AppModals', () => ({ useModal: () => ({ modal: null, showError: vi.fn() }) }))

afterEach(cleanup)

test('the employee concerned can inspect a rejected O.B. slip', async () => {
  render(<PassSlipManager />)
  fireEvent.click(await screen.findByRole('button', { name: 'View result for OB-1' }))
  const dialog = screen.getByRole('dialog', { name: 'O.B. slip result' })
  expect(dialog.textContent).toContain('Official visit')
  expect(dialog.textContent).toContain('No authority')
  expect(dialog.textContent).toContain('Rejected')
})

test('any O.B. slip can be previewed as the OB-GOS form and printed', async () => {
  render(<PassSlipManager />)
  fireEvent.click(await screen.findByRole('button', { name: 'Print form for OB-1' }))
  const dialog = screen.getByRole('dialog', { name: 'O.B. slip form' })
  const frame = dialog.querySelector('iframe')
  expect(frame.getAttribute('srcdoc')).toContain('Official Business-Going Slip')
  expect(frame.getAttribute('srcdoc')).toContain('OB-1')
  const print = vi.fn()
  frame.contentWindow.print = print
  fireEvent.click(screen.getByRole('button', { name: 'Print / Save as PDF' }))
  expect(print).toHaveBeenCalledTimes(1)
  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1))
  expect(screen.queryByRole('dialog', { name: 'O.B. slip form' })).toBeNull()
})