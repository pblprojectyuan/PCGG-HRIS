/**
 * Cost Centers Routes
 * 
 * Manages cost centers for payroll grouping
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// GET /api/cost-centers - List all cost centers
router.get('/', authenticate, async (req, res) => {
  const { is_active } = req.query;

  try {
    let query = 'SELECT * FROM cost_centers WHERE 1=1';
    const params = [];

    if (is_active !== undefined) {
      query += ' AND is_active = $1';
      params.push(is_active === 'true');
    }

    query += ' ORDER BY code';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /cost-centers error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/cost-centers/:id - Get single cost center
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM cost_centers WHERE id = $1',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Cost center not found.' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('GET /cost-centers/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/cost-centers - Create new cost center
router.post('/', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const { code, name, description, department, budget_allocation } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO cost_centers (code, name, description, department, budget_allocation)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [code, name, description, department, budget_allocation]
    );

    const costCenter = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          null,
          'COST_CENTER_CREATED',
          'cost_center',
          costCenter.id.toString(),
          JSON.stringify({ code: costCenter.code, name: costCenter.name }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(costCenter);
  } catch (err) {
    console.error('POST /cost-centers error:', err);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/cost-centers/:id - Update cost center
router.put('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const { name, description, department, budget_allocation, is_active } = req.body;

  try {
    // Get old values before update
    const oldResult = await pool.query(
      'SELECT * FROM cost_centers WHERE id = $1',
      [req.params.id]
    );

    if (oldResult.rows.length === 0) {
      return res.status(404).json({ error: 'Cost center not found.' });
    }

    const oldCostCenter = oldResult.rows[0];

    const result = await pool.query(
      `UPDATE cost_centers 
       SET name = COALESCE($2, name),
           description = COALESCE($3, description),
           department = COALESCE($4, department),
           budget_allocation = COALESCE($5, budget_allocation),
           is_active = COALESCE($6, is_active)
       WHERE id = $1
       RETURNING *`,
      [req.params.id, name, description, department, budget_allocation, is_active]
    );

    const updatedCostCenter = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          null,
          'COST_CENTER_UPDATED',
          'cost_center',
          updatedCostCenter.id.toString(),
          JSON.stringify({ 
            name: oldCostCenter.name, 
            description: oldCostCenter.description,
            department: oldCostCenter.department,
            budget_allocation: oldCostCenter.budget_allocation,
            is_active: oldCostCenter.is_active 
          }),
          JSON.stringify({ 
            name: updatedCostCenter.name, 
            description: updatedCostCenter.description,
            department: updatedCostCenter.department,
            budget_allocation: updatedCostCenter.budget_allocation,
            is_active: updatedCostCenter.is_active 
          }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json(updatedCostCenter);
  } catch (err) {
    console.error('PUT /cost-centers/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/cost-centers/:id - Deactivate cost center
router.delete('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE cost_centers 
       SET is_active = FALSE
       WHERE id = $1
       RETURNING *`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Cost center not found.' });
    }

    const deactivatedCostCenter = result.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          null,
          'COST_CENTER_DEACTIVATED',
          'cost_center',
          deactivatedCostCenter.id.toString(),
          JSON.stringify({ code: deactivatedCostCenter.code, name: deactivatedCostCenter.name }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json({ message: 'Cost center deactivated.', cost_center: deactivatedCostCenter });
  } catch (err) {
    console.error('DELETE /cost-centers/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/cost-centers/:id/employees - Get employees in cost center
router.get('/:id/employees', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT e.emp_id, e.first_name, e.last_name, e.position, e.department, e.employee_type,
              sg.monthly_salary as salary
       FROM employees e
       LEFT JOIN salary_grades sg ON e.salary_grade_id = sg.id AND sg.step = e.step
       WHERE e.cost_center_id = $1 AND e.status = 'Active'
       ORDER BY e.last_name`,
      [req.params.id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error('GET /cost-centers/:id/employees error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/cost-centers/:id/stats - Get cost center statistics
router.get('/:id/stats', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT 
         COUNT(*) as total_employees,
         COUNT(CASE WHEN employee_type = 'Permanent' THEN 1 END) as permanent_count,
         COUNT(CASE WHEN employee_type = 'Job Order' THEN 1 END) as job_order_count,
         COUNT(CASE WHEN employee_type = 'Contractual' THEN 1 END) as contractual_count,
         COUNT(CASE WHEN employee_type = 'Casual' THEN 1 END) as casual_count,
         SUM(sg.monthly_salary) as total_salary_budget
       FROM employees e
       LEFT JOIN salary_grades sg ON e.salary_grade_id = sg.id AND sg.step = e.step
       WHERE e.cost_center_id = $1 AND e.status = 'Active'`,
      [req.params.id]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error('GET /cost-centers/:id/stats error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
