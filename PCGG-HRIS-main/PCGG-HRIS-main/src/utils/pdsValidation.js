/**
 * PDS (CS Form No. 212) client-side validation & sanitization.
 *
 * Mirrors server/utils/pdsValidation.js so users get immediate feedback in
 * the form instead of waiting for a round trip to the API. The backend is
 * still the source of truth — these are the same rules, kept in sync by
 * hand since the client and server are separate npm packages here.
 *
 * Hotfix policy: invalid values are *cleared*, not just flagged — see
 * `sanitizePDSForm`, used by EmployeeDetail's Save handler.
 *
 * Telephone/landline numbers remain flexible free text.
 */

export const REGEX = {
  TIN: /^\d{9,12}$/,
  SSS: /^\d{2}-\d{7}-\d{1}$/,
  GSIS: /^\d{10}$/,
  PAGIBIG: /^\d{4}-\d{4}-\d{4}$/,
  PHILHEALTH: /^\d{2}-\d{9}-\d{1}$/,
  AGENCY_NO: /^[A-Za-z0-9-]{4,20}$/,
  // UMID Common Reference Number (CRN) — 12 digits, format ####-#######-#
  UMID: /^\d{4}-\d{7}-\d{1}$/,
  PCN: /^(?:\d{16}|\d{4}(?:[- ]\d{4}){3})$/,
  MOBILE: /^(?:\+63|0)9\d{9}$/,
  EMAIL: /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/,
  YEAR: /^\d{4}$/,
  // Units Earned — numeric/decimal only, non-negative (e.g. "3", "18", "45.5")
  UNITS: /^\d+(\.\d+)?$/,
}

export const NAME_EXTENSIONS = ['', 'Jr.', 'Sr.', 'I', 'II', 'III', 'IV', 'Other']
// Display labels for the Name Extension dropdown (stored value stays 'Other').
export const NAME_EXTENSION_LABELS = { '': 'N/A', Other: 'Other (3rd, 4th, 5th, etc.)' }
export const CITIZENSHIP_TYPES = ['Filipino', 'Dual Citizenship', 'Other']
const BLOCKED_TLDS = new Set(['con', 'cim', 'comm', 'gmial', 'yaho', 'test', 'invalid', 'example'])

function isBlank(v) { return v === undefined || v === null || v === '' }

const INPUT_GROUPS = {
  umid_id: [4, 7, 1], pagibig_id: [4, 4, 4], philhealth_no: [2, 9, 1],
  philsys_no: [4, 4, 4, 4], sss_no: [2, 7, 1], gsis_no: [10], tin_no: [3, 3, 3, 3],
}

export function formatPDSInput(key, value) {
  const international = key === 'mobile_no' && String(value).trimStart().startsWith('+')
  const groups = key === 'mobile_no' ? (international ? [2, 3, 3, 4] : [4, 3, 4]) : INPUT_GROUPS[key]
  if (!groups) return value
  const digits = String(value).replace(/\D/g, '').slice(0, groups.reduce((sum, size) => sum + size, 0))
  let offset = 0
  const parts = groups.map(size => {
    const part = digits.slice(offset, offset + size)
    offset += size
    return part
  }).filter(Boolean)
  return (international ? '+' : '') + parts.join('-')
}

export function pdsInputMaxLength(key) {
  if (key === 'mobile_no') return 16
  const groups = INPUT_GROUPS[key]
  return groups ? groups.reduce((sum, size) => sum + size, 0) + groups.length - 1 : undefined
}

export function updateFormattedPDSInput(key, event, previous, setValue) {
  const input = event.target
  let value = input.value
  let cursor = input.selectionStart
  if (pdsInputMaxLength(key) && cursor !== null && event.nativeEvent.inputType === 'deleteContentBackward' &&
      previous?.[cursor] === '-' && previous.slice(0, cursor) + previous.slice(cursor + 1) === value && cursor > 0) {
    value = value.slice(0, cursor - 1) + value.slice(cursor)
    cursor--
  }
  const formatted = formatPDSInput(key, value)
  setValue(formatted)
  if (pdsInputMaxLength(key) && cursor !== null && document.activeElement === input) {
    const charactersBeforeCursor = (value.slice(0, cursor).match(/[\d+]/g) || []).length
    let position = 0
    let count = 0
    while (position < formatted.length && count < charactersBeforeCursor) {
      if (/[\d+]/.test(formatted[position])) count++
      position++
    }
    requestAnimationFrame(() => { if (document.activeElement === input) input.setSelectionRange(position, position) })
  }
}

