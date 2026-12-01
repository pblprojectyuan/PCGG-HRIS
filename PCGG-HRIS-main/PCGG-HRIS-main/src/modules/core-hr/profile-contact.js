import { fieldError, normalizeMobile } from '../../utils/pdsValidation'
import { normalizeStoredPhone } from '../../utils/contactValidation'

export const PROFILE_CONTACT_KEYS = ['email', 'mobile_no', 'telephone_no']

const PHONE_KINDS = { mobile_no: 'mobile', telephone_no: 'telephone' }

/** Reads only the PDS contact email, mobile and telephone values; valid legacy phone formats display normalized. */
export function profileContactValues(employee) {
  return Object.fromEntries(PROFILE_CONTACT_KEYS.map(key => {
    const value = String(employee?.pds?.[key] ?? '')
    return [key, PHONE_KINDS[key] ? normalizeStoredPhone(value, PHONE_KINDS[key]) || value : value]
  }))
}

export function profileContactErrors(values) {
  return Object.fromEntries(PROFILE_CONTACT_KEYS.map(key => [key, fieldError(key, values[key].trim())]))
}

/** Builds the contact-only payload; no other PDS field is sent or overwritten. */
export function prepareProfileContactUpdate(values) {
  const errors = profileContactErrors(values)
  const error = Object.values(errors).find(Boolean)
  if (error) throw new RangeError(error)
  const contact = Object.fromEntries(PROFILE_CONTACT_KEYS.map(key => [key, values[key].trim()]))
  contact.mobile_no = contact.mobile_no ? normalizeMobile(contact.mobile_no) : ''
  contact.telephone_no = contact.telephone_no ? normalizeStoredPhone(contact.telephone_no) : ''
  return contact
}
