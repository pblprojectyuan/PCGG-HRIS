// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import EmployeeTable, { RecordWarning } from './EmployeeTable'

afterEach(cleanup)
const rows = [
  { emp_id: 'DEMO-1', employee_name: 'Juan Reyes', created_at: '2026-01-01' },
  { emp_id: 'DEMO-10', employee_name: 'Juana Cruz', created_at: '2026-02-01' },
  { emp_id: 'DEMO-2', employee_name: 'Ana Santos', created_at: null },
]
function open() {
  return render(<EmployeeTable rows={rows} label="test employees">
    {visible => <table><thead><tr><th>Employee</th></tr></thead>
      <tbody>{visible.map(row => <tr key={row.emp_id}><td>{row.employee_name}</td></tr>)}</tbody></table>}
  </EmployeeTable>)
}
const tableNames = () => within(screen.getByRole('table')).getAllByRole('cell').map(cell => cell.textContent)

test('starts as an icon, expands and focuses the full input, then collapses with Escape', () => {
  open()
  const toggle = screen.getByRole('button', { name: 'Search test employees' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByRole('combobox', { name: /Search/ })).toBeNull()
  fireEvent.click(toggle)
  const input = screen.getByRole('combobox', { name: /Search/ })
  expect(document.activeElement).toBe(input)
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(toggle)
})

test('typing immediately filters rows and offers keyboard-accessible suggestions without a form submit', () => {
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Search test employees' }))
  const input = screen.getByRole('combobox', { name: /Search/ })
  fireEvent.change(input, { target: { value: 'juan' } })
  expect(tableNames()).toEqual(['Juan Reyes', 'Juana Cruz'])
  expect(screen.getAllByRole('option', { selected: false }).filter(option => option.id.includes('option-'))).toHaveLength(2)
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  expect(input.getAttribute('aria-activedescendant')).toBeTruthy()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(tableNames()).toEqual(['Juan Reyes'])
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(input.value).toBe('DEMO-1')
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(tableNames()).toHaveLength(3)
})

test('selecting a suggested employee uses exact ID despite overlapping ID prefixes', () => {
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Search test employees' }))
  fireEvent.change(screen.getByRole('combobox', { name: /Search/ }), { target: { value: 'juan' } })
  fireEvent.click(within(screen.getByRole('listbox')).getByText('Juan Reyes'))
  expect(tableNames()).toEqual(['Juan Reyes'])
})

test('searching and choosing a participant filters records involving that person', () => {
  const reports = [
    { id: 1, title: 'First report', people: [
      { emp_id: 'EMP-1', employee_name: 'Reporter One' },
      { emp_id: 'EMP-2', employee_name: 'Named Person' },
    ] },
    { id: 2, title: 'Second report', people: [
      { emp_id: 'EMP-1', employee_name: 'Reporter One' },
      { emp_id: 'EMP-3', employee_name: 'Other Person' },
    ] },
  ]
  render(<EmployeeTable rows={reports} label="reports" searchPeople={row => row.people}>
    {visible => <table><tbody>{visible.map(row => <tr key={row.id}><td>{row.title}</td></tr>)}</tbody></table>}
  </EmployeeTable>)
  fireEvent.click(screen.getByRole('button', { name: 'Search reports' }))
  const input = screen.getByRole('combobox', { name: /Search reports by name or ID/ })
  fireEvent.change(input, { target: { value: 'Named' } })
  expect(tableNames()).toEqual(['First report'])
  fireEvent.click(within(screen.getByRole('listbox')).getByText('Named Person'))
  expect(input.value).toBe('EMP-2')
  expect(tableNames()).toEqual(['First report'])
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  fireEvent.change(input, { target: { value: 'Reporter' } })
  fireEvent.click(within(screen.getByRole('listbox')).getByText('Reporter One'))
  expect(tableNames()).toEqual(['First report', 'Second report'])
})

test('a background update cannot select a suggestion that no longer exists', () => {
  const content = data => <EmployeeTable rows={data} label="test employees">
    {visible => <table><tbody>{visible.map(row => <tr key={row.emp_id}><td>{row.employee_name}</td></tr>)}</tbody></table>}
  </EmployeeTable>
  const { rerender } = render(content(rows))
  fireEvent.click(screen.getByRole('button', { name: 'Search test employees' }))
  const input = screen.getByRole('combobox', { name: /Search/ })
  fireEvent.change(input, { target: { value: 'juan' } })
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  rerender(content([rows[0]]))
  expect(input.getAttribute('aria-activedescendant')).toBeNull()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(tableNames()).toEqual(['Juan Reyes'])
  expect(input.value).toBe('juan')
})

test('sorts without removing the table and keeps scrolling inside its keyboard-focusable region', () => {
  open()
  const table = screen.getByRole('table')
  expect(tableNames()).toEqual(['Ana Santos', 'Juan Reyes', 'Juana Cruz'])
  const sort = screen.getByRole('combobox', { name: 'Sort test employees' })
  fireEvent.change(sort, { target: { value: 'newest' } })
  expect(tableNames()).toEqual(['Juana Cruz', 'Juan Reyes', 'Ana Santos'])
  fireEvent.change(sort, { target: { value: 'oldest' } })
  expect(tableNames()).toEqual(['Juan Reyes', 'Juana Cruz', 'Ana Santos'])
  expect(screen.getByRole('table')).toBe(table)
  const region = screen.getByRole('region', { name: 'Scrollable test employees' })
  expect(region.tabIndex).toBe(0)
  expect(region.contains(table)).toBe(true)
  expect(screen.queryByTitle('Next page')).toBeNull()
})

test('warning icons communicate missing versus genuinely overdue records without color alone', () => {
  render(<><RecordWarning /><RecordWarning overdue label="Overdue renewal" /></>)
  expect(screen.getByRole('img', { name: 'Missing supporting document' }).textContent).toBe('?')
  expect(screen.getByRole('img', { name: 'Overdue renewal' }).textContent).toBe('!')
})