function mobileDigits(value) {
  return String(value).trim().replace(/[\s()-]/g, '')
}

function parseDate(value) {
  if (isBlank(value)) return null
  const d = new Date(value)
  return isNaN(d.getTime()) ? null : d
}

/** Inclusive-day duration * 24. Returns null if either date is missing/invalid. */
export function maxPossibleHours(fromDate, toDate) {
  const from = parseDate(fromDate)
  const to = parseDate(toDate)
  if (!from || !to || to < from) return null
  const days = Math.floor((to - from) / 86400000) + 1
  return days * 24
}

/** Returns an error string for a single field, or '' if valid. Used for inline field hints. */
export function fieldError(key, value) {
  if (isBlank(value)) return ''
  switch (key) {
    case 'tin_no': return REGEX.TIN.test(String(value).replace(/\D/g, '')) ? '' : 'Must contain 9 to 12 digits'
    case 'sss_no': return REGEX.SSS.test(value) ? '' : 'Format: 12-3456789-0'
    case 'gsis_no': return REGEX.GSIS.test(value) ? '' : 'Must be exactly 10 digits'
    case 'pagibig_id': return REGEX.PAGIBIG.test(value) ? '' : 'Format: 1234-5678-9012'
    case 'philhealth_no': return REGEX.PHILHEALTH.test(value) ? '' : 'Format: 12-345678901-2'
    case 'agency_employee_no': return REGEX.AGENCY_NO.test(value) ? '' : '4-20 letters/numbers'
    case 'umid_id': return REGEX.UMID.test(value) ? '' : 'Format: 0000-0000000-0 (12-digit CRN)'
    case 'philsys_no': return REGEX.PCN.test(String(value).trim()) ? '' : 'Must contain 16 digits (e.g. 1234-5678-9012-3456)'
    case 'mobile_no': return REGEX.MOBILE.test(mobileDigits(value)) ? '' : 'Format: 0917-123-4567 or +63-917-123-4567'
    case 'height_cm': {
      const h = Number(value)
      return (isNaN(h) || h < 50 || h > 250) ? 'Must be between 50 and 250 cm' : ''
    }
    case 'units_earned': return REGEX.UNITS.test(value) ? '' : 'Numbers only (e.g. 3, 18, 45.5)'
    case 'email': {
      if (!REGEX.EMAIL.test(value)) return 'Not a valid email address'
      const tld = value.split('.').pop().toLowerCase()
      return BLOCKED_TLDS.has(tld) ? `Invalid or misspelled domain (.${tld})` : ''
    }
    default: return ''
  }
}

/** Normalizes a mobile number to E.164, or returns the raw value if invalid (caller should clear it). */
export function normalizeMobile(value) {
  if (isBlank(value)) return value
  const normalized = mobileDigits(value)
  if (!REGEX.MOBILE.test(normalized)) return value
  return normalized.startsWith('0') ? `+63${normalized.slice(1)}` : normalized
}

/** Sanitizes a `{ name_extension, name_extension_other }`-shaped object (self, father, spouse, mother). */
function sanitizeNameExtension(obj, label, changes) {
  const out = { ...obj }
  if (!NAME_EXTENSIONS.includes(out.name_extension || '')) {
    changes.push(`${label} Name Extension "${out.name_extension}" is not a recognized value. Reset to N/A.`)
    out.name_extension = ''
  }
  if (out.name_extension === 'Other' && isBlank(out.name_extension_other)) {
    changes.push(`${label} Name Extension "Other" was selected without a value. Reset to N/A.`)
    out.name_extension = ''
  }
  if (out.name_extension !== 'Other') out.name_extension_other = ''
  return out
}

/**
 * Sanitizes a full `pds` object — clears any value that fails validation
 * instead of leaving it staged for submission. Returns `{ pds, changes }`
 * where `changes` is a list of human-readable messages describing what was
 * cleared and why (empty = nothing changed / valid). Never throws. Mirrors
 * server/utils/pdsValidation.js `sanitizePDS`.
 */
