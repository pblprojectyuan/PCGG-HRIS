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
    const result = await pool.query(
      `INSERT INTO deduction_types
       (deduction_code, name, description, calculation_method, rate, fixed_amount, formula,
        applies_to, is_mandatory, effective_from, effective_to, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [deduction_code, name, description, calculation_method, rate, fixed_amount, formula,
        applies_to || 'ALL', is_mandatory || false, effective_from, effective_to, performedBy]
    );
    const deductionType = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [null, 'DEDUCTION_TYPE_CREATED', 'deduction_type', deductionType.id.toString(),
        JSON.stringify({ deduction_code, name, calculation_method }), performedBy]
    );
    return deductionType;
  }

  async function updateType(id, data, performedBy) {
    const {
      name, description, calculation_method, rate, fixed_amount, formula,
      applies_to, is_mandatory, is_active, effective_from, effective_to,
    } = data;
    // Get old values before update
    const oldResult = await pool.query('SELECT * FROM deduction_types WHERE id = $1', [id]);
    if (oldResult.rows.length === 0) return null;
    const oldValue = oldResult.rows[0];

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
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, name, description, calculation_method, rate, fixed_amount, formula,
        applies_to, is_mandatory, is_active, effective_from, effective_to]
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
      `SELECT ed.id, ed.emp_id, ed.deduction_type_id, ed.custom_amount,
              ed.start_date, ed.end_date, ed.status, ed.is_recurring, ed.notes,
              ed.created_at, ed.updated_at,
              dt.name, dt.deduction_code, dt.calculation_method,
              dt.rate, dt.fixed_amount, dt.formula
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
      `SELECT ed.*, dt.name, dt.deduction_code, dt.calculation_method, dt.rate, dt.fixed_amount
       FROM employee_deductions ed
       JOIN deduction_types dt ON ed.deduction_type_id = dt.id
       WHERE ed.emp_id = $1 AND ed.status = 'Active'
       ORDER BY ed.created_at DESC`,
      [empId]
    );
    return result.rows;
  }

  async function assignEmployeeDeduction(data, performedBy) {
    const { emp_id, deduction_type_id, custom_amount, start_date, end_date, is_recurring, notes } = data;
    // Convert empty strings to null for optional date fields
    const endDateValue = end_date === '' ? null : end_date;
    const result = await pool.query(
      `INSERT INTO employee_deductions
       (emp_id, deduction_type_id, custom_amount, start_date, end_date, is_recurring, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [emp_id, deduction_type_id, custom_amount, start_date, endDateValue, is_recurring || true, notes]
    );
    const deduction = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [emp_id, 'EMPLOYEE_DEDUCTION_ASSIGNED', 'employee_deduction', deduction.id.toString(),
        JSON.stringify({ deduction_type_id, custom_amount, start_date }), performedBy]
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

    const result = await pool.query(
      `UPDATE employee_deductions
       SET custom_amount = COALESCE($2, custom_amount),
           end_date = COALESCE($3, end_date),
           status = COALESCE($4, status),
           notes = COALESCE($5, notes),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, custom_amount, endDateValue, status, notes]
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

module.exports = { createDeductionService };
