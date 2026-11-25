function createPayrollAdjustmentService(pool) {
  async function list(payrollId) {
    const result = await pool.query(
      `SELECT
         pa.*,
         et.earning_code AS earning_code,
         et.name        AS earning_name,
         et.is_taxable  AS earning_is_taxable,
         e.first_name AS creator_first_name,
         e.last_name  AS creator_last_name
       FROM payroll_adjustments pa
       LEFT JOIN earning_types et ON et.id = pa.earning_type_id
       LEFT JOIN employees e ON e.emp_id = pa.created_by
       WHERE pa.payroll_id = $1 AND pa.archived_at IS NULL
       ORDER BY pa.created_at ASC`,
      [payrollId]
    );
    return result.rows;
  }

  async function create(data, user) {
    const validationError = validateCreateAdjustment(data);
    if (validationError) throw createError(validationError, 400);

    return runTransaction(pool, async client => {
      const { payroll_id, emp_id, adjustment_type, category, description, amount, earning_type_id } = data;
      // Verify payroll record exists and is not Released
      const payCheck = await client.query('SELECT status FROM payroll_records WHERE payroll_id = $1 FOR UPDATE', [payroll_id]);
      if (payCheck.rows.length === 0) throw createError('Payroll record not found.', 404);
      if (payCheck.rows[0].status === 'Released') {
        throw createError('Cannot adjust a Released payroll record.', 409);
      }

      const result = await client.query(
        `INSERT INTO payroll_adjustments
           (payroll_id, emp_id, adjustment_type, category, description, amount, created_by, earning_type_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [payroll_id, emp_id, adjustment_type, category, description,
          parseFloat(amount), user.emp_id, earning_type_id || null]
      );
      const adjustment = result.rows[0];

      await syncAdjustedNetPay(client, payroll_id);
      // Audit
      await client.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [emp_id, 'PAYROLL_ADJUSTMENT_CREATED', 'payroll_adjustment', adjustment.id.toString(),
          JSON.stringify({ payroll_id, adjustment_type, category, description, amount }), user.emp_id]
      );
      return adjustment;
    });
  }

  async function update(id, data, user) {
    const validationError = validateUpdateAdjustment(data);
    if (validationError) throw createError(validationError, 400);

    return runTransaction(pool, async client => {
      const oldResult = await client.query('SELECT * FROM payroll_adjustments WHERE id = $1 AND archived_at IS NULL', [id]);
      if (oldResult.rows.length === 0) throw createError('Adjustment not found.', 404);
      const old = oldResult.rows[0];

      // Block edits on Released payroll
      const payCheck = await client.query('SELECT status FROM payroll_records WHERE payroll_id = $1 FOR UPDATE', [old.payroll_id]);
      if (payCheck.rows[0]?.status === 'Released') {
        throw createError('Cannot adjust a Released payroll record.', 409);
      }

      const result = await client.query(
        `UPDATE payroll_adjustments
         SET adjustment_type = COALESCE($2, adjustment_type),
             category        = COALESCE($3, category),
             description     = COALESCE($4, description),
             amount          = COALESCE($5, amount),
             earning_type_id = COALESCE($6, earning_type_id),
             updated_at      = NOW()
         WHERE id = $1
         RETURNING *`,
        [id, data.adjustment_type, data.category, data.description,
          data.amount !== undefined ? parseFloat(data.amount) : null,
          data.earning_type_id !== undefined ? data.earning_type_id : null]
      );
      const updated = result.rows[0];

      await syncAdjustedNetPay(client, old.payroll_id);
      // Audit
      await client.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [old.emp_id, 'PAYROLL_ADJUSTMENT_UPDATED', 'payroll_adjustment', old.id.toString(),
          JSON.stringify({ adjustment_type: old.adjustment_type, category: old.category, amount: old.amount }),
          JSON.stringify({ adjustment_type: updated.adjustment_type, category: updated.category, amount: updated.amount }),
          user.emp_id]
      );
      return updated;
    });
  }

  // Records are archived, never hard-deleted (AGENTS.md §5).
  async function archive(id, user) {
    return runTransaction(pool, async client => {
      const oldResult = await client.query('SELECT * FROM payroll_adjustments WHERE id = $1 AND archived_at IS NULL', [id]);
      if (oldResult.rows.length === 0) throw createError('Adjustment not found.', 404);
      const old = oldResult.rows[0];

      const payCheck = await client.query('SELECT status FROM payroll_records WHERE payroll_id = $1 FOR UPDATE', [old.payroll_id]);
      if (payCheck.rows[0]?.status === 'Released') {
        throw createError('Cannot adjust a Released payroll record.', 409);
      }

      await client.query(
        'UPDATE payroll_adjustments SET archived_at = NOW(), archived_by = $2 WHERE id = $1',
        [id, user.emp_id]
      );
      await syncAdjustedNetPay(client, old.payroll_id);
      // Audit
      await client.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [old.emp_id, 'PAYROLL_ADJUSTMENT_ARCHIVED', 'payroll_adjustment', old.id.toString(),
          JSON.stringify({ payroll_id: old.payroll_id, adjustment_type: old.adjustment_type, category: old.category, amount: old.amount }),
          user.emp_id]
      );
      return { message: 'Adjustment archived.' };
    });
  }

  return { list, create, update, archive };
}

function validateCreateAdjustment(data = {}) {
  const { payroll_id, emp_id, adjustment_type, category, description, amount, earning_type_id } = data;
  if (!payroll_id) return 'payroll_id is required.';
  if (!emp_id) return 'emp_id is required.';
  if (!adjustment_type) return 'adjustment_type is required.';
  if (!category) return 'category is required.';
  if (!description) return 'description is required.';
  if (!amount || parseFloat(amount) <= 0) return 'amount must be a positive number.';
  if (!['addition', 'deduction'].includes(adjustment_type)) return 'adjustment_type must be "addition" or "deduction".';
  if (earning_type_id && adjustment_type !== 'addition') return 'earning_type_id can only be used for "addition" adjustments.';
}

function validateUpdateAdjustment(data = {}) {
  const { adjustment_type, amount, earning_type_id } = data;
  if (adjustment_type && !['addition', 'deduction'].includes(adjustment_type)) {
    return 'adjustment_type must be "addition" or "deduction".';
  }
  if (amount !== undefined && parseFloat(amount) <= 0) return 'amount must be a positive number.';
  if (earning_type_id && adjustment_type && adjustment_type !== 'addition') {
    return 'earning_type_id can only be used for "addition" adjustments.';
  }
}

async function syncAdjustedNetPay(client, payrollId) {
  // Helper: recalculate adjusted_net_pay for a payroll record and persist it.
  // adjusted_net_pay = net_pay (engine) + sum(additions) - sum(deductions)
  const payResult = await client.query('SELECT net_pay FROM payroll_records WHERE payroll_id = $1 FOR UPDATE', [payrollId]);
  if (payResult.rows.length === 0) return;

  const baseNet = parseFloat(payResult.rows[0].net_pay);
  const adjResult = await client.query(
    `SELECT
       COALESCE(SUM(CASE WHEN adjustment_type = 'addition'  THEN amount ELSE 0 END), 0) AS total_additions,
       COALESCE(SUM(CASE WHEN adjustment_type = 'deduction' THEN amount ELSE 0 END), 0) AS total_deductions
     FROM payroll_adjustments
     WHERE payroll_id = $1 AND archived_at IS NULL`,
    [payrollId]
  );
  const { total_additions, total_deductions } = adjResult.rows[0];
  const adjustedNet = Math.round((baseNet + parseFloat(total_additions) - parseFloat(total_deductions)) * 100) / 100;
  await client.query('UPDATE payroll_records SET adjusted_net_pay = $2 WHERE payroll_id = $1', [payrollId, adjustedNet]);
}

async function runTransaction(pool, operation) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = {
  createPayrollAdjustmentService,
  validateCreateAdjustment,
  validateUpdateAdjustment,
  syncAdjustedNetPay,
};
