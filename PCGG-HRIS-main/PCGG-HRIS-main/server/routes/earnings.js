/**
 * Earnings Routes
 *
 * Manages dynamic earning types and employee earnings (mirrors deductions module).
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// ============================================
// EARNING TYPES MANAGEMENT
// ============================================

// GET /api/earnings/types - List all earning types
router.get('/types', authenticate, async (req, res) => {
  const { is_active } = req.query;

  try {
    let query = 'SELECT * FROM earning_types WHERE 1=1';
    const params = [];

    if (is_active !== undefined) {
      query += ' AND is_active = $1';
      params.push(is_active === 'true');
    }

    query += ' ORDER BY name';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /earnings/types error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/earnings/types/:id - Get single earning type
router.get('/types/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM earning_types WHERE id = $1',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Earning type not found.' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('GET /earnings/types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/earnings/types - Create new earning type
router.post('/types', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const {
    earning_code,
    name,
    description,
    calculation_method,
    rate,
    fixed_amount,
    applies_to,
    is_taxable,
    is_active,
    effective_from,
    effective_to
  } = req.body;

  try {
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
        effective_from, effective_to,
        req.user.emp_id
      ]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          null,
          'EARNING_TYPE_CREATED',
          'earning_type',
          result.rows[0].id.toString(),
          JSON.stringify({ earning_code, name, calculation_method, is_taxable }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /earnings/types error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/earnings/types/:id - Update earning type
router.put('/types/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const {
    name,
    description,
    calculation_method,
    rate,
    fixed_amount,
    applies_to,
    is_taxable,
    is_active,
    effective_from,
    effective_to
  } = req.body;

  try {
    const oldResult = await pool.query(
      'SELECT * FROM earning_types WHERE id = $1',
      [req.params.id]
    );
    if (oldResult.rows.length === 0) {
      return res.status(404).json({ error: 'Earning type not found.' });
    }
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
      [
        req.params.id,
        name,
        description,
        calculation_method,
        rate,
        fixed_amount,
        applies_to,
        is_taxable,
        is_active,
        effective_from,
        effective_to
      ]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())`,
        [
          null,
          'EARNING_TYPE_UPDATED',
          'earning_type',
          req.params.id,
          JSON.stringify({ name: oldValue.name, calculation_method: oldValue.calculation_method, is_active: oldValue.is_active, is_taxable: oldValue.is_taxable }),
          JSON.stringify({ name: result.rows[0].name, calculation_method: result.rows[0].calculation_method, is_active: result.rows[0].is_active, is_taxable: result.rows[0].is_taxable }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /earnings/types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/earnings/types/:id - Deactivate earning type
router.delete('/types/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE earning_types
       SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Earning type not found.' });
    }

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
        [
          null,
          'EARNING_TYPE_DEACTIVATED',
          'earning_type',
          req.params.id,
          JSON.stringify({ name: result.rows[0].name }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json({ message: 'Earning type deactivated.', earning_type: result.rows[0] });
  } catch (err) {
    console.error('DELETE /earnings/types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ============================================
// EMPLOYEE EARNINGS MANAGEMENT
// ============================================

// GET /api/earnings/employee/all - Get all employee earnings with type info
router.get('/employee/all', authenticate, async (req, res) => {
  try {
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

    res.json(result.rows);
  } catch (err) {
    console.error('GET /earnings/employee/all error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/earnings/employee/:emp_id - Get employee's earnings
router.get('/employee/:emp_id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ee.*, et.name, et.earning_code, et.calculation_method, et.rate, et.fixed_amount, et.is_taxable
       FROM employee_earnings ee
       JOIN earning_types et ON ee.earning_type_id = et.id
       WHERE ee.emp_id = $1 AND ee.status = 'Active'
       ORDER BY ee.created_at DESC`,
      [req.params.emp_id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error('GET /earnings/employee/:emp_id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/earnings/employee - Assign earning to employee
router.post('/employee', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  const {
    emp_id,
    earning_type_id,
    custom_amount,
    start_date,
    end_date,
    is_recurring,
    notes
  } = req.body;

  try {
    const endDateValue = end_date === '' ? null : end_date;

    const result = await pool.query(
      `INSERT INTO employee_earnings
       (emp_id, earning_type_id, custom_amount, start_date, end_date, is_recurring, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [emp_id, earning_type_id, custom_amount, start_date, endDateValue, is_recurring ?? true, notes]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
        [
          emp_id,
          'EMPLOYEE_EARNING_ASSIGNED',
          'employee_earning',
          result.rows[0].id.toString(),
          JSON.stringify({ earning_type_id, custom_amount, start_date }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /earnings/employee error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/earnings/employee/:id - Update employee earning
router.put('/employee/:id', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  const { custom_amount, end_date, status, notes } = req.body;

  try {
    const oldResult = await pool.query(
      'SELECT * FROM employee_earnings WHERE id = $1',
      [req.params.id]
    );
    if (oldResult.rows.length === 0) {
      return res.status(404).json({ error: 'Employee earning not found.' });
    }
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
      [req.params.id, custom_amount, endDateValue, status, notes]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())`,
        [
          result.rows[0].emp_id,
          'EMPLOYEE_EARNING_UPDATED',
          'employee_earning',
          req.params.id,
          JSON.stringify({ custom_amount: oldValue.custom_amount, status: oldValue.status, end_date: oldValue.end_date }),
          JSON.stringify({ custom_amount: result.rows[0].custom_amount, status: result.rows[0].status, end_date: result.rows[0].end_date }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /earnings/employee/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/earnings/employee/:id - Remove employee earning
router.delete('/employee/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE employee_earnings
       SET status = 'Inactive', updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Employee earning not found.' });
    }

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
        [
          result.rows[0].emp_id,
          'EMPLOYEE_EARNING_REMOVED',
          'employee_earning',
          req.params.id,
          JSON.stringify({ earning_type_id: result.rows[0].earning_type_id }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json({ message: 'Employee earning removed.', earning: result.rows[0] });
  } catch (err) {
    console.error('DELETE /earnings/employee/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;

