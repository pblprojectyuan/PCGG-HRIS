/**
 * Tax Distribution Routes
 * 
 * Manages 13th/14th month pay tax distributions
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// GET /api/tax-distributions/settings - Get bonus type settings (moved before /:id to avoid route conflict)
router.get('/settings', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM tax_distribution_settings ORDER BY bonus_type'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('GET /tax-distributions/settings error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/tax-distributions - List all distributions
router.get('/', authenticate, async (req, res) => {
  const { emp_id, tax_year, status } = req.query;
  
  try {
    let query = `
      SELECT td.*, e.first_name, e.last_name, e.position
      FROM tax_distributions td
      JOIN employees e ON td.emp_id = e.emp_id
      WHERE 1=1
    `;
    const params = [];
    let paramCount = 1;

    // IDOR prevention: non-privileged users can only see their own distributions
    const isPrivileged = ['Super Administrator', 'HR Administrator', 'Payroll Officer', 'Finance / Auditor'].includes(req.user.role);
    if (!isPrivileged) {
      query += ` AND td.emp_id = $${paramCount}`;
      params.push(req.user.emp_id);
      paramCount++;
    } else if (emp_id) {
      query += ` AND td.emp_id = $${paramCount}`;
      params.push(emp_id);
      paramCount++;
    }


    if (tax_year) {
      query += ` AND td.tax_year = $${paramCount}`;
      params.push(tax_year);
      paramCount++;
    }

    if (status) {
      query += ` AND td.status = $${paramCount}`;
      params.push(status);
      paramCount++;
    }

    query += ' ORDER BY td.created_at DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /tax-distributions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/tax-distributions/:id - Get single distribution
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT td.*, e.first_name, e.last_name, e.position, e.department
       FROM tax_distributions td
       JOIN employees e ON td.emp_id = e.emp_id
       WHERE td.id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Tax distribution not found.' });
    }

    const record = result.rows[0];

    // IDOR prevention: non-HR/Payroll users can only view their own distributions
    const isPrivileged = ['Super Administrator', 'HR Administrator', 'Payroll Officer', 'Finance / Auditor'].includes(req.user.role);
    if (!isPrivileged && record.emp_id !== req.user.emp_id) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    res.json(record);
  } catch (err) {
    console.error('GET /tax-distributions/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/tax-distributions - Create new distribution
router.post('/', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  const {
    emp_id,
    tax_year,
    bonus_type,
    total_bonus_amount,
    taxable_amount,
    total_tax_due,
    distribution_months
  } = req.body;

  try {
    const monthly_deduction = (total_tax_due / distribution_months).toFixed(2);
    const start_date = new Date();
    const end_date = new Date();
    end_date.setMonth(end_date.getMonth() + distribution_months);

    const result = await pool.query(
      `INSERT INTO tax_distributions 
       (emp_id, tax_year, bonus_type, total_bonus_amount, taxable_amount, total_tax_due, 
        monthly_deduction, distribution_months, months_remaining, start_date, end_date, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        emp_id, tax_year, bonus_type, total_bonus_amount, taxable_amount, total_tax_due,
        monthly_deduction, distribution_months, distribution_months, start_date, end_date, 'Active'
      ]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'TAX_DISTRIBUTION_CREATED',
          'tax_distribution',
          result.rows[0].id.toString(),
          JSON.stringify({
            tax_year,
            bonus_type,
            total_bonus_amount,
            total_tax_due,
            distribution_months
          }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /tax-distributions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/tax-distributions/:id - Update distribution
router.put('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  const { status, months_remaining } = req.body;

  try {
    // Get old values first
    const oldResult = await pool.query(
      'SELECT * FROM tax_distributions WHERE id = $1',
      [req.params.id]
    );

    if (oldResult.rows.length === 0) {
      return res.status(404).json({ error: 'Tax distribution not found.' });
    }

    const oldValues = oldResult.rows[0];

    const result = await pool.query(
      `UPDATE tax_distributions 
       SET status = COALESCE($2, status),
           months_remaining = COALESCE($3, months_remaining),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id, status, months_remaining]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          result.rows[0].emp_id,
          'TAX_DISTRIBUTION_UPDATED',
          'tax_distribution',
          req.params.id,
          JSON.stringify({
            status: oldValues.status,
            months_remaining: oldValues.months_remaining
          }),
          JSON.stringify({
            status: result.rows[0].status,
            months_remaining: result.rows[0].months_remaining
          }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /tax-distributions/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/tax-distributions/:id - Cancel distribution
router.delete('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE tax_distributions 
       SET status = 'Cancelled', updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Tax distribution not found.' });
    }

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          result.rows[0].emp_id,
          'TAX_DISTRIBUTION_CANCELLED',
          'tax_distribution',
          req.params.id,
          JSON.stringify({
            tax_year: result.rows[0].tax_year,
            bonus_type: result.rows[0].bonus_type,
            total_tax_due: result.rows[0].total_tax_due
          }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json({ message: 'Tax distribution cancelled.', distribution: result.rows[0] });
  } catch (err) {
    console.error('DELETE /tax-distributions/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/tax-distributions/settings/:id - Update setting (using POST for frontend compatibility)
router.post('/settings/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const { counts_toward_threshold, is_active } = req.body;

  try {
    const result = await pool.query(
      `UPDATE tax_distribution_settings 
       SET counts_toward_threshold = COALESCE($2, counts_toward_threshold),
           is_active = COALESCE($3, is_active)
       WHERE id = $1
       RETURNING *`,
      [req.params.id, counts_toward_threshold, is_active]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Setting not found.' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('POST /tax-distributions/settings/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/tax-distributions/settings/:id - Update setting (alternative PUT endpoint)
router.put('/settings/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const { counts_toward_threshold, is_active } = req.body;

  try {
    const result = await pool.query(
      `UPDATE tax_distribution_settings 
       SET counts_toward_threshold = COALESCE($2, counts_toward_threshold),
           is_active = COALESCE($3, is_active)
       WHERE id = $1
       RETURNING *`,
      [req.params.id, counts_toward_threshold, is_active]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Setting not found.' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /tax-distributions/settings/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/tax-distributions/calculate - Calculate tax distribution
router.post('/calculate', authenticate, async (req, res) => {
  const { emp_id, bonus_amount, bonus_type, distribution_months = 12 } = req.body;

  try {
    // Get employee's annual salary from salary grade system
    const empResult = await pool.query(
      `SELECT sg.monthly_salary 
       FROM employees e
       JOIN salary_grades sg ON e.salary_grade_id = sg.id
       WHERE e.emp_id = $1`,
      [emp_id]
    );

    if (empResult.rows.length === 0) {
      return res.status(404).json({ error: 'Employee not found or not assigned to salary grade.' });
    }

    const monthly_salary = parseFloat(empResult.rows[0].monthly_salary);
    const annual_salary = monthly_salary * 12;

    const TAX_FREE_THRESHOLD = 90000;
    const taxable_bonus = Math.max(0, bonus_amount - TAX_FREE_THRESHOLD);
    
    // Helper function to calculate annual tax based on TRAIN Law 2025
    const calculateAnnualTax = (annual_income) => {
      if (annual_income <= 250000) {
        return 0;
      } else if (annual_income <= 400000) {
        return (annual_income - 250000) * 0.20;
      } else if (annual_income <= 800000) {
        return 30000 + (annual_income - 400000) * 0.25;
      } else if (annual_income <= 2000000) {
        return 130000 + (annual_income - 800000) * 0.30;
      } else if (annual_income <= 8000000) {
        return 490000 + (annual_income - 2000000) * 0.32;
      } else {
        return 2410000 + (annual_income - 8000000) * 0.35;
      }
    };

    // Calculate tax on salary + taxable bonus, then subtract tax on salary alone
    // This gives us the incremental tax due to the bonus
    const tax_on_salary_only = calculateAnnualTax(annual_salary);
    const tax_on_salary_plus_bonus = calculateAnnualTax(annual_salary + taxable_bonus);
    const total_tax_due = tax_on_salary_plus_bonus - tax_on_salary_only;

    const monthly_deduction = (total_tax_due / distribution_months).toFixed(2);

    res.json({
      bonus_amount: parseFloat(bonus_amount),
      tax_free_threshold: TAX_FREE_THRESHOLD,
      taxable_amount: parseFloat(taxable_bonus.toFixed(2)),
      total_tax_due: parseFloat(total_tax_due.toFixed(2)),
      distribution_months,
      monthly_deduction: parseFloat(monthly_deduction),
      // Additional info for transparency
      annual_salary: parseFloat(annual_salary.toFixed(2)),
      tax_on_salary: parseFloat(tax_on_salary_only.toFixed(2)),
      tax_on_salary_plus_bonus: parseFloat(tax_on_salary_plus_bonus.toFixed(2))
    });
  } catch (err) {
    console.error('POST /tax-distributions/calculate error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