export function sanitizePDSForm(pdsInput) {
  const changes = []
  if (!pdsInput) return { pds: pdsInput, changes }
  let pds = { ...pdsInput }

  // Name Extension dropdown — Self, Father, Spouse, Mother
  pds = { ...pds, ...sanitizeNameExtension(pds, 'Employee', changes) }
  if (pds.father) pds.father = sanitizeNameExtension(pds.father, "Father's", changes)
  if (pds.spouse) pds.spouse = sanitizeNameExtension(pds.spouse, "Spouse's", changes)
  if (pds.mother) pds.mother = sanitizeNameExtension(pds.mother, "Mother's", changes)

  // Height
  if (!isBlank(pds.height_cm)) {
    const h = Number(pds.height_cm)
    if (isNaN(h) || h < 50 || h > 250) {
      changes.push(`Height "${pds.height_cm}" cm is outside the valid range (50-250 cm). Field cleared.`)
      pds.height_cm = ''
    }
  }

  // Government IDs
  const clearIfInvalid = (key, regex, label) => {
    const candidate = key === 'tin_no'
      ? String(pds[key]).replace(/\D/g, '')
      : String(pds[key]).trim()
    if (!isBlank(pds[key]) && !regex.test(candidate)) {
      changes.push(`${label} "${pds[key]}" is an invalid format. Field cleared.`)
      pds[key] = ''
    }
  }
  if (!isBlank(pds.tin_no)) {
    const digits = String(pds.tin_no).replace(/\D/g, '')
    if (REGEX.TIN.test(digits)) pds.tin_no = digits
    else {
      changes.push(`TIN No. "${pds.tin_no}" must contain 9 to 12 digits. Field cleared.`)
      pds.tin_no = ''
    }
  }
  clearIfInvalid('sss_no', REGEX.SSS, 'SSS No.')
  clearIfInvalid('gsis_no', REGEX.GSIS, 'GSIS BP No.')
  clearIfInvalid('pagibig_id', REGEX.PAGIBIG, 'PAG-IBIG (MID) No.')
  clearIfInvalid('philhealth_no', REGEX.PHILHEALTH, 'PhilHealth No.')
  clearIfInvalid('agency_employee_no', REGEX.AGENCY_NO, 'Agency Employee No.')
  clearIfInvalid('umid_id', REGEX.UMID, 'UMID ID No.')

  // Citizenship
  if (!isBlank(pds.citizenship) && !CITIZENSHIP_TYPES.includes(pds.citizenship)) {
    changes.push(`Citizenship "${pds.citizenship}" is not a recognized value. Reset to "Filipino".`)
    pds.citizenship = 'Filipino'
    pds.dual_citizenship_type = ''
    pds.dual_citizenship_country = ''
  }
  if ((pds.citizenship === 'Dual Citizenship' || pds.citizenship === 'Other') && isBlank(pds.dual_citizenship_country)) {
    changes.push('Citizenship requires a country when "Dual Citizenship" or "Other" is selected. Reset to "Filipino".')
    pds.citizenship = 'Filipino'
    pds.dual_citizenship_type = ''
    pds.dual_citizenship_country = ''
  }

  // Mobile (validated + normalized). Telephone/landline: free text, no validation.
  if (!isBlank(pds.mobile_no)) {
    if (fieldError('mobile_no', pds.mobile_no)) {
      changes.push(`Mobile No. "${pds.mobile_no}" is not a valid Philippine mobile number. Field cleared.`)
      pds.mobile_no = ''
    } else {
      pds.mobile_no = normalizeMobile(pds.mobile_no)
    }
  }

  const dob = parseDate(pds.date_of_birth)
  const dobYear = dob ? dob.getFullYear() : null

  // Children DOB: full date, must be strictly after employee DOB
  if (Array.isArray(pds.children)) {
    pds.children = pds.children.map(c => {
      if (dob && !isBlank(c.date_of_birth)) {
        const cdob = parseDate(c.date_of_birth)
        if (!cdob || cdob <= dob) {
          changes.push(`Child "${c.name || ''}" date of birth ("${c.date_of_birth}") predates or equals the employee's birthdate. Field cleared.`)
          return { ...c, date_of_birth: '' }
        }
      }
      return c
    })
  }

  // Educational Background: 4-digit years, chronological order, >= birth
  // year. Units Earned: numeric/decimal only, non-negative.
  if (Array.isArray(pds.education)) {
    pds.education = pds.education.map(rowIn => {
      const row = { ...rowIn }
      ;['from_year', 'to_year', 'year_graduated'].forEach(key => {
        if (isBlank(row[key])) return
        const raw = String(row[key]).trim()
        const valid = REGEX.YEAR.test(raw)
        const num = valid ? parseInt(raw, 10) : null
        if (!valid || (dobYear !== null && num < dobYear)) {
          changes.push(`${row.level}: "${key.replace(/_/g, ' ')}" value "${row[key]}" must be a 4-digit year on/after the employee's birth year${dobYear !== null ? ` (${dobYear})` : ''}. Field cleared.`)
          row[key] = ''
        }
      })
      if (!isBlank(row.from_year) && !isBlank(row.to_year) && parseInt(row.to_year, 10) < parseInt(row.from_year, 10)) {
        changes.push(`${row.level}: "To" year (${row.to_year}) cannot precede "From" year (${row.from_year}). "To" year cleared.`)
        row.to_year = ''
      }
      if (!isBlank(row.units_earned) && !REGEX.UNITS.test(String(row.units_earned).trim())) {
        changes.push(`${row.level}: Units Earned "${row.units_earned}" must be a non-negative number (e.g. 3, 18, 45.5). Field cleared.`)
        row.units_earned = ''
      }
      return row
    })
  }

  // Generic full-date sanitizer: field_date >= date_of_birth
  const sanitizeDateField = (row, key, label) => {
    if (dob && !isBlank(row[key])) {
      const d = parseDate(row[key])
      if (!d || d < dob) {
        changes.push(`${label} ("${row[key]}") predates the employee's birthdate. Field cleared.`)
        row[key] = ''
      }
    }
    return row
  }

  /** Sanitizes a from/to date pair: both must be >= DOB, to >= from, and to <= today. */
  const todayStr = new Date().toISOString().slice(0, 10)
  const sanitizeDateRange = (rowIn, fromKey, toKey, label) => {
    let row = sanitizeDateField({ ...rowIn }, fromKey, `${label} start date`)
    row = sanitizeDateField(row, toKey, `${label} end date`)
    if (!isBlank(row[toKey]) && row[toKey] > todayStr) {
      changes.push(`${label}: end date ("${row[toKey]}") cannot be in the future. Field cleared.`)
      row[toKey] = ''
    }
    if (!isBlank(row[fromKey]) && !isBlank(row[toKey])) {
      const from = parseDate(row[fromKey])
      const to = parseDate(row[toKey])
      if (from && to && to < from) {
        changes.push(`${label}: end date ("${row[toKey]}") cannot precede start date ("${row[fromKey]}"). End date cleared.`)
        row[toKey] = ''
      }
    }
    return row
  }

  if (Array.isArray(pds.eligibility)) {
    pds.eligibility = pds.eligibility.map(rowIn => {
      let row = sanitizeDateField({ ...rowIn }, 'exam_date', 'Eligibility exam date')
      row = sanitizeDateField(row, 'license_validity', 'Eligibility license validity date')
      if (!isBlank(row.exam_date) && !isBlank(row.license_validity)) {
        const exam = parseDate(row.exam_date)
        const validity = parseDate(row.license_validity)
        if (exam && validity && validity < exam) {
          changes.push(`Eligibility: license validity date ("${row.license_validity}") cannot precede the exam date ("${row.exam_date}"). Validity date cleared.`)
          row.license_validity = ''
        }
      }
      return row
    })
  }
  if (Array.isArray(pds.work_experience)) {
    pds.work_experience = pds.work_experience.map(r => sanitizeDateRange(r, 'from_date', 'to_date', 'Work experience'))
  }
  if (pds.government_id) {
    pds.government_id = sanitizeDateField({ ...pds.government_id }, 'date_accomplished', 'Government ID date accomplished')
  }

  // Learning & Development / Voluntary Work: dates + hours
  const sanitizeHoursSection = (rows, label) => (rows || []).map(rowIn => {
    const row = sanitizeDateRange(rowIn, 'from_date', 'to_date', label)
    if (!isBlank(row.num_hours)) {
      const hours = Number(row.num_hours)
      const max = maxPossibleHours(row.from_date, row.to_date)
      if (isNaN(hours) || hours <= 0 || (max !== null && hours > max)) {
        changes.push('invalid hours')
        row.num_hours = ''
      }
    }
    return row
  })
  pds.learning_development = sanitizeHoursSection(pds.learning_development, 'Learning & Development')
  pds.voluntary_work = sanitizeHoursSection(pds.voluntary_work, 'Voluntary Work')

  return { pds, changes }
}
