import { describe, expect, test } from 'vitest'
import { fieldError, formatPDSInput, pdsInputMaxLength, normalizeMobile, sanitizePDSForm } from './pdsValidation'

describe('client PDS TIN validation', () => {
  test.each([
    ['123456789', '123456789'],
    ['234567890000', '234567890000'],
    ['123-456-789-000', '123456789000'],
  ])('accepts and normalizes TIN %s', (value, normalized) => {
    const result = sanitizePDSForm({ tin_no: value })

    expect(result.pds.tin_no).toBe(normalized)
    expect(result.changes).toEqual([])
    expect(fieldError('tin_no', value)).toBe('')
  })

  test.each([
    ['umid_id', '1234567890129', '1234-5678901-2'],
    ['pagibig_id', '1234567890129', '1234-5678-9012'],
    ['philhealth_no', '1234567890129', '12-345678901-2'],
    ['philsys_no', '12345678901234569', '1234-5678-9012-3456'],
    ['sss_no', '12345678901', '12-3456789-0'],
    ['gsis_no', '12345678901', '1234567890'],
    ['tin_no', '1234567890123', '123-456-789-012'],
    ['mobile_no', '0917-123-45679', '091712345679'],
    ['mobile_no', '+63-917-123-4567', '+639171234567'],
    ['telephone_no', '(034) 433-7788', '0344337788'],
  ])('formats and limits %s input', (key, value, expected) => {
    expect(formatPDSInput(key, value)).toBe(expected)
    expect(expected.length).toBeLessThanOrEqual(pdsInputMaxLength(key))
  })

  test.each([
    ['09171234567', '+639171234567'],
    ['+639171234567', '+639171234567'],
    ['+14155552671', '+14155552671'],
    ['+447911123456', '+447911123456'],
  ])('accepts and normalizes mobile %s for its country', (value, normalized) => {
    expect(fieldError('mobile_no', value)).toBe('')
    expect(normalizeMobile(value)).toBe(normalized)
    expect(sanitizePDSForm({ mobile_no: value }).pds.mobile_no).toBe(normalized)
  })

  test.each([
    ['0917-123-4567', /no spaces or hyphens/],
    ['+9991234567', /Unknown country calling code/],
    ['+6391712345', /Not a valid Philippines \(\+63\) number/],
    ['+4479111234', /Not a valid .*\+44/],
    ['0344337788', /not a Philippines \(\+63\) mobile number/],
  ])('rejects mobile %s', (value, message) => {
    expect(fieldError('mobile_no', value)).toMatch(message)
  })

  test('validates telephone numbers internationally and normalizes legacy punctuation on save', () => {
    expect(fieldError('telephone_no', '0344337788')).toBe('')
    expect(fieldError('telephone_no', '+11234567890')).toMatch(/Not a valid .*\+1/)
    expect(fieldError('telephone_no', '(034) 433-7788')).toMatch(/no spaces or hyphens/)
    expect(sanitizePDSForm({ telephone_no: '(034) 433-7788' }).pds.telephone_no).toBe('+63344337788')
    const invalid = sanitizePDSForm({ telephone_no: '12345' })
    expect(invalid.pds.telephone_no).toBe('')
    expect(invalid.changes[0]).toMatch(/Telephone No\./)
  })

  test.each([
    ['asfmkpiasfkm@gmail.asdasd', /not a recognized email domain/],
    ['name@sample.test', /not a recognized email domain/],
    ['name..dot@sample.org', /name@domain\.com/],
    ['name@domain', /name@domain\.com/],
  ])('rejects email %s', (value, message) => {
    expect(fieldError('email', value)).toMatch(message)
  })

  test.each(['name@gmail.com', 'first.last@pcgg.gov.ph', 'a+tag@sub.example.co.uk'])('accepts email %s', value => {
    expect(fieldError('email', value)).toBe('')
  })

  test('validates PCNs without clearing legacy values', () => {
    expect(fieldError('philsys_no', '1234-5678-9012-3456')).toBe('')
    expect(fieldError('philsys_no', '1234567890123456')).toBe('')
    expect(fieldError('philsys_no', '1234')).toMatch(/16 digits/)
    expect(sanitizePDSForm({ philsys_no: 'legacy' }).pds.philsys_no).toBe('legacy')
  })

  test('clears TIN values that do not contain 9–12 digits', () => {
    const result = sanitizePDSForm({ tin_no: '1234567890123' })

    expect(result.pds.tin_no).toBe('')
    expect(result.changes[0]).toContain('must contain 9 to 12 digits')
    expect(fieldError('tin_no', '1234567890123')).toBe('Must contain 9 to 12 digits')
  })
})