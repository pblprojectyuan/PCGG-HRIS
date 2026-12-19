// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import DepartmentManager from './DepartmentManager'

const { apiGet, apiPut } = vi.hoisted(() => ({ apiGet: vi.fn(), apiPut: vi.fn() }))
const { showConfirm } = vi.hoisted(() => ({ showConfirm: vi.fn() }))
vi.mock('../../utils/api', () => ({ apiGet, apiPut, apiPost: vi.fn() }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/AppModals', () => ({ useModal: () => ({ modal: null, showError: vi.fn(), showConfirm }) }))
vi.mock('../../hooks/useReconnectVersion', () => ({ default: () => 0 }))

afterEach(() => { cleanup(); vi.clearAllMocks() })

const departments = [
  { id: 1, name: 'Finance', code: 'FIN', is_active: true, division_count: 1, sub_unit_count: 2, deployed_count: 7 },
  { id: 2, name: 'Old Office', code: 'OLD', is_active: false, division_count: 0, sub_unit_count: 0, deployed_count: 0 },
]
const divisions = [{ id: 10, department_id: 1, name: 'Accounting', code: 'FIN-ACC', official_count: 3, deployed_count: 4,
  sub_units: [{ id: 5, name: 'Payables' }, { id: 6, name: 'Receivables' }] }]

test('shows each department once with its divisions nested, and hides inactive ones by default', async () => {
  apiGet.mockImplementation(async url => (url === '/departments' ? departments : divisions))
  render(<DepartmentManager />)
  const toggle = await screen.findByRole('button', { name: /Finance/, expanded: true })
  expect(screen.queryByText('Old Office')).toBeNull()
  expect(screen.getByText('Accounting')).toBeTruthy()
  expect(screen.getByText('2 sub units')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'View roster for Accounting' })).toBeTruthy()

  fireEvent.click(toggle)
  expect(screen.queryByText('Accounting')).toBeNull()

  fireEvent.click(screen.getByLabelText('Show inactive (1)'))
  expect(screen.getByText('Old Office')).toBeTruthy()
})

test('archiving a department asks for confirmation naming it', async () => {
  apiGet.mockImplementation(async url => (url === '/departments' ? departments : divisions))
  render(<DepartmentManager />)
  fireEvent.click(await screen.findByRole('button', { name: 'More actions for Finance' }))
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Archive department' }))
  expect(showConfirm).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: 'Archive', message: expect.stringContaining('Finance (FIN)') }))
})
