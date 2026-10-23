import { describe, expect, test } from 'vitest'
import { minimumLicenseExpiry, validateLicenseDates } from './license-validation'

const today = '2026-10-23'

describe('renewal date validation', () => {
  test.each([
    ['', '', 'Issue date is required.'],
    ['2026-02-30', '', 'Issue date must be a valid date.'],
    ['2020-01-01', '2026-02-30', 'Expiration date must be a valid date.'],
    ['2026-10-24', '2026-10-24', 'Expiration date must be after the issue date.'],
    ['2026-10-25', '2026-10-24', 'Expiration date must be after the issue date.'],
    ['2020-01-01', '2026-10-23', 'Expiration date must be in the future.'],
    ['2020-01-01', '2026-10-22', 'Expiration date must be in the future.'],
  ])('rejects issue %s and expiry %s', (issue_date, expiration_date, message) => {
    expect(validateLicenseDates({ issue_date, expiration_date }, null, today)).toContain(message)
  })

  test.each(['', null, '2026-10-24'])('allows past issue and permitted expiration %j', expiration_date => {
    expect(validateLicenseDates({ issue_date: '2020-01-01', expiration_date }, null, today)).toBeNull()
  })

  test('keeps historical dates unchanged but revalidates date edits', () => {
    const existing = { issue_date: '2020-01-01', expiration_date: '2021-01-01' }
    expect(validateLicenseDates(existing, existing, today)).toBeNull()
    expect(validateLicenseDates({ ...existing, expiration_date: '2021-02-01' }, existing, today)).toContain('in the future')
    expect(validateLicenseDates({ ...existing, issue_date: '2020-02-01' }, existing, today)).toContain('in the future')
  })

  test.each([
    ['2020-01-01', '2026-10-23', '2026-10-24'],
    ['2026-10-30', '2026-10-23', '2026-10-31'],
    ['', '2026-12-31', '2027-01-01'],
    ['2028-02-28', '2028-02-28', '2028-02-29'],
    ['2028-02-29', '2028-02-29', '2028-03-01'],
  ])('minimum expiry follows the later of issue and today', (issue, current, minimum) => {
    expect(minimumLicenseExpiry(issue, current)).toBe(minimum)
  })
})
