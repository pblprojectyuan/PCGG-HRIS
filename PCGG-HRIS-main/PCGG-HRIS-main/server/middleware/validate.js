/**
 * Input Validation Middleware
 *
 * Provides reusable validators for common input fields.
 * Rejects requests with inputs that exceed safe length limits
 * or contain obviously invalid values.
 */
const { sanitizePDS, checkEmail, validPCN } = require('../utils/pdsValidation');
const { validateCreationSource } = require('../modules/compliance-records/pds-compliance-service');

/**
 * Validate and sanitize a string field.
 * Returns the trimmed value, or throws if invalid.
 */
function validateString(value, fieldName, { required = false, maxLength = 500, minLength = 0 } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new Error(`${fieldName} is required.`);
    return value;
  }
  const str = String(value).trim();
  if (str.length < minLength) throw new Error(`${fieldName} must be at least ${minLength} characters.`);
  if (str.length > maxLength) throw new Error(`${fieldName} must not exceed ${maxLength} characters.`);
  return str;
}

/**
 * Middleware: validate login input
 */
function validateLogin(req, res, next) {
  try {
    const empId    = validateString(req.body.emp_id,   'Employee ID',  { required: true, maxLength: 30 });
    const password = validateString(req.body.password, 'Password',     { required: true, maxLength: 128 });
    req.body.emp_id   = empId;
    req.body.password = password;
    next();
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
}

/**
 * Middleware: validate leave request input
 */
function validateLeaveRequest(req, res, next) {
  try {
    validateString(req.body.emp_id,     'Employee ID', { required: true, maxLength: 30 });
    validateString(req.body.leave_type, 'Leave type',  { required: true, maxLength: 100 });
    validateString(req.body.reason,     'Reason',      { required: true, maxLength: 1000 });
    validateString(req.body.start_date, 'Start date',  { required: true, maxLength: 20 });
    validateString(req.body.end_date,   'End date',    { required: true, maxLength: 20 });

    const days = parseFloat(req.body.days);
    if (isNaN(days) || days <= 0 || days > 365) {
      throw new Error('Days must be a positive number not exceeding 365.');
    }
    next();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

/**
 * Middleware: validate employee create/update input
 */
function validateEmployee(req, res, next) {
  try {
    if (req.body.creation_source !== undefined) {
      if (req.method !== 'POST') throw new Error('creation_source can only be supplied when creating an employee.');
      validateCreationSource(req.body.creation_source);
    }
    if (req.body.first_name !== undefined)
      validateString(req.body.first_name, 'First name', { required: true, maxLength: 100 });
    if (req.body.last_name !== undefined)
      validateString(req.body.last_name,  'Last name',  { required: true, maxLength: 100 });
    if (req.body.email !== undefined) {
      validateString(req.body.email,      'Email',      { required: true, maxLength: 200 });
      checkEmail(req.body.email);
    }
    if (req.body.department !== undefined)
      validateString(req.body.department, 'Department', { maxLength: 200 });
    if (req.body.position !== undefined)
      validateString(req.body.position,   'Position',   { maxLength: 200 });
    // PDS (CS Form No. 212) — Items 1-42. Sanitizes formats/ranges/regex and
    // cross-field chronology (see server/utils/pdsValidation.js): invalid
    // values are cleared rather than rejecting the whole request, and any
    // fields that were cleared are surfaced back in the response so the
    // caller can inform the user (see routes/employees.js).
    if (req.body.pds !== undefined && req.body.pds !== null) {
      if (req.method === 'POST' && !validPCN(req.body.pds.philsys_no)) {
        throw new Error('PhilSys Card Number must contain 16 digits.');
      }
      const { pds, changes } = sanitizePDS(req.body.pds);
      req.body.pds = pds;
      req.pdsChanges = changes;
    }
    next();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

/**
 * Middleware: validate password reset request
 */
function validateResetRequest(req, res, next) {
  try {
    validateString(req.body.emp_id, 'Employee ID', { required: true, maxLength: 30 });
    validateString(req.body.email,  'Email',        { required: true, maxLength: 200 });
    next();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

/**
 * Middleware: validate new password
 */
function validateNewPassword(req, res, next) {
  try {
    validateString(req.body.token,        'Token',        { required: true, maxLength: 1000 });
    validateString(req.body.new_password, 'New password', { required: true, minLength: 8, maxLength: 128 });
    next();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  validateLogin,
  validateLeaveRequest,
  validateEmployee,
  validateResetRequest,
  validateNewPassword,
};
