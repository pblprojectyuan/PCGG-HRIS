import { describe, expect, test } from 'vitest'
import { HOLIDAY_TYPES, SUSPENSION_TYPES, validateHolidayForm, validateSuspensionForm } from './holiday-validation'
import guides from '../../data/guideContent.json'
import { validateGuideContent } from '../../utils/guideValidation'

const valid = { holiday_date: '2026-12-25', holiday_name: 'Christmas', holiday_type: 'Regular Holiday' }

describe('holiday form validation', () => {
  test('reports every missing required field together', () => {
    expect(validateHolidayForm({ holiday_date: '', holiday_name: '', holiday_type: '' }, 2026)).toEqual({
      holiday_date: 'Holiday date is required.',
      holiday_name: 'Holiday name is required.',
      holiday_type: 'Please select a holiday type.',
    })
  })

  test.each([
    [{ holiday_date: '2026-02-30' }, 'holiday_date', 'Enter a valid holiday date.'],
    [{ holiday_date: '2027-01-01' }, 'holiday_date', 'Choose a date within 2026.'],
    [{ holiday_name: '   ' }, 'holiday_name', 'Holiday name is required.'],
    [{ holiday_name: 'a'.repeat(201) }, 'holiday_name', 'Holiday name must be 200 characters or fewer.'],
    [{ holiday_type: 'Unknown' }, 'holiday_type', 'Please select a holiday type.'],
  ])('rejects invalid field values %j', (overrides, field, message) => {
    expect(validateHolidayForm({ ...valid, ...overrides }, 2026)[field]).toBe(message)
  })

  test.each(HOLIDAY_TYPES)('accepts supported type %s with an optional description', holiday_type => {
    expect(validateHolidayForm({ ...valid, holiday_type, description: '', is_nationwide: false }, 2026)).toEqual({})
  })

  test('allows historical dates and valid leap dates within the selected year', () => {
    expect(validateHolidayForm({ ...valid, holiday_date: '2020-12-25' }, 2020)).toEqual({})
    expect(validateHolidayForm({ ...valid, holiday_date: '2028-02-29' }, 2028)).toEqual({})
  })
})

describe('work suspension form validation', () => {
  const validSuspension = {
    suspension_date: '2026-10-23', suspension_type: 'Weather',
    reason: 'Heavy rain', affected_areas: 'Metro Manila',
  }

  test('reports all four missing fields', () => {
    expect(validateSuspensionForm({
      suspension_date: '', suspension_type: '', reason: '', affected_areas: '',
    }, 2026)).toEqual({
      suspension_date: 'Suspension date is required.',
      suspension_type: 'Please select a suspension type.',
      reason: 'Reason is required.',
      affected_areas: 'Affected areas are required.',
    })
  })

  test.each([
    [{ suspension_date: '2026-02-30' }, 'suspension_date', 'Enter a valid suspension date.'],
    [{ suspension_date: '2025-01-01' }, 'suspension_date', 'Choose a date within 2026.'],
    [{ suspension_date: '2027-01-01' }, 'suspension_date', 'Choose a date within 2026.'],
    [{ suspension_type: 'Typhoon' }, 'suspension_type', 'Please select a suspension type.'],
    [{ reason: '   ' }, 'reason', 'Reason is required.'],
    [{ reason: '\n\t' }, 'reason', 'Reason is required.'],
    [{ reason: null }, 'reason', 'Reason is required.'],
    [{ reason: 123 }, 'reason', 'Reason is required.'],
    [{ affected_areas: '   ' }, 'affected_areas', 'Affected areas are required.'],
    [{ affected_areas: '\n\t' }, 'affected_areas', 'Affected areas are required.'],
    [{ affected_areas: null }, 'affected_areas', 'Affected areas are required.'],
    [{ affected_areas: {} }, 'affected_areas', 'Affected areas are required.'],
  ])('rejects invalid suspension fields %j', (overrides, field, message) => {
    expect(validateSuspensionForm({ ...validSuspension, ...overrides }, 2026)[field]).toBe(message)
  })

  test.each(SUSPENSION_TYPES)('accepts a complete suspension of type %s', suspension_type => {
    expect(validateSuspensionForm({ ...validSuspension, suspension_type }, 2026)).toEqual({})
  })

  test('preserves historical dates and leap dates in their own years', () => {
    expect(validateSuspensionForm({ ...validSuspension, suspension_date: '2020-01-01' }, 2020)).toEqual({})
    expect(validateSuspensionForm({ ...validSuspension, suspension_date: '2028-02-29' }, 2028)).toEqual({})
  })

  test('provides a valid page guide for the required-field workflow', () => {
    expect(validateGuideContent(guides['holiday-manager'])).toEqual([])
    expect(guides['holiday-manager'].workflows[0].steps.join(' ')).toContain('Reason and Affected Areas')
  })
})
