import { isIsoDate } from '../../utils/dates'

export const HOLIDAY_TYPES = [
  'Regular Holiday',
  'Special Non-Working Holiday',
  'Special Working Holiday',
  'Local Holiday',
]

export const SUSPENSION_TYPES = ['Weather', 'Emergency', 'Government Order', 'Other']

function calendarDateError(value, year, label) {
  if (!value) return `${label} date is required.`
  if (!isIsoDate(value)) return `Enter a valid ${label.toLowerCase()} date.`
  if (!value.startsWith(`${year}-`)) return `Choose a date within ${year}.`
  return null
}

export function validateHolidayForm(data, year) {
  const errors = {}
  const dateError = calendarDateError(data.holiday_date, year, 'Holiday')
  if (dateError) errors.holiday_date = dateError
  if (!data.holiday_name.trim()) {
    errors.holiday_name = 'Holiday name is required.'
  } else if (data.holiday_name.trim().length > 200) {
    errors.holiday_name = 'Holiday name must be 200 characters or fewer.'
  }
  if (!HOLIDAY_TYPES.includes(data.holiday_type)) {
    errors.holiday_type = 'Please select a holiday type.'
  }
  return errors
}

export function validateSuspensionForm(data, year) {
  const errors = {}
  const dateError = calendarDateError(data.suspension_date, year, 'Suspension')
  if (dateError) errors.suspension_date = dateError
  if (!SUSPENSION_TYPES.includes(data.suspension_type)) {
    errors.suspension_type = 'Please select a suspension type.'
  }
  if (typeof data.reason !== 'string' || !data.reason.trim()) {
    errors.reason = 'Reason is required.'
  }
  if (typeof data.affected_areas !== 'string' || !data.affected_areas.trim()) {
    errors.affected_areas = 'Affected areas are required.'
  }
  return errors
}
