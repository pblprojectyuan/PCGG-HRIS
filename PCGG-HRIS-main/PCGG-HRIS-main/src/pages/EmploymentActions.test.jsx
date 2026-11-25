// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import EmploymentActions from './EmploymentActions'
import EmployeeSelect from '../components/EmployeeSelect'

const mocks = vi.hoisted(() => ({ getEmployees: vi.fn(), apiGet: vi.fn(), apiPost: vi.fn() }))
vi.mock('../context/DataContext', () => ({ useData: () => ({ getEmployees: mocks.getEmployees }) }))
vi.mock('../utils/api', () => ({ apiGet: mocks.apiGet, apiPost: mocks.apiPost, apiPut: vi.fn() }))

const employees = [
  { emp_id: 'EMP-30', first_name: 'Zoe', last_name: 'Zulu', status: 'Active' },
  { emp_id: 'EMP-10', first_name: 'Amy', last_name: 'Doe', status: 'Active' },
  { emp_id: 'EMP-2', first_name: 'Amy', last_name: 'doe', status: 'active' },
  { emp_id: 'EMP-4', first_name: 'Ben', last_name: 'Doe', status: 'Active' },
  { emp_id: 'EMP-1', first_name: 'Aaron', last_name: 'Able', status: 'Inactive' },
]

beforeEach(() => {
  vi.resetAllMocks()
  mocks.getEmployees.mockResolvedValue(employees)
  mocks.apiGet.mockImplementation(path => Promise.resolve(path === '/plantilla'
    ? [{ id: 7, occupancy_status: 'VACANT', item_number: '7', position_title: 'ACCOUNTANT I', salary_grade: 12 }]
    : []))
  mocks.apiPost.mockResolvedValue({ status: 'SCHEDULED' })
})
afterEach(cleanup)

async function openPage(action = 'OFFBOARDING') {
  render(<EmploymentActions />)
  await screen.findByText('No offboarding or promotion actions have been recorded.')
  fireEvent.change(screen.getByLabelText('Action'), { target: { value: action } })
  const input = screen.getByRole('combobox', { name: 'Employee' })
  fireEvent.focus(input)
  return input
}

test.each(['OFFBOARDING', 'PROMOTION'])('%s sorts active employees and filters results while typing', async action => {
  const input = await openPage(action)
  const options = () => within(screen.getByRole('listbox')).queryAllByRole('option')
  expect(options().map(option => option.textContent.match(/EMP-\d+/)[0]))
    .toEqual(['EMP-2', 'EMP-10', 'EMP-4', 'EMP-30'])
  fireEvent.change(input, { target: { value: ' DOE ' } })
  expect(options()).toHaveLength(3)
  expect(screen.queryByText('Zulu, Zoe')).toBeNull()
  fireEvent.change(input, { target: { value: 'Doe, Ben' } })
  expect(options()).toHaveLength(1)
  expect(options()[0].textContent).toContain('Doe, Ben')
  fireEvent.change(input, { target: { value: 'EMP-30' } })
  expect(options()).toHaveLength(1)
  expect(options()[0].textContent).toContain('Zulu, Zoe')
  fireEvent.change(input, { target: { value: 'no match' } })
  expect(options()).toHaveLength(0)
  expect(screen.getByText('No employees found')).toBeTruthy()
  fireEvent.change(input, { target: { value: '' } })
  expect(options()).toHaveLength(4)
})

test('requires a matching selection and submits its employee ID rather than search text', async () => {
  const input = await openPage()
  fireEvent.change(input, { target: { value: 'Zoe' } })
  const form = screen.getByRole('button', { name: 'Schedule offboarding' }).closest('form')
  fireEvent.submit(form)
  expect(mocks.apiPost).not.toHaveBeenCalled()
  expect(input.checkValidity()).toBe(false)
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(input.value).toBe('Zulu, Zoe')
  expect(input.checkValidity()).toBe(true)
  fireEvent.click(input)
  expect(screen.getByRole('listbox')).toBeTruthy()
  fireEvent.keyDown(input, { key: 'Escape' })
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Dummy test action' } })
  fireEvent.submit(form)
  await waitFor(() => expect(mocks.apiPost).toHaveBeenCalledWith('/employment-actions',
    expect.objectContaining({ action_type: 'OFFBOARDING', emp_id: 'EMP-30' })))
})

