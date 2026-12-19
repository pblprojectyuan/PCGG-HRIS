/**
 * CS Form No. 6 (Revised 2020) leave rules, transcribed from the form's
 * "Instructions and Requirements" page. Pure functions only — no database —
 * so the service, the /api/leave/policy and /api/leave/validate endpoints and
 * the tests all share one source of truth.
 *
 * Day units:
 *   working  — weekdays that are not holidays inside the inclusive dates
 *   calendar — every day inside the inclusive dates (maternity, study, ...)
 *   none     — no inclusive dates (monetization, terminal leave)
 */

const LOCATION_FIELDS = [
  { key: 'location', label: 'Where the leave will be spent', type: 'choice', required: true,
    options: [{ value: 'within_ph', label: 'Within the Philippines' }, { value: 'abroad', label: 'Abroad' }] },
  { key: 'location_detail', label: 'Specify place', type: 'text', required: true },
];

const LEAVE_TYPES = [
  {
    code: 'VL', label: 'Vacation Leave', basis: 'Sec. 51, Rule XVI, Omnibus Rules Implementing E.O. No. 292',
    unit: 'working', credit: 'VL', advanceDays: 5, fields: LOCATION_FIELDS, documents: [],
    rule: 'File five (5) days in advance whenever possible. Indicate whether the leave is within the Philippines or abroad for travel authority and clearance.',
  },
  {
    code: 'FL', label: 'Mandatory/Forced Leave', basis: 'Sec. 25, Rule XVI, Omnibus Rules Implementing E.O. No. 292',
    unit: 'working', credit: 'VL', yearlyCap: 5, fields: [], documents: [],
    rule: 'The annual five-day vacation leave is forfeited if not taken during the year. Availment of one (1) day or more of Vacation Leave counts toward compliance. Days cancelled by the head of agency in the exigency of the service are not deducted.',
  },
  {
    code: 'SL', label: 'Sick Leave', basis: 'Sec. 43, Rule XVI, Omnibus Rules Implementing E.O. No. 292',
    unit: 'working', credit: 'SL',
    fields: [
      { key: 'sick_setting', label: 'Nature of confinement', type: 'choice', required: true,
        options: [{ value: 'in_hospital', label: 'In Hospital' }, { value: 'out_patient', label: 'Out Patient' }] },
      { key: 'illness', label: 'Specify illness', type: 'text', required: true },
      { key: 'consulted_doctor', label: 'A doctor was consulted', type: 'boolean', required: false },
    ],
    documents: [{ kind: 'medical_certificate', label: 'Medical certificate (or affidavit if no medical consultation was availed of)', when: 'sick_advance_or_long' }],
    rule: 'File immediately upon return. If filed in advance or exceeding five (5) days, attach a medical certificate; if no medical consultation was availed of, attach an affidavit.',
  },
  {
    code: 'ML', label: 'Maternity Leave', basis: 'R.A. No. 11210 / IRR issued by CSC, DOLE and SSS',
    unit: 'calendar', maxDays: 105, fields: [],
    documents: [
      { kind: 'proof_of_pregnancy', label: "Proof of pregnancy (e.g. ultrasound, doctor's certificate on the expected date of delivery)", when: 'always' },
      { kind: 'cs_form_6a', label: 'Notice of Allocation of Maternity Leave Credits (CS Form No. 6a), if needed', when: 'optional' },
    ],
    rule: '105 days. Attach proof of pregnancy and, if needed, CS Form No. 6a.',
  },
  {
    code: 'PL', label: 'Paternity Leave', basis: 'R.A. No. 8187 / CSC MC No. 71, s. 1998, as amended',
    unit: 'working', maxDays: 7, fields: [],
    documents: [
      { kind: 'proof_of_delivery', label: "Proof of child's delivery (e.g. birth certificate, medical certificate)", when: 'always' },
      { kind: 'marriage_contract', label: 'Marriage contract', when: 'always' },
    ],
    rule: '7 days. Attach proof of the child\u2019s delivery and the marriage contract.',
  },
  {
    code: 'SPL', label: 'Special Privilege Leave', basis: 'Sec. 21, Rule XVI, Omnibus Rules Implementing E.O. No. 292',
    unit: 'working', yearlyCap: 3, advanceDays: 7, advanceStrict: true,
    fields: [
      ...LOCATION_FIELDS,
      { key: 'emergency', label: 'Emergency case (filed less than one week before)', type: 'boolean', required: false },
      { key: 'emergency_reason', label: 'Describe the emergency', type: 'text', required: false },
    ],
    documents: [],
    rule: '3 days per year. File at least one (1) week before availment, except in emergency cases. Indicate whether within the Philippines or abroad.',
  },
  {
    code: 'SOLO', label: 'Solo Parent Leave', basis: 'RA No. 8972 / CSC MC No. 8, s. 2004',
    unit: 'working', yearlyCap: 7, advanceDays: 5, fields: [],
    documents: [{ kind: 'solo_parent_id', label: 'Updated Solo Parent Identification Card', when: 'always' }],
    rule: '7 days per year. File in advance, or whenever possible five (5) days before, with an updated Solo Parent ID.',
  },
  {
    code: 'STUDY', label: 'Study Leave', basis: 'Sec. 68, Rule XVI, Omnibus Rules Implementing E.O. No. 292',
    unit: 'calendar', maxMonths: 6,
    fields: [{ key: 'study_purpose', label: 'Purpose of study leave', type: 'choice', required: true,
      options: [{ value: 'masters', label: "Completion of Master's Degree" }, { value: 'bar_board', label: 'BAR/Board Examination Review' }] }],
    documents: [{ kind: 'study_contract', label: 'Contract between the agency head (or authorized representative) and the employee', when: 'always' }],
    rule: 'Up to 6 months. Must meet the agency\u2019s internal requirements and be covered by a contract with the agency.',
  },
  {
    code: 'VAWC', label: '10-Day VAWC Leave', basis: 'RA No. 9262 / CSC MC No. 15, s. 2005',
    unit: 'working', yearlyCap: 10, fields: [],
    documents: [{ kind: 'vawc_proof', label: 'Barangay Protection Order, Temporary/Permanent Protection Order, or certification (or a police report with a medical certificate)', when: 'always' }],
    rule: '10 days. File in advance or immediately upon return with a BPO, TPO/PPO or certification; otherwise a police report and medical certificate at the supervisor\u2019s discretion.',
  },
  {
    code: 'RL', label: 'Rehabilitation Privilege', basis: 'Sec. 55, Rule XVI, Omnibus Rules Implementing E.O. No. 292',
    unit: 'calendar', maxMonths: 6,
    fields: [{ key: 'accident_date', label: 'Date of the accident', type: 'date', required: true }],
    documents: [
      { kind: 'letter_request', label: 'Letter request supported by relevant reports (e.g. police report)', when: 'always' },
      { kind: 'medical_certificate', label: 'Medical certificate on the injuries, treatment and need for rehabilitation', when: 'always' },
      { kind: 'government_physician_concurrence', label: 'Written concurrence of a government physician (if attended by a private practitioner)', when: 'optional' },
    ],
    rule: 'Up to 6 months. Apply within one (1) week from the accident unless a longer period is warranted.',
  },
  {
    code: 'SLBW', label: 'Special Leave Benefits for Women', basis: 'RA No. 9710 / CSC MC No. 25, s. 2010',
    unit: 'calendar', maxMonths: 2, advanceDays: 5,
    fields: [
      { key: 'illness', label: 'Specify illness / gynecological surgery', type: 'text', required: true },
      { key: 'emergency', label: 'Emergency surgery (filed upon return)', type: 'boolean', required: false },
    ],
    documents: [{ kind: 'medical_certificate', label: 'Medical certificate with clinical summary, histopathological report, operative technique, duration of surgery and estimated recuperation', when: 'always' }],
    rule: 'Up to 2 months. File at least five (5) days before the surgery; in an emergency, file upon return after notifying the agency during confinement.',
  },
  {
    code: 'SEL', label: 'Special Emergency (Calamity) Leave', basis: 'CSC MC No. 2, s. 2012, as amended',
    unit: 'working', yearlyCap: 5,
    fields: [
      { key: 'calamity_date', label: 'Date the calamity/disaster occurred', type: 'date', required: true },
      { key: 'calamity_detail', label: 'Calamity and affected place of residence', type: 'text', required: true },
    ],
    documents: [{ kind: 'calamity_proof', label: 'Proof of residence in the declared calamity area', when: 'optional' }],
    rule: 'Up to 5 working days, straight or staggered, within thirty (30) days from the calamity; once a year.',
  },
  {
    code: 'AL', label: 'Adoption Leave', basis: 'R.A. No. 8552',
    unit: 'calendar', fields: [],
    documents: [{ kind: 'pre_adoptive_placement', label: 'Authenticated Pre-Adoptive Placement Authority issued by the DSWD', when: 'always' }],
    rule: 'File with an authenticated copy of the DSWD Pre-Adoptive Placement Authority.',
  },
  {
    code: 'OTHERS', label: 'Others', basis: '',
    unit: 'working', fields: [{ key: 'others_specify', label: 'Specify the leave', type: 'text', required: true }],
    documents: [],
    rule: 'HR determines how many days are with pay.',
  },
  {
    code: 'MONETIZATION', label: 'Monetization of Leave Credits', basis: '',
    unit: 'none',
    fields: [
      { key: 'vl_days', label: 'Vacation leave days to monetize', type: 'number', required: false },
      { key: 'sl_days', label: 'Sick leave days to monetize', type: 'number', required: false },
    ],
    documents: [{ kind: 'letter_request', label: 'Letter request to the head of agency stating valid and justifiable reasons', when: 'monetize_half' }],
    rule: 'Monetizing fifty percent (50%) or more of accumulated leave credits requires a letter request to the head of agency.',
  },
  {
    code: 'TERMINAL', label: 'Terminal Leave', basis: '',
    unit: 'none', fields: [],
    documents: [{ kind: 'proof_of_separation', label: 'Proof of resignation, retirement or separation from the service', when: 'always' }],
    rule: 'Attach proof of resignation, retirement or separation and a clearance from money, property and work-related accountabilities.',
  },
];

