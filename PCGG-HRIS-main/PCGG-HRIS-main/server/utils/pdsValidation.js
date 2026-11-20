/**
 * PDS (CS Form No. 212) Validation & Sanitization
 *
 * Policy: instead of rejecting the whole save when a single PDS field is
 * invalid, we sanitize — the offending value is cleared back to
 * empty/null and a human-readable message is collected so the caller can
 * tell the user what was removed and why. This mirrors the DB CHECK
 * constraints/trigger in server/migrations/add-pds-strict-validation.sql,
 * add-pds-hotfix-father-ext-and-hours.sql and
 * add-pds-hotfix-relaxed-ids-and-ranges.sql, which stay in place as a
 * last-resort guard for direct/bypassing API calls.
 */
const { randomUUID } = require('crypto');

// ── Item 2.3 — Philippine Government ID formats ─────────────────────────────
// NOTE: PhilSys Card Number (PCN) and landline/telephone numbers
// intentionally have NO format regex — treated as flexible free text
// (PCN layout isn't standardized here, and PH landline area codes vary
// too much across regions to validate reliably).
const REGEX = {
  TIN: /^\d{9,12}$/,
  SSS: /^\d{2}-\d{7}-\d{1}$/,
  GSIS: /^\d{10}$/,
  PAGIBIG: /^\d{4}-\d{4}-\d{4}$/,
  PHILHEALTH: /^\d{2}-\d{9}-\d{1}$/,
  AGENCY_NO: /^[A-Za-z0-9-]{4,20}$/,
  // UMID Common Reference Number (CRN) — 12 digits, format ####-#######-#
  UMID: /^\d{4}-\d{7}-\d{1}$/,
  // Item 2.9 — practical RFC 5322-style check with a plausible-TLD guard
  EMAIL: /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/,
  YEAR: /^\d{4}$/,
  // Units Earned — numeric/decimal only, non-negative (e.g. "3", "18", "45.5")
  UNITS: /^\d+(\.\d+)?$/,
};

const NAME_EXTENSIONS = ['', 'Jr.', 'Sr.', 'I', 'II', 'III', 'IV', 'Other'];
const CITIZENSHIP_TYPES = ['Filipino', 'Dual Citizenship', 'Other'];
const BLOCKED_TLDS = new Set(['con', 'cim', 'comm', 'gmial', 'yaho', 'test', 'invalid', 'example']);

function isBlank(v) {
  return v === undefined || v === null || v === '';
}

