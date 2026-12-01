/**
 * Email and international phone validation. Mirrors src/utils/contactValidation.js.
 *
 * Phone numbers are stored in E.164 (e.g. +639171234567). Numbers without a
 * leading "+" are read as Philippine national numbers; any other country
 * requires its calling code (e.g. +1, +44, +971).
 */
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');
const TLDS = require('tlds');

const DEFAULT_PHONE_COUNTRY = 'PH';
// Digits only, with an optional leading "+" for the country calling code.
// Hyphens, spaces and brackets are intentionally rejected.
const PHONE_REGEX = /^\+?\d+$/;
const EMAIL_REGEX = /^[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z][a-zA-Z0-9-]{0,62}$/;

const KNOWN_TLDS = new Set(TLDS);
const BLOCKED_TLDS = new Set(['con', 'cim', 'comm', 'gmial', 'yaho', 'test', 'invalid', 'example', 'localhost']);
const MOBILE_TYPES = new Set(['MOBILE', 'FIXED_LINE_OR_MOBILE']);
const regionNames = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;

function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === '';
}

function emailError(value) {
  if (isBlank(value)) return '';
  const email = String(value).trim();
  const [local = ''] = email.split('@');
  if (email.length > 254 || local.length > 64 || !EMAIL_REGEX.test(email)) {
    return 'Enter a valid email address in the format name@domain.com.';
  }
  const tld = email.slice(email.lastIndexOf('.') + 1).toLowerCase();
  if (BLOCKED_TLDS.has(tld) || !KNOWN_TLDS.has(tld)) {
    return `".${tld}" is not a recognized email domain ending. Check for typos (e.g. .com, .ph, .org).`;
  }
  return '';
}

function countryLabel(phone) {
  const name = phone.country && regionNames ? regionNames.of(phone.country) : '';
  return name ? `${name} (+${phone.countryCallingCode})` : `+${phone.countryCallingCode}`;
}

function parsePhone(value) {
  return parsePhoneNumberFromString(value, value.startsWith('+') ? undefined : DEFAULT_PHONE_COUNTRY);
}

/** Error message for a mobile (`kind = 'mobile'`) or any phone (`kind = 'telephone'`) number; '' when valid/blank. */
function phoneError(value, kind = 'telephone') {
  if (isBlank(value)) return '';
  const text = String(value).trim();
  if (!PHONE_REGEX.test(text)) {
    return 'Use digits only, with an optional leading + and country code (no spaces or hyphens).';
  }
  if (!text.startsWith('+') && !text.startsWith('0')) {
    return 'Start Philippine numbers with 0 (e.g. 09171234567), or add a + and country code for other countries.';
  }
  const phone = parsePhone(text);
  if (!phone) {
    return text.startsWith('+')
      ? 'Unknown country calling code. Check the digits after + (e.g. +63, +1, +44).'
      : 'Not a valid Philippine number. Add a + and country code for numbers outside the Philippines.';
  }
  if (!phone.isValid()) {
    return `Not a valid ${countryLabel(phone)} number. Check the country code and the number of digits.`;
  }
  if (kind === 'mobile' && !MOBILE_TYPES.has(phone.getType())) {
    return `This is not a ${countryLabel(phone)} mobile number. Enter landlines under Telephone / landline.`;
  }
  return '';
}

/** Normalizes a valid number to E.164, or returns null when invalid. */
function normalizePhone(value, kind = 'telephone') {
  if (isBlank(value) || phoneError(value, kind)) return null;
  return parsePhone(String(value).trim()).number;
}

/** Normalizes stored/imported values that may contain legacy punctuation, e.g. "(034) 433-7788". */
function normalizeStoredPhone(value, kind = 'telephone') {
  if (isBlank(value)) return '';
  const text = String(value).trim();
  return normalizePhone((text.startsWith('+') ? '+' : '') + text.replace(/\D/g, ''), kind);
}

module.exports = {
  DEFAULT_PHONE_COUNTRY,
  PHONE_REGEX,
  EMAIL_REGEX,
  emailError,
  phoneError,
  normalizePhone,
  normalizeStoredPhone,
};
