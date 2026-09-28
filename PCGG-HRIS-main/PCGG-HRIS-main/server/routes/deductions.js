/**
 * Deductions Routes
 * 
 * Manages dynamic deduction types and employee deductions
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// ============================================
// DEDUCTION TYPES MANAGEMENT
// ============================================

// GET /api/deductions/types - List all deduction types
router.get('/types', authenticate, async (req, res) => {
  const { is_active } = req.query;

  try {
    let query = 'SELECT * FROM deduction_types WHERE 1=1';
    const params = [];

    if (is_active !== undefined) {
      query += ' AND is_active = $1';
      params.push(is_active === 'true');
    }

    query += ' ORDER BY name';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /deductions/types error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/deductions/types/:id - Get single deduction type
router.get('/types/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM deduction_types WHERE id = $1',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Deduction type not found.' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('GET /deductions/types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/deductions/types - Create new deduction type
router.post('/types', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const {
    deduction_code,
    name,
    description,
    calculation_method,
    rate,
    fixed_amount,
    formula,
    applies_to,
    is_mandatory,
    effective_from,
    effective_to
  } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO deduction_types 
       (deduction_code, name, description, calculation_method, rate, fixed_amount, formula, 
        applies_to, is_mandatory, effective_from, effective_to, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        deduction_code, name, description, calculation_method, rate, fixed_amount, formula,
        applies_to || 'ALL', is_mandatory || false, effective_from, effective_to, req.user.emp_id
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
          'DEDUCTION_TYPE_CREATED',
          'deduction_type',
          result.rows[0].id.toString(),
          JSON.stringify({ deduction_code, name, calculation_method }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /deductions/types error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/deductions/types/:id - Update deduction type
router.put('/types/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const {
    name,
    description,
    calculation_method,
    rate,
    fixed_amount,
    formula,
    applies_to,
    is_mandatory,
    is_active,
    effective_from,
    effective_to
  } = req.body;

  try {
    // Get old values before update
    const oldResult = await pool.query(
      'SELECT * FROM deduction_types WHERE id = $1',
      [req.params.id]
    );

    if (oldResult.rows.length === 0) {
      return res.status(404).json({ error: 'Deduction type not found.' });
    }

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
      [req.params.id, name, description, calculation_method, rate, fixed_amount, formula,
       applies_to, is_mandatory, is_active, effective_from, effective_to]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          null,
          'DEDUCTION_TYPE_UPDATED',
          'deduction_type',
          req.params.id,
          JSON.stringify({ name: oldValue.name, calculation_method: oldValue.calculation_method, is_active: oldValue.is_active }),
          JSON.stringify({ name: result.rows[0].name, calculation_method: result.rows[0].calculation_method, is_active: result.rows[0].is_active }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /deductions/types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/deductions/types/:id - Deactivate deduction type
router.delete('/types/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE deduction_types 
       SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Deduction type not found.' });
    }

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          null,
          'DEDUCTION_TYPE_DEACTIVATED',
          'deduction_type',
          req.params.id,
          JSON.stringify({ name: result.rows[0].name }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json({ message: 'Deduction type deactivated.', deduction_type: result.rows[0] });
  } catch (err) {
    console.error('DELETE /deductions/types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ============================================
// EMPLOYEE DEDUCTIONS MANAGEMENT
// ============================================

// GET /api/deductions/employee/all - Get all employee deductions with type info
router.get('/employee/all', authenticate, async (req, res) => {
  try {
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

    res.json(result.rows);
  } catch (err) {
    console.error('GET /deductions/employee/all error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/deductions/employee/:emp_id - Get employee's deductions
router.get('/employee/:emp_id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ed.*, dt.name, dt.deduction_code, dt.calculation_method, dt.rate, dt.fixed_amount
       FROM employee_deductions ed
       JOIN deduction_types dt ON ed.deduction_type_id = dt.id
       WHERE ed.emp_id = $1 AND ed.status = 'Active'
       ORDER BY ed.created_at DESC`,
      [req.params.emp_id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error('GET /deductions/employee/:emp_id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/deductions/employee - Assign deduction to employee
router.post('/employee', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  const {
    emp_id,
    deduction_type_id,
    custom_amount,
    start_date,
    end_date,
    is_recurring,
    notes
  } = req.body;

  try {
    // Convert empty strings to null for optional date fields
    const endDateValue = end_date === '' ? null : end_date;
    
    const result = await pool.query(
      `INSERT INTO employee_deductions 
       (emp_id, deduction_type_id, custom_amount, start_date, end_date, is_recurring, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [emp_id, deduction_type_id, custom_amount, start_date, endDateValue, is_recurring || true, notes]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'EMPLOYEE_DEDUCTION_ASSIGNED',
          'employee_deduction',
          result.rows[0].id.toString(),
          JSON.stringify({ deduction_type_id, custom_amount, start_date }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /deductions/employee error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/deductions/employee/:id - Update employee deduction
router.put('/employee/:id', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  const { custom_amount, end_date, status, notes } = req.body;

  try {
    // Get old values before update
    const oldResult = await pool.query(
      'SELECT * FROM employee_deductions WHERE id = $1',
      [req.params.id]
    );

    if (oldResult.rows.length === 0) {
      return res.status(404).json({ error: 'Employee deduction not found.' });
    }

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
      [req.params.id, custom_amount, endDateValue, status, notes]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          result.rows[0].emp_id,
          'EMPLOYEE_DEDUCTION_UPDATED',
          'employee_deduction',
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
    console.error('PUT /deductions/employee/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/deductions/employee/:id - Remove employee deduction
router.delete('/employee/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE employee_deductions 
       SET status = 'Inactive', updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Employee deduction not found.' });
    }

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          result.rows[0].emp_id,
          'EMPLOYEE_DEDUCTION_REMOVED',
          'employee_deduction',
          req.params.id,
          JSON.stringify({ deduction_type_id: result.rows[0].deduction_type_id }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json({ message: 'Employee deduction removed.', deduction: result.rows[0] });
  } catch (err) {
    console.error('DELETE /deductions/employee/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/deductions/calculate - Calculate deduction amount
router.post('/calculate', authenticate, async (req, res) => {
  const { deduction_type_id, basic_pay, gross_pay, custom_amount } = req.body;

  try {
    const typeResult = await pool.query(
      'SELECT * FROM deduction_types WHERE id = $1',
      [deduction_type_id]
    );

    if (typeResult.rows.length === 0) {
      return res.status(404).json({ error: 'Deduction type not found.' });
    }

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

    res.json({
      deduction_type: deductionType.name,
      calculation_method: deductionType.calculation_method,
      amount: parseFloat(amount.toFixed(2))
    });
  } catch (err) {
    console.error('POST /deductions/calculate error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
