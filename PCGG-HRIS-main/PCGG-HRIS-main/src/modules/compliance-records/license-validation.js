import { todayManila, isIsoDate as validDate } from '../../utils/dates'

export const LICENSE_STATUSES = ['Active', 'Expired', 'Suspended', 'Revoked']

export function validateLicenseDates(data, existing = null, today = todayManila()) {
  if (!data.issue_date) return 'Issue date is required.'
  if (!validDate(data.issue_date)) return 'Issue date must be a valid date.'
  if (!data.expiration_date) return null
  if (!validDate(data.expiration_date)) return 'Expiration date must be a valid date.'
  if (data.expiration_date <= data.issue_date) return 'Expiration date must be after the issue date.'

  const unchangedDates = existing &&
    data.issue_date === existing.issue_date &&
    data.expiration_date === existing.expiration_date
  if (data.expiration_date <= today && !unchangedDates) {
    return 'Expiration date must be in the future. Update the validity date in PDS for a linked entry.'
  }
  return null
}

export function minimumLicenseExpiry(issueDate, today = todayManila()) {
  const floor = validDate(issueDate) && issueDate > today ? issueDate : today
  const date = new Date(`${floor}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}