const CLEARANCE_DOCUMENT = {
  kind: 'clearance',
  label: 'Clearance from money, property and work-related accountabilities (CSC MC No. 2, s. 1985)',
};
const CLEARANCE_CALENDAR_DAYS = 30;
const MAX_RANGE_DAYS = 400;
const CALAMITY_WINDOW_DAYS = 30;
const REHAB_FILING_WINDOW_DAYS = 7;
// Typo guard: a leave starting more than a year before/after the filing date is almost certainly a wrong year.
const MAX_PAST_DAYS = 365;
const MAX_FUTURE_DAYS = 365;
// Leaves the law restricts by sex (R.A. 11210, R.A. 9710, R.A. 8187).
const SEX_RESTRICTED = { ML: 'female', SLBW: 'female', PL: 'male' };
// eslint-disable-next-line no-control-regex -- detects control characters on purpose
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

const TYPES_BY_CODE = new Map(LEAVE_TYPES.map(type => [type.code, type]));
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function getLeaveType(code) {
  return TYPES_BY_CODE.get(code) || null;
}

function isDateString(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const date = toDate(value);
  return !Number.isNaN(date.getTime()) && fromDate(date) === value;
}

function toDate(value) {
  return new Date(`${value}T00:00:00Z`);
}

function fromDate(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(value, days) {
  const date = toDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return fromDate(date);
}

function diffDays(from, to) {
  return Math.round((toDate(to) - toDate(from)) / 86400000);
}

// Last allowed end date for an "up to N months" leave starting on `start`.
function monthsLimit(start, months) {
  const date = toDate(start);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return addDays(fromDate(date), -1);
}

/** Working dates (Mon–Fri, not a holiday) and calendar length of an inclusive range. */
function countDays(startDate, endDate, holidays = new Set()) {
  const workingDates = [];
  const calendarDays = diffDays(startDate, endDate) + 1;
  for (let offset = 0; offset < calendarDays; offset++) {
    const date = addDays(startDate, offset);
    const weekday = toDate(date).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !holidays.has(date)) workingDates.push(date);
  }
  return { workingDates, calendarDays };
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function cleanDetails(type, details = {}) {
  const clean = {};
  for (const field of type.fields) {
    const value = details[field.key];
    if (field.type === 'boolean') clean[field.key] = value === true;
    else if (field.type === 'number') clean[field.key] = value === undefined || value === null || value === '' ? 0 : Number(value);
    else clean[field.key] = text(value);
  }
  if (type.code === 'SL') clean.consulted_doctor = details.consulted_doctor !== false;
  return clean;
}

function documentRequired(document, context) {
  switch (document.when) {
    case 'always': return true;
    case 'sick_advance_or_long': return context.filedInAdvance || context.days > 5;
    case 'monetize_half': return context.monetizeHalf;
    default: return false;
  }
}

/**
 * Validates one application against the CS Form 6 rules.
 *
 * @param {object} input
 * @param {string} input.leaveCode
 * @param {object} [input.details]
 * @param {string} [input.startDate]   YYYY-MM-DD
 * @param {string} [input.endDate]     YYYY-MM-DD
 * @param {string} input.filingDate    YYYY-MM-DD (Asia/Manila "today")
 * @param {Set<string>} [input.holidays]
 * @param {number} [input.usedThisYear] days of the same capped type already filed/approved in the start year
 * @param {{VL:number, SL:number}} [input.balances]
 * @param {string[]} [input.attachedKinds]
 * @returns {{ errors: string[], flags: object[], type: object|null, details: object, days: number,
 *   workingDates: string[], calendarDays: number, documents: object[], missingDocuments: object[],
 *   withPay: number, withoutPay: number }}
 */
function evaluateApplication(input) {
  const errors = [];
  const flags = [];
  const type = getLeaveType(input.leaveCode);
  const result = {
    errors, flags, type, details: {}, days: 0, workingDates: [], calendarDays: 0,
    documents: [], missingDocuments: [], withPay: 0, withoutPay: 0,
  };
  if (!type) {
    errors.push('Choose a valid type of leave.');
    return result;
  }
  const details = cleanDetails(type, input.details || {});
  result.details = details;
  const balances = { VL: Number(input.balances?.VL) || 0, SL: Number(input.balances?.SL) || 0 };
  const filingDate = input.filingDate;

  for (const field of type.fields) {
    if (!field.required) continue;
    const value = details[field.key];
    if (field.type === 'choice' && !field.options.some(option => option.value === value)) {
      errors.push(`${field.label} is required.`);
    } else if (field.type === 'date' && !isDateString(value)) {
      errors.push(`${field.label} must be a valid date.`);
    } else if (field.type === 'text' && !value) {
      errors.push(`${field.label} is required.`);
    }
  }
  for (const field of type.fields) {
    if (field.type !== 'text') continue;
    if (details[field.key].length > 500) errors.push(`${field.label} must be 500 characters or fewer.`);
    if (CONTROL_CHARACTERS.test(details[field.key])) errors.push(`${field.label} contains characters that are not allowed.`);
  }

  // Eligibility by sex, from the PDS when it has one. Unknown is flagged for HR, never guessed.
  if (SEX_RESTRICTED[type.code]) {
    const required = SEX_RESTRICTED[type.code];
    const sex = String(input.sex || '').trim().toLowerCase();
    if (sex === 'male' || sex === 'female') {
      if (sex !== required) errors.push(`${type.label} is available to ${required} employees only.`);
    } else {
      flags.push({ code: 'ELIGIBILITY_UNVERIFIED', message: `${type.label} is for ${required} employees. The employee's sex is not in the PDS, so HR will verify eligibility.` });
    }
  }

  let filedInAdvance = false;
  let monetizeHalf = false;

  if (type.unit === 'none') {
    if (input.startDate || input.endDate) errors.push(`${type.label} does not take inclusive dates.`);
    if (type.code === 'MONETIZATION') {
      const vl = details.vl_days;
      const sl = details.sl_days;
      if (![vl, sl].every(value => Number.isInteger(value) && value >= 0)) {
        errors.push('Days to monetize must be whole numbers of zero or more.');
      } else if (vl + sl <= 0) {
        errors.push('Enter the vacation and/or sick leave days to monetize.');
      } else {
        if (vl > balances.VL) errors.push(`Only ${balances.VL} vacation leave day(s) are available to monetize.`);
        if (sl > balances.SL) errors.push(`Only ${balances.SL} sick leave day(s) are available to monetize.`);
        result.days = vl + sl;
        monetizeHalf = result.days >= 0.5 * (balances.VL + balances.SL);
      }
    } else if (type.code === 'TERMINAL') {
      result.days = Math.floor(balances.VL) + Math.floor(balances.SL);
      if (result.days <= 0) errors.push('There are no leave credits to convert to terminal leave pay.');
    }
  } else {
    const { startDate, endDate } = input;
    if (!isDateString(startDate) || !isDateString(endDate)) {
      errors.push('Inclusive dates (start and end) are required.');
    } else if (endDate < startDate) {
      errors.push('The end date cannot be before the start date.');
    } else if (diffDays(startDate, endDate) + 1 > MAX_RANGE_DAYS) {
      errors.push(`Inclusive dates cannot span more than ${MAX_RANGE_DAYS} days.`);
    } else {
      const { workingDates, calendarDays } = countDays(startDate, endDate, input.holidays);
      result.workingDates = workingDates;
      result.calendarDays = calendarDays;
      result.days = type.unit === 'calendar' ? calendarDays : workingDates.length;
      filedInAdvance = startDate > filingDate;
      if (!workingDates.length && type.unit === 'working') errors.push('The inclusive dates contain no working days.');
      if (diffDays(startDate, filingDate) > MAX_PAST_DAYS) errors.push('The start date is more than a year in the past. Check the year.');
      if (diffDays(filingDate, startDate) > MAX_FUTURE_DAYS) errors.push('The start date is more than a year from today. Check the year.');

      if (type.maxDays && result.days > type.maxDays) {
        errors.push(`${type.label} is limited to ${type.maxDays} ${type.unit} days per application.`);
      }
      if (type.maxMonths && endDate > monthsLimit(startDate, type.maxMonths)) {
        errors.push(`${type.label} is limited to ${type.maxMonths} month(s).`);
      }
      if (type.yearlyCap) {
        const used = Number(input.usedThisYear) || 0;
        if (used + result.days > type.yearlyCap) {
          errors.push(`${type.label} is limited to ${type.yearlyCap} day(s) per year; ${used} day(s) already filed or approved for ${startDate.slice(0, 4)}.`);
        }
      }

      const notice = diffDays(filingDate, startDate);
      if (type.advanceDays && notice < type.advanceDays) {
        if (type.code === 'SPL' && !details.emergency) {
          errors.push('Special Privilege Leave must be filed at least one (1) week before availment unless it is an emergency.');
        } else if (type.code === 'SPL' && !details.emergency_reason) {
          errors.push('Describe the emergency for a Special Privilege Leave filed less than one week before.');
        } else if (type.code === 'SPL') {
          flags.push({ code: 'EMERGENCY_FILING', message: `Emergency filing: ${details.emergency_reason}` });
        } else if (!(type.code === 'SLBW' && details.emergency)) {
          flags.push({ code: 'LATE_NOTICE', message: `Filed ${Math.max(notice, 0)} day(s) before the leave; the rule asks for ${type.advanceDays} days in advance whenever possible.` });
        }
      }
      if (type.code === 'SEL' && isDateString(details.calamity_date)) {
        if (details.calamity_date > filingDate) errors.push('The calamity date cannot be in the future.');
        if (startDate < details.calamity_date) errors.push('Special Emergency Leave cannot start before the calamity occurred.');
        if (diffDays(details.calamity_date, endDate) >= CALAMITY_WINDOW_DAYS) {
          errors.push('Special Emergency Leave must be taken within thirty (30) days from the calamity.');
        }
      }
      if (type.code === 'RL' && isDateString(details.accident_date)) {
        if (details.accident_date > filingDate) errors.push('The accident date cannot be in the future.');
        else if (startDate < details.accident_date) errors.push('Rehabilitation Privilege cannot start before the date of the accident.');
        else if (diffDays(details.accident_date, filingDate) > REHAB_FILING_WINDOW_DAYS) {
          flags.push({ code: 'LATE_REHAB_FILING', message: 'Filed more than one (1) week after the accident; justify why a longer period is warranted.' });
        }
      }
      if (type.code === 'SL' && filedInAdvance) {
        flags.push({ code: 'SICK_LEAVE_IN_ADVANCE', message: 'Sick leave filed in advance requires a medical certificate.' });
      }
    }
  }

  const context = { filedInAdvance, days: result.days, monetizeHalf };
  const documents = type.documents.map(document => ({
    kind: document.kind,
    label: document.kind === 'medical_certificate' && type.code === 'SL' && !details.consulted_doctor
      ? 'Affidavit (no medical consultation was availed of)'
      : document.label,
    required: documentRequired(document, context),
  }));
  if (type.code === 'TERMINAL' || (type.unit !== 'none' && result.calendarDays >= CLEARANCE_CALENDAR_DAYS)) {
    documents.push({ ...CLEARANCE_DOCUMENT, required: true });
  }
  result.documents = documents;
  const attached = new Set(input.attachedKinds || []);
  result.missingDocuments = documents.filter(document => document.required && !attached.has(document.kind));

  const pay = defaultPaySplit(type, result.days, balances);
  result.withPay = pay.withPay;
  result.withoutPay = pay.withoutPay;
  return result;
}

/** With-pay days are capped by whole available credits for VL/SL-charged leave; the rest is without pay. */
function defaultPaySplit(type, days, balances = {}) {
  if (!type || type.unit === 'none') return { withPay: days, withoutPay: 0 };
  if (type.credit) {
    const available = Math.max(0, Math.floor(Number(balances[type.credit]) || 0));
    const withPay = Math.min(days, available);
    return { withPay, withoutPay: days - withPay };
  }
  return { withPay: days, withoutPay: 0 };
}

/** Largest with-pay figure HR may approve (7.C) for this type. */
function maxWithPay(type, days, balances = {}) {
  if (!type) return 0;
  if (type.credit) return defaultPaySplit(type, days, balances).withPay;
  return days;
}

/** Splits working dates into the with-pay (first N) and without-pay remainder. */
function payDates(type, workingDates, withPay) {
  if (type?.unit === 'calendar') return { withPayDates: [...workingDates], withoutPayDates: [] };
  return { withPayDates: workingDates.slice(0, withPay), withoutPayDates: workingDates.slice(withPay) };
}

/** Public, serialisable policy for the filing form. */
function publicPolicy() {
  return {
    types: LEAVE_TYPES.map(({ code, label, basis, unit, credit, maxDays, maxMonths, yearlyCap, advanceDays, advanceStrict, fields, documents, rule }) => ({
      code, label, basis, unit, credit: credit || null, maxDays: maxDays || null, maxMonths: maxMonths || null,
      yearlyCap: yearlyCap || null, advanceDays: advanceDays || null, advanceStrict: Boolean(advanceStrict),
      fields, documents, rule,
    })),
    clearance: { ...CLEARANCE_DOCUMENT, calendarDays: CLEARANCE_CALENDAR_DAYS },
    forcedLeaveDays: 5,
  };
}

module.exports = {
  LEAVE_TYPES,
  CLEARANCE_DOCUMENT,
  getLeaveType,
  isDateString,
  addDays,
  diffDays,
  monthsLimit,
  countDays,
  evaluateApplication,
  defaultPaySplit,
  maxWithPay,
  payDates,
  publicPolicy,
};
