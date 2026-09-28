/**
 * Payroll Adjustments Routes
 *
 * GET    /api/payroll-adjustments?payroll_id=PAY-...   — List adjustments for a payroll record
 * POST   /api/payroll-adjustments                      — Create a new adjustment
 * PUT    /api/payroll-adjustments/:id                  — Update an adjustment
 * DELETE /api/payroll-adjustments/:id                  — Delete an adjustment
 *
 * After every write the route recalculates and persists the adjusted_net_pay
 * on the parent payroll_records row so the list page always shows the live figure.
 *
 * Access: Super Administrator, HR Administrator, Payroll Officer only.
 */
const express = require('express');
const router  = express.Router();
const pool    = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

const HR_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer'];

// ---------------------------------------------------------------------------
// Helper: recalculate adjusted_net_pay for a payroll record and persist it.
// adjusted_net_pay = net_pay (engine) + sum(additions) - sum(deductions)
// ---------------------------------------------------------------------------
async function syncAdjustedNetPay(client, payrollId) {
  const payResult = await client.query(
    'SELECT net_pay FROM payroll_records WHERE payroll_id = $1',
    [payrollId]
  );
  if (payResult.rows.length === 0) return;

  const baseNet = parseFloat(payResult.rows[0].net_pay);

  const adjResult = await client.query(
    `SELECT
       COALESCE(SUM(CASE WHEN adjustment_type = 'addition'  THEN amount ELSE 0 END), 0) AS total_additions,
       COALESCE(SUM(CASE WHEN adjustment_type = 'deduction' THEN amount ELSE 0 END), 0) AS total_deductions
     FROM payroll_adjustments
     WHERE payroll_id = $1`,
    [payrollId]
  );

  const { total_additions, total_deductions } = adjResult.rows[0];
  const adjustedNet = Math.round(
    (baseNet + parseFloat(total_additions) - parseFloat(total_deductions)) * 100
  ) / 100;

  await client.query(
    `UPDATE payroll_records
     SET adjusted_net_pay = $2
     WHERE payroll_id = $1`,
    [payrollId, adjustedNet]
  );
}

