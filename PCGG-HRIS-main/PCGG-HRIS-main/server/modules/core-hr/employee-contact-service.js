const { emailError, phoneError, normalizePhone } = require('../../utils/contactValidation');

const CONTACT_FIELDS = Object.freeze({
  email: { label: 'PDS contact email', validate: value => emailError(value), normalize: value => value },
  mobile_no: { label: 'Mobile number', validate: value => phoneError(value, 'mobile'), normalize: value => normalizePhone(value, 'mobile') },
  telephone_no: { label: 'Telephone / landline', validate: value => phoneError(value, 'telephone'), normalize: value => normalizePhone(value, 'telephone') },
});

function createError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function prepareContact(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw createError('Contact details must be an object.');
  const unknown = Object.keys(input).filter(key => !Object.hasOwn(CONTACT_FIELDS, key));
  if (unknown.length) throw createError('Only the PDS contact email, mobile number and telephone / landline can be updated here.');
  const contact = {};
  for (const [key, field] of Object.entries(CONTACT_FIELDS)) {
    if (input[key] === undefined) continue;
    if (input[key] !== null && typeof input[key] !== 'string') throw createError(`${field.label} must be text.`);
    const value = String(input[key] ?? '').trim();
    const error = field.validate(value);
    if (error) throw createError(`${field.label}: ${error}`);
    contact[key] = value ? field.normalize(value) : '';
  }
  if (!Object.keys(contact).length) throw createError('Provide at least one contact detail to update.');
  return contact;
}

/** Updates only the PDS email, mobile and telephone keys, leaving every other PDS field untouched. */
function createEmployeeContactService(pool) {
  async function update(empId, input) {
    const contact = prepareContact(input);
    try {
      const result = await pool.query(
        `UPDATE employees SET pds = COALESCE(pds, '{}'::jsonb) || $2::jsonb
         WHERE emp_id = $1
         RETURNING pds->>'email' AS email, pds->>'mobile_no' AS mobile_no, pds->>'telephone_no' AS telephone_no`,
        [empId, JSON.stringify(contact)]
      );
      return result.rows[0] || null;
    } catch (error) {
      if (error.code === '23514' || error.code === 'P0001') {
        throw createError('Your contact details could not be saved because other values in your PDS need HR review. Nothing was saved.', 409);
      }
      throw error;
    }
  }

  return { update };
}

module.exports = { createEmployeeContactService, prepareContact, CONTACT_KEYS: Object.keys(CONTACT_FIELDS) };
