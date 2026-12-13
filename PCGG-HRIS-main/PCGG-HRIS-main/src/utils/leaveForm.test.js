// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import { formatInclusiveDates, generateLeaveApplicationForm } from './leaveForm'

const base = {
  leave_id: 'LV001ABC', leave_code: 'VL', leave_type: 'Vacation Leave', status: 'Pending',
  first_name: 'Juan', last_name: 'Dela Cruz', middle_name: 'Santos', office_department: 'Legal Department',
  position_at_filing: 'Attorney III', salary_at_filing: 60000, date_filed: '2027-02-01',
  leave_details: { location: 'abroad', location_detail: 'Tokyo, Japan' }, start_date: '2027-03-01', end_date: '2027-03-05',
  days: 4, commutation: 'Requested', hr_action: null,
}
const parse = (app, meta) => new DOMParser().parseFromString(generateLeaveApplicationForm(app, meta), 'text/html')
const checkedLabels = doc => [...doc.querySelectorAll('.box')].filter(box => box.textContent)
  .map(box => box.parentElement.textContent.replace('\u2713', '').trim())

describe('CS Form No. 6 print', () => {
  test('fills items 1–6.D from the application and ticks the matching boxes', () => {
    const doc = parse(base, { generatedAt: '2027-02-01 10:00', generatedBy: 'HR Admin' })
    const text = doc.body.textContent.replace(/\s+/g, ' ')
    for (const expected of ['APPLICATION FOR LEAVE', 'Legal Department', 'Dela Cruz', 'Juan', 'Santos', 'February 1, 2027',
      'Attorney III', '\u20b160,000.00', '4 working day(s)', 'March 1 \u2013 5, 2027', 'Tokyo, Japan',
      'INSTRUCTIONS AND REQUIREMENTS', 'Generated from PCGG HRIS 2027-02-01 10:00 by HR Admin']) {
      expect(text).toContain(expected)
    }
    expect(checkedLabels(doc)).toEqual([
      expect.stringMatching(/^Vacation Leave/), expect.stringMatching(/^Abroad/), 'Requested',
    ])
    expect(doc.querySelectorAll('.page')).toHaveLength(2)
  })

  test('7.A–7.D stay blank until HR acts, then show the certification and decision', () => {
    const pending = parse(base)
    expect([...pending.querySelectorAll('.credits td')].slice(4).every(cell => !cell.textContent || /Earned|Less|Balance/.test(cell.textContent))).toBe(true)
    const approved = parse({ ...base, status: 'Approved', hr_action: {
      as_of_date: '2027-02-03', vl_earned: 3.5, vl_less: 3, vl_balance: 0.5, sl_earned: 10, sl_less: 0, sl_balance: 10,
      approved_days_with_pay: 3, approved_days_without_pay: 1, recommendation: 'For approval',
    } })
    const credits = [...approved.querySelectorAll('.credits tr')].map(row => [...row.cells].map(cell => cell.textContent))
    expect(credits.slice(1)).toEqual([['Total Earned', '3.5', '10'], ['Less this application', '3', '0'], ['Balance', '0.5', '10']])
    expect(approved.body.textContent).toContain('February 3, 2027')
    expect(checkedLabels(approved)).toContain('For approval')
    const rejected = parse({ ...base, status: 'Rejected', hr_action: { as_of_date: '2027-02-03', disapproval_reason: 'Exigency of service' } })
    expect(checkedLabels(rejected).some(label => label.startsWith('For disapproval'))).toBe(true)
    expect(rejected.body.textContent.match(/Exigency of service/g)).toHaveLength(2)
  })

  test('monetization ticks Others/Other purpose and shows the credits instead of dates', () => {
    const doc = parse({ ...base, leave_code: 'MONETIZATION', leave_type: 'Monetization of Leave Credits', start_date: null, end_date: null,
      leave_details: { vl_days: 5, sl_days: 3 } })
    expect(checkedLabels(doc)).toContain('Monetization of Leave Credits')
    expect(doc.body.textContent).toContain('8 day(s) \u2014 VL 5, SL 3')
  })

  test('legacy vacation details still print, and filed text is escaped', () => {
    const legacy = parse({ ...base, leave_code: null, leave_details: { vacation_where: 'Within the Philippines', vacation_where_text: 'Palawan' } })
    expect(legacy.body.textContent).toContain('Palawan')
    const hostile = parse({ ...base, leave_code: 'SL', leave_details: { sick_setting: 'in_hospital', illness: '<img src=x onerror=alert(1)>' } })
    expect(hostile.querySelector('img[onerror]')).toBeNull()
    expect(hostile.body.textContent).toContain('<img src=x onerror=alert(1)>')
  })

  test.each([
    ['2027-03-01', '2027-03-01', 'March 1, 2027'],
    ['2027-03-30', '2027-04-02', 'March 30 \u2013 April 2, 2027'],
    ['2027-12-30', '2028-01-03', 'December 30, 2027 \u2013 January 3, 2028'],
    [null, null, ''],
  ])('formats inclusive dates %s..%s', (start, end, expected) => {
    expect(formatInclusiveDates(start, end)).toBe(expected)
  })
})
