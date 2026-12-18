// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import SalaryGradeManager from './SalaryGradeManager'
import { apiGet, apiPost, apiPut } from '../../utils/api'

const { showError } = vi.hoisted(() => ({ showError: vi.fn() }))
vi.mock('../../utils/api', () => {
  const apiPost = vi.fn()
  return { apiGet: vi.fn(), apiPost, apiPut: vi.fn(), apiBlob: vi.fn(), apiUpload: (url, body) => apiPost(url, body) }
})
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/AppModals', () => ({
  useModal: () => ({ modal: null, showError, showAlert: vi.fn() }),
}))

let schedule
let positions
beforeEach(() => {
  vi.resetAllMocks()
  schedule = [
    { id: 11, grade: 1, step: 1, monthly_salary: '14000', effective_date: '2026-01-01' },
    { id: 12, grade: 1, step: 2, monthly_salary: '14500', effective_date: '2026-01-01' },
    { id: 21, grade: 2, step: 1, monthly_salary: '15000', effective_date: '2026-01-01' },
    { id: 331, grade: 33, step: 1, monthly_salary: '400000', effective_date: '2026-01-01' },
  ]
  positions = [
    { id: 1, item_number: 'SAMPLE-001', position_title: 'Sample Aide', salary_grade: 1, department_name: 'Sample Office', occupancy_status: 'VACANT', appointment_status: 'PERMANENT' },
    { id: 2, item_number: 'SAMPLE-002', position_title: 'Sample Clerk', salary_grade: '1', department_name: 'Sample Office', occupancy_status: 'FILLED', appointment_status: 'PERMANENT' },
    { id: 3, item_number: 'SAMPLE-003', position_title: 'Sample Assistant', salary_grade: 2, occupancy_status: 'VACANT', appointment_status: 'CASUAL' },
  ]
  apiGet.mockImplementation(async url => {
    if (url === '/salary-grades') return [...schedule]
    if (url === '/plantilla') return positions
    throw new Error(`Unexpected API request: ${url}`)
  })
  apiPut.mockImplementation(async (url, body) => {
    const updated = { ...schedule.find(row => url === `/salary-grades/${row.id}`), ...body }
    schedule = schedule.map(row => row.id === updated.id ? updated : row)
    return updated
  })
})
afterEach(cleanup)

async function openGrade(grade = 1) {
  fireEvent.click(await screen.findByRole('button', { name: `Plantilla positions in SG ${grade}` }))
  return document.getElementById(`plantilla-grade-${grade}`)
}

test('lists actual plantilla items by grade, including filled and vacant items', async () => {
  render(<SalaryGradeManager />)
  const panel = await openGrade()
  expect(await within(panel).findByText('Sample Aide')).toBeTruthy()
  expect(within(panel).getByText('Sample Clerk')).toBeTruthy()
  expect(within(panel).getByText('Item SAMPLE-001')).toBeTruthy()
  expect(within(panel).getAllByText('Sample Office', { selector: 'span' })).toHaveLength(2)
  expect(within(panel).getByText('VACANT · PERMANENT')).toBeTruthy()
  expect(within(panel).queryByText('Sample Assistant')).toBeNull()
  expect(within(panel).getByText('Step 1: ₱14,000.00')).toBeTruthy()
  expect(within(panel).getByText('Step 2: ₱14,500.00')).toBeTruthy()
  expect(within(panel).getByText('Step 8: Not configured')).toBeTruthy()
  expect(apiGet).not.toHaveBeenCalledWith(expect.stringContaining('/salary-grades/positions/'))
})

test.each(['Enter', 'blur'])('salary edit via %s immediately updates expanded plantilla rates', async action => {
  render(<SalaryGradeManager />)
  const panel = await openGrade()
  fireEvent.click(screen.getByText('₱14,000.00'))
  const input = screen.getByRole('spinbutton')
  fireEvent.change(input, { target: { value: '16000' } })
  if (action === 'Enter') fireEvent.keyDown(input, { key: 'Enter' })
  else fireEvent.blur(input)
  await waitFor(() => expect(within(panel).getByText('Step 1: ₱16,000.00')).toBeTruthy())
  expect(apiPut).toHaveBeenCalledTimes(1)
  expect(apiPut).toHaveBeenCalledWith('/salary-grades/11', { monthly_salary: 16000 })
  expect(within(panel).getByText('Step 2: ₱14,500.00')).toBeTruthy()
  expect(apiGet).toHaveBeenCalledTimes(2)
})

test('failed save keeps existing rates and reports the error', async () => {
  apiPut.mockRejectedValue(new Error('Save unavailable'))
  render(<SalaryGradeManager />)
  const panel = await openGrade()
  fireEvent.click(screen.getByText('₱14,000.00'))
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '16000' } })
  fireEvent.blur(screen.getByRole('spinbutton'))
  await waitFor(() => expect(showError).toHaveBeenCalledWith('Save unavailable', 'Error Updating Salary Grade'))
  expect(within(panel).getByText('Step 1: ₱14,000.00')).toBeTruthy()
})

test.each([[[]], [['Row 2: invalid grade']]])('CSV import refreshes rates even with partial row errors: %j', async errors => {
  apiPost.mockImplementation(async () => {
    schedule = schedule.map(row => row.id === 11 ? { ...row, monthly_salary: '17000' } : row)
    return { imported: 0, updated: 1, errors }
  })
  render(<SalaryGradeManager />)
  const panel = await openGrade()
  fireEvent.click(screen.getByRole('button', { name: /Import CSV/ }))
  const input = document.querySelector('input[type="file"]')
  fireEvent.change(input, { target: { files: [new File(['grade,step,monthly_salary\n1,1,17000'], 'sample.csv', { type: 'text/csv' })] } })
  fireEvent.submit(input.closest('form'))
  await waitFor(() => expect(within(panel).getByText('Step 1: ₱17,000.00')).toBeTruthy())
  expect(apiPost).toHaveBeenCalledWith('/salary-grades/import', expect.any(FormData))
})

test('plantilla load failure is distinct from an empty list and supports retry', async () => {
  apiGet.mockImplementation(async url => {
    if (url === '/salary-grades') return schedule
    throw new Error('Registry unavailable')
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  render(<SalaryGradeManager />)
  const panel = await openGrade()
  expect(within(panel).getByRole('alert').textContent).toContain('Registry unavailable')
  expect(within(panel).queryByText(/No active plantilla/)).toBeNull()
  apiGet.mockResolvedValue(positions)
  fireEvent.click(within(panel).getByRole('button', { name: 'Retry' }))
  expect(await within(panel).findByText('Sample Aide')).toBeTruthy()
  vi.restoreAllMocks()
})

test('empty grade has an explicit message and SG 33 only displays two steps', async () => {
  render(<SalaryGradeManager />)
  const panel = await openGrade(33)
  expect(within(panel).getByText('No active plantilla items assigned to this salary grade yet.')).toBeTruthy()
  expect(within(panel).getByText('Step 2: Not configured')).toBeTruthy()
  expect(within(panel).queryByText(/Step 3:/)).toBeNull()
})