test('editing the search clears the selected employee and promotion terms until a new result is chosen', async () => {
  const input = await openPage('PROMOTION')
  fireEvent.mouseDown(screen.getByRole('option', { name: /Zulu, Zoe/ }))
  const position = screen.getByLabelText('New plantilla position')
  fireEvent.change(position, { target: { value: '7' } })
  fireEvent.change(screen.getByLabelText('New salary step'), { target: { value: '3' } })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'Ben' } })
  expect(position.value).toBe('')
  expect(position.disabled).toBe(true)
  expect(screen.getByLabelText('New salary step').value).toBe('1')
  expect(input.checkValidity()).toBe(false)
  fireEvent.mouseDown(screen.getByRole('option', { name: /Doe, Ben/ }))
  expect(input.value).toBe('Doe, Ben')
  expect(position.disabled).toBe(false)
  expect(input.checkValidity()).toBe(true)
})

test('promotion explains missing information and submits valid terms', async () => {
  await openPage('PROMOTION')
  const submit = screen.getByRole('button', { name: 'Schedule promotion' })
  expect(submit.disabled).toBe(false)
  fireEvent.click(submit)
  expect(screen.getByRole('alert').textContent).toContain('Select an active employee')
  fireEvent.mouseDown(screen.getByRole('option', { name: /Zulu, Zoe/ }))
  const date = screen.getByLabelText('Promotion cutoff date')
  fireEvent.change(date, { target: { value: '2099-12-24' } })
  fireEvent.click(submit)
  expect(screen.getByRole('alert').textContent).toContain('15th or 30th')
  fireEvent.change(date, { target: { value: '2099-12-15' } })
  fireEvent.click(submit)
  expect(screen.getByRole('alert').textContent).toContain('Select an available promotion position')
  fireEvent.change(screen.getByLabelText('New plantilla position'), { target: { value: '7' } })
  fireEvent.click(submit)
  expect(screen.getByRole('alert').textContent).toContain('Enter a reason')
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Promotion' } })
  mocks.apiPost.mockResolvedValue({ status: 'SCHEDULED', apply_on: '2099-12-16' })
  fireEvent.click(submit)
  await waitFor(() => expect(mocks.apiPost).toHaveBeenCalledWith('/employment-actions', {
    action_type: 'PROMOTION', emp_id: 'EMP-30', effective_date: '2099-12-15',
    reason: 'Promotion', target_plantilla_id: 7, target_step: 1,
  }))
  expect(await screen.findByText('Employment action scheduled; changes apply on 2099-12-16.')).toBeTruthy()
})

test('shows why promotion is unavailable when no position is vacant', async () => {
  mocks.apiGet.mockResolvedValue([])
  await openPage('PROMOTION')
  fireEvent.mouseDown(screen.getByRole('option', { name: /Zulu, Zoe/ }))
  expect(screen.getByText('No vacant plantilla positions are available for promotion.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Promotion cutoff date'), { target: { value: '2099-12-15' } })
  fireEvent.click(screen.getByRole('button', { name: 'Schedule promotion' }))
  expect(screen.getByRole('alert').textContent).toContain('Select an available promotion position')
  expect(mocks.apiPost).not.toHaveBeenCalled()
})

test('reports a saved action separately when refreshing its history fails', async () => {
  await openPage('PROMOTION')
  fireEvent.mouseDown(screen.getByRole('option', { name: /Zulu, Zoe/ }))
  fireEvent.change(screen.getByLabelText('Promotion cutoff date'), { target: { value: '2099-12-15' } })
  fireEvent.change(screen.getByLabelText('New plantilla position'), { target: { value: '7' } })
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Promotion' } })
  mocks.getEmployees.mockRejectedValue(new Error('Network unavailable'))
  fireEvent.click(screen.getByRole('button', { name: 'Schedule promotion' }))
  expect((await screen.findByRole('alert')).textContent).toContain('The action was saved')
  expect(screen.getByRole('alert').textContent).toContain('Do not submit it again')
  expect(screen.getByRole('status').textContent).toContain('Employment action scheduled')
  expect(mocks.apiPost).toHaveBeenCalledTimes(1)
})

test('existing optional employee filters retain their all-employees choice and selection while typing', () => {
  const onChange = vi.fn()
  render(<EmployeeSelect employees={employees} value="EMP-30" onChange={onChange} />)
  const input = screen.getByRole('combobox')
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: 'Ben' } })
  expect(onChange).not.toHaveBeenCalled()
  expect(screen.getByRole('option', { name: 'All Employees' })).toBeTruthy()
  expect(screen.getByRole('option', { name: /Ben Doe/ })).toBeTruthy()
  expect(input.checkValidity()).toBe(true)
  fireEvent.change(input, { target: { value: '' } })
  expect(onChange).toHaveBeenCalledWith('')
})
