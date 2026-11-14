import { fieldError, normalizeMobile, sanitizePDSForm } from '../../utils/pdsValidation'

export const PROFILE_CONTACT_KEYS = ['email', 'mobile_no', 'telephone_no']

export function profileContactValues(employee) {
  return Object.fromEntries(PROFILE_CONTACT_KEYS.map(key => [key, String(employee?.pds?.[key] ?? '')]))
}

export function profileContactErrors(values) {
  return Object.fromEntries(PROFILE_CONTACT_KEYS.map(key => [key, fieldError(key, values[key].trim())]))
}

export function prepareProfileContactUpdate(employee, values) {
  const errors = profileContactErrors(values)
  const error = Object.values(errors).find(Boolean)
  if (error) throw new RangeError(error)
  const contact = Object.fromEntries(PROFILE_CONTACT_KEYS.map(key => [key, values[key].trim()]))
  contact.mobile_no = normalizeMobile(contact.mobile_no)
  // The existing employee API replaces the entire PDS, not individual fields.
  const pds = { ...employee.pds, ...contact }
  const { changes } = sanitizePDSForm(pds)
  if (changes.length) {
    throw new RangeError('Your existing PDS needs review before these details can be saved. Open your full PDS and ask HR to correct the flagged values. Nothing was saved.')
  }
  return { pds }
}
