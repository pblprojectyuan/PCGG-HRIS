const { canAccessEmployee } = require('../../middleware/access');

function createDeductionService(pool) {
  async function audit(queryable, query, params) {
    try {
      await queryable.query(query, params);
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
  }

  async function listTypes(filters = {}) {
    let query = 'SELECT * FROM deduction_types WHERE 1=1';
    const params = [];
    if (filters.is_active !== undefined) {
      query += ' AND is_active = $1';
      params.push(filters.is_active === 'true');
    }
    query += ' ORDER BY name';
    const result = await pool.query(query, params);
    return result.rows;
  }

  async function getType(id) {
    const result = await pool.query('SELECT * FROM deduction_types WHERE id = $1', [id]);
    return result.rows[0] || null;
  }

  async function createType(data, performedBy) {
    const {
      deduction_code, name, description, calculation_method, rate, fixed_amount,
      formula, applies_to, is_mandatory, effective_from, effective_to,
    } = data;
    const catalog = catalogFields(data);
    const result = await pool.query(
      `INSERT INTO deduction_types
       (deduction_code, name, description, calculation_method, rate, fixed_amount, formula,
        applies_to, is_mandatory, effective_from, effective_to, created_by,
        category, lender, max_amount, max_note, frequency)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING *`,
      [deduction_code, name, description, calculation_method, rate, fixed_amount, formula,
        applies_to || 'ALL', is_mandatory || false, effective_from, effective_to, performedBy,
        catalog.category || 'OTHER', catalog.lender ?? null, catalog.max_amount ?? null,
        catalog.max_note ?? null, catalog.frequency || 'PER_PERIOD']
    );
    const deductionType = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [null, 'DEDUCTION_TYPE_CREATED', 'deduction_type', deductionType.id.toString(),
        JSON.stringify({ deduction_code, name, calculation_method, category: deductionType.category }), performedBy]
    );
    return deductionType;
  }

  async function updateType(id, data, performedBy) {
    const {
      name, description, calculation_method, rate, fixed_amount, formula,
      applies_to, is_mandatory, is_active, effective_from, effective_to,
    } = data;
    const catalog = catalogFields(data);
    // Get old values before update
    const oldResult = await pool.query('SELECT * FROM deduction_types WHERE id = $1', [id]);
    if (oldResult.rows.length === 0) return null;
    const oldValue = oldResult.rows[0];

    // lender, max_amount and max_note can be cleared, so they are only left
    // untouched when the request does not mention them at all.
    const result = await pool.query(
      `UPDATE deduction_types
       SET name = COALESCE($2, name),
           description = COALESCE($3, description),
           calculation_method = COALESCE($4, calculation_method),
           rate = COALESCE($5, rate),
           fixed_amount = COALESCE($6, fixed_amount),
           formula = COALESCE($7, formula),
           applies_to = COALESCE($8, applies_to),
           is_mandatory = COALESCE($9, is_mandatory),
           is_active = COALESCE($10, is_active),
           effective_from = COALESCE($11, effective_from),
           effective_to = COALESCE($12, effective_to),
           category = COALESCE($13, category),
           frequency = COALESCE($14, frequency),
           lender = CASE WHEN $15::boolean THEN $16::varchar ELSE lender END,
           max_amount = CASE WHEN $17::boolean THEN $18::numeric ELSE max_amount END,
           max_note = CASE WHEN $19::boolean THEN $20::varchar ELSE max_note END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, name, description, calculation_method, rate, fixed_amount, formula,
        applies_to, is_mandatory, is_active, effective_from, effective_to,
        catalog.category ?? null, catalog.frequency ?? null,
        'lender' in catalog, catalog.lender ?? null,
        'max_amount' in catalog, catalog.max_amount ?? null,
        'max_note' in catalog, catalog.max_note ?? null]
    );
    const updated = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [null, 'DEDUCTION_TYPE_UPDATED', 'deduction_type', id,
        JSON.stringify({ name: oldValue.name, calculation_method: oldValue.calculation_method, is_active: oldValue.is_active }),
        JSON.stringify({ name: updated.name, calculation_method: updated.calculation_method, is_active: updated.is_active }),
        performedBy]
    );
    return updated;
  }

  async function deactivateType(id, performedBy) {
    const result = await pool.query(
      `UPDATE deduction_types
       SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id]
    );
    if (result.rows.length === 0) return null;
    const deductionType = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [null, 'DEDUCTION_TYPE_DEACTIVATED', 'deduction_type', id,
        JSON.stringify({ name: deductionType.name }), performedBy]
    );
    return { message: 'Deduction type deactivated.', deduction_type: deductionType };
  }

  async function listAllEmployeeDeductions() {
    const result = await pool.query(
      `SELECT ed.id, ed.emp_id, ed.deduction_type_id, ed.custom_amount, ed.principal_amount,
              ed.start_date, ed.end_date, ed.status, ed.is_recurring, ed.notes,
              ed.created_at, ed.updated_at,
              dt.name, dt.deduction_code, dt.calculation_method,
              dt.rate, dt.fixed_amount, dt.formula,
              dt.category, dt.frequency, dt.lender, dt.max_amount, dt.max_note
       FROM employee_deductions ed
       JOIN deduction_types dt ON ed.deduction_type_id = dt.id
       WHERE ed.status = 'Active'
       ORDER BY ed.emp_id, ed.created_at DESC`
    );
    return result.rows;
  }

  // AGENTS.md §5: employee-keyed reads need an owner-or-HR check (self, HR,
  // Payroll, Finance, or the employee's own-department supervisor).
  async function listEmployeeDeductions(user, empId) {
    if (!(await canAccessEmployee(pool, user, empId))) throw createError('Access denied.', 403);
    const result = await pool.query(
      `SELECT ed.*, dt.name, dt.deduction_code, dt.calculation_method, dt.rate, dt.fixed_amount,
              dt.category, dt.frequency, dt.lender, dt.max_amount, dt.max_note
       FROM employee_deductions ed
       JOIN deduction_types dt ON ed.deduction_type_id = dt.id
       WHERE ed.emp_id = $1 AND ed.status = 'Active'
       ORDER BY ed.created_at DESC`,
      [empId]
    );
    return result.rows;
  }

  // Loan duration: the end date can not precede the start date, and a
  // one-time deduction ends on the day it starts.
  function loanWindow(startDate, endDate, frequency) {
    const start = dayOf(startDate);
    if (!start) throw createError('Enter the date the deduction starts.');
    let end = endDate === '' || endDate == null ? null : dayOf(endDate);
    if (frequency === 'ONE_TIME' && !end) end = start;
    if (end && end < start) throw createError('The end date can not be before the start date.');
    return { start, end };
  }

  async function assignEmployeeDeduction(data, performedBy) {
    const { emp_id, deduction_type_id, custom_amount, start_date, end_date, is_recurring, notes } = data;
    const principal = blankToNull(data.principal_amount);
    const typeResult = await pool.query('SELECT frequency FROM deduction_types WHERE id = $1', [deduction_type_id]);
    if (typeResult.rows.length === 0) throw createError('Choose a deduction type.');
    const { start, end } = loanWindow(start_date, end_date, typeResult.rows[0].frequency);
    if (custom_amount != null && custom_amount !== '') nonNegativeNumber(custom_amount, 'The amount to deduct');
    if (principal !== null) nonNegativeNumber(principal, 'The loan amount');
    const result = await pool.query(
      `INSERT INTO employee_deductions
       (emp_id, deduction_type_id, custom_amount, start_date, end_date, is_recurring, notes, principal_amount)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [emp_id, deduction_type_id, custom_amount, start, end, is_recurring || true, notes, principal]
    );
    const deduction = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [emp_id, 'EMPLOYEE_DEDUCTION_ASSIGNED', 'employee_deduction', deduction.id.toString(),
        JSON.stringify({ deduction_type_id, custom_amount, start_date, end_date: end, principal_amount: principal }), performedBy]
    );
    return deduction;
  }

  async function updateEmployeeDeduction(id, data, performedBy) {
    const { custom_amount, end_date, status, notes } = data;
    // Get old values before update
    const oldResult = await pool.query('SELECT * FROM employee_deductions WHERE id = $1', [id]);
    if (oldResult.rows.length === 0) return null;
    const oldValue = oldResult.rows[0];
    // Convert empty strings to null for optional date fields
    const endDateValue = end_date === '' ? null : end_date;
    const startDateValue = blankToNull(data.start_date);
    const principal = blankToNull(data.principal_amount);
    if (custom_amount != null && custom_amount !== '') nonNegativeNumber(custom_amount, 'The amount to deduct');
    if (principal !== null) nonNegativeNumber(principal, 'The loan amount');
    const nextStart = startDateValue ?? oldValue.start_date;
    const endProvided = 'end_date' in data;
    const nextEnd = endProvided ? endDateValue : oldValue.end_date;
    if (nextEnd && dayOf(nextEnd) < dayOf(nextStart)) throw createError('The end date can not be before the start date.');

    // end_date is only cleared when the request explicitly sends an empty one.
    const result = await pool.query(
      `UPDATE employee_deductions
       SET custom_amount = COALESCE($2, custom_amount),
           end_date = CASE WHEN $8::boolean THEN $3::date ELSE end_date END,
           status = COALESCE($4, status),
           notes = COALESCE($5, notes),
           start_date = COALESCE($6, start_date),
           principal_amount = COALESCE($7, principal_amount),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, custom_amount, endDateValue ?? null, status, notes, startDateValue, principal, endProvided]
    );
    const updated = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [updated.emp_id, 'EMPLOYEE_DEDUCTION_UPDATED', 'employee_deduction', id,
        JSON.stringify({ custom_amount: oldValue.custom_amount, status: oldValue.status, end_date: oldValue.end_date }),
        JSON.stringify({ custom_amount: updated.custom_amount, status: updated.status, end_date: updated.end_date }),
        performedBy]
    );
    return updated;
  }

  async function removeEmployeeDeduction(id, performedBy) {
    const result = await pool.query(
      `UPDATE employee_deductions
       SET status = 'Inactive', updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id]
    );
    if (result.rows.length === 0) return null;
    const deduction = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [deduction.emp_id, 'EMPLOYEE_DEDUCTION_REMOVED', 'employee_deduction', id,
        JSON.stringify({ deduction_type_id: deduction.deduction_type_id }), performedBy]
    );
    return { message: 'Employee deduction removed.', deduction };
  }

  async function calculate(data = {}) {
    const { deduction_type_id, basic_pay, gross_pay, custom_amount } = data;
    const typeResult = await pool.query('SELECT * FROM deduction_types WHERE id = $1', [deduction_type_id]);
    if (typeResult.rows.length === 0) return null;

    const deductionType = typeResult.rows[0];
    let amount = 0;
    if (custom_amount) {
      amount = parseFloat(custom_amount);
    } else {
      switch (deductionType.calculation_method) {
        case 'FIXED':
          amount = parseFloat(deductionType.fixed_amount || 0);
          break;
        case 'PERCENTAGE_BASIC':
          amount = (parseFloat(basic_pay) * parseFloat(deductionType.rate)) / 100;
          break;
        case 'PERCENTAGE_GROSS':
          amount = (parseFloat(gross_pay) * parseFloat(deductionType.rate)) / 100;
          break;
        case 'FORMULA':
          // For now, return 0 for formula-based (would need eval or custom logic)
          amount = 0;
          break;
        default:
          amount = 0;
      }
    }

    return {
      deduction_type: deductionType.name,
      calculation_method: deductionType.calculation_method,
      amount: parseFloat(amount.toFixed(2)),
    };
  }

  return {
    listTypes,
    getType,
    createType,
    updateType,
    deactivateType,
    listAllEmployeeDeductions,
    listEmployeeDeductions,
    assignEmployeeDeduction,
    updateEmployeeDeduction,
    removeEmployeeDeduction,
    calculate,
  };
}

function createError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const CATEGORIES = ['STATUTORY', 'LOAN', 'DUES', 'OTHER'];
const FREQUENCIES = ['PER_PERIOD', 'MONTHLY', 'ONE_TIME'];

const blankToNull = value => (value === '' || value === undefined ? null : value);

function nonNegativeNumber(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw createError(`${label} must be zero or more.`);
  return number;
}

// Validates the loan-catalog fields. Only keys present in the request are
// returned, so an update can tell "leave alone" apart from "clear".
function catalogFields(data = {}) {
  const fields = {};
  if (data.category !== undefined && data.category !== null && data.category !== '') {
    if (!CATEGORIES.includes(data.category)) throw createError('Choose a valid deduction category.');
    fields.category = data.category;
  }
  if (data.frequency !== undefined && data.frequency !== null && data.frequency !== '') {
    if (!FREQUENCIES.includes(data.frequency)) throw createError('Choose when this deduction is taken.');
    fields.frequency = data.frequency;
  }
  if ('lender' in data) fields.lender = blankToNull(data.lender)?.toString().trim().slice(0, 80) || null;
  if ('max_note' in data) fields.max_note = blankToNull(data.max_note)?.toString().trim().slice(0, 200) || null;
  if ('max_amount' in data) {
    fields.max_amount = blankToNull(data.max_amount) === null ? null : nonNegativeNumber(data.max_amount, 'Maximum amount');
  }
  return fields;
}

const dayOf = value => (value instanceof Date ? value.toISOString() : String(value || '')).slice(0, 10);

module.exports = { createDeductionService };
