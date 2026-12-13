// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { generateObSlipForm } from './obSlipForm'

const slip = {
  pass_slip_id: 'PS02318431621', employee_name: 'Jude Cautausan', department: 'Finance and Administration Department',
  destination: 'Taguig', purpose: 'Site visit', date: '2026-11-24', time_out: '07:05', time_in: '10:00',
  status: 'Pending', approver_name: 'Maria Santos',
}

function parse(data) {
  return new DOMParser().parseFromString(generateObSlipForm(data), 'text/html')
}

test('prints two identical copies of the OB-GOS with what the employee filed', () => {
  const doc = parse(slip)
  const copies = [...doc.querySelectorAll('.copy')]
  expect(copies).toHaveLength(2)
  expect(copies[0].innerHTML).toBe(copies[1].innerHTML)
  const text = copies[0].textContent.replace(/\s+/g, ' ')
  for (const expected of ['Official Business-Going Slip', 'PS02318431621', 'Jude Cautausan',
    'Finance and Administration Department', 'Taguig', 'Site visit', 'November 24, 2026',
    'out 7:05 AM · in 10:00 AM', 'Timing-In', 'Timing-out', '(Immediate Supervisor)', 'GUARD ON DUTY',
    '(Signature over Printed Name)']) {
    expect(text).toContain(expected)
  }
  expect(doc.querySelector('style').textContent).toContain('size: 8.5in 13in')
})

test('the approver is only printed once the slip is approved; guard and excuse boxes stay blank', () => {
  const pending = parse(slip).querySelector('.copy')
  expect(pending.textContent).not.toContain('Maria Santos')
  const approved = parse({ ...slip, status: 'Approved' }).querySelector('.copy')
  expect(approved.querySelector('.line').textContent).toBe('Maria Santos')
  expect(approved.querySelectorAll('.box')).toHaveLength(2)
  expect(approved.textContent).toContain('TIME OUT:_________')
})

test('filed text is escaped so it cannot inject markup into the print window', () => {
  const doc = parse({ ...slip, purpose: '<img src=x onerror=alert(1)>', destination: '"><script>alert(1)</script>' })
  expect(doc.querySelector('script')).toBeNull()
  expect(doc.querySelector('img[onerror]')).toBeNull()
  expect(doc.querySelector('.copy').textContent).toContain('<img src=x onerror=alert(1)>')
})

test('optional fields print as blank lines rather than "undefined"', () => {
  const doc = parse({ pass_slip_id: 'PS1', employee_name: 'A B', purpose: 'Errand', date: '2026-01-05' })
  const text = doc.querySelector('.copy').textContent
  expect(text).not.toMatch(/undefined|null|—/)
})