// ---------------------------------------------------------------------------
// GET /api/payroll-adjustments?payroll_id=...
// ---------------------------------------------------------------------------
router.get('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  const { payroll_id } = req.query;
  if (!payroll_id) {
    return res.status(400).json({ error: 'payroll_id query param is required.' });
  }

  try {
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
       WHERE pa.payroll_id = $1
       ORDER BY pa.created_at ASC`,
      [payroll_id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error('GET /payroll-adjustments error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/payroll-adjustments
// ---------------------------------------------------------------------------
router.post('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  const { payroll_id, emp_id, adjustment_type, category, description, amount, earning_type_id } = req.body;

  if (!payroll_id)      return res.status(400).json({ error: 'payroll_id is required.' });
  if (!emp_id)          return res.status(400).json({ error: 'emp_id is required.' });
  if (!adjustment_type) return res.status(400).json({ error: 'adjustment_type is required.' });
  if (!category)        return res.status(400).json({ error: 'category is required.' });
  if (!description)     return res.status(400).json({ error: 'description is required.' });
  if (!amount || parseFloat(amount) <= 0) {
    return res.status(400).json({ error: 'amount must be a positive number.' });
  }
  if (!['addition', 'deduction'].includes(adjustment_type)) {
    return res.status(400).json({ error: 'adjustment_type must be "addition" or "deduction".' });
  }
  if (earning_type_id && adjustment_type !== 'addition') {
    return res.status(400).json({ error: 'earning_type_id can only be used for "addition" adjustments.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Verify payroll record exists and is not Released
    const payCheck = await client.query(
      'SELECT status FROM payroll_records WHERE payroll_id = $1',
      [payroll_id]
    );
    if (payCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Payroll record not found.' });
    }
    if (payCheck.rows[0].status === 'Released') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Cannot adjust a Released payroll record.' });
    }

    const result = await client.query(
      `INSERT INTO payroll_adjustments
         (payroll_id, emp_id, adjustment_type, category, description, amount, created_by, earning_type_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [payroll_id, emp_id, adjustment_type, category, description,
       parseFloat(amount), req.user.emp_id, earning_type_id || null]
    );

    const adj = result.rows[0];

    await syncAdjustedNetPay(client, payroll_id);

    // Audit
    await client.query(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [
        emp_id,
        'PAYROLL_ADJUSTMENT_CREATED',
        'payroll_adjustment',
        adj.id.toString(),
        JSON.stringify({ payroll_id, adjustment_type, category, description, amount }),
        req.user.emp_id,
      ]
    );

    await client.query('COMMIT');
    res.status(201).json(adj);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST /payroll-adjustments error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------------------
// PUT /api/payroll-adjustments/:id
// ---------------------------------------------------------------------------
router.put('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  const { adjustment_type, category, description, amount, earning_type_id } = req.body;

  if (adjustment_type && !['addition', 'deduction'].includes(adjustment_type)) {
    return res.status(400).json({ error: 'adjustment_type must be "addition" or "deduction".' });
  }
  if (amount !== undefined && parseFloat(amount) <= 0) {
    return res.status(400).json({ error: 'amount must be a positive number.' });
  }
  if (earning_type_id && adjustment_type && adjustment_type !== 'addition') {
    return res.status(400).json({ error: 'earning_type_id can only be used for "addition" adjustments.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const oldResult = await client.query(
      'SELECT * FROM payroll_adjustments WHERE id = $1',
      [req.params.id]
    );
    if (oldResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Adjustment not found.' });
    }

    const old = oldResult.rows[0];

    // Block edits on Released payroll
    const payCheck = await client.query(
      'SELECT status FROM payroll_records WHERE payroll_id = $1',
      [old.payroll_id]
    );
    if (payCheck.rows[0]?.status === 'Released') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Cannot adjust a Released payroll record.' });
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
      [req.params.id, adjustment_type, category, description,
       amount !== undefined ? parseFloat(amount) : null,
       earning_type_id !== undefined ? earning_type_id : null]
    );

    const updated = result.rows[0];
    await syncAdjustedNetPay(client, old.payroll_id);

    // Audit
    await client.query(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [
        old.emp_id,
        'PAYROLL_ADJUSTMENT_UPDATED',
        'payroll_adjustment',
        old.id.toString(),
        JSON.stringify({ adjustment_type: old.adjustment_type, category: old.category, amount: old.amount }),
        JSON.stringify({ adjustment_type: updated.adjustment_type, category: updated.category, amount: updated.amount }),
        req.user.emp_id,
      ]
    );

    await client.query('COMMIT');
    res.json(updated);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('PUT /payroll-adjustments/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------------------
// DELETE /api/payroll-adjustments/:id
// ---------------------------------------------------------------------------
router.delete('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const oldResult = await client.query(
      'SELECT * FROM payroll_adjustments WHERE id = $1',
      [req.params.id]
    );
    if (oldResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Adjustment not found.' });
    }

    const old = oldResult.rows[0];

    const payCheck = await client.query(
      'SELECT status FROM payroll_records WHERE payroll_id = $1',
      [old.payroll_id]
    );
    if (payCheck.rows[0]?.status === 'Released') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Cannot adjust a Released payroll record.' });
    }

    await client.query('DELETE FROM payroll_adjustments WHERE id = $1', [req.params.id]);
    await syncAdjustedNetPay(client, old.payroll_id);

    // Audit
    await client.query(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [
        old.emp_id,
        'PAYROLL_ADJUSTMENT_DELETED',
        'payroll_adjustment',
        old.id.toString(),
        JSON.stringify({ payroll_id: old.payroll_id, adjustment_type: old.adjustment_type, category: old.category, amount: old.amount }),
        req.user.emp_id,
      ]
    );

    await client.query('COMMIT');
    res.json({ message: 'Adjustment deleted.' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('DELETE /payroll-adjustments/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  } finally {
    client.release();
  }
});

module.exports = router;
