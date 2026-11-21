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
    ['mobile_no', '091712345679', '0917-123-4567'],
    ['mobile_no', '+6391712345679', '+63-917-123-4567'],
  ])('formats and limits %s input', (key, value, expected) => {
    expect(formatPDSInput(key, value)).toBe(expected)
    expect(expected.length).toBeLessThanOrEqual(pdsInputMaxLength(key))
  })

  test.each(['0917-123-4567', '+63-917-123-4567'])('normalizes mobile %s', value => {
    expect(fieldError('mobile_no', value)).toBe('')
    expect(normalizeMobile(value)).toBe('+639171234567')
    expect(sanitizePDSForm({ mobile_no: value }).pds.mobile_no).toBe('+639171234567')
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