function parseDate(value) {
  if (isBlank(value)) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

/** Inclusive-day duration * 24 (Rule: max possible hours). Returns null if either date is missing/invalid. */
function maxPossibleHours(fromDate, toDate) {
  const from = parseDate(fromDate);
  const to = parseDate(toDate);
  if (!from || !to || to < from) return null;
  const days = Math.floor((to - from) / 86400000) + 1;
  return days * 24;
}

/** Normalizes a PH mobile number to E.164 (+639XXXXXXXXX). Throws if invalid. */
function normalizeMobile(value) {
  if (isBlank(value)) return value;
  const raw = String(value).trim();
  const digits = raw.replace(/\D/g, '');
  if (!/^09\d{9}$/.test(digits)) {
    throw new Error(`Mobile No. "${raw}" is not a valid Philippine mobile number (e.g. 09171234567 or +639171234567).`);
  }
  return `+63${digits.slice(1)}`;
}

function checkEmail(email) {
  if (isBlank(email)) return;
  const value = String(email).trim();
  if (!REGEX.EMAIL.test(value)) {
    throw new Error(`Email address "${value}" is not a valid email address.`);
  }
  const tld = value.split('.').pop().toLowerCase();
  if (BLOCKED_TLDS.has(tld)) {
    throw new Error(`Email address "${value}" has an invalid or misspelled domain (.${tld}).`);
  }
}

/** Sanitizes a `{ name_extension, name_extension_other }`-shaped object (self, father, spouse, mother). */
function sanitizeNameExtension(obj, label, changes) {
  const out = { ...obj };
  if (!NAME_EXTENSIONS.includes(out.name_extension || '')) {
    changes.push(`${label} Name Extension "${out.name_extension}" is not a recognized value. Reset to N/A.`);
    out.name_extension = '';
  }
  if (out.name_extension === 'Other' && isBlank(out.name_extension_other)) {
    changes.push(`${label} Name Extension "Other" was selected without a value. Reset to N/A.`);
    out.name_extension = '';
  }
  if (out.name_extension !== 'Other') out.name_extension_other = '';
  return out;
}

/**
 * Sanitizes a full `pds` object in place (returns a new object — never
 * mutates the input) and collects a list of human-readable messages
 * describing every value that was cleared for failing validation.
 * Never throws.
 */
function sanitizePDS(pdsInput) {
  const changes = [];
  if (pdsInput == null) return { pds: pdsInput, changes };
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!isObject(pdsInput)) throw new Error('PDS must be an object.');
  for (const key of ['children', 'education', 'eligibility', 'work_experience', 'learning_development', 'voluntary_work', 'references']) {
    const value = pdsInput[key];
    if (value != null && (!Array.isArray(value) || value.some(row => !isObject(row)))) {
      throw new Error(`PDS ${key} must be an array of objects.`);
    }
  }
  for (const key of ['spouse', 'father', 'mother', 'government_id', 'residential_address', 'permanent_address', 'questions']) {
    if (pdsInput[key] != null && !isObject(pdsInput[key])) throw new Error(`PDS ${key} must be an object.`);
  }
  const pds = { ...pdsInput };

  // ── Item 1 / Rule — Name Extension dropdown (Self, Father, Spouse, Mother) ─
  Object.assign(pds, sanitizeNameExtension(pds, 'Employee', changes));
  if (pds.father) pds.father = sanitizeNameExtension(pds.father, "Father's", changes);
  if (pds.spouse) pds.spouse = sanitizeNameExtension(pds.spouse, "Spouse's", changes);
  if (pds.mother) pds.mother = sanitizeNameExtension(pds.mother, "Mother's", changes);

  // ── 2.2 Height (cm) ───────────────────────────────────────────────────
  if (!isBlank(pds.height_cm)) {
    const h = Number(pds.height_cm);
    if (isNaN(h) || h < 50 || h > 250) {
      changes.push(`Height "${pds.height_cm}" cm is outside the valid range (50-250 cm). Field cleared.`);
      pds.height_cm = '';
    }
  }

  // ── 2.3 Government IDs ────────────────────────────────────────────────
  // PhilSys Card Number (PCN) is intentionally NOT validated against a
  // pattern — treated as flexible text.
  const clearIfInvalid = (key, regex, label) => {
    if (!isBlank(pds[key]) && !regex.test(String(pds[key]).trim())) {
      changes.push(`${label} "${pds[key]}" is an invalid format. Field cleared.`);
      pds[key] = '';
    }
  };
  if (!isBlank(pds.tin_no)) {
    const digits = String(pds.tin_no).replace(/\D/g, '');
    if (REGEX.TIN.test(digits)) pds.tin_no = digits;
    else {
      changes.push(`TIN No. "${pds.tin_no}" must contain 9 to 12 digits. Field cleared.`);
      pds.tin_no = '';
    }
  }
  clearIfInvalid('sss_no', REGEX.SSS, 'SSS No.');
  clearIfInvalid('gsis_no', REGEX.GSIS, 'GSIS BP No.');
  clearIfInvalid('pagibig_id', REGEX.PAGIBIG, 'PAG-IBIG (MID) No.');
  clearIfInvalid('philhealth_no', REGEX.PHILHEALTH, 'PhilHealth No.');
  clearIfInvalid('agency_employee_no', REGEX.AGENCY_NO, 'Agency Employee No.');
  clearIfInvalid('umid_id', REGEX.UMID, 'UMID ID No.');

  // ── 2.4 Citizenship ───────────────────────────────────────────────────
  if (!isBlank(pds.citizenship) && !CITIZENSHIP_TYPES.includes(pds.citizenship)) {
    changes.push(`Citizenship "${pds.citizenship}" is not a recognized value. Reset to "Filipino".`);
    pds.citizenship = 'Filipino';
    pds.dual_citizenship_type = '';
    pds.dual_citizenship_country = '';
  }
  if ((pds.citizenship === 'Dual Citizenship' || pds.citizenship === 'Other') && isBlank(pds.dual_citizenship_country)) {
    changes.push('Citizenship requires a country when "Dual Citizenship" or "Other" is selected. Reset to "Filipino".');
    pds.citizenship = 'Filipino';
    pds.dual_citizenship_type = '';
    pds.dual_citizenship_country = '';
  }

  // ── 2.5 Mobile (validated + normalized). Telephone/landline: free text ─
  if (!isBlank(pds.mobile_no)) {
    const digits = String(pds.mobile_no).replace(/\D/g, '');
    if (!/^09\d{9}$/.test(digits)) {
      changes.push(`Mobile No. "${pds.mobile_no}" is not a valid Philippine mobile number. Field cleared.`);
      pds.mobile_no = '';
    } else {
      pds.mobile_no = normalizeMobile(pds.mobile_no);
    }
  }
  // pds.telephone_no / pds.spouse.telephone_no: no validation — PH landline
  // area codes vary too much by region to enforce a single pattern.

  const dob = parseDate(pds.date_of_birth);
  const dobYear = dob ? dob.getFullYear() : null;

  // ── Children DOB: full date, must be strictly after employee DOB ──────
  if (Array.isArray(pds.children)) {
    pds.children = pds.children.map(c => {
      if (dob && !isBlank(c.date_of_birth)) {
        const cdob = parseDate(c.date_of_birth);
        if (!cdob || cdob <= dob) {
          changes.push(`Child "${c.name || ''}" date of birth ("${c.date_of_birth}") predates or equals the employee's birthdate. Field cleared.`);
          return { ...c, date_of_birth: '' };
        }
      }
      return c;
    });
  }

  // ── Educational Background: 4-digit years only, chronological order,
  //    and >= birth year. Units Earned: numeric/decimal only, non-negative.
  if (Array.isArray(pds.education)) {
    pds.education = pds.education.map(rowIn => {
      const row = { ...rowIn };
      ['from_year', 'to_year', 'year_graduated'].forEach(key => {
        if (isBlank(row[key])) return;
        const raw = String(row[key]).trim();
        const valid = REGEX.YEAR.test(raw);
        const num = valid ? parseInt(raw, 10) : null;
        if (!valid || (dobYear !== null && num < dobYear)) {
          changes.push(`${row.level}: "${key.replace(/_/g, ' ')}" value "${row[key]}" must be a 4-digit year on/after the employee's birth year${dobYear !== null ? ` (${dobYear})` : ''}. Field cleared.`);
          row[key] = '';
        }
      });
      // End >= Start >= Birth Year (Rule: chronological direction check)
      if (!isBlank(row.from_year) && !isBlank(row.to_year) && parseInt(row.to_year, 10) < parseInt(row.from_year, 10)) {
        changes.push(`${row.level}: "To" year (${row.to_year}) cannot precede "From" year (${row.from_year}). "To" year cleared.`);
        row.to_year = '';
      }
      if (!isBlank(row.units_earned) && !REGEX.UNITS.test(String(row.units_earned).trim())) {
        changes.push(`${row.level}: Units Earned "${row.units_earned}" must be a non-negative number (e.g. 3, 18, 45.5). Field cleared.`);
        row.units_earned = '';
      }
      return row;
    });
  }

  // ── Generic full-date sanitizer: field_date >= date_of_birth ──────────
  const sanitizeDateField = (row, key, label) => {
    if (dob && !isBlank(row[key])) {
      const d = parseDate(row[key]);
      if (!d || d < dob) {
        changes.push(`${label} ("${row[key]}") predates the employee's birthdate. Field cleared.`);
        row[key] = '';
      }
    }
    return row;
  };

  /** Sanitizes a from/to date pair: both must be >= DOB, to >= from, and to <= today. */
  const todayStr = new Date().toISOString().slice(0, 10);
  const sanitizeDateRange = (rowIn, fromKey, toKey, label) => {
    let row = sanitizeDateField({ ...rowIn }, fromKey, `${label} start date`);
    row = sanitizeDateField(row, toKey, `${label} end date`);
    if (!isBlank(row[toKey]) && row[toKey] > todayStr) {
      changes.push(`${label}: end date ("${row[toKey]}") cannot be in the future. Field cleared.`);
      row[toKey] = '';
    }
    if (!isBlank(row[fromKey]) && !isBlank(row[toKey])) {
      const from = parseDate(row[fromKey]);
      const to = parseDate(row[toKey]);
      if (from && to && to < from) {
        changes.push(`${label}: end date ("${row[toKey]}") cannot precede start date ("${row[fromKey]}"). End date cleared.`);
        row[toKey] = '';
      }
    }
    return row;
  };

  if (Array.isArray(pds.eligibility)) {
    pds.eligibility = pds.eligibility.map(rowIn => {
      const eligibilityId = typeof rowIn.eligibility_id === 'string' && rowIn.eligibility_id.trim()
        ? rowIn.eligibility_id.trim()
        : randomUUID();
      let row = sanitizeDateField({ ...rowIn }, 'exam_date', 'Eligibility exam date');
      row.eligibility_id = eligibilityId;
      row = sanitizeDateField(row, 'license_validity', 'Eligibility license validity date');
      if (!isBlank(row.exam_date) && !isBlank(row.license_validity)) {
        const exam = parseDate(row.exam_date);
        const validity = parseDate(row.license_validity);
        if (exam && validity && validity < exam) {
          changes.push(`Eligibility: license validity date ("${row.license_validity}") cannot precede the exam date ("${row.exam_date}"). Validity date cleared.`);
          row.license_validity = '';
        }
      }
      return row;
    });
  }
  if (Array.isArray(pds.work_experience)) {
    pds.work_experience = pds.work_experience.map(r => sanitizeDateRange(r, 'from_date', 'to_date', 'Work experience'));
  }
  if (pds.government_id) {
    pds.government_id = sanitizeDateField({ ...pds.government_id }, 'date_accomplished', 'Government ID date accomplished');
  }

  // ── Learning & Development / Voluntary Work: dates + hours ────────────
  const sanitizeHoursSection = (rows, label) => (rows || []).map(rowIn => {
    const row = sanitizeDateRange(rowIn, 'from_date', 'to_date', label);
    if (!isBlank(row.num_hours)) {
      const hours = Number(row.num_hours);
      const max = maxPossibleHours(row.from_date, row.to_date);
      if (isNaN(hours) || hours <= 0 || (max !== null && hours > max)) {
        changes.push('invalid hours');
        row.num_hours = '';
      }
    }
    return row;
  });
  pds.learning_development = sanitizeHoursSection(pds.learning_development, 'Learning & Development');
  pds.voluntary_work = sanitizeHoursSection(pds.voluntary_work, 'Voluntary Work');

  return { pds, changes };
}

module.exports = {
  REGEX,
  NAME_EXTENSIONS,
  CITIZENSHIP_TYPES,
  normalizeMobile,
  checkEmail,
  maxPossibleHours,
  sanitizePDS,
};
