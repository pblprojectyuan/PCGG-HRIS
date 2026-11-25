// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import ProcessedRequestDetails from './ProcessedRequestDetails'

afterEach(cleanup)

const request = { emp_id: 'EMP-1', employee_name: 'Employee', status: 'Rejected',
  approved_by: 'HR-1', approver_name: 'Reviewer', approved_date: '2026-01-05' }
const renderResult = (user, item = request) => render(<ProcessedRequestDetails
  user={user} request={item} title="Request" reference="REQ-1"
  fields={[[ 'Reason', 'Original request' ]]} remarks="Needs correction" />)

test.each([
  { role: 'Regular Employee', emp_id: 'EMP-1' },
  { role: 'HR Administrator', emp_id: 'HR-1' },
  { role: 'Super Administrator', emp_id: 'SUPER-1' },
])('authorized viewer can inspect a rejected result without decision controls', user => {
  renderResult(user)
  fireEvent.click(screen.getByRole('button', { name: 'View result for REQ-1' }))
  const dialog = screen.getByRole('dialog', { name: 'Request result' })
  expect(dialog.textContent).toContain('Original request')
  expect(dialog.textContent).toContain('Rejected')
  expect(dialog.textContent).toContain('Reviewer')
  expect(dialog.textContent).toContain('2026-01-05')
  expect(dialog.textContent).toContain('Needs correction')
  expect(within(dialog).queryByRole('button', { name: /approve|reject/i })).toBeNull()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a filer who is not the subject cannot open the result', () => {
  renderResult({ role: 'Department Supervisor', emp_id: 'FILER-1' }, { ...request, filed_by: 'FILER-1' })
  expect(screen.queryByRole('button', { name: /view result/i })).toBeNull()
})

test('pending requests do not have a result action', () => {
  renderResult({ role: 'HR Administrator', emp_id: 'HR-1' }, { ...request, status: 'Pending' })
  expect(screen.queryByRole('button', { name: /view result/i })).toBeNull()
})
