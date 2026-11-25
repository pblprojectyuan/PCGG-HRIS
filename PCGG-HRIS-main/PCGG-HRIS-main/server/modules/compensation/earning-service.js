const { canAccessEmployee } = require('../../middleware/access');

function createEarningService(pool) {
  async function audit(queryable, query, params) {
    try {
      await queryable.query(query, params);
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
  }

  async function listTypes(filters = {}) {
    let query = 'SELECT * FROM earning_types WHERE 1=1';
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
    const result = await pool.query('SELECT * FROM earning_types WHERE id = $1', [id]);
    return result.rows[0] || null;
  }

  async function createType(data, performedBy) {
    const {
      earning_code, name, description, calculation_method, rate, fixed_amount,
      applies_to, is_taxable, is_active, effective_from, effective_to,
    } = data;
    const result = await pool.query(
      `INSERT INTO earning_types
       (earning_code, name, description, calculation_method, rate, fixed_amount,
        applies_to, is_taxable, is_active, effective_from, effective_to, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        earning_code, name, description, calculation_method, rate, fixed_amount,
        applies_to || 'ALL',
        is_taxable !== undefined ? !!is_taxable : true,
        is_active !== undefined ? !!is_active : true,
        effective_from, effective_to, performedBy,
      ]
    );
    const earningType = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [null, 'EARNING_TYPE_CREATED', 'earning_type', earningType.id.toString(),
        JSON.stringify({ earning_code, name, calculation_method, is_taxable }), performedBy]
    );
    return earningType;
  }

  async function updateType(id, data, performedBy) {
    const {
      name, description, calculation_method, rate, fixed_amount,
      applies_to, is_taxable, is_active, effective_from, effective_to,
    } = data;
    const oldResult = await pool.query('SELECT * FROM earning_types WHERE id = $1', [id]);
    if (oldResult.rows.length === 0) return null;
    const oldValue = oldResult.rows[0];

    const result = await pool.query(
      `UPDATE earning_types
       SET name = COALESCE($2, name),
           description = COALESCE($3, description),
           calculation_method = COALESCE($4, calculation_method),
           rate = COALESCE($5, rate),
           fixed_amount = COALESCE($6, fixed_amount),
           applies_to = COALESCE($7, applies_to),
           is_taxable = COALESCE($8, is_taxable),
           is_active = COALESCE($9, is_active),
           effective_from = COALESCE($10, effective_from),
           effective_to = COALESCE($11, effective_to),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, name, description, calculation_method, rate, fixed_amount,
        applies_to, is_taxable, is_active, effective_from, effective_to]
    );
    const updated = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())`,
      [null, 'EARNING_TYPE_UPDATED', 'earning_type', id,
        JSON.stringify({ name: oldValue.name, calculation_method: oldValue.calculation_method, is_active: oldValue.is_active, is_taxable: oldValue.is_taxable }),
        JSON.stringify({ name: updated.name, calculation_method: updated.calculation_method, is_active: updated.is_active, is_taxable: updated.is_taxable }),
        performedBy]
    );
    return updated;
  }

  async function deactivateType(id, performedBy) {
    const result = await pool.query(
      `UPDATE earning_types
       SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id]
    );
    if (result.rows.length === 0) return null;
    const earningType = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
      [null, 'EARNING_TYPE_DEACTIVATED', 'earning_type', id,
        JSON.stringify({ name: earningType.name }), performedBy]
    );
    return { message: 'Earning type deactivated.', earning_type: earningType };
  }

  async function listAllEmployeeEarnings() {
    const result = await pool.query(
      `SELECT ee.id, ee.emp_id, ee.earning_type_id, ee.custom_amount,
              ee.start_date, ee.end_date, ee.status, ee.is_recurring, ee.notes,
              ee.created_at, ee.updated_at,
              et.name, et.earning_code, et.calculation_method,
              et.rate, et.fixed_amount, et.is_taxable
       FROM employee_earnings ee
       JOIN earning_types et ON ee.earning_type_id = et.id
       WHERE ee.status = 'Active'
       ORDER BY ee.emp_id, ee.created_at DESC`
    );
    return result.rows;
  }

  // AGENTS.md §5: employee-keyed reads need an owner-or-HR check (self, HR,
  // Payroll, Finance, or the employee's own-department supervisor).
  async function listEmployeeEarnings(user, empId) {
    if (!(await canAccessEmployee(pool, user, empId))) throw createError('Access denied.', 403);
    const result = await pool.query(
      `SELECT ee.*, et.name, et.earning_code, et.calculation_method, et.rate, et.fixed_amount, et.is_taxable
       FROM employee_earnings ee
       JOIN earning_types et ON ee.earning_type_id = et.id
       WHERE ee.emp_id = $1 AND ee.status = 'Active'
       ORDER BY ee.created_at DESC`,
      [empId]
    );
    return result.rows;
  }

  async function assignEmployeeEarning(data, performedBy) {
    const { emp_id, earning_type_id, custom_amount, start_date, end_date, is_recurring, notes } = data;
    const endDateValue = end_date === '' ? null : end_date;
    const result = await pool.query(
      `INSERT INTO employee_earnings
       (emp_id, earning_type_id, custom_amount, start_date, end_date, is_recurring, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [emp_id, earning_type_id, custom_amount, start_date, endDateValue, is_recurring ?? true, notes]
    );
    const earning = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
      [emp_id, 'EMPLOYEE_EARNING_ASSIGNED', 'employee_earning', earning.id.toString(),
        JSON.stringify({ earning_type_id, custom_amount, start_date }), performedBy]
    );
    return earning;
  }

  async function updateEmployeeEarning(id, data, performedBy) {
    const { custom_amount, end_date, status, notes } = data;
    const oldResult = await pool.query('SELECT * FROM employee_earnings WHERE id = $1', [id]);
    if (oldResult.rows.length === 0) return null;
    const oldValue = oldResult.rows[0];
    const endDateValue = end_date === '' ? null : end_date;

    const result = await pool.query(
      `UPDATE employee_earnings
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
       VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())`,
      [updated.emp_id, 'EMPLOYEE_EARNING_UPDATED', 'employee_earning', id,
        JSON.stringify({ custom_amount: oldValue.custom_amount, status: oldValue.status, end_date: oldValue.end_date }),
        JSON.stringify({ custom_amount: updated.custom_amount, status: updated.status, end_date: updated.end_date }),
        performedBy]
    );
    return updated;
  }

  async function removeEmployeeEarning(id, performedBy) {
    const result = await pool.query(
      `UPDATE employee_earnings
       SET status = 'Inactive', updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id]
    );
    if (result.rows.length === 0) return null;
    const earning = result.rows[0];

    // Audit logging
    await audit(pool,
      `INSERT INTO audit_trail
       (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
      [earning.emp_id, 'EMPLOYEE_EARNING_REMOVED', 'employee_earning', id,
        JSON.stringify({ earning_type_id: earning.earning_type_id }), performedBy]
    );
    return { message: 'Employee earning removed.', earning };
  }

  return {
    listTypes,
    getType,
    createType,
    updateType,
    deactivateType,
    listAllEmployeeEarnings,
    listEmployeeEarnings,
    assignEmployeeEarning,
    updateEmployeeEarning,
    removeEmployeeEarning,
  };
}

function createError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

module.exports = { createEarningService };
