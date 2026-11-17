import { describe, expect, test } from 'vitest'
import { fieldError, sanitizePDSForm } from './pdsValidation'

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

  test('clears TIN values that do not contain 9–12 digits', () => {
    const result = sanitizePDSForm({ tin_no: '1234567890123' })

    expect(result.pds.tin_no).toBe('')
    expect(result.changes[0]).toContain('must contain 9 to 12 digits')
    expect(fieldError('tin_no', '1234567890123')).toBe('Must contain 9 to 12 digits')
  })
})